// Renk kodu — the song's title written in colour instead of letters: a row of colour chips, one
// per letter, each letter of the alphabet its own tone; beside it the decoder — a wheel of the
// 26 tones — so the code can in principle be read. Nothing else: a dark ground, the chips, the
// wheel. On each beat the next chip of the title is lit, like a finger moving along the word.
// Reference: Peter Saville's colour alphabet for New Order — the die-cut sleeve of Blue Monday
// and Power, Corruption & Lies (1983), where the catalogue number and title are spelled in
// coloured blocks and the key is a wheel on the back. Information hidden in plain sight.
// The alphabet is built from the cover: 26 tones spread around the hue circle starting at the
// cover's accent, alternating two lightnesses so neighbours separate; a colourless cover gets a
// grey scale (no colour is invented). The title's letters arrive through the live helper.
// At a section cut the strip and wheel swap sides / orientation (hard, reported). Both stay out
// of the lyric's box.
// Story (package 22): a message decoded. The name is spelled out chip by chip over the song, the wheel turns
// with it like a clock; a hero word lights the whole code.
import type { SceneDef, SceneLive, SceneLiveInput } from './types';
import { sectionState } from './titleList';

/** most letters shown (the rest of a long title is dropped at a word boundary when possible) */
export const CODE_MAX = 30;

/** Title → letter indices 0..25 (26 = word gap). Pure. */
export function codeLetters(title: string | null | undefined, max = CODE_MAX): number[] {
  const out: number[] = [];
  const s = (title ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  // drop a trailing "(feat. …)" / "- Remastered" tail: the code spells the name itself
  const core = s.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '') || s;
  let lastGap = -1;
  for (const ch of core) {
    const c = ch.charCodeAt(0);
    if (c >= 65 && c <= 90) out.push(c - 65);
    else if (/\s/.test(ch) && out.length && out[out.length - 1] !== 26) { lastGap = out.length; out.push(26); }
    if (out.length >= max) {
      if (lastGap > 3) out.length = lastGap;
      break;
    }
  }
  while (out.length && out[out.length - 1] === 26) out.pop();
  return out;
}

const fragment = /* glsl */ `
// u_a: x layout state, y beat clock, z chip size (screen heights), w beat locked
// u_b: x/y seeds, z side (−1 | 1), w vertical layout (0 | 1)
// u_live: [0] n letters, [1..30] letter index (26 = gap)
vec3 codeTone(float k, float top, float gL) {
  float c = length(u_accentLab.yz);
  float two = mod(k, 2.0);
  if (c < 0.03) return vec3(mix(gL + 0.1, top, k / 25.0), u_accentLab.yz);
  float L = clamp(mix(top * 0.62, top * 0.98, two), gL + 0.1, top);
  // 26 tones around the circle from the cover's accent; odd / even at two lightnesses
  vec2 ab = hueRot(normalize(u_accentLab.yz), k * 6.2831853 / 26.0) * mix(0.12, 0.15, two);
  return vec3(L, ab);
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float top = ceilLab().x;
  float gL = groundFor(u_deepLab.x * 0.75, 0.3, 1.0);
  vec3 ground = vec3(gL, u_deepLab.yz * 0.7);
  vec3 lab = ground;
  float n = u_live[0];
  float side = u_b.z;
  float vert = u_b.w;
  // chips as large as the title allows
  float S = min(u_a.z, (vert > 0.5 ? 0.9 : halfS.x * 1.84) / max(n, 1.0));
  float shapes = 0.0;

  // the strip: chips in a row (or a column), centred on its own axis
  // along the frame's edge, as tall as the margin beside the lyric allows (never off the frame)
  vec4 tb = textBoxP(0.0);
  float room = vert > 0.5 ? halfS.x - side * tb.x - tb.z : 0.5 - side * tb.y - tb.w;
  S = min(S, clamp(room - 0.07, 0.055, 1.0));
  float edge = 0.035 + S * 0.5;
  vec2 sc = vert > 0.5 ? vec2(side * (halfS.x - edge), 0.0) : vec2(0.0, side * (0.5 - edge));
  vec2 q = p - sc;
  float free = topPushed(p, 0.78);
  float along = (vert > 0.5 ? -q.y : q.x) / S + n * 0.5;
  float across = (vert > 0.5 ? q.x : q.y) / S;
  float idx = floor(along);
  if (n > 0.5 && idx >= 0.0 && idx < n && abs(across) < 0.5) {
    float letter = u_live[1 + int(idx)];
    float f = fract(along);
    float chip = aastep(0.06, f) * (1.0 - aastep(0.94, f)) * (1.0 - aastep(0.44, abs(across)));
    if (letter < 25.5) {
      vec3 tone = codeTone(letter, free, gL);
      // the reading finger: the chip of this beat is at full strength, the rest a step down
      float cur = step(abs(idx - mod(floor(u_a.y * 0.5), n)), 0.5) * u_a.w;
      float known = smoothstep(idx / n - 0.02, idx / n + 0.02, 0.08 + 1.0 * AGE / 0.85);
      tone = mix(vec3(gL + 0.07, tone.yz * 0.35), tone, max(max(known, cur), wordHit()));
      tone.x *= mix(0.86, 1.0, max(cur, wordHit()));
      lab = mix(lab, tone, chip);
      shapes = max(shapes, chip);
    }
  }

  // the decoder wheel, on the other side: 26 sectors, A at the top, clockwise
  float R = 0.27;
  vec2 wc = vert > 0.5 ? vec2(-side * (halfS.x - R * 0.75), -0.2) : vec2(side * (halfS.x - R * 0.8), -side * 0.24);
  wc = pushOutOfText(wc, vec2(R), 0.05);
  vec2 d = p - wc;
  float r = length(d);
  float ang = fract(0.25 - atan(d.y, d.x) / 6.2831853 + AGE + 0.02 * u_pulse);
  float k = floor(ang * 26.0);
  float fa = fract(ang * 26.0);
  float ring = aastep(R * 0.58, r) * (1.0 - aastep(R, r));
  float aw = max(fwidth(ang * 26.0), 1e-4);
  float gap = smoothstep(0.04, 0.04 + aw, fa) * (1.0 - smoothstep(0.96 - aw, 0.96, fa));
  vec3 wt = codeTone(k, topPushed(p, 0.74), gL);
  lab = mix(lab, wt, ring * gap);
  // a hairline inner ring and the index tick at A
  float hair = (1.0 - aastep(0.0012, abs(r - R * 0.5)));
  float tick = (1.0 - aastep(0.0015, abs(d.x))) * step(R * 1.04, d.y) * step(d.y, R * 1.16);
  lab = mix(lab, vec3(min(top, gL + 0.3), u_glowLab.yz * 0.3), max(hair, tick) * 0.8);
  shapes = max(shapes, max(ring * gap, max(hair, tick)));

  lab = lightUp(lab, 0.12 * wordWake(p, 0.4, 1.0));
  lab.x *= 0.95 + 0.05 * (1.0 - smoothstep(0.3, 1.1, length(screenPos() * vec2(0.6, 1.0))));
  return oklabToLinear(lab);
}
`;

