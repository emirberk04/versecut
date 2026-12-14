// Yıldız alanı — deep sky gradient with a faint dusty band; the stars themselves are the
// particle layer, streaming towards the camera (speed with RMS and section level). Night,
// space, freedom, energetic bright songs. Rare shooting stars as motif objects.
// Reference spirit: the restraint of real night photography — mostly black, a hint of band.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x band angle (rad), y band strength, z horizon glow, w band drift
vec3 sceneColor(vec2 p) {
  // sky: slightly lighter towards a low, soft horizon
  float h = smoothstep(-0.75, 0.6, p.y + 0.12 * sin(p.x * 0.7 + u_b.x * 6.2831853));
  vec3 low = vec3(u_midLab.x * 0.8, u_midLab.yz * 0.8);
  vec3 lab = mix(low, u_deepLab, mix(1.0, h, u_a.z));
  // dusty band across the sky, broken by dark lanes
  float ca = cos(u_a.x), sa = sin(u_a.x);
  float across = dot(p, vec2(-sa, ca));
  float along = dot(p, vec2(ca, sa));
  vec2 bp = vec2(along * 2.2 + u_a.w * u_travel * 0.01, across * 6.0);
  float band = exp(-across * across * 9.0) * (0.55 + 0.9 * fbm3(bp));
  band *= smoothstep(-0.25, 0.35, fbm3(bp * 2.3 + 7.0));
  band = clamp(band, 0.0, 1.2);
  vec3 bandLab = vec3(u_accentLab.x * 0.55, u_accentLab.yz * 0.6);
  lab = mix(lab, bandLab, band * u_a.y);
  lab.x *= 1.0 + 0.06 * u_bass;
  return oklabToLinear(lab);
}
`;

export const starfieldScene: SceneDef = {
  meta: { id: 'starfield', label: 'Yıldız alanı', mood: 'gece, uzay, özgürlük, enerjik', resolution: 0.3, families: ['neon', 'cinematic'] },
  fragment,
  params(d, v) {
    return {
      a: [
        (v.r[0] - 0.5) * 1.6,
        0.22 + 0.25 * d.level,
        0.5 + 0.4 * v.r[1],
        v.speed,
      ],
      b: [...v.r],
    };
  },
  particles: (v) => ({
    mode: 'flow', count: 2200, size: [0.0022, 0.0065], opacity: 0.9, colors: ['text', 'glow'],
    speed: v.speed, streak: 1,
  }),
  motifs: (v) => ({
    mode: 'shoot', count: 5, size: [0.004, 0.007], opacity: 0.75, colors: ['text', 'glow'], speed: v.speed, streak: 1,
  }),
};
