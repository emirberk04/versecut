// Kelime haritası — the lyrics as a city plan: a plane cut into plots by streets, every plot one
// flat colour of the cover and one word of the song, lettered to fill its plot. The camera
// drifts slowly over the map; at a section cut the plots are re-painted in one go (the streets
// and the words stay — it is the same city).
// Reference: Stanley Donwood's painting for Radiohead's Hail to the Thief (2003) — road-sign
// words in blocks of sign-paint colour, laid out like a map of Los Angeles — and behind it
// Paula Scher's hand-lettered Maps. Type as territory: read one plot and it is a word, step back
// and it is a town.
// The plan: streets on a slightly turned grid; double-height bands hold either two rows of plots
// or one row of tall ones, every band is split twice at seeded places, so no two plots match.
// Colours: five flat inks from the cover (deep, mid, accent, glow and the accent turned 0.9 rad),
// all under the ceiling; the word takes the ink furthest from its plot. Nothing is
// painted out behind the lyric (package 13): every ink is under the ceiling.
// Story (package 22): a city through a night. A few lit blocks in the first verse, the whole town in the chorus;
// they go out again at the end. The blocks round the word being sung light up, plot by plot.
import type { SceneDef } from './types';
import { sectionState } from './titleList';
import { buildWordMapTexture, prepareWordMap } from './wordMapText';