export class ColorCodeLive implements SceneLive {
  private key = '';
  private letters: number[] = [];
  update(input: Pick<SceneLiveInput, 'track' | 'plan'>, out: Float32Array): void {
    const title = input.track?.title || input.plan?.hook?.title || '';
    if (title !== this.key) { this.key = title; this.letters = codeLetters(title); }
    out[0] = this.letters.length;
    for (let i = 0; i < CODE_MAX; i++) out[1 + i] = this.letters[i] ?? 26;
  }
  dispose(): void { /* nothing owned */ }
}

const hash01 = (n: number) => { const x = Math.sin(n * 12.9898 + 7.7) * 43758.5453; return x - Math.floor(x); };

export const colorCodeScene: SceneDef = {
  meta: {
    id: 'color-code', label: 'Renk kodu', mood: 'synth-pop, new wave, elektronik, indie; serin, kodlu, grafik', resolution: 0.55, rtMax: 2048,
    fog: 0.2, families: ['editorial', 'neon'],
    cut: { key: (p) => p.a[0], delta: 0.05 },
  },
  fragment,
  params(d, v) {
    const state = sectionState(d);
    const tb = d.textBoxSection;
    // the strip goes to the roomier band: above / below a wide lyric, beside a tall one
    const vertical = tb[2] < d.aspect * 0.22 && hash01(state + v.r[0] * 9) < 0.5 ? 1 : 0;
    const coin = hash01(state * 1.3 + v.r[1] * 5) < 0.5 ? -1 : 1;
    const side = vertical ? (tb[0] > 0.05 ? -1 : tb[0] < -0.05 ? 1 : coin) : (tb[1] > 0.04 ? -1 : tb[1] < -0.04 ? 1 : coin);
    return {
      a: [state, d.beatLocked > 0.5 ? d.beat : d.time * 2, 0.1 + 0.025 * v.r[2], d.calm > 0.5 ? 0 : 1],
      b: [v.r[0], v.r[1], side, vertical],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.001, 0.0025], opacity: 0.04, colors: ['glow', 'text'], speed: 0.2 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['text', 'glow'], speed: 0.5,
  }),
  live: () => new ColorCodeLive(),
};
