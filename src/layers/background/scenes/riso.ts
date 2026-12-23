// Risograf — two or three spot inks overprinted on paper: soft organic brush / blob shapes,
// slightly misregistered plates, heavy grain, ink starvation at the edges. Lo-fi, bedroom pop,
// indie, folk, tender / nostalgic lyrics, low-mid energy.
// Reference spirit: risograph poster studios (Rapapawn's Mundo Prestigio prints) and Hiromu
// Oka's pseudo-riso animation — the grain and the misregistration ARE the warmth; the inks are
// a little louder than life (fluoro), but still the cover's own colours.
// Paper: on a light-ish palette the inks multiply onto a paper tone (paper ≤ the background
// ceiling, so the text contrast rule holds); on a dark palette the ground is the deep colour
// and the inks are printed light onto it (like riso on black stock). Chosen by the palette's
// ceiling lightness, blended — never a jump.
// Reaction: plates jitter by a pixel or two on every beat (only on a locked grid); grain and
// paper tooth re-seed at 12 fps ("on twos"); the chorus lays the inks on thicker.
// Story (package 22): drum after drum. The verse is one ink on bare stock, the second and third drums join as
// the song grows; after the last chorus they leave again. Ink gathers round the word being sung.
// The plates slip on the snare, not on every beat.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x drift speed, y misregistration (screen heights), z ink density, w grain amount
// u_b: x/y seeds, z beat jitter (screen heights), w third-ink share
float blobs(vec2 p, float seed, float t) {
  float f = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 h = hash22(vec2(seed * 13.1 + fi, fi * 7.3 + seed));
    vec2 c = (h - 0.5) * vec2(1.9, 0.95)
           + 0.16 * vec2(sin(t * (0.3 + 0.2 * h.x) + fi * 2.1), cos(t * (0.23 + 0.2 * h.y) + fi * 1.3));
    float r = 0.27 + 0.18 * hash12(vec2(fi, seed * 3.7));
    vec2 d = (p - c) * vec2(1.0, 1.0 + 0.5 * h.y);
    f += exp(-dot(d, d) / (r * r));
  }
  // brush wobble at the edges
  return f + 0.28 * fbm3(p * 2.4 + seed * 5.0);
}

// riso coverage: soft field → grainy, starved edge (stochastic threshold), mottled solid
float ink(float field, float lo, float grain, float mottle, float amount) {
  float soft = smoothstep(lo, lo + 0.2, field);
  float c = smoothstep(grain * 0.75, grain * 0.75 + 0.25, soft);
  return c * (1.0 - amount * 0.16 * mottle);
}

// Stage 6D, light-paper polarity: a real riso print — warm off-white stock, two or three
// fluoro-leaning spot inks at full density multiplied over each other (the overlap is the third
// colour), paper tooth showing through the ink. Every tone stays at or above paperFloorL(), the
// paper ceiling the dark lyric ink is contrast-checked against (an overprint is soft-clamped).
vec3 risoPaper(vec3 cov, float dens, vec3 i1, vec3 i2, vec3 i3, float tooth, float grain) {
  float fl = paperFloorL();
  vec3 paperLab = vec3(max(0.955, fl + 0.12), 0.004, 0.016);
  vec3 paper = oklabToLinear(paperLab);
  // inks: cover hues, riso chroma (fluoro-ish, never grey), lightness spread so they read apart
  vec3 k1 = inkAt(i1, max(fl + 0.05, 0.68), 0.13);
  vec3 k2 = inkAt(i2, max(fl + 0.12, 0.8), 0.11);
  vec3 k3 = inkAt(i3, max(fl + 0.08, 0.74), 0.08);
  k1.yz *= clamp(0.2 / max(length(k1.yz), 1e-3), 1.0, 1.5);
  k2.yz *= clamp(0.17 / max(length(k2.yz), 1e-3), 1.0, 1.5);
  vec3 pp = max(paper, vec3(1e-4));
  vec3 t1 = clamp(oklabToLinear(k1) / pp, 0.0, 1.0);
  vec3 t2 = clamp(oklabToLinear(k2) / pp, 0.0, 1.0);
  vec3 t3 = clamp(oklabToLinear(k3) / pp, 0.0, 1.0);
  // full, flat ink density with a short grainy (starved) edge — a drum print, not an airbrush;
  float d1 = smoothstep(0.16, 0.42, cov.x) * dens, d2 = smoothstep(0.16, 0.42, cov.y) * dens, d3 = 0.85 * smoothstep(0.2, 0.46, cov.z) * dens;
  vec3 col = paper * mix(vec3(1.0), t3, d3) * mix(vec3(1.0), t1, d1) * mix(vec3(1.0), t2, d2);
  // paper tooth: light specks where the drum skipped, inside the ink only
  float skip = step(0.86, grain) * max(d1, d2) * 0.5;
  col = mix(col, paper, skip);
  vec3 lab = linearToOklab(max(col, vec3(0.0)));
  lab.x *= 0.975 + 0.025 * tooth;
  // soft max against the floor (overprints darken towards it, never below)
  float m = fl + 0.015, k = 0.05;
  lab.x = 0.5 * (lab.x + m + sqrt((lab.x - m) * (lab.x - m) + k * k));
  return oklabToLinear(lab);
}

