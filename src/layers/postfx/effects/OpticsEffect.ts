// Package 11C — optics that sit between the scene and the look (own EffectPass, enabled only
// while one of them is on: zero cost otherwise; drawn BEFORE Lens / Bloom / Finish, so film
// grain and the cinema bars stay on top and keep flowing):
//   • barrel       fisheye bulge (camera `fisheye-push`): the centre is magnified 1 / (1 − b),
//                  the corners are fixed points — nothing leaves the frame;
//   • diopter      split diopter (camera `split-diopter`): one side of a seam is magnified a
//                  hair about the seam, a narrow soft, slightly doubled band marks the seam;
//   • spot         single-light section (frame.light): everything outside a soft elliptical
//                  pool of light falls to `ambient`; a faint haze keeps the pool readable on a
//                  black scene;
//   • dim          blackout (frame.blackout): the picture goes to black, grain stays.
// Deterministic: no time-based randomness.
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Uniform, Vector3, Vector4 } from 'three';

const fragment = /* glsl */ `
uniform float barrel;
uniform vec4 diopter;      // amount, cos(angle), sin(angle), offset (screen widths from the centre)
uniform float dim;
uniform vec4 spot;         // centre (uv), radii (screen heights)
uniform vec4 spotParams;   // amount, ambient, softness, pool (0 = the light is out)
uniform vec3 spotTint;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 st = uv;
  if (barrel > 0.0005) {
    vec2 d = (st - 0.5) * vec2(aspect, 1.0);
    float r2 = dot(d, d) / (0.25 * (aspect * aspect + 1.0));
    st = 0.5 + (st - 0.5) * (1.0 - barrel * (1.0 - r2));
  }
  vec3 col;
  if (diopter.x > 0.001) {
    // signed distance to the seam (screen-height units), + = the magnified ("near") half
    vec2 q = vec2((st.x - 0.5 - diopter.w) * aspect, st.y - 0.5);
    float sd = q.x * diopter.y - q.y * diopter.z;
    float side = smoothstep(-0.03, 0.03, sd);
    vec2 pivot = vec2(0.5 + diopter.w, 0.5);
    vec2 near = pivot + (st - pivot) / (1.0 + 0.035 * diopter.x);
    float band = exp(-sd * sd / (2.0 * 0.03 * 0.03)) * diopter.x;
    if (band > 0.02) {
      // the edge of the half lens: both pictures overlap, out of focus
      vec3 acc = vec3(0.0);
      float rad = 0.011 * band;
      for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float a = fi * 2.39996323;
        vec2 o = vec2(cos(a) / aspect, sin(a)) * rad * sqrt((fi + 0.5) / 8.0);
        acc += mix(texture2D(inputBuffer, st + o).rgb, texture2D(inputBuffer, near + o).rgb, side);
      }
      col = acc / 8.0;
    } else {
      col = texture2D(inputBuffer, mix(st, near, side)).rgb;
    }
  } else {
    col = texture2D(inputBuffer, st).rgb;
  }
  if (spotParams.x > 0.001) {
    vec2 d = (uv - spot.xy) * vec2(aspect, 1.0) / max(spot.zw, vec2(1e-4));
    float e = length(d);
    float soft = spotParams.z;
    float light = 1.0 - smoothstep(1.0 - soft, 1.0 + 1.6 * soft, e);
    // a lamp, not a disc: hottest in the middle, falling off well before the edge
    light *= light * (1.0 - 0.32 * smoothstep(0.0, 1.1, e)) * spotParams.w;
    col *= mix(1.0, mix(spotParams.y, 1.0, light), spotParams.x);
    col += spotTint * (0.05 * light * exp(-2.2 * e * e) * spotParams.x);
  }
  col *= 1.0 - dim;
  outputColor = vec4(col, inputColor.a);
}
`;

export interface OpticsValues {
  barrel: number;
  diopter: number;
  diopterAngle: number;
  diopterOffset: number;
  /** 0..1 blackout */
  dim: number;
  /** single light: amount 0..1, centre in uv, radii in screen heights */
  spot: number;
  spotX: number;
  spotY: number;
  spotRx: number;
  spotRy: number;
  ambient: number;
  /** 0..1: the light itself (0 = out, only the ambient is left) */
  pool: number;
  softness: number;
  tint: [number, number, number];
}

export function emptyOptics(): OpticsValues {
  return {
    barrel: 0, diopter: 0, diopterAngle: 0, diopterOffset: 0, dim: 0,
    spot: 0, spotX: 0.5, spotY: 0.5, spotRx: 0.2, spotRy: 0.12, ambient: 0.05, pool: 0, softness: 0.45, tint: [1, 0.93, 0.82],
  };
}

/** does the pass have anything to draw */
export function opticsActive(v: OpticsValues): boolean {
  return v.barrel > 0.0005 || v.diopter > 0.001 || v.dim > 0.001 || v.spot > 0.001;
}

export class OpticsEffect extends Effect {
  constructor() {
    super('OpticsEffect', fragment, {
      blendFunction: BlendFunction.SET,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['barrel', new Uniform(0)],
        ['diopter', new Uniform(new Vector4(0, 1, 0, 0))],
        ['dim', new Uniform(0)],
        ['spot', new Uniform(new Vector4(0.5, 0.5, 0.2, 0.12))],
        ['spotParams', new Uniform(new Vector4(0, 0.05, 0.45, 0))],
        ['spotTint', new Uniform(new Vector3(1, 0.93, 0.82))],
      ]),
    });
  }

  set(v: OpticsValues): void {
    const u = this.uniforms;
    u.get('barrel')!.value = v.barrel;
    (u.get('diopter')!.value as Vector4).set(v.diopter, Math.cos(v.diopterAngle), Math.sin(v.diopterAngle), v.diopterOffset);
    u.get('dim')!.value = v.dim;
    (u.get('spot')!.value as Vector4).set(v.spotX, v.spotY, v.spotRx, v.spotRy);
    (u.get('spotParams')!.value as Vector4).set(v.spot, v.ambient, v.softness, v.pool);
    (u.get('spotTint')!.value as Vector3).set(v.tint[0], v.tint[1], v.tint[2]);
  }
}

