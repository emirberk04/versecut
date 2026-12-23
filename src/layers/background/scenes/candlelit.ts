// Mum ışığı — a dark hall and a long row of candles below the words: a few sharp, the rest lost
// in the shallow focus of a very fast lens; the plaster wall and its arch are lit by nothing
// else. As the song rises more of them are burning.
// Reference: John Alcott's photography for Kubrick's Barry Lyndon (1975) — interiors lit by
// candles only, through a Zeiss f/0.7 lens: paper-thin focus, light that dies within two metres —
// and Georges de La Tour's single-flame paintings. The occasion is Biggz's "dragon" film for
// Motive, shot in a castle with its own lighting crew (docs/genisletme-motive.md M10).
// How: every flame is a body (dark wick zone, hot belly, thin tip) that leans on a slow draught
// (0.3–1 Hz, never a flicker), and it is the light source: the wall's light is the sum of the
// burning flames' fall-offs, the wax glows through from the top. Off-focus candles are drawn as
// the lens would: wide soft ellipses.
// Reaction: the section level lights more candles (each comes up over its own share of the
// level), warmth lengthens the flames; bass only leans the draught. Seek-safe, no state.
// Colour: the light is the cover's accent / glow leaned well towards the colour of a
// flame (a blue candle reads as a screen, and half way between the two is grey); the hall is the cover's deep.
// Story (package 22): a vigil. The candles burn down all song long; a few are lit in the first verse, all of
// them in the chorus, and at the end they go out one after the other. The voice is breath: the
// flames lean away from the word being sung and flare after a hero word.
import type { SceneDef } from './types';

export const CANDLES_SHARP = 7;
export const CANDLES_SOFT = 9;

