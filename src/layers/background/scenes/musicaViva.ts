// Ritim kompozisyonu — the bar as geometry on a strict grid: concentric arc bands whose widths
// double outwards, each band an arc cut to a length and turned to an angle that come from the
// bar; the band that moved in this bar is the coloured one; beside them a small 4 × 4 field of squares that IS the count — one square per beat, four
// bars to a field. Two or three flat inks. Nothing glides: once per bar one band jumps to its
// new angle, on every beat one more square is inked.
// Reference: Josef Müller-Brockmann's concert posters for the Zürich Tonhalle (the Beethoven
// poster of 1955, the musica viva series, 1957–71): music as measured proportion — arcs in a
// geometric progression, everything on the grid, no ornament. (Experimental Jetset carry the
// same discipline into today's music posters.)
// The lyric's box never punches a hole in the poster: an arc is made of 32nds of a turn, and the
// pieces the lyric touches step back to a whisper above the ground, cut along the radii.
// Pure function of the beat clock (song time without a grid): seek-safe, nothing accumulates.
// Story (package 22): a score being written. Two rings in the first verse, all six at the song's height; each
// arc grows to its length. A hero word is played: the pieces of the arcs light up in colour as its
// wave crosses them.
import type { SceneDef } from './types';

/** grid cells per screen height */
export const VIVA_GRID = 12;
export const VIVA_RINGS = 6;

const fragment = /* glsl */ `
// u_a: x bar clock (bars, fractional), y beat clock, z arc centre x, w arc centre y
// u_b: x/y seeds, z first ring inner radius, w count-field side (−1 | 1)
vec3 sceneColor(vec2 p) {
  float top = ceilLab().x;
  float gL = groundFor(mix(u_deepLab.x, u_midLab.x, 0.35), 0.26, 1.0);
  vec3 ground = vec3(gL, mix(u_deepLab.yz, u_midLab.yz, 0.5) * 0.7);
  vec3 inkA = vec3(min(top * 1.0, gL + 0.3), u_glowLab.yz * 0.35);                    // the "white"
  vec3 inkB = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.3), clamp(max(u_accentLab.x, gL + 0.2), gL + 0.2, top * 0.98), 0.1);
  // Stage 6D light paper: the poster itself — white stock, black, one colour
  ground = mix(ground, vec3(0.94, ceilLab().yz * 0.08 + vec2(0.002, 0.012)), u_paper);
  inkA = mix(inkA, vec3(0.14, u_deepLab.yz * 0.3), u_paper);
  inkB = mix(inkB, inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.4), 0.6, 0.14), u_paper);

  float G = float(${VIVA_GRID});
  float bar = floor(u_a.x);
  vec2 c = u_a.zw;
  vec2 d = p - c;
  float r = length(d);
  float ang = atan(d.y, d.x) / 6.2831853 + 0.5;      // 0..1
  float aw = max(fwidth(d.x) / max(r * 6.2831853, 1e-3), 1e-6);
  float white = topAt(p, 0.8);                        // the poster's white, as light as the words allow
  float recess = gL + 0.055;                          // a piece under the words steps back to this
  vec3 lab = ground;
  // rings: widths in a geometric progression (each √2 wider), half a grid unit between them
  float r0 = u_b.z;
  for (int i = 0; i < ${VIVA_RINGS}; i++) {
    float fi = float(i);
    float w = 0.052 * pow(1.41421356, fi);
    float r1 = r0 + w;
    if (r > r0 - 0.01 && r < r1 + 0.01) {
      // ring i takes a new state in the bars ≡ i (mod rings): one ring moves per bar
      float st = floor((bar + float(${VIVA_RINGS}) - fi) / float(${VIVA_RINGS}));
      vec2 h = hash22(vec2(fi * 3.7 + 1.0, st) + u_b.xy * 23.0);
      // angles in 32nds of a turn (11.25°, the poster's own step); the wide rings are cut shorter
      float a0 = floor(h.x * 32.0) / 32.0;
      float full = 7.0 + floor(h.y * (15.0 - 1.6 * fi));
      float grow = i < 2 ? 1.0 : smoothstep(0.1 * (fi - 1.0), 0.1 * (fi - 1.0) + 0.16, TIDE + 0.2 * AGE);
      float len = floor(full * grow * (1.0 - 0.6 * TURN)) / 32.0;
      float da = fract(ang - a0);
      float band = aastep(r0, r) * (1.0 - aastep(r1, r));
      float inArc = min(smoothstep(-aw, aw, da), 1.0 - smoothstep(len - aw, len + aw, da));
      // each 32nd of the arc is one piece
      float ja = (floor(ang * 32.0) + 0.5) / 32.0;
      // the same tone everywhere: nothing steps back behind the words (package 13)
      float clear = 1.0;
      vec2 pc = c + 0.5 * (r0 + r1) * vec2(cos((ja - 0.5) * 6.2831853), sin((ja - 0.5) * 6.2831853));
      float played = step(0.3, wordRings(pc, 0.7, 0.1) + 0.45 * wordGlow(pc, 0.1));
      // the ring that moved in this bar is the coloured one
      float now = step(abs(fi - mod(bar, float(${VIVA_RINGS}))), 0.5);
      now = max(now, played);
      vec3 ink = mix(vec3(white, inkA.yz), vec3(max(inkB.x, min(u_accentLab.x, topAt(p, 0.68))), inkB.yz * 1.1), now);
      ink.x = mix(recess, ink.x, clear);
      ink.yz *= mix(0.6, 1.0, clear);
      vec3 pInk = mix(mix(ground, inkA, 0.12), mix(inkA, inkB, now), clear);
      lab = mix(lab, mix(ink, pInk, u_paper), band * inArc);
    }
    r0 = r1 + 0.4 / G;
  }

  // the count: 4 × 4 squares, one per beat; inked up to the beat that is playing, the current one in colour
  float side = u_b.w;
  vec2 fo = vec2(side * (u_halfSize.x / 1.08 - 5.5 / G), -0.5 + 1.5 / G);
  vec2 fq = (p - fo) * G;                               // grid units from the field's corner
  vec2 fi2 = floor(fq);
  vec2 ff = fract(fq);
  float inField = step(0.0, fi2.x) * step(fi2.x, 3.0) * step(0.0, fi2.y) * step(fi2.y, 3.0);
  float beatIdx = floor(mod(u_a.y, 16.0));
  float idx = (3.0 - fi2.y) * 4.0 + fi2.x;              // reads left→right, top→bottom
  float sq = aastep(0.14, ff.x) * (1.0 - aastep(0.86, ff.x)) * aastep(0.14, ff.y) * (1.0 - aastep(0.86, ff.y));
  float rim = sq * (1.0 - aastep(0.2, ff.x) * (1.0 - aastep(0.8, ff.x)) * aastep(0.2, ff.y) * (1.0 - aastep(0.8, ff.y)));
  float on = step(idx, beatIdx);
  float now = step(abs(idx - beatIdx), 0.5);
  // the count is read as one field: it shows whole or not at all
  float fieldFree = mix(1.0, smoothstep(0.0, 0.03, textBoxSdf(fo + 2.0 / G, 2.0 / G + 0.01)), u_text);
  vec3 cnt = mix(inkA, inkB, now);
  lab = mix(lab, cnt, inField * fieldFree * mix(rim, sq, on));

  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  return oklabToLinear(lab);
}
`;

