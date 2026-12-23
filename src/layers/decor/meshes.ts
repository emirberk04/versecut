// GPU pieces of the decor layer (Stage 5). Every piece is one or two draw calls, all drawn on
// top of the background and under the lyric (renderOrder DECOR_ORDER < text 99/100), without
// depth test, premultiplied alpha. Colours arrive in LINEAR space (palette roles → toLinear).
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4, type Texture,
} from 'three';
import { BOIL_FPS, buildRibbon, type Polyline } from './rough';
import type { RGB } from '../shared/color';
import type { PenRender } from './pens';

/** draw order: background ≤ −800 … decor … text 99/100 */
export const DECOR_ORDER = { silhouette: 40, particles: 45, stroke: 60, emoji: 62, symbols: 64, highlighter: 98 } as const;

const premul = { transparent: true, premultipliedAlpha: true, blending: NormalBlending, depthTest: false, depthWrite: false } as const;

// ---- hand-drawn strokes ----------------------------------------------------------------

const strokeVert = /* glsl */ `
attribute vec2 nrm;
attribute float side;
attribute float arc;
attribute float tl;
attribute float dist;
attribute float slen;
uniform float u_width;
uniform float u_spread;
uniform float u_taper;
varying float v_arc;
varying float v_side;
varying float v_dist;
varying float v_tl;
varying float v_slen;
varying vec2 v_pos;
void main() {
  // pen pressure: thinner at both ends of every stroke (u_taper 0 = a square nib / a band)
  float taper = mix(1.0 - 0.6 * u_taper, 1.0, smoothstep(0.0, 0.12, tl) * smoothstep(1.0, 0.86, tl));
  vec3 p = position + vec3(nrm * side * u_width * u_spread * 0.5 * taper, 0.0);
  v_arc = arc;
  v_side = side;
  v_dist = dist;
  v_tl = tl;
  v_slen = slen;
  v_pos = p.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;
// Package 11B pen textures (pens.ts): u_pen picks the texture function of the crisp pass (one
// program for every pen — no per-song shader compile). Coordinates: e = across the ribbon
// (0 centre, 1 edge), s = along the drawing in pen widths, P = the drawing plane in pen widths
// (paper tooth stays put while the line is drawn over it).
const strokeFrag = /* glsl */ `
uniform vec3 u_color;
uniform float u_alpha;
uniform float u_reveal;
uniform float u_erase;
uniform float u_soft;
uniform float u_pen;
uniform float u_width;
uniform float u_spread;
uniform float u_seed;
varying float v_arc;
varying float v_side;
varying float v_dist;
varying float v_tl;
varying float v_slen;
varying vec2 v_pos;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// torn ends of a band: a ragged cut a little inside each end (in band widths)
float tornEnds(float s0, float s1, float e, float aa) {
  float c0 = 0.04 + 0.1 * abs(fract(v_side * 1.7 + u_seed * 0.13) * 2.0 - 1.0) + 0.05 * vn(vec2(v_side * 6.0, u_seed));
  float c1 = 0.04 + 0.1 * abs(fract(v_side * 2.1 + u_seed * 0.29) * 2.0 - 1.0) + 0.05 * vn(vec2(v_side * 5.0, u_seed + 9.0));
  return smoothstep(c0, c0 + aa * 2.0 + 0.01, s0) * smoothstep(c1, c1 + aa * 2.0 + 0.01, s1);
}
float penA(float e, float aa) {
  float w = max(u_width, 1e-3);
  vec2 P = v_pos / w;
  float s = v_dist / w;
  float sg = v_side < 0.0 ? 0.0 : 1.0;
  float crisp = 1.0 - smoothstep(1.0 - aa, 1.0, e);
  if (u_pen < 0.5) return crisp;
  if (u_pen < 1.5) {
    // marker: flat, felt streaks along the stroke, ink pooling where the nib stops
    float edge = 1.0 - smoothstep(1.0 - 2.0 * aa, 1.0, e);
    float streak = vn(vec2(e * 5.0 + sg * 3.0, s * 0.08));
    float l = v_slen / w;
    float pool = 1.0 + 0.16 * (1.0 - smoothstep(0.0, 1.2, v_tl * l)) + 0.12 * (1.0 - smoothstep(0.0, 1.2, (1.0 - v_tl) * l));
    return edge * (0.7 + 0.18 * streak) * pool;
  }
  if (u_pen < 2.5) {
    // chalk: broken edge, grain skipping where the board is low
    float rag = 1.0 - 0.38 * vn(vec2(s * 1.7, sg * 9.0 + 3.0));
    float body = 1.0 - smoothstep(rag - 0.08, rag, e);
    float g = 0.55 * vn(P * 2.6) + 0.45 * vn(P * 8.3 + 17.0);
    float th = 0.26 + 0.36 * e * e;
    return body * smoothstep(th, th + 0.12, g);
  }
  if (u_pen < 3.5) {
    // crayon: wax catching on the paper tooth (grain fixed to the plane), rough edge
    float rag = 1.0 - 0.24 * vn(vec2(s * 2.3, sg * 5.0 + 1.0));
    float body = 1.0 - smoothstep(rag - 0.06, rag, e);
    float tooth = 0.5 * vn(P * 4.5) + 0.5 * vn(P * 13.0 + 7.0);
    float wax = smoothstep(0.2, 0.34, tooth + 0.2 * (1.0 - e));
    return body * mix(0.3, 0.97, wax);
  }
  if (u_pen < 4.5) {
    // charcoal: soft shoulder, smudged blotches, fine grain
    float body = 1.0 - smoothstep(0.32, 1.0, e);
    float smudge = 0.58 + 0.42 * vn(P * 0.55 + 3.0);
    float grain = 0.68 + 0.32 * vn(P * 11.0);
    return body * smudge * grain;
  }
  if (u_pen < 5.5) {
    // ballpoint: pressure swells along the stroke, the ball skips now and then
    float p = 0.72 + 0.28 * vn(vec2(s * 0.3, 2.0));
    float body = 1.0 - smoothstep(p - aa, p, e);
    float skip = smoothstep(0.08, 0.17, vn(vec2(s * 0.7, 9.0)));
    return body * mix(0.35, 1.0, skip);
  }
  if (u_pen < 6.5) {
    // spray: soft core + overspray dots outside it (u_spread = ribbon / core width)
    float ec = e * u_spread;
    float core = exp(-ec * ec * 1.4);
    vec2 q = v_pos / (w * 0.22);
    vec2 id = floor(q);
    float r = h21(id + u_seed);
    vec2 c = vec2(h21(id + 3.1), h21(id + 7.7)) * 0.6 + 0.2;
    float prob = 0.5 * (1.0 - smoothstep(0.8, u_spread, ec));
    float d = step(r, prob) * (1.0 - smoothstep(0.16, 0.3, length(fract(q) - c)));
    return max(core * (0.78 + 0.22 * vn(P * 1.3)), d * 0.8);
  }
  float s0 = v_tl * v_slen / w, s1 = (1.0 - v_tl) * v_slen / w;
  if (u_pen < 7.5) {
    // tape: see-through band, torn ends, a lengthwise sheen, the edges catch a little more
    float body = 0.4 + 0.14 * smoothstep(0.72, 1.0, e) + 0.08 * vn(vec2(s * 0.4, e * 3.0));
    return crisp * tornEnds(s0, s1, e, aa) * body;
  }
  if (u_pen < 8.5) {
    // redaction bar: dense ink, brushed square ends
    float ends = smoothstep(0.0, 0.03 + 0.05 * vn(vec2(v_side * 7.0, u_seed)), min(s0, s1));
    return crisp * ends;
  }
  if (u_pen > 9.5) {
    // paint drip: wide where it leaves the letter, a thin run, a round bead at the moving tip
    float L = v_slen / w * clamp(u_reveal, 0.0, 1.0);
    float q = L - s0;
    float run = mix(0.4, 1.0, exp(-s0 * 2.6)) * (0.92 + 0.08 * vn(vec2(s0 * 1.4, v_slen)));
    float rr = 0.62;
    float bead = q < 2.0 * rr ? sqrt(max(0.0, rr * rr - (q - rr) * (q - rr))) / 0.5 * 0.62 : 0.0;
    float neck = 0.42 * smoothstep(3.4, 0.6, q) * 0.45;
    float prof = q < rr ? bead : max(max(run, bead), run + neck);
    float a = max(fwidth(e), 1e-3);
    return (1.0 - smoothstep(prof - a, prof + a, e)) * step(0.0, q) * step(u_erase * L, s0 + 1e-4);
  }
  // torn paper patch: ragged long edges, torn ends, paper fibre
  float rag = 1.0 - 0.07 * vn(vec2(s * 3.0, sg * 11.0)) - 0.04 * vn(vec2(s * 9.0, sg * 5.0));
  float body = 1.0 - smoothstep(rag - aa, rag, e);
  return body * tornEnds(s0, s1, e, aa) * (0.93 + 0.07 * vn(P * 6.0));
}
void main() {
  // the drips of a word all run at once, each at its own length
  if (u_pen < 9.5 && (v_arc > u_reveal || v_arc < u_erase)) discard;
  float e = abs(v_side);
  float aa = max(fwidth(e) * 1.3, 1e-3);
  // u_soft = 1: a halo pass (soft falloff across the ribbon) under a neon stroke
  float soft = (1.0 - e) * (1.0 - e);
  float a = (u_soft > 0.5 ? soft : penA(e, aa)) * u_alpha;
  gl_FragColor = vec4(u_color * a, a);
  #include <colorspace_fragment>
}
`;

/**
 * Sketchy strokes as ribbons: BOIL variants (Rough.js seeds) of the same shape, one visible at a
 * time (boiling line at BOIL_FPS); reveal / erase 0..1 along the drawing order.
 */
export class StrokeMesh {
  readonly group = new Group();
  private readonly material: ShaderMaterial;
  private readonly meshes: Mesh[] = [];
  private readonly geometries: BufferGeometry[] = [];
  /** Stage 6E: optional soft halo pass (neon doodles), same geometry, drawn first */
  private readonly haloMaterial: ShaderMaterial | null = null;
  private readonly haloMeshes: Mesh[] = [];
  /** centre-line bounds of the first variant (local units) */
  readonly bounds: [number, number, number, number];

  constructor(variants: readonly Polyline[][], opts: { halo?: boolean } = {}) {
    const mat = (soft: number) => new ShaderMaterial({
      vertexShader: strokeVert, fragmentShader: strokeFrag, side: DoubleSide, ...premul,
      uniforms: {
        u_width: { value: 1 }, u_color: { value: new Color(1, 1, 1) }, u_alpha: { value: 1 },
        u_reveal: { value: 0 }, u_erase: { value: 0 }, u_soft: { value: soft },
        u_pen: { value: 0 }, u_spread: { value: 1 }, u_taper: { value: 1 }, u_seed: { value: 0 },
      },
    });
    this.material = mat(0);
    if (opts.halo) this.haloMaterial = mat(1);
    let bounds: [number, number, number, number] = [0, 0, 0, 0];
    variants.forEach((polys, i) => {
      const r = buildRibbon(polys);
      if (i === 0) bounds = r.bounds;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(r.position, 3));
      g.setAttribute('nrm', new BufferAttribute(r.nrm, 2));
      g.setAttribute('side', new BufferAttribute(r.side, 1));
      g.setAttribute('arc', new BufferAttribute(r.arc, 1));
      g.setAttribute('tl', new BufferAttribute(r.tl, 1));
      g.setAttribute('dist', new BufferAttribute(r.dist, 1));
      g.setAttribute('slen', new BufferAttribute(r.slen, 1));
      g.setIndex(new BufferAttribute(r.index, 1));
      const m = new Mesh(g, this.material);
      m.frustumCulled = false;
      m.renderOrder = DECOR_ORDER.stroke;
      this.geometries.push(g);
      if (this.haloMaterial) {
        const hm = new Mesh(g, this.haloMaterial);
        hm.frustumCulled = false;
        hm.renderOrder = DECOR_ORDER.stroke - 1;
        this.haloMeshes.push(hm);
        this.group.add(hm);
      }
      this.meshes.push(m);
      this.group.add(m);
    });
    this.bounds = bounds;
  }

  /**
   * time: song seconds (picks the boil variant); fps: boil rate (default BOIL_FPS);
   * halo: width × and alpha × of the soft pass (only when built with `halo`)
   */
  set(p: {
    reveal: number; erase?: number; alpha: number; width: number; color: RGB; time: number; renderOrder?: number;
    fps?: number; halo?: { width: number; alpha: number; color?: RGB };
    /** package 11B: the pen texture (pens.ts); absent = the plain pen. `width` stays the family's: the pen scales it */
    pen?: PenRender; penSeed?: number;
  }): void {
    const u = this.material.uniforms;
    const pen = p.pen;
    u.u_reveal.value = p.reveal;
    u.u_erase.value = p.erase ?? 0;
    u.u_alpha.value = p.alpha * (pen?.alpha ?? 1);
    u.u_width.value = p.width * (pen?.width ?? 1);
    u.u_pen.value = pen?.kind ?? 0;
    u.u_spread.value = pen?.spread ?? 1;
    u.u_taper.value = pen?.taper ?? 1;
    u.u_seed.value = ((p.penSeed ?? 0) % 997) / 7;
    (u.u_color.value as Color).setRGB(p.color[0], p.color[1], p.color[2]);
    const k = Math.floor(Math.max(0, p.time) * (p.fps ?? BOIL_FPS)) % Math.max(1, this.meshes.length);
    const on = p.alpha > 0.002 && p.reveal > (p.erase ?? 0);
    this.meshes.forEach((m, i) => {
      m.visible = i === k && on;
      if (p.renderOrder !== undefined) m.renderOrder = p.renderOrder;
    });
    if (this.haloMaterial) {
      const hu = this.haloMaterial.uniforms;
      const hc = p.halo?.color ?? p.color;
      hu.u_reveal.value = p.reveal;
      hu.u_erase.value = p.erase ?? 0;
      hu.u_alpha.value = p.alpha * (p.halo?.alpha ?? 0.25);
      hu.u_width.value = p.width * (p.halo?.width ?? 3.5);
      (hu.u_color.value as Color).setRGB(hc[0], hc[1], hc[2]);
      this.haloMeshes.forEach((m, i) => { m.visible = i === k && on && !!p.halo; });
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.haloMaterial?.dispose();
  }
}

// ---- emoji sprites -----------------------------------------------------------------------

/**
 * The emoji art printed in the song's own three inks (user, 22 Dec 2026: full-colour yellow emoji
 * looked pasted on). The art's lightness picks the ink — flat areas with a hard edge between them,
 * like a three-block linocut; antialiased with fwidth.
 */
const INK3 = /* glsl */ `
uniform vec3 u_dark;
uniform vec3 u_midInk;
uniform vec3 u_light;
vec3 ink3(vec3 art) {
  float l = pow(max(dot(art, vec3(0.2126, 0.7152, 0.0722)), 0.0), 0.4545);
  float w = max(fwidth(l), 0.012);
  return mix(mix(u_dark, u_midInk, smoothstep(0.42 - w, 0.42 + w, l)), u_light, smoothstep(0.735 - w, 0.735 + w, l));
}
`;
// Package 12B: two more treatments live in the same program (no extra shader compile while a song
// plays, stage/warmup.ts already covers it): u_kind 1 = a die-cut sticker (contact shadow that
// grows with u_lift, a fold line peeling it off with its paper back showing), u_kind 2 = the
// emblem's single pool of light.
const spriteFrag = INK3 + /* glsl */ `
uniform float u_kind;
uniform vec3 u_fold;   // sticker: fold normal (uv), position along it (> 1: flat)
uniform float u_lift;  // sticker: 0 stuck … 1 held above the surface
uniform float u_line;  // sticker: 1 = black line art, inked with u_dark
uniform float u_sat;
uniform sampler2D u_map;
uniform float u_alpha;
uniform float u_tintAmt;
uniform float u_inks;
uniform vec4 u_textBox;
uniform float u_keepPad;
varying vec2 vUv;
varying vec2 v_s;
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float bodyAt(vec2 p) {
  return texture2D(u_map, p).a * step(dot(p - 0.5, u_fold.xy), u_fold.z);
}
vec4 sticker() {
  vec2 n = u_fold.xy;
  float s = dot(vUv - 0.5, n) - u_fold.z;
  float aa = max(fwidth(s), 1e-4);
  // the printed face: premultiplied art on white paper → the palette's paper tone
  vec4 c = texture2D(u_map, vUv);
  vec3 art = c.rgb / max(c.a, 1e-4);
  float l = dot(art, vec3(0.2126, 0.7152, 0.0722));
  vec3 face = u_line > 0.5 ? mix(u_dark, u_light, l) : mix(ink3(art), art * u_light, u_sat);
  float ca = c.a * (1.0 - smoothstep(-aa, aa, s));
  // soft shadow under what is still on the surface (two rings of taps)
  float sh = 0.0;
  float r = mix(0.011, 0.05, u_lift);
  vec2 off = vec2(-0.25, 1.0) * mix(0.008, 0.055, u_lift);
  for (int i = 0; i < 8; i++) {
    float a = 0.785398 * float(i) + 0.39;
    vec2 d = vec2(cos(a), sin(a)) * r;
    sh += bodyAt(vUv + off + d) + bodyAt(vUv + off + 0.5 * d);
  }
  sh *= mix(0.5, 0.3, u_lift) / 16.0;
  // the peeled flap: the sheet mirrored over the fold, paper back up, rounded at the fold
  vec2 q = vUv - 2.0 * s * n;
  float on = (1.0 - smoothstep(-aa, aa, s));
  float fa = texture2D(u_map, q).a * on;
  float fs = 0.0;
  for (int i = 0; i < 4; i++) fs += texture2D(u_map, q + n * (0.012 + 0.014 * float(i))).a;
  fs *= 0.09 * on;
  float round_ = smoothstep(0.0, 0.07, -s);
  vec3 back = mix(u_light, vec3(dot(u_light, vec3(0.333))), 0.5) * (mix(0.45, 0.8, round_) + 0.16 * exp(-pow((-s - 0.045) / 0.02, 2.0)));
  vec4 o = vec4(0.0, 0.0, 0.0, sh);
  o = vec4(face * ca * (1.0 - fs), ca) + o * (1.0 - ca);
  o = vec4(back * fa, fa) + o * (1.0 - fa);
  return o;
}
void main() {
  if (u_kind > 0.5) {
    vec4 o;
    if (u_kind < 1.5) o = sticker();
    else {
      float r = length(vUv - 0.5) * 2.0;
      // shaped in display space (the colour is encoded below): a small bright heart, a long soft fall
      float g = exp(-4.2 * r * r) * (1.0 - smoothstep(0.5, 1.0, r)) * u_alpha;
      float a = g <= 0.04045 ? g / 12.92 : pow((g + 0.055) / 1.055, 2.4);
      // half a step of noise: a wide soft falloff bands on 8 bits
      a = max(0.0, a + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.004 * step(0.0002, a));
      o = vec4(u_light * a, a * u_sat);
    }
    gl_FragColor = u_kind < 1.5 ? o * u_alpha : o;
    #include <colorspace_fragment>
    return;
  }
  vec4 c = texture2D(u_map, vUv); // premultiplied
  float l = dot(c.rgb / max(c.a, 1e-4), vec3(0.2126, 0.7152, 0.0722));
  vec3 tint = (u_inks > 0.5 ? ink3(c.rgb / max(c.a, 1e-4)) : mix(u_dark, u_light, smoothstep(0.02, 0.85, l))) * c.a;
  float keep = u_keepPad > 0.0 ? smoothstep(0.0, 0.06, sdBox(v_s - u_textBox.xy, u_textBox.zw) - u_keepPad) : 1.0;
  float a = u_alpha * keep;
  gl_FragColor = vec4(mix(c.rgb, tint, u_tintAmt) * a, c.a * a);
  #include <colorspace_fragment>
}
`;
const worldSpriteVert = /* glsl */ `
varying vec2 vUv;
varying vec2 v_s;
void main() {
  vUv = uv;
  v_s = vec2(0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
/** screen-space quad: centre / size in screen heights (centre 0, +y up), rotation in radians */
const screenSpriteVert = /* glsl */ `
uniform vec2 u_center;
uniform vec2 u_size;
uniform float u_rot;
uniform float u_aspect;
varying vec2 vUv;
varying vec2 v_s;
void main() {
  vUv = uv;
  float c = cos(u_rot), s = sin(u_rot);
  vec2 q = position.xy * u_size;
  vec2 p = u_center + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  v_s = p;
  gl_Position = vec4(p.x / (u_aspect * 0.5), p.y / 0.5, 0.0, 1.0);
}
`;

export interface Inks { dark: RGB; mid: RGB; light: RGB }
function setInks(u: Record<string, { value: unknown }>, i: Inks): void {
  (u.u_dark.value as Vector3).set(...i.dark);
  (u.u_midInk.value as Vector3).set(...i.mid);
  (u.u_light.value as Vector3).set(...i.light);
}

function spriteUniforms(map: Texture) {
  return {
    u_map: { value: map }, u_alpha: { value: 1 }, u_tintAmt: { value: 0 },
    u_kind: { value: 0 }, u_fold: { value: new Vector3(0.7071, 0.7071, 2) }, u_lift: { value: 0 }, u_line: { value: 0 }, u_sat: { value: 1 },
    u_dark: { value: new Vector3() }, u_midInk: { value: new Vector3(0.5, 0.5, 0.5) }, u_light: { value: new Vector3(1, 1, 1) }, u_inks: { value: 0 },
    u_textBox: { value: new Vector4(0, 0, 0, 0) }, u_keepPad: { value: 0 },
    u_center: { value: new Vector2() }, u_size: { value: new Vector2(1, 1) }, u_rot: { value: 0 }, u_aspect: { value: 16 / 9 },
  };
}

/** A quad in the 3D world (in a word's plane), textured with an emoji canvas. */
export class WorldSprite {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(map: Texture) {
    this.material = new ShaderMaterial({ vertexShader: worldSpriteVert, fragmentShader: spriteFrag, uniforms: spriteUniforms(map), side: DoubleSide, ...premul });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = DECOR_ORDER.emoji;
  }

  set alpha(a: number) {
    this.material.uniforms.u_alpha.value = a;
    this.mesh.visible = a > 0.002;
  }

  /** the emoji in the song's three inks (linear) */
  inks(i: Inks): void {
    const u = this.material.uniforms;
    u.u_inks.value = 1;
    u.u_tintAmt.value = 1;
    setInks(u, i);
  }

  /** package 12B: draw the map as a die-cut sticker (texture: stickers.ts) */
  sticker(p: { paper: RGB; ink: RGB; mid?: RGB; line: boolean; sat: number; lift: number; fold: readonly [number, number, number] }): void {
    const u = this.material.uniforms;
    u.u_kind.value = 1;
    (u.u_light.value as Vector3).set(...p.paper);
    (u.u_dark.value as Vector3).set(...p.ink);
    if (p.mid) (u.u_midInk.value as Vector3).set(...p.mid);
    u.u_line.value = p.line ? 1 : 0;
    u.u_sat.value = p.sat;
    u.u_lift.value = p.lift;
    (u.u_fold.value as Vector3).set(p.fold[0], p.fold[1], p.fold[2]);
  }

  /** package 12B: a soft pool of light (the map is not used); `body` 0 = pure light … 1 = paint */
  glow(color: RGB, body: number): void {
    const u = this.material.uniforms;
    u.u_kind.value = 2;
    (u.u_light.value as Vector3).set(...color);
    u.u_sat.value = body;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** A screen-space quad (silhouettes): tinted to the palette, carved out around the lyric box. */
export class ScreenSprite {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(map: Texture, renderOrder: number) {
    this.material = new ShaderMaterial({ vertexShader: screenSpriteVert, fragmentShader: spriteFrag, uniforms: spriteUniforms(map), ...premul });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  set(p: {
    center: [number, number]; size: number; rot: number; aspect: number; alpha: number;
    tint: number; dark: RGB; light: RGB; textBox: readonly number[]; keepPad: number;
  }): void {
    const u = this.material.uniforms;
    (u.u_center.value as Vector2).set(p.center[0], p.center[1]);
    (u.u_size.value as Vector2).set(p.size, p.size);
    u.u_rot.value = p.rot;
    u.u_aspect.value = p.aspect;
    u.u_alpha.value = p.alpha;
    u.u_tintAmt.value = p.tint;
    (u.u_dark.value as Vector3).set(...p.dark);
    (u.u_light.value as Vector3).set(...p.light);
    (u.u_textBox.value as Vector4).set(p.textBox[0], p.textBox[1], p.textBox[2], p.textBox[3]);
    u.u_keepPad.value = p.keepPad;
    this.mesh.visible = p.alpha > 0.002;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// ---- emoji particles ---------------------------------------------------------------------

const particleVert = /* glsl */ `
attribute vec4 a_r;
uniform float u_time;
uniform float u_dur;
uniform float u_aspect;
uniform float u_size;
uniform vec2 u_origin;
uniform vec2 u_originHalf;
uniform float u_count;
uniform float u_exit;
varying vec2 vUv;
varying vec2 v_s;
varying float v_a;
const float PI = 3.14159265;
float backOut(float t) { float c = 1.70158; float u = t - 1.0; return 1.0 + (c + 1.0) * u * u * u + c * u * u; }
void main() {
  vUv = uv;
  float idx = float(gl_InstanceID);
  v_a = 0.0;
  vec2 c = vec2(0.0);
  float size = u_size;
  float rot = 0.0;
  if (idx < u_count) {
#if MODE == 0
    // burst: from just outside the word's box, outwards, a little gravity, spinning down
    float th = 2.0 * PI * (idx / u_count + (a_r.x - 0.5) * 0.6 / u_count) + 0.6;
    vec2 dir = vec2(cos(th), sin(th));
    vec2 start = u_origin + dir * (u_originHalf * vec2(1.2, 1.35) + 0.02);
    float life = 0.9 + 0.5 * a_r.z;
    float p = (u_time - a_r.w * 0.12) / life;
    if (p > 0.0 && p < 1.0) {
      float e = 1.0 - pow(1.0 - p, 3.0);
      c = start + dir * (0.1 + 0.2 * a_r.y) * e - vec2(0.0, 0.16 * p * p);
      size *= (0.6 + 0.5 * a_r.y) * backOut(min(1.0, p / 0.18)) * (1.0 - 0.35 * p);
      rot = (a_r.x - 0.5) * 1.4 + (a_r.y - 0.5) * 3.0 * p;
      v_a = 1.0 - smoothstep(0.6, 1.0, p);
    }
#else
    // rain (MODE 1) falls, rise (MODE 2) floats up; depth: far = smaller, slower, dimmer
    float depth = a_r.z;
    float life = mix(2.4, 3.8, 1.0 - depth) * (MODE == 2 ? 1.35 : 1.0);
    float p = (u_time - a_r.w * u_dur) / life;
    if (p > 0.0 && p < 1.0) {
      float x = (a_r.x - 0.5) * u_aspect * 1.04;
      float y = MODE == 1 ? 0.62 - 1.24 * p : -0.62 + 1.24 * p;
      x += sin(u_time * (0.9 + a_r.y) + a_r.x * 20.0) * (MODE == 2 ? 0.035 : 0.018);
      c = vec2(x, y);
      size *= mix(0.55, 1.05, depth);
      rot = sin(u_time * (0.7 + a_r.y) + a_r.w * 12.0) * (MODE == 2 ? 0.25 : 0.6);
      v_a = mix(0.45, 1.0, depth) * smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.9, 1.0, p));
    }
#endif
  }
  v_a *= 1.0 - u_exit;
  float cr = cos(rot), sr = sin(rot);
  vec2 q = position.xy * size;
  vec2 pos = c + vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
  v_s = pos;
  gl_Position = v_a > 0.0 ? vec4(pos.x / (u_aspect * 0.5), pos.y / 0.5, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const particleFrag = INK3 + /* glsl */ `
uniform sampler2D u_map;
uniform float u_alpha;
uniform vec4 u_textBox;
uniform float u_keepPad;
varying vec2 vUv;
varying vec2 v_s;
varying float v_a;
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main() {
  vec4 c = texture2D(u_map, vUv);
  float keep = smoothstep(0.0, 0.05, sdBox(v_s - u_textBox.xy, u_textBox.zw) - u_keepPad);
  float a = u_alpha * v_a * keep;
  gl_FragColor = vec4(ink3(c.rgb / max(c.a, 1e-4)) * c.a * a, c.a * a);
  #include <colorspace_fragment>
}
`;

export const PARTICLE_MODE = { burst: 0, rain: 1, rise: 2 } as const;

/** A handful of emoji particles in screen space, positions analytic in the cue's time. */
export class EmojiParticles {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly geometry: InstancedBufferGeometry;

  constructor(map: Texture, mode: keyof typeof PARTICLE_MODE, count: number, rand: () => number) {
    const g = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('uv', plane.getAttribute('uv'));
    const a = new Float32Array(count * 4);
    for (let i = 0; i < a.length; i++) a[i] = rand();
    g.setAttribute('a_r', new InstancedBufferAttribute(a, 4));
    g.instanceCount = count;
    this.geometry = g;
    this.material = new ShaderMaterial({
      vertexShader: particleVert, fragmentShader: particleFrag, defines: { MODE: PARTICLE_MODE[mode] }, ...premul,
      uniforms: {
        u_map: { value: map }, u_time: { value: 0 }, u_dur: { value: 2 }, u_aspect: { value: 16 / 9 }, u_size: { value: 0.05 },
        u_origin: { value: new Vector2() }, u_originHalf: { value: new Vector2(0.1, 0.05) }, u_count: { value: count },
        u_exit: { value: 0 }, u_alpha: { value: 1 }, u_textBox: { value: new Vector4() }, u_keepPad: { value: 0.03 },
        u_dark: { value: new Vector3() }, u_midInk: { value: new Vector3() }, u_light: { value: new Vector3(1, 1, 1) },
      },
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = DECOR_ORDER.particles;
  }

  set(p: {
    time: number; dur: number; aspect: number; size: number; origin: [number, number]; originHalf: [number, number];
    count: number; exit: number; alpha: number; textBox: readonly number[]; keepPad: number; inks: Inks;
  }): void {
    const u = this.material.uniforms;
    setInks(u, p.inks);
    u.u_time.value = p.time;
    u.u_dur.value = p.dur;
    u.u_aspect.value = p.aspect;
    u.u_size.value = p.size;
    (u.u_origin.value as Vector2).set(p.origin[0], p.origin[1]);
    (u.u_originHalf.value as Vector2).set(p.originHalf[0], p.originHalf[1]);
    u.u_count.value = p.count;
    u.u_exit.value = p.exit;
    u.u_alpha.value = p.alpha;
    (u.u_textBox.value as Vector4).set(p.textBox[0], p.textBox[1], p.textBox[2], p.textBox[3]);
    u.u_keepPad.value = p.keepPad;
    this.mesh.visible = p.alpha > 0.002 && p.exit < 0.999;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ---- small symbols (orbit dots, sparkles, bouncing dot) -----------------------------------

const symbolVert = /* glsl */ `
attribute vec4 a_c;   // centre xyz (object space), size
attribute vec4 a_k;   // kind (0 dot, 1 sparkle), alpha, rotation, squash
varying vec2 v_q;
varying float v_kind;
varying float v_a;
void main() {
  v_q = position.xy * 2.0;
  v_kind = a_k.x;
  v_a = a_k.y;
  float c = cos(a_k.z), s = sin(a_k.z);
  vec2 q = position.xy * a_c.w * vec2(1.0 / max(a_k.w, 0.2), a_k.w);
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vec4 mv = modelViewMatrix * vec4(a_c.xyz, 1.0);
  mv.xy += q;
  gl_Position = a_k.y > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const symbolFrag = /* glsl */ `
uniform vec3 u_color;
uniform vec3 u_core;
varying vec2 v_q;
varying float v_kind;
varying float v_a;
void main() {
  float a;
  vec3 col = u_color;
  if (v_kind < 0.5) {
    float d = length(v_q);
    float aa = fwidth(d) * 1.2;
    a = 1.0 - smoothstep(0.82 - aa, 0.82 + aa, d);
  } else {
    // four-point glint: astroid-like star with a soft core
    vec2 q = abs(v_q);
    float star = pow(q.x, 0.5) + pow(q.y, 0.5);
    float aa = fwidth(star) * 1.2;
    a = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, star);
    float core = exp(-dot(v_q, v_q) * 18.0);
    col = mix(u_color, u_core, core);
    a = max(a, core * 0.8);
  }
  a *= v_a;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}
`;

export interface SymbolInstance {
  x: number; y: number; z: number; size: number;
  /** 0 dot, 1 sparkle */
  kind: number;
  alpha: number;
  rot?: number;
  /** vertical squash (1 = round) */
  squash?: number;
}

/** Up to `max` billboarded symbols in world space; positions set from the CPU every frame (cheap, ≤ 12). */
export class SymbolField {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly geometry: InstancedBufferGeometry;
  private readonly c: InstancedBufferAttribute;
  private readonly k: InstancedBufferAttribute;

  constructor(readonlyMax: number) {
    const g = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    this.c = new InstancedBufferAttribute(new Float32Array(readonlyMax * 4), 4);
    this.k = new InstancedBufferAttribute(new Float32Array(readonlyMax * 4), 4);
    g.setAttribute('a_c', this.c);
    g.setAttribute('a_k', this.k);
    g.instanceCount = 0;
    this.geometry = g;
    this.material = new ShaderMaterial({
      vertexShader: symbolVert, fragmentShader: symbolFrag, ...premul,
      uniforms: { u_color: { value: new Color(1, 1, 1) }, u_core: { value: new Color(1, 1, 1) } },
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = DECOR_ORDER.symbols;
  }

  set(items: readonly SymbolInstance[], color: RGB, core: RGB): void {
    const n = Math.min(items.length, this.c.count);
    const c = this.c.array as Float32Array, k = this.k.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      c[i * 4] = it.x; c[i * 4 + 1] = it.y; c[i * 4 + 2] = it.z; c[i * 4 + 3] = it.size;
      k[i * 4] = it.kind; k[i * 4 + 1] = it.alpha; k[i * 4 + 2] = it.rot ?? 0; k[i * 4 + 3] = it.squash ?? 1;
    }
    this.c.needsUpdate = true;
    this.k.needsUpdate = true;
    this.geometry.instanceCount = n;
    (this.material.uniforms.u_color.value as Color).setRGB(...color);
    (this.material.uniforms.u_core.value as Color).setRGB(...core);
    this.mesh.visible = n > 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ---- highlighter swipe ----------------------------------------------------------------------

const hlVert = /* glsl */ `
uniform float u_aspect;
varying vec2 vUv;
void main() {
  vUv = uv;
  // a marker is dragged at a slant: shear the band (≈ 14° from the vertical at its ends)
  vec3 p = position;
  p.x += p.y * 0.25 / u_aspect;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;
const hlFrag = /* glsl */ `
uniform vec3 u_color;
uniform float u_alpha;
uniform float u_reveal;
uniform float u_seed;
uniform float u_aspect;
varying vec2 vUv;
float hash(float x) { return fract(sin(x * 91.7 + u_seed) * 43758.5453); }
float vnoise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  // marker band: ragged top / bottom edges, slanted chisel ends, a little streaky
  float x = vUv.x;
  float top = 0.9 - 0.08 * vnoise(x * 9.0 * u_aspect) - 0.04 * vnoise(x * 31.0 * u_aspect + 5.0);
  float bot = 0.1 + 0.08 * vnoise(x * 8.0 * u_aspect + 11.0) + 0.04 * vnoise(x * 27.0 * u_aspect + 2.0);
  float slant = (vUv.y - 0.5) * 0.08 / u_aspect;
  float head = u_reveal * 1.06 - 0.03 + slant;
  float ay = smoothstep(bot - 0.03, bot + 0.03, vUv.y) * (1.0 - smoothstep(top - 0.03, top + 0.03, vUv.y));
  float ax = smoothstep(0.0 + slant, 0.03 + slant, x) * (1.0 - smoothstep(head - 0.015, head + 0.015, x));
  float streak = 0.88 + 0.12 * vnoise(vUv.y * 22.0 + 3.0);
  float a = ay * ax * streak * u_alpha;
  gl_FragColor = vec4(u_color * a, a);
  #include <colorspace_fragment>
}
`;

/** Highlighter swipe behind a word (in the word's plane, just under the text's draw order). */
export class Highlighter {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(seed: number) {
    this.material = new ShaderMaterial({
      vertexShader: hlVert, fragmentShader: hlFrag, side: DoubleSide, ...premul,
      uniforms: { u_color: { value: new Color() }, u_alpha: { value: 0 }, u_reveal: { value: 0 }, u_seed: { value: (seed % 1000) / 7 }, u_aspect: { value: 3 } },
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = DECOR_ORDER.highlighter;
  }

  set(p: { reveal: number; alpha: number; color: RGB; aspect: number }): void {
    const u = this.material.uniforms;
    u.u_reveal.value = p.reveal;
    u.u_alpha.value = p.alpha;
    u.u_aspect.value = p.aspect;
    (u.u_color.value as Color).setRGB(...p.color);
    this.mesh.visible = p.alpha > 0.002 && p.reveal > 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
