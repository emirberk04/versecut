// Izgara şekilleri — five big flat shapes on a 16-unit grid: squares, circles and spiky stars,
// each snapped to the grid, each one ink of the cover; where two overlap a third, darker ink
// appears (an overprint). Once per bar ONE shape changes — its kind, size or place — in three
// stepped frames (on twos), the others hold still.
// Reference: the generative identity of Spotify Wrapped (2022–23; Rasmus Wängelin's team with
// Hornet, Brandon Borges, Vucko): shapes on a strict grid morphing to the listener's data.
// Only the principle is taken — a grid, a few primitives, one change at a time; no brand colour,
// typeface or layout is copied (every ink comes from the cover).
// Differs from metaball (bouncing, merging blobs) and cut-paper (fibre, shadow): these are flat
// vector plates that never touch softly. Shapes slide clear of the lyric's box.
// Story (package 22): a party arriving. Two plates in the first verse, five in the chorus, one left at the
// end. A hero word knocks: every plate swells for a moment.
import type { SceneDef } from './types';

export const WRAPPED_GRID = 16;
export const WRAPPED_SHAPES = 5;

const fragment = /* glsl */ `
// u_a: x bar clock (fractional), y morph progress of the changing shape (0, 1/3, 2/3, 1), z grid unit, w paint state
// u_b: x/y seeds, z spike depth, w unused
// shape i in state st: xy centre (grid-snapped), z radius (grid units), w kind 0 square 1 circle 2 star
vec4 wrapShape(float i, float st, vec2 halfS) {
  vec2 h = hash22(vec2(i * 7.3 + 0.9, st * 1.9) + u_b.xy * 27.0);
  vec2 h2 = hash22(vec2(st * 3.3 + i * 2.1, i + 4.0) + u_b.yx * 11.0);
  float G = u_a.z;
  // two clusters, left and right, so plates lock into each other beside the words
  float sd = mod(i, 2.0) < 0.5 ? -1.0 : 1.0;
  vec2 c = vec2(sd * halfS.x * (0.6 + 0.34 * h.x), (h.y - 0.5) * 0.8);
  // the pattern repeats past the frame, so a camera following the words never runs out of it;
  // vertically the plates come along (whole grid steps)
  float P = floor(2.2 * halfS.x / G + 0.5) * G;
  c.x = nearCopy(floor(c.x / G + 0.5) * G, P);
  c.y = floor((c.y + followView(0.8).y) / G + 0.5) * G;
  float r = (3.0 + floor(h2.x * 3.0)) * G;
  return vec4(c, r, floor(h2.y * 3.0));
}
float wrapSd(vec2 q, float r, float kind) {
  if (kind < 0.5) return sdBox2(q, vec2(r * 0.88));
  if (kind < 1.5) return length(q) - r;
  float a = atan(q.y, q.x);
  float k = 0.5 + 0.5 * cos(a * 12.0);
  return length(q) - r * mix(1.0 - u_b.z, 1.0, k);
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float top = ceilLab().x;
  float gL = groundFor(mix(u_deepLab.x, u_midLab.x, 0.3), 0.24, 1.0);
  vec3 ground = vec3(gL, mix(u_deepLab.yz, u_midLab.yz, 0.5));
  vec3 inks[3];
  inks[0] = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.25), clamp(max(u_accentLab.x, gL + 0.2), gL + 0.2, top), 0.09);
  inks[1] = inkAt(u_glowLab, min(top * 1.02, max(u_glowLab.x, gL + 0.28)), 0.05);
  inks[2] = inkAt(u_midLab, clamp(max(u_midLab.x, gL + 0.12), gL + 0.12, top * 0.9), 0.05);
  if (hueDist(inks[0], inks[2]) < 0.5) inks[2].yz = hueRot(inks[2].yz, 0.8);
  // Stage 6D light paper: pale stock, the inks at print strength
  ground = mix(ground, vec3(0.94, ceilLab().yz * 0.1 + vec2(0.002, 0.012)), u_paper);

  float bar = floor(u_a.x);
  float moving = mod(bar, float(${WRAPPED_SHAPES}));
  vec3 lab = ground;
  float n = 0.0;
  for (int ii = 0; ii < ${WRAPPED_SHAPES}; ii++) {
    float i = float(ii);
    // shape i took its current state in the last bar ≡ i (mod shapes)
    float st = floor((bar - i) / float(${WRAPPED_SHAPES})) + u_a.w * 13.0;
    vec4 s1 = wrapShape(i, st, halfS);
    vec4 s = s1;
    float kindA = s1.w;
    float mixK = 1.0;
    if (abs(i - moving) < 0.5) {
      vec4 s0 = wrapShape(i, st - 1.0, halfS);
      mixK = u_a.y;
      s.xyz = mix(s0.xyz, s1.xyz, mixK);
      kindA = s0.w;
    }
    float come = i < 1.5 ? 1.0 - TURN * step(0.5, i) : smoothstep(0.1 * (i - 1.5), 0.1 * (i - 1.5) + 0.12, TIDE + 0.2 * AGE) * (1.0 - TURN);
    if (come <= 0.02) continue;
    s.z *= come * (1.0 + 0.1 * wordHit());
    s.xy = pushOutOfText(s.xy, vec2(s.z), 0.04);
    vec2 q = p - s.xy;
    float d = mix(wrapSd(q, s.z, kindA), wrapSd(q, s.z, s1.w), mixK);
    float cov = 1.0 - aastep(0.0, d);
    vec3 ink = inks[int(mod(i, 3.0))];
    // clear of the words a plate prints at full strength
    ink.x += topPushed(p, 0.74) - top;
    ink = mix(ink, inkAt(ink, mix(0.62, 0.8, mod(i, 2.0)), 0.12), u_paper);
    // overprint: a second plate over the first reads darker and more saturated
    vec3 over = vec3(min(lab.x, ink.x) * mix(0.82, 0.78, u_paper), mix(lab.yz, ink.yz, 0.5) * 1.15);
    lab = mix(lab, mix(ink, over, step(0.5, n)), cov);
    n = max(n, cov);
  }
  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  return oklabToLinear(lab);
}
`;

export const wrappedShapesScene: SceneDef = {
  meta: {
    id: 'wrapped-shapes', label: 'Izgara şekilleri', mood: 'pop, dance, k-pop, indie-pop; parlak, grafik, neşeli', resolution: 0.55, rtMax: 2048,
    fog: 0.2, paperNative: true, families: ['kinetic', 'editorial'],
    cut: { key: (p) => Math.floor(p.a[0]) * 4 + Math.round(p.a[1] * 3) + p.a[3] * 1000, delta: 0.05 },
  },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    const beat = locked ? d.beat : d.time * 2;
    const bar = beat / 4;
    // the change takes the bar's first half beat, in three held frames; calm: one cut
    const f = (bar - Math.floor(bar)) * 4 / 0.5;
    const step = d.calm > 0.5 ? 1 : Math.min(1, Math.floor(Math.min(1, f) * 3 + 1) / 3);
    return {
      a: [bar, step, 1 / WRAPPED_GRID, d.warm > 0.5 ? 1 : 0],
      b: [v.r[0], v.r[1], 0.16 + 0.1 * v.r[2], 0],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.0012, 0.003], opacity: 0.04, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 4, size: [0.002, 0.005], opacity: 0.05, colors: ['text', 'glow'], speed: 0.6,
  }),
};
