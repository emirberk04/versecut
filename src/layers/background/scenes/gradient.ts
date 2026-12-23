// Akışkan gradyan — a slow mesh gradient (four colour centres on Lissajous paths, blended with
// inverse-distance weights in OKLab, lightly domain-warped). Neutral / pop / bright songs, and
// the "nötr" scene every song starts on before its mood is known.
// Reference spirit: the quiet colour-field openers of title sequences — colour that breathes,
// nothing that asks to be looked at. Accent stays a small share of the frame.
// Story (package 22): a day. The light starts below the frame and climbs with the song; the verse has one
// quiet source, the chorus floods the field. The word being sung warms the colour round it, a hero
// word sends a slow wave through the paint.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x drift speed, y warp amount, z accent share, w brightness
// u_b: arrangement seeds
vec3 sceneColor(vec2 p) {
  float t = u_travel * 0.045 * u_a.x;
  vec2 q = p + u_a.y * vec2(fbm3(p * 1.2 + vec2(t, 0.0)), fbm3(p * 1.2 + vec2(4.1, -t)));
  q += 0.05 * wordRings(p, 0.3, 0.1) * normalize(p + 0.001);
  float tau = 6.2831853;
  vec2 c0 = vec2(-0.55, 0.32) + 0.28 * vec2(sin(t * 0.9 + u_b.x * tau), cos(t * 0.7 + u_b.y * tau));
  vec2 c1 = vec2(0.62, -0.28) + 0.28 * vec2(cos(t * 0.8 + u_b.z * tau), sin(t * 1.1 + u_b.x * tau));
  vec2 c2 = vec2(0.15 + 0.4 * (u_b.w - 0.5), mix(-0.6, 0.42, smoothstep(0.0, 0.8, AGE))) + 0.22 * vec2(sin(t * 1.3 + u_b.y * tau), cos(t * 0.6 + u_b.w * tau));
  vec2 c3 = vec2(-0.1, -0.5) + 0.3 * vec2(cos(t * 0.5 + u_b.w * tau), sin(t * 0.9 + u_b.z * tau));
  float w0 = 1.0 / pow(0.04 + dot(q - c0, q - c0), 1.5);
  float w1 = 1.0 / pow(0.04 + dot(q - c1, q - c1), 1.5);
  float w2 = u_a.z * (0.35 + 1.1 * TIDE + 0.5 * TURN) / pow(0.03 + dot(q - c2, q - c2), 1.5);
  float w3 = 1.0 / pow(0.06 + dot(q - c3, q - c3), 1.5);
  vec3 deeper = vec3(u_deepLab.x * 0.75, u_deepLab.yz);
  vec3 lab = (u_deepLab * w0 + u_midLab * w1 + mix(u_midLab, u_accentLab, 0.75) * w2 + deeper * w3) / (w0 + w1 + w2 + w3);
  // edges sink into the deep tone; bass breathes the light a little
  float edge = smoothstep(0.25, 1.05, length(p * vec2(0.62, 1.0)));
  lab.x = mix(lab.x, u_deepLab.x * 0.8, edge * 0.6);
  lab.x *= u_a.w;
  lab = lightUp(lab, 0.32 * wordGlow(p, 0.26) + 0.22 * wordWake(p, 0.4, 1.4));
  return oklabToLinear(lab);
}
`;

export const gradientScene: SceneDef = {
  meta: { id: 'gradient', label: 'Akışkan gradyan', mood: 'nötr, pop, aydınlık — her şeye uyar', resolution: 0.25, families: ['kinetic', 'dreamy'],
    light: (d) => [0.15, -0.6 + Math.min(1, d.story.age * 1.25) * 1.02, 0.35 + 0.45 * d.story.tide] },
  fragment,
  params(d, v) {
    return {
      a: [
        v.speed * (0.6 + 0.4 * d.level),
        0.16 * v.warp,
        0.1 + 0.25 * d.level * (0.5 + 0.5 * d.energy),
        1 + 0.1 * d.bass,
      ],
      b: [...v.r],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 900, size: [0.0018, 0.0055], opacity: 0.32, colors: ['glow', 'text'],
    speed: 0.8 * v.speed, lift: 0.35,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 9, size: [0.09, 0.22], opacity: 0.06, colors: ['accent', 'glow'], speed: 0.6 * v.speed,
  }),
};