const fragment = /* glsl */ `
// u_a: x lit share 0..1, y flame height, z line of the candle tops (screen y), w draught
// u_b: x/y seeds, z arch centre x, w warm
float cdNoise(float i, float t) { return gnoise(vec2(i * 7.3 + u_b.x * 31.0, t)); }
// how well candle i (of n) burns at this level: its own threshold, a slow swell
float cdLit(float i, float n) {
  float k = fract(i * 0.618034 + u_b.y) * 0.92;
  float open = (u_a.x + 0.06) * (1.0 - 0.6 * TURN);
  return smoothstep(k - 0.02, k + 0.1, open) * (0.93 + 0.14 * cdNoise(i, u_time * 0.8));
}
// flame in its own box: q.y 0 at the wick … 1 at the tip. x body, y hot core, z the veil round it
vec3 cdFlame(vec2 q, float soft) {
  float y = clamp(q.y, 0.0, 1.0);
  float w = 0.34 * pow(y + 0.012, 0.52) * pow(1.0 - y, 0.82) + 0.004;
  float d = abs(q.x) - w;
  d = max(d, max(-q.y, q.y - 1.0));
  float body = 1.0 - smoothstep(-soft, soft, d);
  float core = body * smoothstep(0.0, -0.11, d) * smoothstep(0.1, 0.34, q.y) * (1.0 - smoothstep(0.62, 0.95, q.y));
  return vec3(body, core, exp(-max(length((q - vec2(0.0, 0.42)) * vec2(1.0, 0.72)) - 0.22, 0.0) * 4.2));
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  // the row has no end and stays at the foot of the picture when the camera follows the words
  float P = 2.3 * halfS.x;
  float line = u_a.z + followView(0.85).y;
  float top = topAt(p, 0.95);
  // light: the cover's, leaned towards a flame
  vec2 amber = vec2(0.035, 0.105);
  vec2 hueHot = mix(u_glowLab.yz, amber, 0.62);
  vec2 hueMid = mix(u_accentLab.yz * 1.1, amber, 0.66);

  // ---- light on the wall: sum of the flames
  float lit = 0.0;
  float back = 0.0;       // soft candles: flame discs
  float backVeil = 0.0;
  float wax = 0.0;
  for (int ii = 0; ii < ${CANDLES_SOFT}; ii++) {
    float i = float(ii);
    vec2 h = hash22(vec2(i * 3.7 + 1.3, u_b.x * 17.0));
    float L = cdLit(i + 20.0, ${CANDLES_SOFT.toFixed(1)});
    vec2 c = vec2(mix(-1.12, 1.12, (i + 0.2 + 0.6 * h.x) / ${CANDLES_SOFT.toFixed(1)}) * halfS.x, line - 0.02 + 0.09 * (h.y - 0.35));
    c.x = nearCopy(c.x, P);
    float r = 0.017 + 0.012 * h.y;                      // circle of confusion
    vec2 q = (p - c) * vec2(1.0, 0.62);
    float d = length(q);
    // the disc of a wide-open lens: flat, with a slightly brighter rim
    float disc = (1.0 - smoothstep(r * 0.72, r * 1.12, d)) * (0.72 + 0.28 * smoothstep(0.3 * r, 0.95 * r, d));
    back = max(back, disc * L);
    backVeil += exp(-d * 26.0) * L;
    lit += L * 0.6 / (1.0 + 34.0 * dot(p - c, p - c));
    // its wax: a faint soft column
    vec2 b = p - c + vec2(0.0, 0.03);
    float col = smoothstep(0.03, 0.006, abs(b.x)) * smoothstep(0.012, -0.02, b.y) * exp(b.y * 9.0);
    wax = max(wax, col * 0.5 * (0.25 + 0.75 * L));
  }
  float body = 0.0, core = 0.0, veil = 0.0, stem = 0.0, stemLight = 0.0, wick = 0.0;
  for (int ii = 0; ii < ${CANDLES_SHARP}; ii++) {
    float i = float(ii);
    vec2 h = hash22(vec2(i * 5.1 + 0.7, u_b.y * 23.0 + 2.0));
    float L = cdLit(i, ${CANDLES_SHARP.toFixed(1)});
    float sc = 0.75 + 0.6 * h.y;
    // gaps of unequal width, taller ones towards the edges of the frame
    float u = (i + 0.5 + (h.x - 0.5) * 0.75) / ${CANDLES_SHARP.toFixed(1)} * 2.0 - 1.0;
    vec2 c = vec2(u * halfS.x * 1.02, line - 0.075 + 0.1 * u * u + 0.05 * (h.y - 0.5));
    c.y -= 0.085 * AGE * (0.6 + 0.8 * h.x);
    c.x = nearCopy(c.x, P);
    float H = u_a.y * sc * (0.35 + 0.65 * L) * (1.0 + 0.1 * cdNoise(i + 40.0, u_time * 0.9));
    float sway = (cdNoise(i + 60.0, u_time * 0.45) + 0.5 * cdNoise(u * 1.5 + 80.0, u_time * 0.3)) * (0.2 + 0.25 * u_a.w);
    // the breath of the singer
    vec2 wv = c - wordAt(0);
    sway += u_words[0].w * 0.85 * clamp(wv.x * 9.0, -1.0, 1.0) * exp(-dot(wv, wv) * 2.4);
    H *= 1.0 + 0.22 * wordHit();
    vec2 q = (p - c) / H;
    q.x += sway * q.y * max(q.y, 0.0) * 0.55;
    q.x /= 0.62;
    vec3 f = cdFlame(q, 0.045 + 0.0016 / H);
    float on = smoothstep(0.02, 0.2, L);
    body = max(body, f.x * on);
    core = max(core, f.y * on);
    veil += f.z * L;
    lit += L * sc / (1.0 + 26.0 * dot(p - c - vec2(0.0, 0.05), p - c - vec2(0.0, 0.05)));
    // the candle: a molten rim that is a little higher on one side, light soaking down the wax
    float wd = 0.022 * sc;
    float bx = p.x - c.x;
    float rim = c.y - 0.012 * sc + 0.004 * sin(bx / wd * 2.0 + h.x * 6.0);
    // a run of wax down one side
    float run = 0.22 * wd * smoothstep(0.0, 1.0, gnoise(vec2((p.y - c.y) * 16.0, i * 9.0)) + 0.5);
    float px = max(fwidth(p.x), 1e-4);
    float in1 = (1.0 - smoothstep(-px, px, abs(bx) - wd - run)) * (1.0 - smoothstep(-px, px, p.y - rim));
    float soak = exp((p.y - rim) * 17.0) * (0.35 + 0.65 * L);
    float round1 = sqrt(max(0.0, 1.0 - pow(clamp(bx / (wd + run), -1.0, 1.0), 2.0)));
    stemLight = mix(stemLight, soak * (0.45 + 0.55 * round1) + 0.05 * round1, in1);
    stem = max(stem, in1);
    wick = max(wick, (1.0 - smoothstep(0.0, px, abs(bx) - 0.0014)) * step(c.y - 0.014, p.y) * step(p.y, c.y + 0.14 * H));
  }
  lit *= 0.3 * (1.0 + 0.25 * wordHit() + 0.12 * u_bass);

  // ---- the hall: plaster, an arch whose reveal catches the light, a ceiling nobody sees
  float plaster = fbm5(p * vec2(3.1, 2.6) + u_b.xy * 9.0);
  float crack = 1.0 - smoothstep(0.0, 0.035, abs(gnoise(p * 1.9 + u_b.yx * 12.0 + 0.2 * plaster)));
  vec2 aq = p - vec2(nearCopy(u_b.z, P), 0.12);
  float R = 0.46;
  float arch = aq.y > 0.0 ? length(aq) - R : abs(aq.x) - R;      // < 0 = the niche
  float niche = 1.0 - smoothstep(-0.004, 0.004, arch);
  float reveal = smoothstep(0.03, 0.0, abs(arch + 0.016)) * niche;
  float stones = arch > 0.0 ? smoothstep(0.02, 0.0, abs(fract(atan(aq.y, aq.x) * 4.5) - 0.5) * 0.35 * R) * step(arch, 0.1) * step(0.0, aq.y) : 0.0;
  float e = lit * (0.82 + 0.75 * plaster) * mix(1.0, 0.5, niche) * (1.0 - 0.22 * crack) * (1.0 - 0.3 * stones);
  e += lit * reveal * 0.5;
  e *= smoothstep(0.95, -0.2, p.y - line - 0.3);
  float wallL = pow(clamp(e, 0.0, 1.0), 0.6);
  vec3 dark = vec3(max(0.018, u_deepLab.x * 0.2), u_deepLab.yz * 0.4);
  vec3 warmWall = vec3(min(ceilLab().x * 1.0, top), hueMid * 0.95);
  vec3 lab = mix(dark, warmWall, wallL);

  // the far candles, then the near ones
  lab = mix(lab, vec3(top * 0.62, hueMid * 1.05), wax * (1.0 - stem));
  float air = clamp(backVeil * 0.16 + veil * 0.2, 0.0, 1.0);
  lab = mix(lab, vec3(min(top, 0.6), hueMid * 1.1), air * 0.75 * (1.0 - stem));
  lab = mix(lab, vec3(top * 0.86, hueMid * 1.15), clamp(back, 0.0, 1.0) * 0.9);
  lab = mix(lab, vec3(mix(0.05, top * 0.8, clamp(stemLight, 0.0, 1.0)), mix(dark.yz, hueMid, clamp(stemLight * 2.0, 0.0, 1.0))), stem);
  lab = mix(lab, vec3(0.06, 0.01, 0.01), wick * 0.9 * (1.0 - core));
  lab = mix(lab, vec3(top * 0.84, hueMid * 1.35), body * 0.92);
  lab = mix(lab, vec3(top, hueHot * 0.65), core);
  return oklabToLinear(lab);
}
`;

