// Dither — a two-ink ordered (Bayer 8×8) dither of a hidden soft scene: a lit sphere, a low
// horizon glow and a slow light patch. Cold, melancholic, minimal electronic, post-punk, synth,
// literary / introspective lyrics.
// Reference spirit: Lucas Pope's Return of the Obra Dinn and its lesson — a dither only works
// if it does NOT swim under motion. Every dither cell is pinned to the scene plane (p), the
// hidden scene and the threshold are evaluated once per cell (at its centre), and each cell is
// drawn as a crisp square with an antialiased hairline gap; so a camera move or zoom moves the
// pattern like a printed sheet instead of re-dithering it every frame.
// Reaction: bass shifts the threshold (the image brightens / darkens, the pattern never
// jitters); the section cuts the layout hard (sphere side + light direction swap at the chorus).
// Behind the lyric nothing is cut out: the dots run on, their inks stay under the palette ceiling.
// Story (package 22): a lunar month. The sphere is a thin crescent in the first verse and fills to a full moon
// in the chorus, almost dark in the bridge; it sets after the last chorus. The voice is written into
// the pixels: a wave of them leaves every hero word.
import { sideAwayFrom } from '../textBox';
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x cell size (screen heights), y threshold shift, z light angle (rad), w sphere side ±1
// u_b: x/y seeds, z sphere radius, w second-ink share
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

// x: light amount (dark stock, light dots); y: ink amount on light paper (Stage 6D) — the same
// sphere drawn the way a print shades it: ink in the shadow side, a cast shadow, a soft horizon
vec2 hidden(vec2 c) {
  float side = u_a.w;
  vec2 halfS = u_halfSize / 1.08;
  vec2 sc = vec2(side * halfS.x * 0.52, 0.06 + 0.1 * (u_b.y - 0.5) - 0.62 * TURN);
  float R = u_b.z;
  vec2 d = (c - sc) / R;
  float r2 = dot(d, d);
  vec3 L = normalize(vec3(cos(u_a.z), sin(u_a.z), mix(-0.75, 1.5, smoothstep(0.0, 0.85, TIDE))));
  float v = 0.0, k = 0.0;
  float horizon = smoothstep(0.1, -0.55, c.y) * (0.6 + 0.4 * gnoise(vec2(c.x * 1.2 + u_b.y * 9.0, 0.0)));
  float lpatch = smoothstep(0.0, 0.5, fbm3(c * 1.1 + vec2(u_travel * 0.01, 0.0) + u_b.xy * 20.0));
  if (r2 < 1.0) {
    vec3 n = vec3(d, sqrt(1.0 - r2));
    float lit = max(0.0, dot(n, L));
    v = (0.08 + 0.92 * lit) * smoothstep(1.0, 0.96, r2);
    k = 0.06 + 0.86 * pow(1.0 - lit, 1.3);
  } else {
    // soft halo around the sphere + a low horizon glow + a slow light patch
    v = 0.18 * exp(-(sqrt(r2) - 1.0) * 3.0);
    v += 0.32 * horizon;
    v += 0.22 * lpatch;
    // on paper: the sphere's cast shadow on the ground (away from the light) + a light ground tone
    vec2 sd = (c - sc + 0.55 * R * vec2(cos(u_a.z), sin(u_a.z))) / (R * vec2(1.25, 0.5));
    k = 0.5 * exp(-dot(sd, sd) * 1.6) * smoothstep(0.3, -0.2, c.y - sc.y + R);
    k += 0.2 * horizon + 0.12 * lpatch;
  }
  return vec2(v, k);
}

