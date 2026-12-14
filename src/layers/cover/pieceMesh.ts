// One piece of the album cover on screen (package 2A): a screen-locked quad sampling a crop of
// the cover texture, printed one of three ways —
//   raw      the sleeve itself (crop cuts), a fine print grain;
//   duotone  two inks (shadow ink ↔ light ink from the palette roles, paper-polarity aware),
//            contrast-stretched by the cover's own tonal range, optional halftone screen
//            (AA'd dots pinned to the screen, never moiré) or grain, as the kit prints;
//   …with a hard Saul-Bass cut edge or a torn edge (a paper-white fibre rim), and an optional
//   soft drop shadow (collage pieces).
// Text keep-out: everything inside the lyric's screen box (+ pad) is carved away in the shader
// (CLAUDE.md §4: decor / background never enter the text box), so a full-frame plate behind a
// break keeps the words on clean ground. Sized in screen heights like the emblem: the world
// matrix is rebuilt from the camera that renders it (onBeforeRender), never a frame late.
import { Mesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4, type Camera, type PerspectiveCamera, type Texture } from 'three';

/** distance in front of the camera (any: no depth test) */
const DEPTH = 520;
/** extra quad margin around the piece for the drop shadow (share of the piece) */
const MARGIN = 0.08;

/** render order: above the background (−1000 … −800), under decor (40+) and text (99+) */
export const COVER_ORDER = { plate: 30, piece: 34, words: 36 } as const;

const VERT = /* glsl */ `
uniform vec4 uScreen;   // centre x, y, width, height (screen heights)
uniform float uRot;
uniform float uMargin;
varying vec2 vP;        // piece space: −0.5..0.5 inside the piece
varying vec2 vS;        // screen heights, centre 0
void main() {
  vP = position.xy * (1.0 + 2.0 * uMargin);
  vec2 l = vP * uScreen.zw;
  float c = cos(uRot), s = sin(uRot);
  vS = uScreen.xy + vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uRect;      // crop: u0, v0, du, dv
uniform vec4 uScreen;
uniform float uMode;     // 0 raw, 1 duotone
uniform vec3 uInkShadow; // linear
uniform vec3 uInkLight;
uniform vec2 uTone;      // tonal stretch lo, hi (perceptual lightness of the cover)
uniform float uHalftone; // 0..1
uniform float uGrain;
uniform float uTorn;     // 0 hard cut, 1 torn
uniform float uShadow;   // 0..1 drop shadow strength
uniform vec3 uShadowCol;
uniform vec3 uPaperRim;
uniform float uSeed;
uniform float uStep;     // 12 fps time step (grain / boil)
uniform float uAlpha;
uniform vec4 uKeep;      // text box: cx, cy, hx, hy (screen heights); hx < 0 = none
uniform vec2 uKeepPad;   // pad, soft
varying vec2 vP;
varying vec2 vS;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed * 0.013) * 43758.5453); }
float vnoise(float x) { float i = floor(x); float f = fract(x); float a = hash(vec2(i, uSeed)); float b = hash(vec2(i + 1.0, uSeed)); return mix(a, b, f * f * (3.0 - 2.0 * f)); }

// signed distance (screen heights) to the piece edge, inside > 0
float edgeDist(vec2 p) {
  vec2 d = (0.5 - abs(p)) * uScreen.zw;
  return min(d.x, d.y);
}

void main() {
  vec2 p = vP;
  float d = edgeDist(p);
  // torn edge: a ragged threshold along the edge (coordinate along the nearest edge)
  float along = abs(p.x) * uScreen.z > abs(p.y) * uScreen.w ? p.y * uScreen.w * 60.0 + sign(p.x) * 13.0 : p.x * uScreen.z * 60.0 + sign(p.y) * 29.0;
  float rag = uTorn * (0.004 + 0.009 * vnoise(along) + 0.004 * vnoise(along * 3.7));
  float aa = max(fwidth(d), 1e-4);
  float inside = smoothstep(rag - aa, rag + aa, d);
  // the paper core showing along a tear
  float rim = uTorn * inside * (1.0 - smoothstep(rag + 0.0015, rag + 0.0035 + aa, d));

  vec2 uv = uRect.xy + (clamp(p, -0.5, 0.5) + 0.5) * uRect.zw;
  vec3 tex = texture2D(uMap, uv).rgb;
  vec3 col = tex;
  if (uMode > 0.5) {
    float lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
    float l = smoothstep(uTone.x, uTone.y, pow(max(lum, 0.0), 1.0 / 2.2));
    if (uHalftone > 0.001) {
      // a 45° dot screen pinned to the screen (dots of the light ink grow with l), AA'd by fwidth
      float cell = 0.011;
      vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * vS / cell;
      vec2 f = fract(q) - 0.5;
      float r = sqrt(l) * 0.62;
      float dd = length(f) - r;
      float w = max(fwidth(dd), 1e-3);
      float dots = 1.0 - smoothstep(-w, w, dd);
      // where the cells are too small to resolve, fall back to the flat tone (no moiré)
      float fine = smoothstep(0.35, 0.6, w);
      l = mix(mix(l, dots, uHalftone), l, fine);
    }
    col = mix(uInkShadow, uInkLight, l);
  }
  // print grain (12 fps)
  float g = hash(floor(vS * 900.0) + uStep * 7.3) - 0.5;
  col += g * uGrain;
  col = mix(col, uPaperRim, rim);

  // drop shadow outside the piece, offset down-right
  float ds = edgeDist(p - vec2(0.012, -0.016) / uScreen.zw);
  float sh = uShadow * 0.38 * smoothstep(-0.012, 0.006, ds) * (1.0 - inside);
  float a = max(inside, 0.0);
  vec3 outc = mix(uShadowCol, col, a);
  float alpha = max(a, sh);

  // never inside the lyric's box (+ pad): carved with a soft edge
  if (uKeep.z > 0.0) {
    vec2 q = abs(vS - uKeep.xy) - uKeep.zw;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float open = smoothstep(uKeepPad.x, uKeepPad.x + uKeepPad.y, sd);
    alpha *= open;
  }
  gl_FragColor = vec4(outc, alpha * uAlpha);
  #include <colorspace_fragment>
}`;