const snap = (x: number) => Math.round(x * VIVA_GRID) / VIVA_GRID;

export const musicaVivaScene: SceneDef = {
  meta: {
    id: 'musica-viva', label: 'Ritim kompozisyonu', mood: 'caz, klasik-crossover, minimal techno, math-rock; ölçünün haritası', resolution: 0.6, rtMax: 2048,
    fog: 0.2, paperNative: true, families: ['editorial', 'kinetic'],
    cut: { key: (p) => Math.floor(p.a[0]), delta: 0.04 },
  },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    // without a grid: 2 beats a second of song time
    const beat = locked ? d.beat : d.time * 2;
    const half = d.aspect * 0.5;
    // the arcs' centre: a grid point in the free side of the section's lyric box
    const tb = d.textBoxSection;
    const side = tb[0] > 0.08 ? -1 : tb[0] < -0.08 ? 1 : v.r[0] < 0.5 ? -1 : 1;
    const cx = snap(side * half * (0.52 + 0.2 * v.r[1]));
    const cy = snap((v.r[2] - 0.5) * 0.5 + (tb[1] > 0 ? -0.12 : 0.12));
    return {
      a: [beat / 4, beat, cx, cy],
      b: [v.r[1], v.r[3], 1 / VIVA_GRID, -side],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.001, 0.0025], opacity: 0.04, colors: ['glow', 'text'], speed: 0.2 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.03, colors: ['text', 'glow'], speed: 0.5,
  }),
};
