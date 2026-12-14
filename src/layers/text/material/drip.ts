// Rain-glass drip: a bead of condensation that gathers under a letter of the hero word and runs
// down a little (rare: ./choose.ts dripFor). One small shader quad under the word's node, in its
// local units (font size 100): a tapering trail from the baseline with a bead at its end.
import { Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three';

const VERT = /* glsl */ `
varying vec2 vP;
uniform vec2 uSize;
void main() {
  vP = vec2(uv.x - 0.5, uv.y - 1.0) * uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec2 vP;
uniform vec3 uColor;
uniform float uLen, uW, uBead, uOpacity;
void main() {
  float y = clamp(vP.y, -uLen, 0.0);
  float t = -y / max(uLen, 1e-3);
  float r = mix(uW, 0.55 * uW, t);
  float dTrail = length(vec2(vP.x, vP.y - y)) - r;
  float dBead = length(vP - vec2(0.0, -uLen)) - uBead * smoothstep(0.0, 0.25, t + 0.001);
  float d = min(dTrail, dBead);
  float aa = max(fwidth(d), 1e-3);
  float a = 1.0 - smoothstep(-aa, aa, d);
  // glass: a lighter core along the left of the bead (light from behind)
  float hl = smoothstep(0.0, -uBead, d) * step(vP.x, 0.0) * 0.25;
  gl_FragColor = vec4(min(uColor * (1.0 + hl), vec3(1.0)), a * uOpacity);
  #include <colorspace_fragment>
}`;

/** local units: trail width, bead radius, padding of the quad */
export const DRIP_SHAPE = { width: 2.1, bead: 3.3, pad: 4 } as const;

export class Drip {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly maxLen: number;

  constructor(maxLen: number) {
    this.maxLen = maxLen;
    const mat = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        uSize: { value: [1, 1] }, uColor: { value: new Color() }, uLen: { value: 0 }, uW: { value: DRIP_SHAPE.width },
        uBead: { value: DRIP_SHAPE.bead }, uOpacity: { value: 0 },
      },
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = 100;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Place under the letter at x (top at `top`), grown to `len`, in `color` (linear) at `opacity`. */
  set(x: number, top: number, len: number, color: Color, opacity: number): void {
    const sx = 2 * (DRIP_SHAPE.bead + DRIP_SHAPE.pad);
    const sy = this.maxLen + DRIP_SHAPE.bead + 2 * DRIP_SHAPE.pad;
    this.mesh.scale.set(sx, sy, 1);
    this.mesh.position.set(x, top - sy / 2 + DRIP_SHAPE.pad, 0);
    const u = this.mesh.material.uniforms;
    u.uSize.value = [sx, sy];
    u.uLen.value = Math.max(0, Math.min(this.maxLen, len)) + DRIP_SHAPE.pad;
    (u.uColor.value as Color).copy(color);
    u.uOpacity.value = opacity;
    this.mesh.visible = opacity > 0.002 && len > 0.2;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