vec3 sceneColor(vec2 p) {
  float t = u_travel * 0.04 * u_a.x;
  float st = stepTime();
  // grain / tooth on the paper (moves with the paper, re-seeded on twos)
  vec2 gp = floor(p * 520.0);
  float grain = hash12(gp + fract(st * 0.37) * 911.0);
  float mottle = smoothstep(-0.1, 0.4, gnoise(p * 70.0 + st * 3.1));
  float tooth = hash12(gp * 0.5 + 17.0 + fract(st * 0.21) * 577.0);

  // plate offsets: fixed per song (misregistration) + a tiny new jitter on every beat
  float jk = u_beatLocked > 0.5 ? floor(u_beat * 0.5) : floor(u_time * 0.75);
  vec2 j1 = (hash22(vec2(jk, 1.0) + u_b.xy) - 0.5) * u_b.z;
  vec2 j2 = (hash22(vec2(jk, 2.0) + u_b.yx) - 0.5) * u_b.z;
  vec2 o1 = vec2(u_a.y, -0.6 * u_a.y) + j1;
  vec2 o2 = vec2(-0.7 * u_a.y, u_a.y) + j2;

  // user (8 Dec 2026): no box cut out behind the lyric — the print stays even; inks stay under
  // the ceiling (dark) / above the paper floor (light), so the lyric keeps its contrast
  float dens = u_a.z;
  float g = u_a.w;
  // plate 2 shares plate 1's layout seed with a shift, so the inks overlap (overprint colour)
  float voice = 0.3 * wordGlow(p, 0.2) + 0.45 * wordWake(p, 0.3, 1.2);
  float two = smoothstep(0.12, 0.5, TIDE + 0.25 * AGE) * (1.0 - 0.8 * TURN);
  float three = smoothstep(0.45, 0.8, TIDE);
  float r1 = ink(blobs(p + o1, u_b.x * 10.0, t) + voice, 0.55, grain * g, mottle, 1.0);
  float r2 = ink(blobs(p * 0.92 + o2 + vec2(0.22, -0.1), u_b.x * 10.0, t * 0.85), 0.5, hash12(gp + 3.3) * g, 1.0 - mottle, 1.0);
  float r3 = ink(blobs(p * 1.3 - o1, u_b.y * 7.0 + 9.0, t * 1.2), 1.0 - 0.4 * u_b.w, hash12(gp + 7.7) * g, mottle, 1.0);
  r2 *= two;
  r3 *= three;
  float c1 = r1 * dens, c2 = r2 * dens, c3 = r3 * dens;

  // inks: the cover's accent / glow / mid pushed towards riso fluoro (more chroma); a cover
  // with little hue variety gets its second ink by a hue turn of the first (same family)
  vec3 cl = ceilLab();
  vec3 i1 = vec3(u_accentLab.x, u_accentLab.yz * 1.45);
  vec3 i2 = vec3(u_glowLab.x, u_glowLab.yz * 1.35);
  vec3 i3 = vec3(u_midLab.x, u_midLab.yz * 1.3);
  if (hueDist(i1, i2) < 0.5 || length(i2.yz) < 0.03) i2 = vec3(i2.x, hueRot(length(i1.yz) > 0.02 ? i1.yz : i2.yz, 0.75));

  // (a) light paper, multiplied inks
  vec3 paperLab = vec3(cl.x * 0.96, cl.yz * 0.3 + vec2(0.004, 0.012));
  vec3 paper = oklabToLinear(paperLab);
  vec3 pp = max(paper, vec3(1e-4));
  vec3 t1 = clamp(oklabToLinear(inkAt(i1, min(i1.x, paperLab.x * 0.72), 0.1)) / pp, 0.0, 1.0);
  vec3 t2 = clamp(oklabToLinear(inkAt(i2, min(i2.x, paperLab.x * 0.82), 0.09)) / pp, 0.0, 1.0);
  vec3 t3 = clamp(oklabToLinear(inkAt(i3, min(i3.x, paperLab.x * 0.6), 0.04)) / pp, 0.0, 1.0);
  vec3 onPaper = paper * mix(vec3(1.0), t1, c1) * mix(vec3(1.0), t2, c2) * mix(vec3(1.0), t3, c3);
  onPaper *= 0.93 + 0.07 * tooth;

  // (b) dark stock: opaque light inks well above the ground (≥ 0.18 L), under the ceiling;
  // where two inks overlap they overprint into a darker mixed third colour, like real riso
  float gL = groundFor(u_deepLab.x * 0.95, 0.24, 0.95);
  vec3 groundLab = vec3(gL, u_deepLab.yz);
  vec3 l1 = inkAt(i1, clamp(max(i1.x, gL + 0.24), gL + 0.24, cl.x * 0.95), 0.1);
  vec3 l2 = inkAt(i2, clamp(max(i2.x, gL + 0.2), gL + 0.2, cl.x * 0.9), 0.09);
  vec3 l3 = inkAt(i3, clamp(max(i3.x, gL + 0.12), gL + 0.12, cl.x * 0.8), 0.04);
  vec3 over = vec3(min(l1.x, l2.x) * 0.82, (l1.yz + l2.yz) * 0.62);
  vec3 lab = groundLab;
  lab = mix(lab, l3, c3 * 0.8);
  lab = mix(lab, l1, c1);
  lab = mix(lab, mix(l2, over, c1), c2);
  lab.x *= 0.9 + 0.1 * tooth;
  vec3 onDark = oklabToLinear(lab);

  float light = smoothstep(0.44, 0.56, cl.x);
  vec3 col = mix(onDark, onPaper, light);
  if (u_paper > 0.0) col = mix(col, risoPaper(vec3(r1, r2, r3), min(1.0, u_a.z), i1, i2, i3, tooth, grain), u_paper);
  return col;
}
`;

export const risoScene: SceneDef = {
  meta: { id: 'riso', label: 'Risograf', mood: 'lo-fi, bedroom pop, indie, folk, şefkatli, nostaljik', resolution: 0.5, rtMax: 1800, fog: 0.6, paperNative: true, families: ['editorial', 'dreamy'] },
  fragment,
  params(d, v) {
    return {
      a: [
        v.speed * (0.5 + 0.3 * d.level),
        0.0035 + 0.0025 * v.r[2],
        0.72 + 0.28 * d.level + 0.06 * d.bass,
        0.85 + 0.15 * d.energy,
      ],
      b: [v.r[0], v.r[1], 0.0022 * (1 - 0.7 * d.calm), v.r[3]],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 220, size: [0.0018, 0.0045], opacity: 0.14, colors: ['glow', 'mid'], speed: 0.6 * v.speed, lift: 0.2,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 4, size: [0.08, 0.16], opacity: 0.03, colors: ['accent', 'glow'], speed: 0.4 * v.speed,
  }),
};
