// Yıldız alanı — deep sky gradient with a faint dusty band; the stars themselves are the
// particle layer, streaming towards the camera (speed with RMS and section level). Night,
// space, freedom, energetic bright songs. Rare shooting stars as motif objects.
// Reference spirit: the restraint of real night photography — mostly black, a hint of band.
// Story (package 22): a night. A few stars and a last light on the horizon, then the sky fills and streams
// past in the chorus; the milky way turns with the hours, and after the last chorus the day breaks
// low in the frame. A hero word lights the dust round it.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x band angle (rad), y band strength, z horizon glow, w band drift
vec3 sceneColor(vec2 p) {
  // sky: slightly lighter towards a low, soft horizon
  float h = smoothstep(-0.75, 0.6, p.y + 0.12 * sin(p.x * 0.7 + u_b.x * 6.2831853));
  vec3 low = vec3(u_midLab.x * 0.8, u_midLab.yz * 0.8);
  vec3 lab = mix(low, u_deepLab, mix(1.0, h, u_a.z));
  // dusty band across the sky, broken by dark lanes
  // the last light goes, the first one comes
  float dusk = (1.0 - smoothstep(0.0, 0.18, AGE)) * 0.45 + TURN;
  lab = mix(lab, vec3(min(ceilLab().x, u_accentLab.x), u_accentLab.yz), dusk * exp(-pow(max(screenPos().y + 0.52, 0.0) / (0.16 + 0.3 * TURN), 2.0)) * 0.85);
  float turn = u_a.x + 0.9 * AGE;
  float ca = cos(turn), sa = sin(turn);
  float across = dot(p, vec2(-sa, ca));
  float along = dot(p, vec2(ca, sa));
  vec2 bp = vec2(along * 2.2 + u_a.w * u_travel * 0.01, across * 6.0);
  float band = exp(-across * across * 9.0) * (0.55 + 0.9 * fbm3(bp));
  band *= smoothstep(-0.25, 0.35, fbm3(bp * 2.3 + 7.0));
  band = clamp(band, 0.0, 1.2);
  vec3 bandLab = vec3(u_accentLab.x * 0.55, u_accentLab.yz * 0.6);
  lab = mix(lab, bandLab, band * u_a.y * (0.45 + 0.8 * TIDE) * (1.0 - 0.7 * TURN));
  lab = lightUp(lab, (0.12 + 0.6 * band) * (wordWake(p, 0.4, 1.0) + 0.4 * wordGlow(p, 0.25)));
  lab.x *= 1.0 + 0.1 * u_bass;
  return oklabToLinear(lab);
}
`;

export const starfieldScene: SceneDef = {
  meta: { id: 'starfield', label: 'Yıldız alanı', mood: 'gece, uzay, özgürlük, enerjik', resolution: 0.3, families: ['neon', 'cinematic'],
    light: (d) => (d.story.turn > 0.05 ? [0, -0.5, 0.8 * d.story.turn] : [-0.4, 0.5, 0.3]) },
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
    speed: v.speed, streak: 1, tide: [0.25, 1],
  }),
  motifs: (v) => ({
    mode: 'shoot', count: 5, size: [0.004, 0.007], opacity: 0.75, colors: ['text', 'glow'], speed: v.speed, streak: 1,
  }),
};
