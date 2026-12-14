// Full-picture overlays of the text layer (package 12A): the opaque masks of iris-cut / wipe-ink
// (TransitionMask), the plain ground of a word card, and the quick-cut montage of words before a
// payoff. They are drawn over every other layer of the scene; the film finish (grain, bars)
// still comes on top in PostFX.
import { Color, Mesh, PlaneGeometry, ShaderMaterial, type Object3D } from 'three';
import type { TransitionMask } from './transitions/types';

const VERT = /* glsl */ `
varying vec2 vP;
uniform vec2 uHalf;
void main() {
  vP = (uv * 2.0 - 1.0) * uHalf;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec2 vP;
uniform vec3 uColor;
uniform float uKind;   // 0 iris, 1 brush
uniform vec2 uAt;
uniform float uR;
uniform float uH;      // viewport height
uniform float uSeed;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 d = vP - uAt;
  float a;
  vec3 ink = uColor;
  if (uKind < 0.5) {
    float r = length(d);
    float aa = max(fwidth(r), 1e-3) * 1.2;
    a = smoothstep(uR - aa, uR + aa, r);
  } else {
    vec2 q = d / uH;
    float y = q.y + uSeed;
    // the bristles: streaks along the pull, each with its own reach at the front and the tail
    float bristle = 0.6 * vn(vec2(q.x * 1.1 + uSeed * 3.0, y * 70.0)) + 0.4 * vn(vec2(q.x * 2.3, y * 190.0 + 7.0));
    float clump = vn(vec2(uSeed * 7.0, y * 9.0));
    float wave = vn(vec2(uSeed, y * 2.2)) - 0.5;
    float w = uR / uH;
    // the front is wet and nearly straight, the tail runs dry in streaks
    float lean = 0.10 * q.y * q.y; // the arc of the arm
    float front = w + 0.07 * wave + 0.02 * clump + 0.004 * bristle - lean;
    float tail = -w - 0.07 * wave - 0.30 * clump * clump - 0.05 * bristle - lean;
    float aa = max(fwidth(q.x), 1e-4) * 1.5;
    a = (1.0 - smoothstep(front - aa, front + aa, q.x)) * smoothstep(tail - aa, tail + aa, q.x);
    // dry brush behind the opaque part: the paper shows between the bristles
    float dry = smoothstep(-w * 0.82, tail, q.x);
    a *= 1.0 - dry * smoothstep(0.42, 0.56, bristle + dry * 0.3 - 0.16 * clump);
    ink *= 0.9 + 0.16 * bristle + 0.06 * clump; // the hairs leave their tracks in the paint
  }
  gl_FragColor = vec4(ink, a);
  #include <colorspace_fragment>
}`;

const UNIT = new PlaneGeometry(1, 1);
/** half extent of the field, stage units: covers the frame for every static camera framing */
const HALF = 4000;

export class MaskPlane {
  private mesh: Mesh<PlaneGeometry, ShaderMaterial> | null = null;

  set(m: TransitionMask | null | undefined, parent: Object3D | null, color: Color, viewH: number): void {
    if (!m || !parent) { if (this.mesh) this.mesh.visible = false; return; }
    if (!this.mesh) {
      const mat = new ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
        uniforms: {
          uColor: { value: new Color() }, uKind: { value: 0 }, uAt: { value: [0, 0] }, uR: { value: 1 },
          uHalf: { value: [HALF, HALF] }, uH: { value: 1000 }, uSeed: { value: 0 },
        },
      });
      this.mesh = new Mesh(UNIT, mat);
      this.mesh.renderOrder = 140;
      this.mesh.frustumCulled = false;
      this.mesh.scale.set(2 * HALF, 2 * HALF, 1);
    }
    const mesh = this.mesh;
    if (mesh.parent !== parent) parent.add(mesh);
    mesh.visible = true;
    const u = mesh.material.uniforms;
    (u.uColor.value as Color).copy(color);
    u.uKind.value = m.kind === 'iris' ? 0 : 1;
    u.uAt.value = [m.x, m.y];
    u.uR.value = Math.max(0, m.r);
    u.uH.value = viewH;
    u.uSeed.value = (m.seed % 977) / 31;
  }

  /** detach before the parent line is disposed */
  release(parent: Object3D): void {
    if (this.mesh?.parent === parent) this.mesh.removeFromParent();
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.material.dispose();
    this.mesh = null;
  }
}
