// A troika Text whose material carries the text materials + shader imperfections (./shader.ts).
//
// troika derives its SDF text material from our base material (MeshBasicMaterial) and calls an
// optional `onBeforeCompile` hook with the shaders it has already upgraded; there we insert:
//   vertex   our defs before the final main, and after troika's glyph transform the local
//            position (vMatLocal) + the letter wobble;
//   fragment our defs before the final main, and our colour code right after troika's SDF
//            colour transform (before three's colour-space chunk).
// The program cache key is extended so plain troika text (title card) keeps its own program.
//
// Uniforms: one shared set of uniform objects for every text material (like troika's own); the
// values of a mesh are written in onBeforeRender, per pass (outline / fill), right before three
// draws it (every mesh has its own material object, so three uploads them for each draw).
import type { Camera, BufferGeometry, Group, Material, Object3D, Scene, WebGLRenderer } from 'three';
import * as troika from 'troika-three-text';
import { MAT_FRAGMENT_CODE, MAT_FRAGMENT_DEFS, MAT_VERTEX_DEFS, createMaterialUniforms, matVertexCode } from './shader';

const { Text } = troika;
const createTextDerivedMaterial = (troika as unknown as { createTextDerivedMaterial(base: Material): Material }).createTextDerivedMaterial;

/** Per-word material state (shared by the word's meshes: whole word, letters, copies). */
export interface WordMat {
  /** 0..1 how much of the material the word shows (0 = plain; cover-filled words) */
  strength: number;
  /** 0..1 subtle → hero strength */
  hero: number;
  seed: number;
  /** write-on progress, erase progress, word x range (local units) */
  write: [number, number, number, number];
  /** plate offset (local units), amount */
  misreg: [number, number, number];
  plate: [number, number, number];
  /** scratch x (local units), strength */
  scratch: [number, number];
  unlit: number;
  /** max rotation (rad), max baseline shift (local units) */
  wobble: [number, number];
  /**
   * Paket 11A — entrance masks / light, in the word's mesh-local units (matL), written by the
   * TextLayer from the pose every frame: spotlight [x, y, r, on], iris [x, y, r, on],
   * pen [head x, strength, band, 0], fx [bleed, corona, 0, 0].
   */
  light: [number, number, number, number];
  iris: [number, number, number, number];
  pen: [number, number, number, number];
  fx: [number, number, number, number];
}

export function createWordMat(seed: number): WordMat {
  return {
    strength: 1, hero: 0, seed, write: [1, 0, 0, 1], misreg: [0, 0, 0], plate: [1, 0.3, 0.5], scratch: [0, 0], unlit: 0, wobble: [0, 0],
    light: [0, 0, 0, 0], iris: [0, 0, 0, 0], pen: [0, 0, 1, 0], fx: [0, 0, 0, 0],
  };
}

/** Frame-global values (set once per frame by ./TextMaterials.ts). */
export const MAT_GLOBALS = {
  a: 0, b: 0, t: 0,
  /** film frame index (12 fps, wrapped) */
  time: 0,
  ground: [0, 0, 0] as [number, number, number],
  glow: [1, 1, 1] as [number, number, number],
  view: [0, 0, 1, 0] as [number, number, number, number],
  res: [1920, 1080, 0] as [number, number, number],
  /** package 22: the light of the frame */
  key: [0, 0, 0, 0] as [number, number, number, number],
  keyCol: [1, 1, 1] as [number, number, number],
};

const UNIFORMS = createMaterialUniforms();
const PLAIN = createWordMat(0);
PLAIN.strength = 0;

const KEY_SUFFIX = '|textmat-v3';

function insertBeforeLastMain(src: string, code: string): string {
  const i = src.lastIndexOf('void main()');
  return i < 0 ? src : `${src.slice(0, i)}${code}\n${src.slice(i)}`;
}

