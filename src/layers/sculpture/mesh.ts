// The song's object on the GPU: a smooth solid (solid.ts) in a photo studio. The studio is a
// formula, not a picture: a large softbox above, two tall strip lights that draw the edges, a
// horizon and a tinted floor, all fixed to the camera, so the reflections slide over the object as
// it turns, the way a product film is lit. The word being sung is one more lamp.
import { BufferAttribute, BufferGeometry, FrontSide, Mesh, ShaderMaterial, Vector3, type Matrix4 } from 'three';
import type { RGB } from '../shared/color';
import type { Solid } from './solid';

const vert = /* glsl */ `
attribute vec2 a_x;
varying vec3 vN;
varying vec3 vP;
varying vec2 vX;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = (modelViewMatrix * vec4(normal, 0.0)).xyz;
  vP = mv.xyz;
  vX = a_x;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
uniform float u_mode;     // 0 porcelain, 1 candy, 2 chrome, 3 pearl, 4 gem
uniform float u_alpha;
uniform float u_lit;      // how far the studio is turned up
uniform float u_gloss;    // how bright the lamps mirror in it
uniform float u_sweep;    // where the key light stands, -1..1
uniform vec3 u_body, u_second, u_ink, u_air, u_key;
uniform vec3 u_lamp;
uniform vec3 u_lampCol;
uniform float u_lampAmt;
uniform float u_scale;
varying vec3 vN;
varying vec3 vP;
varying vec2 vX;
const float PI = 3.14159265;
float box(vec3 d, vec3 c, vec3 t, vec2 h, float s) {
  float w = dot(d, c);
  if (w <= 0.02) return 0.0;
  vec3 b = cross(c, t);
  vec2 q = abs(vec2(dot(d, t), dot(d, b)) / w) - h;
  vec2 e = smoothstep(vec2(s), vec2(-s), q);
  return e.x * e.y;
}
// the studio seen in direction d; r = roughness (blurs the lamps)
vec3 studio(vec3 d, float r) {
  float s = 0.035 + 0.9 * r;
  float up = d.y;
  vec3 c = mix(u_air * 0.55, u_air * 1.25 + 0.035, smoothstep(-0.25 - r, 0.7 + r, up));
  // dark horizon, light floor: what makes metal read as metal
  c *= mix(0.32, 1.0, smoothstep(0.0, 0.22 + r, abs(up + 0.06)));
  c += u_body * 0.3 * smoothstep(-0.1, -0.9, up);
  // a large dim screen behind the camera: faces turned to us are never black
  c += u_key * 0.2 * smoothstep(0.1, 1.0, d.z) * smoothstep(-0.5, 0.6, up);
  vec3 k = normalize(vec3(-0.5 + 1.1 * u_sweep, 0.78, 0.55));
  vec3 kt = normalize(cross(vec3(0.0, 1.0, 0.0), k));
  float dim = 1.0 / (1.0 + 2.2 * r);
  dim *= u_gloss;
  c += u_key * 4.6 * dim * box(d, k, kt, vec2(0.62, 0.36), s) * (0.45 + 0.55 * smoothstep(-0.4, 0.5, dot(d, kt))) * u_lit;
  vec3 a = normalize(vec3(0.95, 0.12, 0.05));
  c += mix(u_key, u_second, 0.35) * 4.0 * dim * box(d, a, normalize(cross(vec3(0.0, 1.0, 0.0), a)), vec2(0.17, 0.95), s) * mix(0.55, 1.0, u_lit);
  a = normalize(vec3(-0.96, -0.05, -0.12));
  c += mix(u_key, u_body, 0.55) * 3.0 * dim * box(d, a, normalize(cross(vec3(0.0, 1.0, 0.0), a)), vec2(0.13, 1.1), s) * mix(0.55, 1.0, u_lit);
  return c;
}
float soft(vec3 n, vec3 l, float w) { return clamp((dot(n, l) + w) / (1.0 + w), 0.0, 1.0); }
vec3 daylight(vec3 n, float w) {
  vec3 k = normalize(vec3(-0.5 + 1.1 * u_sweep, 0.78, 0.55));
  float kd = soft(n, k, w); kd *= kd;
  return u_key * (1.7 * kd * u_lit) + u_key * 0.3 * soft(n, normalize(vec3(0.95, 0.1, 0.1)), 0.1) + (u_air * 0.8 + 0.03) * (0.55 + 0.45 * n.y) + u_key * 0.1 * u_lit * clamp(n.z, 0.0, 1.0);
}
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(-vP);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  float ao = clamp(vX.x, 0.0, 1.0);
  float w = max(fwidth(vX.y), 1e-5);
  float second = smoothstep(-0.7 * w, 0.7 * w, vX.y);
  float dark = smoothstep(1.0 - 0.7 * w, 1.0 + 0.7 * w, abs(vX.y));
  vec3 base = mix(mix(u_body, u_second, second), u_ink, dark);
  vec3 r = reflect(-v, n);
  float fr = pow(1.0 - nv, 5.0);
  float so = clamp(pow(nv + ao, 2.0) - 1.0 + ao, 0.0, 1.0);
  // light bounced inside a crease takes the colour of the object
  vec3 ac = mix(base * 0.55 * ao + 0.45 * ao * ao, vec3(1.0), ao);
  vec3 col;
  if (u_mode < 0.5) {
    col = base * daylight(n, 0.35) * ac;
    col += (0.04 + 0.5 * fr) * studio(r, 0.32) * so + (0.035 + 0.45 * fr) * studio(r, 0.03) * so;
  } else if (u_mode < 1.5) {
    vec3 deepc = base * base;
    col = mix(deepc * 0.9, base, 0.35 + 0.65 * nv) * daylight(n, 0.3) * ac * 1.05;
    col += (0.055 + 0.85 * fr) * studio(r, 0.0) * so + 0.05 * studio(r, 0.45) * so;
  } else if (u_mode < 2.5) {
    vec3 f0 = mix(vec3(0.93), base / max(max(base.r, base.g), max(base.b, 0.05)), 0.42 + 0.4 * second);
    vec3 f = f0 + (1.0 - f0) * fr;
    col = mix(f * studio(r, 0.012) * mix(0.25, 1.0, so) * 1.12, base * 0.3 * daylight(n, 0.2), dark);
  } else if (u_mode < 3.5) {
    // thin film over a pale body: the colour turns with the angle
    vec3 film = 0.5 + 0.5 * cos(2.0 * PI * (vec3(0.0, 0.33, 0.67) + 0.9 * (1.0 - nv) + 0.16 * n.y));
    vec3 b = mix(mix(base, vec3(dot(base, vec3(0.33)) + 0.35), 0.35 * u_gloss), mix(u_second, base, second), 0.6 * smoothstep(0.75, 0.15, nv));
    col = b * daylight(n, 0.45) * ac;
    col += (0.05 + 0.6 * fr) * studio(r, 0.02) * mix(vec3(1.0), film * 1.5, 0.55) * so + 0.13 * u_gloss * studio(r, 0.4) * mix(vec3(1.0), film * 1.6, 0.7) * so;
  } else {
    // a cut stone: the front facet shows what the facets behind it catch
    vec3 q = refract(-v, n, 0.62);
    vec3 f = floor(n * 3.7 + 0.5) + 0.5;
    vec3 sum = vec3(0.0);
    vec3 d = q;
    for (int i = 0; i < 3; i++) {
      vec3 m = normalize(sin(f * (12.99 + 7.3 * float(i)) + float(i) * 2.1 + floor(d * 2.6)) + vec3(0.0, 0.35, -0.2));
      d = reflect(d, m);
      vec3 e = vec3(studio(normalize(d + 0.05), 0.05).r, studio(d, 0.05).g, studio(normalize(d - 0.05), 0.05).b);
      sum += e * (0.62 - 0.14 * float(i));
    }
    vec3 tint = mix(vec3(1.0), base * 1.5, 0.72);
    col = tint * (sum * 0.85 + 0.1 * u_lit) + (0.09 + 0.9 * fr) * studio(r, 0.0);
  }
  // the word's lamp
  vec3 L = u_lamp - vP;
  float ld = length(L);
  float q = ld / u_scale;
  vec3 ln = L / max(ld, 1e-3);
  float fall = u_lampAmt / (1.0 + 2.6 * q * q);
  col += u_lampCol * fall * (base * 1.6 * soft(n, ln, 0.2) * ao + (u_mode > 1.5 ? 1.6 : 0.5) * pow(clamp(dot(r, ln), 0.0, 1.0), 48.0));
  // film curve (Narkowicz's ACES fit): deep shadows, lamps that roll off to white
  col *= 1.05;
  col = clamp(col * (2.51 * col + 0.03) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
  gl_FragColor = vec4(col, u_alpha);
  #include <colorspace_fragment>
}`;

