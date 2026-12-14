// Duman / nebula — domain-warped fbm (warp of a warp), shaded by its own density, with thin
// bright filaments. Mysterious, dreamy, dark, heavy. Its dust turns into rising embers as the
// palette warms in the chorus (CLAUDE.md §5 reference: verse dust → chorus embers).
// Reference spirit: slow volumetric smoke of film titles — depth from density, not from detail.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x flow speed, y feature scale, z density contrast, w filament / accent amount
vec3 sceneColor(vec2 p) {
  float t = u_travel * 0.035 * u_a.x;
  vec2 P = p * (1.1 * u_a.y) + u_seed.xy * 17.0;
  vec2 q = vec2(fbm3(P + vec2(0.0, t)), fbm3(P + vec2(5.2, 1.3) - vec2(t * 0.7, 0.0)));
  vec2 r = vec2(fbm5(P + 2.2 * q + vec2(1.7, 9.2) + t * 0.6), fbm5(P + 2.2 * q + vec2(8.3, 2.8) - t * 0.5));
  float f = fbm5(P + 2.4 * r);
  float d = clamp(f * 1.3 + 0.5, 0.0, 1.0);
  // density with real voids: smoke, not marble
  float dens = smoothstep(0.35, 0.95, d);
  vec3 lab = mix(u_deepLab, u_midLab, dens * u_a.z);
  // the cover's accent lives inside the densest folds only
  lab = mix(lab, u_accentLab, 0.5 * u_a.w * dens * smoothstep(0.3, 0.9, length(q) * 1.6));
  lab.x *= 0.72 + 0.5 * dens;
  lab.x *= 1.0 + 0.08 * u_bass + 0.02 * u_pulse;
  vec3 col = oklabToLinear(lab);
  // filaments: thin, faint, glow-coloured, along the warp ridges
  float fil = pow(clamp(1.0 - abs(r.x - r.y) * 4.0, 0.0, 1.0), 8.0) * dens;
  col += oklabToLinear(u_glowLab) * fil * 0.04 * u_a.w;
  // the top of the frame a little darker (smoke rises out of the dark)
  col *= 0.85 + 0.15 * smoothstep(0.6, -0.4, p.y);
  return col;
}
`;

export const nebulaScene: SceneDef = {
  meta: { id: 'nebula', label: 'Duman / nebula', mood: 'gizemli, rüya, karanlık, ağır', resolution: 0.4, families: ['cinematic', 'dreamy'] },
  fragment,
  params(d, v) {
    return {
      a: [
        v.speed * (0.55 + 0.45 * d.level + 0.3 * d.energy),
        v.warp,
        0.75 + 0.25 * d.level,
        0.35 + 0.65 * d.level * (0.4 + 0.6 * d.warm),
      ],
      b: [...v.r],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 1500, size: [0.0018, 0.005], opacity: 0.45, colors: ['glow', 'accent'],
    speed: v.speed, lift: 1,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 80, size: [0.003, 0.008], opacity: 0.5, colors: ['text', 'glow'], speed: 1,
  }),
};