const fragment = /* glsl */ `
// u_a: x paint state (section), y band height (screen heights), z street width, w map angle
// u_b: x/y seeds, z pan (travel), w word strength
// u_texInfo: x cols, y rows, z cell aspect
vec3 mapInk(float idx, float top, float gL) {
  if (idx < 0.5) return vec3(max(0.05, gL - 0.02), u_deepLab.yz * 1.2);
  if (idx < 1.5) return inkAt(u_midLab, clamp(max(u_midLab.x, gL + 0.12), gL + 0.12, top * 0.95), 0.04);
  if (idx < 2.5) return inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.2), clamp(max(u_accentLab.x, gL + 0.18), gL + 0.18, top), 0.08);
  if (idx < 3.5) return inkAt(u_glowLab, min(top * 1.02, max(u_glowLab.x, gL + 0.26)), 0.05);
  vec3 c = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.1), clamp(u_accentLab.x - 0.06, gL + 0.1, top * 0.9), 0.07);
  c.yz = hueRot(c.yz, 0.9);
  return c;
}

vec3 sceneColor(vec2 p) {
  float top = ceilLab().x;
  float gL = groundFor(u_deepLab.x * 0.7, 0.26, 1.0);
  vec3 street = vec3(gL, u_deepLab.yz * 0.6);

  // the map plane: turned a little, panned slowly
  vec2 m = rot2(p, u_a.w) + vec2(u_b.z * 0.011, u_b.z * 0.004) + u_b.xy * 7.0;
  float H = u_a.y;
  // bands of height 2H: one tall row or two rows
  float band = floor(m.y / (2.0 * H));
  float fyb = fract(m.y / (2.0 * H));
  float tall = step(0.62, hash12(vec2(band, 5.5) + u_b.xy * 3.0));
  float rowInBand = tall > 0.5 ? 0.0 : floor(fyb * 2.0);
  float rowH = tall > 0.5 ? 2.0 * H : H;
  float y0 = (band * 2.0 + rowInBand) * H;
  float row = band * 2.0 + rowInBand;
  // a row is cut into segments, each split twice at seeded places → four plots of unequal width
  float seg = H * (5.5 + 3.0 * hash12(vec2(row, 1.3) + u_b.yx));
  float xs = m.x + hash12(vec2(row, 9.9)) * seg;
  float si = floor(xs / seg);
  float fx = fract(xs / seg);
  vec2 hs = hash22(vec2(si, row) + u_b.xy * 11.0);
  float s1 = 0.36 + 0.28 * hs.x;
  float lo = 0.0, hi = 1.0, id = 0.0;
  if (fx < s1) { hi = s1; } else { lo = s1; id = 2.0; }
  float s2 = mix(lo, hi, 0.34 + 0.32 * (id < 1.0 ? hs.y : fract(hs.y * 7.3)));
  if (fx < s2) { hi = s2; } else { lo = s2; id += 1.0; }
  vec2 pid = vec2(si * 4.0 + id, row);
  // plot rectangle in map units
  vec2 bmin = vec2((si + lo) * seg, y0);
  vec2 bsz = vec2((hi - lo) * seg, rowH);
  vec2 q = (vec2(xs, m.y) - bmin) / bsz;           // 0..1 in the plot
  // streets: a gap around every plot (some avenues wider)
  float g = u_a.z * (1.0 + 1.2 * step(0.8, hash12(vec2(row, 77.0))));
  vec2 e = min(q, 1.0 - q) * bsz;
  float plot = aastep(g, min(e.x, e.y));

  // paint: the plot's colour of this section, the word in the ink furthest from it
  vec2 hc = hash22(pid * 1.37 + vec2(u_a.x * 3.1, u_a.x * 1.7) + u_b.yx * 5.0);
  float ci = floor(hc.x * 5.0);
  vec3 col = mapInk(ci, top, gL);
  vec3 wcol = col.x > gL + 0.17 ? vec3(max(0.04, gL - 0.04), u_deepLab.yz) : mapInk(3.0, top, gL);
  // the word fills its plot (cell stretched within reason, letterboxed beyond)
  float cellN = floor(hash12(pid + u_b.xy * 19.0) * u_texInfo.x * u_texInfo.y);
  vec2 cxy = vec2(mod(cellN, u_texInfo.x), floor(cellN / u_texInfo.x));
  float asp = (bsz.x / bsz.y) / u_texInfo.z;       // plot aspect relative to the cell's
  vec2 fit = vec2(clamp(asp, 0.55, 1.8) / asp, 1.0);
  if (asp < 0.55) fit = vec2(1.0, asp / 0.55);
  vec2 wq = (q - 0.5) / (fit * 0.84) + 0.5;
  float win = step(0.0, wq.x) * step(wq.x, 1.0) * step(0.0, wq.y) * step(wq.y, 1.0);
  vec2 uv = (cxy + vec2(clamp(wq.x, 0.01, 0.99), 1.0 - clamp(wq.y, 0.02, 0.98))) / u_texInfo.xy;
  uv.y = 1.0 - uv.y;
  float glyph = texture2D(u_tex, uv).r * win * u_b.w;
  // sign paint: a little brush unevenness inside a plot
  col.x += gnoise(vec2(xs * 3.0, m.y * 38.0) + pid) * 0.012;
  vec3 lab = mix(col, wcol, glyph);
  // plots under the lyric are painted out (decided per plot, at its centre)
  vec2 pc = rot2((bmin + 0.5 * bsz) - vec2(hash12(vec2(row, 9.9)) * seg, 0.0) - vec2(u_b.z * 0.011, u_b.z * 0.004) - u_b.xy * 7.0, -u_a.w);
  float awake = smoothstep(-0.03, 0.05, (0.2 + 0.25 * AGE + 0.9 * TIDE) * (1.0 - 0.85 * TURN) - hash12(pid + 71.0));
  float said = clamp(0.9 * wordGlow(pc, 0.12) + 1.1 * wordRings(pc, 0.6, 0.09), 0.0, 1.0);
  lab = mix(mix(vec3(gL + 0.035, street.yz), lab, 0.28), lab, max(awake, said));
  lab = mix(lab, mix(mapInk(2.0, top, gL), vec3(gL, u_deepLab.yz), glyph), said * 0.85);
  lab = mix(street, lab, plot);
  return oklabToLinear(lab);
}
`;

export const wordMapScene: SceneDef = {
  meta: {
    id: 'word-map', label: 'Kelime haritası', mood: 'alternatif, rap, kentsel / politik sözler; yer, yol, şehir', resolution: 0.6, rtMax: 2048,
    fog: 0.2, families: ['editorial', 'raw'],
    cut: { key: (p) => p.a[0], delta: 0.1 },
  },
  fragment,
  params(d, v) {
    return {
      a: [sectionState(d), 0.105 + 0.03 * v.r[0], 0.0045, (v.r[1] - 0.5) * 0.3],
      b: [v.r[2], v.r[3], d.travel * v.speed, 0.92],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 40, size: [0.0012, 0.003], opacity: 0.05, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 4, size: [0.002, 0.005], opacity: 0.06, colors: ['text', 'glow'], speed: 0.6,
  }),
  texture: buildWordMapTexture,
  prepareTexture: (input) => { prepareWordMap(input); },
};