export const MATERIALS = { porcelain: 0, candy: 1, chrome: 2, pearl: 3, gem: 4 } as const;
export type MaterialId = keyof typeof MATERIALS;

/** linear colours */
export interface SculptureLook {
  body: RGB; second: RGB; ink: RGB;
  /** the air of the studio: the scene's own dark */
  air: RGB;
  key: RGB; lamp: RGB;
}

export class SculptureMesh {
  readonly mesh: Mesh;
  /** the same object again (the flock solo): shares geometry and material */
  readonly copies: Mesh[] = [];
  private readonly material: ShaderMaterial;

  constructor(s: Pick<Solid, 'position' | 'normal' | 'extra' | 'index'>) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(s.position, 3));
    g.setAttribute('normal', new BufferAttribute(s.normal, 3));
    g.setAttribute('a_x', new BufferAttribute(s.extra, 2));
    g.setIndex(new BufferAttribute(s.index, 1));
    const v3 = () => ({ value: new Vector3() });
    this.material = new ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, side: FrontSide, transparent: true,
      // it sorts itself; nothing else in the scene reads or writes depth
      depthTest: true, depthWrite: true,
      uniforms: {
        u_mode: { value: 0 }, u_alpha: { value: 0 }, u_lit: { value: 1 }, u_sweep: { value: 0 }, u_gloss: { value: 1 }, u_scale: { value: 1 }, u_lampAmt: { value: 0 },
        u_body: v3(), u_second: v3(), u_ink: v3(), u_air: v3(), u_key: v3(), u_lampCol: v3(), u_lamp: v3(),
      },
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** `matrix`: object → camera space; the mesh is glued to the camera, whatever the camera does this frame */
  set(p: {
    matrix: Matrix4; order: number; material: MaterialId; alpha: number; lit: number; sweep: number; gloss: number; look: SculptureLook;
    lamp: readonly [number, number, number]; lampAmt: number; scale: number; copies?: readonly Matrix4[];
  }): void {
    const u = this.material.uniforms;
    this.mesh.visible = p.alpha > 0.003;
    this.mesh.renderOrder = p.order;
    u.u_mode.value = MATERIALS[p.material]; u.u_alpha.value = p.alpha; u.u_lit.value = p.lit; u.u_sweep.value = p.sweep; u.u_gloss.value = p.gloss; u.u_scale.value = p.scale; u.u_lampAmt.value = p.lampAmt;
    const c = (k: string, v: RGB) => (u[k].value as Vector3).set(v[0], v[1], v[2]);
    c('u_body', p.look.body); c('u_second', p.look.second); c('u_ink', p.look.ink); c('u_air', p.look.air); c('u_key', p.look.key); c('u_lampCol', p.look.lamp);
    (u.u_lamp.value as Vector3).set(p.lamp[0], p.lamp[1], p.lamp[2]);
    if (p.copies?.length || this.copies.length) this.placeCopies(p.copies ?? [], p.order, this.mesh.visible);
    this.mesh.onBeforeRender = (_r, _s, camera) => { this.mesh.matrixWorld.multiplyMatrices(camera.matrixWorld, p.matrix); };
  }

  private placeCopies(ms: readonly Matrix4[], order: number, on: boolean): void {
    while (this.copies.length < ms.length) {
      const m = new Mesh(this.mesh.geometry, this.material);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.mesh.parent?.add(m);
      this.copies.push(m);
    }
    this.copies.forEach((m, i) => {
      m.visible = on && i < ms.length;
      m.renderOrder = order;
      if (m.visible) m.onBeforeRender = (_r, _s, camera) => { m.matrixWorld.multiplyMatrices(camera.matrixWorld, ms[i]); };
    });
  }

  dispose(): void {
    for (const m of this.copies) m.removeFromParent();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
