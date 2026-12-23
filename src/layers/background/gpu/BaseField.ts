// Background layer 1 (base shader) and layer 4 (depth fog) on the GPU.
//
// Base: each active scene instance renders its `sceneColor` into its own reduced-resolution
// HalfFloat render target (backgrounds are soft; ≈ 0.25–0.5 of the drawing buffer, long side
// capped) during update(). A full-screen composite quad in the main scene upsamples it (and
// crossfades two scenes while a scene locks). The RT was rendered with the camera view of the
// previous frame; the composite maps through the CURRENT view, so the background follows the
// camera without a one-frame lag (only the tiny per-frame delta is resampled; RTs carry a
// small overscan for it).
// Fog: a full-screen alpha quad in `deep` drawn after the particles, flattening everything a
// little and more behind the text (centre), so the text keeps its contrast.
import {
  CanvasTexture, ClampToEdgeWrapping, type Texture, DataTexture, HalfFloatType, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, LinearFilter, Mesh, NormalBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { perf } from '../../../debug/perf';
import { PAPER_GLSL } from '../../shared/palette';
import { BASE_HEADER, BASE_MAIN, BASE_VERTEX, NOISE } from '../glsl';
import { LIVE_FLOATS, type SceneDef, type SceneTexture } from '../scenes/types';
import type { BgView, WorldTurn } from './view';
import { WORD_SLOTS } from '../wordHits';

/** RT covers this much more than the screen (camera delta between update and draw) */
export const OVERSCAN = 1.08;
/** long side cap of a base render target, px */
export const RT_MAX = 1400;

export interface BaseUniformValues {
  /** linear sRGB */
  deep: [number, number, number];
  mid: [number, number, number];
  accent: [number, number, number];
  glow: [number, number, number];
  /** OKLab */
  deepLab: [number, number, number];
  midLab: [number, number, number];
  accentLab: [number, number, number];
  glowLab: [number, number, number];
  time: number;
  travel: number;
  energy: number;
  level: number;
  warm: number;
  bass: number;
  pulse: number;
  spark: number;
  treble: number;
  calm: number;
  text: number;
  beat: number;
  beatLocked: number;
  /** lyric box on screen: centre xy, half size zw (screen heights) */
  textBox: [number, number, number, number];
  a: [number, number, number, number];
  b: [number, number, number, number];
  seed: [number, number, number, number];
  /** package 22: tide, age, turn, hush (../story.ts) */
  story: [number, number, number, number];
  snare: number;
  /** package 22: the sung words (../wordHits.ts) */
  words: Float32Array;
  wordHalf: Float32Array;
  /** Stage 6D: light-paper amount 0..1 (only scenes with meta.paperNative read it) */
  paper?: number;
}

/** bound to `u_tex` when a scene has no texture */
const BLACK = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
BLACK.needsUpdate = true;

/** Base field of one scene instance: material + render target. */
export class BaseInstance {
  readonly material: ShaderMaterial;
  readonly target: WebGLRenderTarget;
  readonly def: SceneDef;
  private texture: CanvasTexture | null = null;

  constructor(def: SceneDef) {
    this.def = def;
    const v3 = () => ({ value: new Vector3() });
    const f = () => ({ value: 0 });
    this.material = new ShaderMaterial({
      vertexShader: BASE_VERTEX,
      fragmentShader: BASE_HEADER + def.fragment + BASE_MAIN,
      uniforms: {
        u_deep: v3(), u_mid: v3(), u_accent: v3(), u_glow: v3(),
        u_deepLab: v3(), u_midLab: v3(), u_accentLab: v3(), u_glowLab: v3(),
        u_time: f(), u_travel: f(), u_energy: f(), u_level: f(), u_warm: f(), u_bass: f(), u_pulse: f(), u_spark: f(),
        u_treble: f(), u_calm: f(), u_text: f(), u_beat: f(), u_beatLocked: f(), u_snare: f(), u_story: { value: new Vector4(0.35, 0.2, 0, 0) },
        u_words: { value: new Float32Array(WORD_SLOTS * 4) }, u_wordHalf: { value: new Float32Array(WORD_SLOTS * 2) },
        u_tex: { value: BLACK }, u_texInfo: { value: new Vector4() }, u_dyn: { value: BLACK }, u_live: { value: new Float32Array(LIVE_FLOATS) }, u_textBox: { value: new Vector4(0, 0, 0.5, 0.18) },
        u_a: { value: new Vector4() }, u_b: { value: new Vector4() }, u_seed: { value: new Vector4() },
        u_halfSize: { value: new Vector2(1, 0.5) }, u_view: { value: new Vector3(0, 0, 1) }, u_roll: f(), u_paper: f(),
        u_turn: { value: new Vector4() }, u_up: { value: new Vector2() }, u_tip: { value: new Vector4(0, 0, 0, 1) },
      },
      depthTest: false, depthWrite: false,
    });
    this.target = new WebGLRenderTarget(16, 16, {
      type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false,
    });
  }

  set(v: BaseUniformValues): void {
    const u = this.material.uniforms;
    (u.u_deep.value as Vector3).set(...v.deep);
    (u.u_mid.value as Vector3).set(...v.mid);
    (u.u_accent.value as Vector3).set(...v.accent);
    (u.u_glow.value as Vector3).set(...v.glow);
    (u.u_deepLab.value as Vector3).set(...v.deepLab);
    (u.u_midLab.value as Vector3).set(...v.midLab);
    (u.u_accentLab.value as Vector3).set(...v.accentLab);
    (u.u_glowLab.value as Vector3).set(...v.glowLab);
    u.u_time.value = v.time;
    u.u_travel.value = v.travel;
    u.u_energy.value = v.energy;
    u.u_level.value = v.level;
    u.u_warm.value = v.warm;
    u.u_bass.value = v.bass;
    u.u_pulse.value = v.pulse;
    u.u_spark.value = v.spark;
    u.u_treble.value = v.treble;
    u.u_calm.value = v.calm;
    u.u_text.value = v.text;
    u.u_beat.value = v.beat;
    u.u_beatLocked.value = v.beatLocked;
    u.u_snare.value = v.snare;
    (u.u_story.value as Vector4).set(...v.story);
    u.u_words.value = v.words;
    u.u_wordHalf.value = v.wordHalf;
    (u.u_textBox.value as Vector4).set(...v.textBox);
    (u.u_a.value as Vector4).set(...v.a);
    (u.u_b.value as Vector4).set(...v.b);
    (u.u_seed.value as Vector4).set(...v.seed);
    // a paper-native scene prints itself on paper; the composite leaves it alone
    u.u_paper.value = this.def.meta.paperNative ? (v.paper ?? 0) : 0;
  }

  /** Scene texture (SceneDef.texture); replaces (and disposes) the previous one. */
  setTexture(tex: SceneTexture | null): void {
    this.texture?.dispose();
    this.texture = null;
    const u = this.material.uniforms;
    if (tex?.image) {
      const t = new CanvasTexture(tex.image as HTMLCanvasElement);
      t.flipY = tex.flipY ?? true;
      t.colorSpace = NoColorSpace;
      t.wrapS = RepeatWrapping;
      t.wrapT = ClampToEdgeWrapping;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      this.texture = t;
      (u.u_texInfo.value as Vector4).set(...tex.info);
    }
    u.u_tex.value = this.texture ?? BLACK;
  }

  /** package 11D: the live scene's numbers (written in place by SceneLive.update) */
  get live(): Float32Array {
    return this.material.uniforms.u_live.value as Float32Array;
  }

  /** package 11D: the live scene's data texture (not owned: the SceneLive disposes it) */
  setDyn(tex: Texture | null | undefined): void {
    this.material.uniforms.u_dyn.value = tex ?? BLACK;
  }

  /** Size the RT for a drawing buffer of pxW × pxH device pixels (`scale`: quality governor, 1 = full). */
  resize(pxW: number, pxH: number, aspect: number, scale = 1): void {
    let w = pxW * this.def.meta.resolution * OVERSCAN;
    let h = pxH * this.def.meta.resolution * OVERSCAN;
    const k = Math.min(1, (this.def.meta.rtMax ?? RT_MAX) / Math.max(w, h)) * scale;
    w = Math.max(32, Math.round(w * k));
    h = Math.max(32, Math.round(h * k));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    (this.material.uniforms.u_halfSize.value as Vector2).set(aspect * 0.5 * OVERSCAN, 0.5 * OVERSCAN);
  }

  /** view the RT is rendered with (scene-plane offset, zoom, roll) */
  setView(x: number, y: number, zoom: number, roll: number): void {
    (this.material.uniforms.u_view.value as Vector3).set(x, y, zoom);
    this.material.uniforms.u_roll.value = roll;
  }

  /** package 12C: the world turning behind the lyric (carousel / overhead) */
  setTurn(t: WorldTurn): void {
    (this.material.uniforms.u_turn.value as Vector4).set(t.pan, t.panB, t.mix, t.amount);
    (this.material.uniforms.u_tip.value as Vector4).set(t.keystone, t.spin, t.sink, t.scale);
    (this.material.uniforms.u_up.value as Vector2).set(t.up, t.upB);
  }

  dispose(): void {
    this.texture?.dispose();
    this.texture = null;
    this.material.dispose();
    this.target.dispose();
  }
}

const compositeFragment = /* glsl */ `
uniform sampler2D u_texA, u_texB;
uniform float u_mixB;
uniform vec2 u_halfScreen, u_halfA, u_halfB;
uniform vec4 u_viewCur;   // x, y, zoom, roll
uniform vec4 u_viewA, u_viewB;
uniform float u_paperA, u_paperB;   // toPaper amount per source (0 for paper-native scenes)
varying vec2 v_uv;
${NOISE}
${PAPER_GLSL}
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * p; }
vec2 rtUv(vec2 p, vec4 view, vec2 halfRt) {
  vec2 s = rot(p - view.xy, -view.w) * view.z;
  return s / (2.0 * halfRt) + 0.5;
}
void main() {
  vec2 s = (v_uv - 0.5) * 2.0 * u_halfScreen;
  vec2 p = rot(s, u_viewCur.w) / u_viewCur.z + u_viewCur.xy;
  // Stage 6D: light paper — a scene's dark picture printed on paper (palette.ts toPaper), unless
  // the scene draws its own paper print (meta.paperNative)
  vec3 col = texture2D(u_texA, rtUv(p, u_viewA, u_halfA)).rgb;
  if (u_paperA > 0.0) col = mix(col, toPaper(col), u_paperA);
  if (u_mixB > 0.0) {
    vec3 cb = texture2D(u_texB, rtUv(p, u_viewB, u_halfB)).rgb;
    if (u_paperB > 0.0) cb = mix(cb, toPaper(cb), u_paperB);
    col = mix(col, cb, u_mixB);
  }
  // dither against banding in the dark gradients (film grain comes later, from the look)
  col += (hash12(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  #include <colorspace_fragment>
}
`;

const fogFragment = /* glsl */ `
uniform vec3 u_deep;
uniform float u_base, u_aspect, u_time;
varying vec2 v_uv;
${NOISE}
void main() {
  vec2 s = (v_uv - 0.5) * vec2(u_aspect, 1.0);
  float mist = 0.85 + 0.35 * gnoise(s * 1.7 + vec2(u_time * 0.012, -u_time * 0.007));
  float a = clamp(u_base * mist, 0.0, 0.85);
  gl_FragColor = vec4(u_deep, a);
  #include <colorspace_fragment>
}
`;

const quadVertex = /* glsl */ `
varying vec2 v_uv;
void main() {
  v_uv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;

export class BaseField {
  /** composite quad (main scene, drawn first) */
  readonly composite: Mesh;
  /** fog quad (main scene, drawn after the particles, before the text) */
  readonly fog: Mesh;
  private readonly rtScene = new Scene();
  private readonly rtCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly rtQuad: Mesh;
  private readonly compositeMat: ShaderMaterial;
  private readonly fogMat: ShaderMaterial;
  private nativeA = false;
  private nativeB = false;

  constructor() {
    const geo = new PlaneGeometry(1, 1);
    this.rtQuad = new Mesh(geo);
    this.rtQuad.frustumCulled = false;
    this.rtScene.add(this.rtQuad);

    this.compositeMat = new ShaderMaterial({
      vertexShader: quadVertex, fragmentShader: compositeFragment,
      uniforms: {
        u_texA: { value: null }, u_texB: { value: null }, u_mixB: { value: 0 }, u_paperA: { value: 0 }, u_paperB: { value: 0 },
        u_halfScreen: { value: new Vector2(8 / 9, 0.5) }, u_halfA: { value: new Vector2(1, 0.5) }, u_halfB: { value: new Vector2(1, 0.5) },
        u_viewCur: { value: new Vector4(0, 0, 1, 0) }, u_viewA: { value: new Vector4(0, 0, 1, 0) }, u_viewB: { value: new Vector4(0, 0, 1, 0) },
      },
      depthTest: false, depthWrite: false,
    });
    this.composite = new Mesh(geo, this.compositeMat);
    this.composite.frustumCulled = false;
    this.composite.renderOrder = -1000;
    this.composite.name = 'bg-base';
    this.composite.visible = false;

    this.fogMat = new ShaderMaterial({
      vertexShader: quadVertex, fragmentShader: fogFragment,
      uniforms: {
        u_deep: { value: new Vector3() }, u_base: { value: 0.08 }, u_aspect: { value: 16 / 9 }, u_time: { value: 0 },
      },
      transparent: true, blending: NormalBlending, depthTest: false, depthWrite: false,
    });
    this.fog = new Mesh(geo, this.fogMat);
    this.fog.frustumCulled = false;
    this.fog.renderOrder = -800;
    this.fog.name = 'bg-fog';
  }

  /** Render one scene instance's base field into its RT. */
  renderInstance(renderer: WebGLRenderer, inst: BaseInstance): void {
    if (perf.enabled && perf.hidden.has('bg-rt')) return;
    this.rtQuad.material = inst.material;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(inst.target);
    perf.drawBegin('background rt');
    renderer.render(this.rtScene, this.rtCamera);
    perf.drawEnd();
    renderer.setRenderTarget(prev);
  }

  /** Which RTs the composite shows: a alone, or a → b by `mixB`. */
  setSources(a: BaseInstance, b: BaseInstance | null, mixB: number, aspect: number): void {
    const u = this.compositeMat.uniforms;
    u.u_texA.value = a.target.texture;
    u.u_texB.value = b ? b.target.texture : a.target.texture;
    u.u_mixB.value = b ? mixB : 0;
    this.nativeA = !!a.def.meta.paperNative;
    this.nativeB = !!(b ?? a).def.meta.paperNative;
    (u.u_halfScreen.value as Vector2).set(aspect * 0.5, 0.5);
    const copy = (inst: BaseInstance, half: Vector2, view: Vector4) => {
      half.copy(inst.material.uniforms.u_halfSize.value as Vector2);
      const v = inst.material.uniforms.u_view.value as Vector3;
      view.set(v.x, v.y, v.z, inst.material.uniforms.u_roll.value as number);
    };
    copy(a, u.u_halfA.value as Vector2, u.u_viewA.value as Vector4);
    copy(b ?? a, u.u_halfB.value as Vector2, u.u_viewB.value as Vector4);
    this.composite.visible = true;
  }

  /** Stage 6D: 0..1 light-paper mapping of the composite */
  setPaper(paper: number): void {
    this.compositeMat.uniforms.u_paperA.value = this.nativeA ? 0 : paper;
    this.compositeMat.uniforms.u_paperB.value = this.nativeB ? 0 : paper;
  }

  setCurrentView(v: BgView, pf: number): void {
    (this.compositeMat.uniforms.u_viewCur.value as Vector4).set(v.rotX + v.transX * pf, v.rotY + v.transY * pf, v.fovZoom * Math.exp(v.dolly * pf), v.roll);
  }

  setFog(deepLinear: [number, number, number], base: number, aspect: number, time: number): void {
    const u = this.fogMat.uniforms;
    (u.u_deep.value as Vector3).set(...deepLinear);
    u.u_base.value = base;
    u.u_aspect.value = aspect;
    u.u_time.value = time;
  }

  hide(): void {
    this.composite.visible = false;
    this.fog.visible = false;
  }

  show(): void {
    this.fog.visible = true;
  }

  dispose(): void {
    this.composite.removeFromParent();
    this.fog.removeFromParent();
    this.compositeMat.dispose();
    this.fogMat.dispose();
    this.rtQuad.geometry.dispose();
  }
}