export const candlelitScene: SceneDef = {
  meta: {
    id: 'candlelit', label: 'Mum ışığı', mood: 'balad, soul, gospel, klasik, karanlık rap; loş, yakın, ağır', resolution: 0.65, rtMax: 2100, fog: 0.15,
    upright: true, families: ['cinematic', 'raw'],
    light: (d, p) => [0, p.a[2], 0.45 + 0.5 * d.story.tide * (1 - d.story.turn)],
  },
  fragment,
  params(d, v) {
    // the row burns below the section's lyric; a low lyric pushes it towards the bottom edge
    const below = d.textBoxSection[1] - d.textBoxSection[3] - 0.13;
    const line = Math.max(-0.4, Math.min(-0.24, below));
    const open = Math.max(0, Math.min(1, (d.level - 0.3) / 0.65));
    return {
      a: [Math.min(1, 0.2 + 0.25 * open + 0.6 * d.story.tide), 0.115 + 0.025 * d.warm, line, Math.min(1, 0.35 + 0.65 * d.bass)],
      b: [v.r[0], v.r[1], (v.r[2] - 0.5) * 0.7, d.warm],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 40, size: [0.0012, 0.0028], opacity: 0.12, colors: ['accent', 'glow'], speed: 0.35 * v.speed, lift: 0.5,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['accent', 'glow'], speed: 0.4,
  }),
};