vec3 sceneColor(vec2 p) {
  float cell = u_a.x;
  vec2 g = p / cell;
  vec2 id = floor(g);
  vec2 f = fract(g);
  vec2 cc = (id + 0.5) * cell;
  // per cell: hidden tone, the same everywhere: no opening behind the lyric (even a soft one read as a
  // dark panel in quiet grey sections); the inks stay under the ceiling, meta.textScrim does the rest
  vec2 hv = hidden(cc);
  float v = mix(hv.x, hv.y, u_paper) + u_a.y;
  v += 0.38 * wordGlow(cc, 0.16) + 0.6 * wordRings(cc, 0.5, 0.06);
  float b = bayer8(id);
  float ink1 = step(b, clamp(v * 1.25, 0.0, 1.0));
  float ink2 = step(b, clamp((v - 0.62) * 2.0, 0.0, 1.0)) * u_b.w;
  // crisp square pixel with a hairline gap (antialiased, so it never crawls)
  vec2 e = abs(f - 0.5);
  float sq = 1.0 - aastep(0.44, max(e.x, e.y));
  // fade the pixel grid to its average when the cells get too small to resolve
  float w = fwidth(g.x);
  float on1 = mix(ink1 * sq, clamp(v * 1.25, 0.0, 1.0) * 0.8, smoothstep(0.25, 0.5, w));
  float on2 = mix(ink2 * sq, clamp((v - 0.62) * 2.0, 0.0, 1.0) * u_b.w * 0.8, smoothstep(0.25, 0.5, w));

  float gL = groundFor(u_deepLab.x * 0.85, 0.24, 0.96);
  vec3 ground = vec3(gL, u_deepLab.yz * 0.8);
  vec3 i1 = inkAt(mix(u_midLab, u_glowLab, 0.4), clamp(max(u_midLab.x, gL + 0.18), gL + 0.18, ceilLab().x * 0.9), 0.02);
  vec3 i2 = inkAt(u_glowLab, clamp(max(u_glowLab.x, gL + 0.26), gL + 0.26, ceilLab().x * 0.95), 0.03);
  vec3 lab = mix(ground, i1, on1);
  lab = mix(lab, i2, on2);
  // Stage 6D, light paper: dark ink pixels on white stock (the Obra Dinn print polarity); the
  // second ink is a deeper cover-coloured tone in the densest shadow
  if (u_paper > 0.0) {
    vec3 P = vec3(0.95, ceilLab().yz * 0.08 + vec2(0.003, 0.012));
    vec3 k1 = inkAt(u_deepLab, 0.3, 0.03);
    vec3 k2 = inkAt(mix(u_midLab, u_accentLab, 0.5), 0.5, 0.09);
    vec3 pl = mix(P, k2, on2 * 0.9);
    pl = mix(pl, k1, on1 * (1.0 - 0.5 * on2));
    lab = mix(lab, paperGuard(pl, p), u_paper);
  }
  return oklabToLinear(lab);
}
`;

export const ditherScene: SceneDef = {
  meta: { id: 'dither', label: 'Dither (1-bit)', mood: 'soğuk, melankolik, minimal elektronik, post-punk, synth, içe dönük', resolution: 0.75, rtMax: 2400, fog: 0.5, paperNative: true, families: ['raw', 'neon'],
    light: (d, p) => [p.a[3] * d.aspect * 0.26, 0.06, 0.2 + 0.5 * d.story.tide] },
  fragment,
  params(d, v) {
    const layout = d.warm > 0.5 ? 1 : 0;
    return {
      a: [
        1 / (110 + 30 * v.r[2]),
        0.07 * d.bass + 0.04 * (d.level - 0.5),
        (layout ? 2.4 : 0.7) + 0.6 * v.r[3] + d.travel * 0.004,
        sideAwayFrom(d.textBoxSection, (layout === 1) !== (v.r[0] > 0.5) ? 1 : -1),
      ],
      b: [v.r[0], v.r[1], 0.27 + 0.08 * v.warp, 0.5 + 0.5 * d.level],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 60, size: [0.0015, 0.003], opacity: 0.06, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 10, size: [0.003, 0.005], opacity: 0.12, colors: ['text', 'glow'], speed: 1,
  }),
};