/** Rewrite troika's upgraded shaders (exported for a shape test). Unchanged when the anchors are missing. */
export function rewriteTextShaders(vertex: string, fragment: string): { vertex: string; fragment: string; ok: boolean } {
  const m = /void\s+troikaVertexTransform(\w+)\s*\(\)/.exec(vertex);
  const mainAt = fragment.lastIndexOf('void main()');
  if (!m || mainAt < 0) return { vertex, fragment, ok: false };
  const key = m[1];
  const call = `troikaVertexTransform${key}();`;
  const callAt = vertex.lastIndexOf(call);
  if (callAt < 0) return { vertex, fragment, ok: false };
  let v = vertex.slice(0, callAt + call.length) + matVertexCode(`troika_position_${key}`) + vertex.slice(callAt + call.length);
  v = insertBeforeLastMain(v, MAT_VERTEX_DEFS);
  // our colour code goes after troika's transform, before three's post chunks (colour space…)
  let f = insertBeforeLastMain(fragment, MAT_FRAGMENT_DEFS);
  const main = f.lastIndexOf('void main()');
  const post = f.indexOf('//!BEGIN_POST_CHUNK', main);
  const end = f.lastIndexOf('}');
  const at = post >= 0 ? post : end;
  f = `${f.slice(0, at)}${MAT_FRAGMENT_CODE}\n${f.slice(at)}`;
  return { vertex: v, fragment: f, ok: true };
}

interface TroikaMaterial extends Material {
  uniforms: Record<string, { value: unknown }>;
  isTroikaTextMaterial?: boolean;
  isTextOutlineMaterial?: boolean;
}

let warned = false;

/** Install the text-material code on one troika text material (idempotent). */
function install(m: TroikaMaterial): void {
  if ((m as { __textMat?: boolean }).__textMat) return;
  Object.defineProperty(m, '__textMat', { value: true });
  Object.assign(m.uniforms, UNIFORMS);
  const baseKey = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => baseKey() + KEY_SUFFIX;
  // troika calls this hook after its own upgrade, with the upgraded shaders
  m.onBeforeCompile = (shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }) => {
    const r = rewriteTextShaders(shader.vertexShader, shader.fragmentShader);
    if (!r.ok && !warned) {
      warned = true;
      console.warn('[text material] troika shader anchors not found: text materials disabled');
    }
    shader.vertexShader = r.vertex;
    shader.fragmentShader = r.fragment;
    Object.assign(shader.uniforms, UNIFORMS);
  };
}

function setVec(u: { value: unknown }, src: readonly number[]): void {
  const dst = u.value as number[];
  for (let i = 0; i < src.length; i++) dst[i] = src[i];
}

export class MaterialText extends Text {
  /** the word's material state (null = plain) */
  matWord: WordMat | null = null;
  /** position of this mesh inside its word (local units) — letters of a split word */
  readonly matOrigin: [number, number] = [0, 0];

  createDerivedMaterial(base: Material): Material {
    const m = createTextDerivedMaterial(base) as TroikaMaterial;
    install(m);
    return m;
  }

  onBeforeRender(renderer: WebGLRenderer, scene: Scene, camera: Camera, geometry: BufferGeometry, material: Material, group: Group): void {
    (Text.prototype as unknown as Object3D).onBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
    const mat = material as TroikaMaterial;
    if (!mat.uniforms?.uMatA) return;
    const u = mat.uniforms;
    const w = this.matWord ?? PLAIN;
    const g = MAT_GLOBALS;
    u.uMatA.value = g.a;
    u.uMatB.value = g.b;
    u.uMatT.value = g.t;
    u.uMatTime.value = g.time;
    setVec(u.uMatGround, g.ground);
    setVec(u.uMatGlow, g.glow);
    setVec(u.uMatView, g.view);
    setVec(u.uMatRes, g.res);
    setVec(u.uMatKey, g.key);
    setVec(u.uMatKeyCol, g.keyCol);
    u.uMatPass.value = mat.isTextOutlineMaterial ? 1 : 0;
    u.uMatStrength.value = w.strength;
    u.uMatHero.value = w.hero;
    u.uMatSeed.value = w.seed % 1000;
    setVec(u.uMatOrigin, this.matOrigin);
    setVec(u.uMatWrite, w.write);
    setVec(u.uMatMisreg, w.misreg);
    setVec(u.uMatPlate, w.plate);
    setVec(u.uMatScratch, w.scratch);
    u.uMatUnlit.value = w.unlit;
    setVec(u.uMatWobble, w.wobble);
    setVec(u.uMatLight, w.light);
    setVec(u.uMatIris, w.iris);
    setVec(u.uMatPen, w.pen);
    setVec(u.uMatFx, w.fx);
  }
}
