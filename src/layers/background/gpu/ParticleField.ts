// Instanced sprite field for background layers 2 (particles) and 3 (motif objects). One draw
// call; every position is computed analytically in the vertex shader from per-instance random
// numbers and two accumulated scalars (`travel`, `rise` — the only simulation state), so seeking
// and pausing need nothing special and there is no per-particle CPU work at all.
// Drawn in screen space (additive, no depth), following the camera through gpu/view.ts with a
// parallax factor per particle depth.
import {
  AdditiveBlending, NormalBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { rng } from '../../../plan/seed';
import { PAPER_GLSL } from '../../shared/palette';
import type { ParticleMode, ParticleSpec } from '../scenes/types';
import type { BgView } from './view';

const MODE_INDEX: Record<ParticleMode, number> = { dust: 0, flow: 1, rain: 2, snow: 3, bokeh: 4, twinkle: 5, shoot: 6 };

const vertexShader = /* glsl */ `
attribute vec4 a_rand;
attribute vec4 a_rand2;
uniform float u_travel, u_rise, u_time, u_aspect, u_density, u_opacity, u_spark, u_speed, u_streak, u_treble, u_level, u_fade;
uniform float u_zoom, u_dolly, u_roll, u_px, u_kick;
uniform vec2 u_size, u_rot, u_trans;
uniform vec3 u_c0, u_c1;
varying vec2 v_q;
varying vec3 v_col;
varying float v_a;

vec2 wrapBox(vec2 p, vec2 h) { return mod(p + h, 2.0 * h) - h; }

void main() {
  v_q = position.xy;
  if (a_rand.w > u_density) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_a = 0.0; v_col = vec3(0.0); return; }
  vec2 halfBox = vec2(u_aspect * 0.5, 0.5) * 1.2;
  float size = mix(u_size.x, u_size.y, a_rand2.x * a_rand2.x);
  float alpha = 1.0;
  float pf = 0.1;
  vec2 p = vec2(0.0);
  vec2 vel = vec2(0.0);
  float stretch = 0.0;
  float t = u_travel * u_speed;
  vec2 cam = u_rot;

#if MODE == 0
  // dust; u_rise (accumulated warmth × time) turns it into rising embers
  float depth = 1.0 + a_rand.z * 3.0;
  pf = 0.35 / depth;
  vec2 base = (a_rand.xy * 2.0 - 1.0) * halfBox;
  vec2 drift = vec2(sin(t * 0.21 * (0.5 + a_rand2.y) + a_rand.x * 40.0), cos(t * 0.17 * (0.5 + a_rand2.z) + a_rand.y * 40.0)) * 0.045;
  drift.x += t * 0.004 * (a_rand2.y - 0.5);
  float rise = u_rise * (0.05 + 0.08 * a_rand2.y) / sqrt(depth);
  p = base + drift + vec2(0.015 * sin(u_rise * 2.0 + a_rand.x * 30.0), rise);
  p = wrapBox(p - cam - u_trans * pf, halfBox);
  size *= 1.6 / depth;
  alpha = mix(1.0, 0.35, (depth - 1.0) / 3.0) * (0.75 + 0.25 * sin(u_time * (1.2 + 2.5 * a_rand2.z) + a_rand.y * 50.0));
#elif MODE == 1
  // stars streaming towards the camera
  float z = mix(4.0, 0.12, fract(a_rand.z + t * 0.03 * (0.7 + 0.6 * a_rand2.y)));
  vec2 P = (a_rand.xy * 2.0 - 1.0) * vec2(u_aspect, 1.0) * 1.3;
  p = P / z;
  pf = 0.25 / z;
  p -= cam + u_trans * pf;
  vel = normalize(P + 1e-4);
  stretch = u_streak * min(0.06, 0.0025 * u_speed * (0.5 + u_level) / (z * z));
  size *= clamp(1.4 / z, 0.35, 2.5);
  alpha = smoothstep(4.0, 2.6, z) * smoothstep(0.12, 0.3, z);
#elif MODE == 2
  // thin rain streaks, far away
  float depth = 2.0 + a_rand.z * 2.0;
  pf = 0.1 / depth;
  vec2 dir = normalize(vec2(-0.12, -1.0));
  float fall = t * (0.9 + 0.6 * a_rand2.y) * 2.0 / depth;
  p = wrapBox((a_rand.xy * 2.0 - 1.0) * halfBox + dir * fall - cam - u_trans * pf, halfBox);
  vel = dir;
  stretch = u_streak * 0.07 / depth;
  alpha = 0.6 + 0.4 * a_rand2.z;
#elif MODE == 3
  // snow
  float depth = 1.0 + a_rand.z * 3.0;
  pf = 0.3 / depth;
  float fall = t * (0.04 + 0.03 * a_rand2.y) / sqrt(depth);
  p = (a_rand.xy * 2.0 - 1.0) * halfBox + vec2(0.03 * sin(t * 0.5 + a_rand.x * 30.0), -fall);
  p = wrapBox(p - cam - u_trans * pf, halfBox);
  size *= 1.6 / depth;
  alpha = mix(1.0, 0.4, (depth - 1.0) / 3.0);
#elif MODE == 4
  // big out-of-focus discs in front
  float depth = 0.5 + a_rand.z * 0.6;
  pf = 0.3 / depth;
  vec2 drift = vec2(sin(t * 0.05 + a_rand.x * 20.0), cos(t * 0.04 + a_rand.y * 20.0)) * 0.12 + vec2(t * 0.006 * (a_rand2.y - 0.5), 0.0);
  vec2 bigBox = halfBox + vec2(u_size.y);
  p = wrapBox((a_rand.xy * 2.0 - 1.0) * bigBox + drift - cam - u_trans * pf, bigBox);
  alpha = 0.65 + 0.35 * sin(u_time * 0.3 + a_rand2.z * 20.0);
#elif MODE == 5
  // fixed twinkling points
  pf = 0.08;
  p = wrapBox((a_rand.xy * 2.0 - 1.0) * halfBox - cam - u_trans * pf, halfBox);
  float tw = 0.5 + 0.5 * sin(u_time * (0.7 + 2.5 * a_rand2.y) + a_rand2.z * 40.0);
  alpha = 0.25 + 0.75 * tw * tw * tw + 0.5 * u_treble * a_rand2.z;
#else
  // rare shooting stars: each instance is active for 5 % of its cycle
  float ph = fract(t * 0.03 * (0.6 + 0.8 * a_rand2.y) + a_rand.z);
  float k = ph / 0.05;
  pf = 0.05;
  vec2 dir = normalize(vec2(a_rand2.z < 0.5 ? -1.0 : 1.0, -0.45 - 0.3 * a_rand2.y));
  vec2 start = vec2((a_rand.x * 2.0 - 1.0) * halfBox.x * 0.7, 0.1 + a_rand.y * 0.3);
  float kk = clamp(k, 0.0, 1.0);
  p = start + dir * kk * 0.55 - cam - u_trans * pf;
  vel = dir;
  stretch = u_streak * 0.08 * sin(kk * 3.14159);
  alpha = k < 1.0 ? sin(kk * 3.14159) : 0.0;
#endif

  if (a_rand2.w < 0.3) { alpha *= 1.0 + 2.0 * u_spark; size *= 1.0 + 0.5 * u_spark; }
  v_a = alpha * u_opacity * u_fade * (0.75 + 0.25 * u_level);
  v_col = mix(u_c0, u_c1, a_rand2.z);
  size = max(size, 2.5 * u_px);

  vec2 ax = dot(vel, vel) > 0.0 ? normalize(vel) : vec2(1.0, 0.0);
  vec2 ay = vec2(-ax.y, ax.x);
  vec2 corner = ax * position.x * (size * 0.5 + stretch) + ay * position.y * size * 0.5;
  // package 22: the kick pushes the picture, near things further than far ones
  float zl = u_zoom * exp(u_dolly * pf) * (1.0 + (0.014 + 0.05 * pf) * u_kick);
  float cr = cos(u_roll), sr = sin(u_roll);
  // inverse of the base field mapping: s = R(−roll) · p · zoom
  mat2 R = mat2(cr, -sr, sr, cr);
  vec2 sc = R * p * zl;
  vec2 s = sc + R * corner * zl;
  gl_Position = vec4(s.x / (u_aspect * 0.5), s.y / 0.5, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float u_paper;
${PAPER_GLSL}
varying vec2 v_q;
varying vec3 v_col;
varying float v_a;
void main() {
  if (v_a <= 0.0) discard;
  float d2 = dot(v_q, v_q);
#if MODE == 4
  float d = sqrt(d2);
  float a = smoothstep(1.0, 0.88, d) * (0.72 + 0.28 * smoothstep(0.5, 0.95, d));
#else
  float a = exp(-d2 * 3.2) * step(d2, 1.0);
#endif
  // Stage 6D: on paper the light motes print as ink specks (normal blending, see update())
  vec3 col = u_paper > 0.0 ? mix(v_col, toPaper(v_col), u_paper) : v_col;
  gl_FragColor = vec4(col, a * v_a * (1.0 - 0.25 * u_paper));
  #include <colorspace_fragment>
}
`;

export interface ParticleFrame {
  travel: number;
  /** package 22: the kick drum 0..1 */
  kick?: number;
  rise: number;
  time: number;
  aspect: number;
  /** 1 / drawing-buffer height in screen-height units (minimum sprite size) */
  px: number;
  density: number;
  opacity: number;
  spark: number;
  treble: number;
  level: number;
  fade: number;
  /** linear sRGB of the two palette roles */
  c0: [number, number, number];
  c1: [number, number, number];
  /** Stage 6D: 0..1 light paper (ink specks instead of light) */
  paper?: number;
}

export class ParticleField {
  readonly mesh: Mesh;
  readonly spec: ParticleSpec;
  private readonly material: ShaderMaterial;
  private readonly geometry: InstancedBufferGeometry;

  constructor(spec: ParticleSpec, seed: number, renderOrder: number) {
    this.spec = spec;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const r = rng(seed >>> 0);
    const a = new Float32Array(spec.count * 4);
    const b = new Float32Array(spec.count * 4);
    for (let i = 0; i < a.length; i++) { a[i] = r(); b[i] = r(); }
    g.setAttribute('a_rand', new InstancedBufferAttribute(a, 4));
    g.setAttribute('a_rand2', new InstancedBufferAttribute(b, 4));
    g.instanceCount = spec.count;
    this.geometry = g;
    this.material = new ShaderMaterial({
      vertexShader, fragmentShader,
      defines: { MODE: MODE_INDEX[spec.mode] },
      uniforms: {
        u_travel: { value: 0 }, u_rise: { value: 0 }, u_time: { value: 0 }, u_aspect: { value: 16 / 9 },
        u_density: { value: 1 }, u_opacity: { value: spec.opacity }, u_spark: { value: 0 }, u_speed: { value: spec.speed },
        u_streak: { value: spec.streak ?? 0 }, u_treble: { value: 0 }, u_level: { value: 0.5 }, u_fade: { value: 0 },
        u_zoom: { value: 1 }, u_dolly: { value: 0 }, u_roll: { value: 0 }, u_px: { value: 1 / 1080 }, u_kick: { value: 0 },
        u_size: { value: new Vector2(spec.size[0], spec.size[1]) },
        u_rot: { value: new Vector2() }, u_trans: { value: new Vector2() },
        u_c0: { value: new Vector3(1, 1, 1) }, u_c1: { value: new Vector3(1, 1, 1) }, u_paper: { value: 0 },
        
      },
      blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.name = `bg-${spec.mode}`;
  }

  update(f: ParticleFrame): void {
    const u = this.material.uniforms;
    u.u_travel.value = f.travel;
    u.u_rise.value = f.rise;
    u.u_kick.value = f.kick ?? 0;
    u.u_time.value = f.time;
    u.u_aspect.value = f.aspect;
    u.u_px.value = f.px;
    u.u_density.value = f.density;
    u.u_opacity.value = this.spec.opacity * f.opacity;
    u.u_spark.value = f.spark;
    u.u_treble.value = f.treble;
    u.u_level.value = f.level;
    u.u_fade.value = f.fade;
    (u.u_c0.value as Vector3).set(...f.c0);
    (u.u_c1.value as Vector3).set(...f.c1);
    const paper = f.paper ?? 0;
    u.u_paper.value = paper;
    const blending = paper >= 0.5 ? NormalBlending : AdditiveBlending;
    if (this.material.blending !== blending) { this.material.blending = blending; this.material.needsUpdate = true; }
    this.mesh.visible = f.fade > 0.001;
  }

  /** package 5: draw only this share of the instances (quality governor; the seed order is random, so any prefix is an even thinning). */
  setShare(share: number): void {
    const n = Math.max(1, Math.round(this.spec.count * Math.max(0, Math.min(1, share))));
    if (this.geometry.instanceCount !== n) this.geometry.instanceCount = n;
  }

  /** Camera follow (called right before drawing, with this frame's camera). */
  setView(v: BgView): void {
    const u = this.material.uniforms;
    (u.u_rot.value as Vector2).set(v.rotX, v.rotY);
    (u.u_trans.value as Vector2).set(v.transX, v.transY);
    u.u_zoom.value = v.fovZoom;
    u.u_dolly.value = v.dolly;
    u.u_roll.value = v.roll;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