export interface PieceLook {
  mode: 'raw' | 'duotone';
  /** linear RGB inks (duotone) */
  shadowInk?: [number, number, number];
  lightInk?: [number, number, number];
  tone?: [number, number];
  halftone?: number;
  grain?: number;
  torn?: boolean;
  shadow?: number;
  shadowCol?: [number, number, number];
  paperRim?: [number, number, number];
}

export interface PiecePlace {
  /** centre, size (screen heights), rotation (radians) */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}

export class CoverPiece {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly local = new Matrix4();
  private readonly tmp = new Matrix4();
  readonly place: PiecePlace = { x: 0, y: 0, w: 0.3, h: 0.3, rot: 0 };

  constructor(map: Texture, order: number = COVER_ORDER.piece, seed = 1) {
    const mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uMap: { value: map },
        uRect: { value: new Vector4(0, 0, 1, 1) },
        uScreen: { value: new Vector4(0, 0, 0.3, 0.3) },
        uRot: { value: 0 },
        uMargin: { value: MARGIN },
        uMode: { value: 0 },
        uInkShadow: { value: new Vector3(0.02, 0.02, 0.03) },
        uInkLight: { value: new Vector3(0.6, 0.6, 0.6) },
        uTone: { value: new Vector2(0.1, 0.9) },
        uHalftone: { value: 0 },
        uGrain: { value: 0.03 },
        uTorn: { value: 0 },
        uShadow: { value: 0 },
        uShadowCol: { value: new Vector3(0, 0, 0) },
        uPaperRim: { value: new Vector3(0.9, 0.88, 0.84) },
        uSeed: { value: seed % 997 },
        uStep: { value: 0 },
        uAlpha: { value: 1 },
        uKeep: { value: new Vector4(0, 0, -1, -1) },
        uKeepPad: { value: new Vector2(0.04, 0.04) },
      },
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = order;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = (_r, _s, camera: Camera) => this.lockToScreen(camera);
  }

  private lockToScreen(camera: Camera): void {
    const cam = camera as PerspectiveCamera;
    const k = 2 * DEPTH * Math.tan(((cam.fov ?? 40) * Math.PI) / 360);
    const p = this.place;
    const sx = p.w * (1 + 2 * MARGIN) * k;
    const sy = p.h * (1 + 2 * MARGIN) * k;
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    this.local.set(
      sx * c, -sy * s, 0, p.x * k,
      sx * s, sy * c, 0, p.y * k,
      0, 0, 1, -DEPTH,
      0, 0, 0, 1,
    );
    this.mesh.matrixWorld.multiplyMatrices(this.tmp.copy(camera.matrixWorld), this.local);
  }

  /** crop in texture UV [u0, v0, du, dv] */
  /** `keepPad`: [pad, soft] of the text keep-out */
  set(place: PiecePlace, uv: readonly number[], look: PieceLook, alpha: number, keep: readonly number[] | null, step: number, keepPad: [number, number] = [0.04, 0.04]): void {
    Object.assign(this.place, place);
    const u = this.mesh.material.uniforms;
    (u.uScreen.value as Vector4).set(place.x, place.y, place.w, place.h);
    u.uRot.value = place.rot;
    (u.uRect.value as Vector4).set(uv[0], uv[1], uv[2], uv[3]);
    u.uMode.value = look.mode === 'duotone' ? 1 : 0;
    if (look.shadowInk) (u.uInkShadow.value as Vector3).set(...look.shadowInk);
    if (look.lightInk) (u.uInkLight.value as Vector3).set(...look.lightInk);
    if (look.tone) (u.uTone.value as Vector2).set(look.tone[0], look.tone[1]);
    u.uHalftone.value = look.halftone ?? 0;
    u.uGrain.value = look.grain ?? 0.025;
    u.uTorn.value = look.torn ? 1 : 0;
    u.uShadow.value = look.shadow ?? 0;
    if (look.shadowCol) (u.uShadowCol.value as Vector3).set(...look.shadowCol);
    if (look.paperRim) (u.uPaperRim.value as Vector3).set(...look.paperRim);
    u.uStep.value = step;
    u.uAlpha.value = alpha;
    (u.uKeepPad.value as Vector2).set(keepPad[0], keepPad[1]);
    if (keep) (u.uKeep.value as Vector4).set(keep[0], keep[1], keep[2], keep[3]);
    else (u.uKeep.value as Vector4).set(0, 0, -1, -1);
    this.mesh.visible = alpha > 0.002;
  }

  setMap(map: Texture): void {
    this.mesh.material.uniforms.uMap.value = map;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}
