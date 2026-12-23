// Başlık listesi — a flat field of the cover's loudest colour and, set tight in bold grotesk,
// the song's names as a list: the title again and again, the artist, the album, each group at
// its own size, flush left; a small duotone crop of the cover under it. A poster, not a wall:
// nothing scrolls. At a section cut the list is re-set (another order, other sizes, the other
// side of the frame) in one hard cut.
// Reference: the sleeve of The Life of Pablo (Peter De Potter, 2016): orange ground, the title
// stacked over and over in bold Arial, one small photograph — the default typeface chosen on
// purpose. The scene continues the opening title card: the card names the song once, this keeps
// saying it.
// Layout: the poster fills the freer side of the frame (decided per section, never while a line
// is read). Its ink is darker than the field, so the light lyric only gains contrast over it;
// under the words it steps back softly instead of being cut out.
// Story (package 22): a poster in the sun. Its colour is held back in the verse and goes loud in the chorus; it
// fades at the end. The list lights up line by line where the voice is.
import type { SceneDef, SceneDrive, SceneLive, SceneLiveInput } from './types';
import { buildTitleListTexture, prepareTitleList } from './titleListText';

/** poster side (screen heights): smallest worth showing … largest */
export const POSTER_SIZE = [0.7, 0.92] as const;

/**
 * Where the poster goes for a section's lyric box: [centre x, centre y, size, side (−1 | 1)].
 * The wider free side wins (a seeded coin when they are about even). The poster is always big —
 * it is the picture; with little room it runs on under the words, where its ink steps back. Pure.
 */
export function posterPlace(d: Pick<SceneDrive, 'textBoxSection' | 'aspect'>, coin: number, drift: number): [number, number, number, number] {
  const half = d.aspect * 0.5;
  const [tx, , tw] = d.textBoxSection;
  const roomL = tx - tw + half;
  const roomR = half - (tx + tw);
  const both = Math.abs(roomL - roomR) < 0.15;
  const side = both ? (coin < 0.5 ? -1 : 1) : roomL >= roomR ? -1 : 1;
  const room = side < 0 ? roomL : roomR;
  const size = Math.max(POSTER_SIZE[0], Math.min(POSTER_SIZE[1], room - 0.1));
  const cx = side * (half - 0.07 - size / 2);
  const slack = Math.max(0, 0.5 - 0.04 - size / 2);
  return [cx, (drift * 2 - 1) * slack, size, side];
}

const fragment = /* glsl */ `
// u_a: x poster centre x, y centre y, z poster size (screen heights), w variant 0..3
// u_b: x/y seeds, z cover thumbnail on (0/1), w layout state
// u_texInfo: x/y variants per row / column, z list share of the poster height
vec3 sceneColor(vec2 p) {
  float top = ceilLab().x;
  // ground: the cover's accent as a flat field just under the ceiling, the list in black on it;
  // only when the ceiling is too low for black to read is it set in a lighter ink instead
  float bright = step(0.28, top);
  float gL = mix(groundFor(top * 0.62, 0.18, 1.02), top * 0.94, bright);
  vec3 ground = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.2), gL, 0.07);
  vec3 ink = mix(vec3(min(top * 1.02, gL + 0.18), u_glowLab.yz * 0.4), vec3(0.075, u_deepLab.yz * 0.3), bright);
  // Stage 6D light paper: white stock, black list (the sleeve as a press sheet)
  ground = mix(ground, vec3(0.94, ceilLab().yz * 0.1 + vec2(0.002, 0.012)), u_paper);
  ink = mix(ink, vec3(0.13, u_deepLab.yz * 0.3), u_paper);

  ground.yz *= (0.5 + 0.5 * smoothstep(0.0, 0.6, TIDE)) * (1.0 - 0.5 * TURN);
  vec3 lab = ground;
  lab.x *= 0.96 + 0.04 * (1.0 - smoothstep(0.3, 1.1, length(screenPos() * vec2(0.6, 1.0))));

  float S = u_a.z;
  vec2 q = (p - u_a.xy) / S + 0.5;          // 0..1 over the poster, y up
  vec3 said = mix(vec3(top, u_glowLab.yz), inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.4), 0.6, 0.15), u_paper);
  ink = mix(ink, said, clamp(0.75 * wordGlow(p, 0.2) + 0.9 * wordRings(p, 0.6, 0.09), 0.0, 1.0));
  float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
  vec2 cell = vec2(mod(u_a.w, u_texInfo.x), floor(u_a.w / u_texInfo.x));
  // canvas rows run down: poster y up → canvas v down → texture v up (uploaded flipped)
  vec2 uv = (cell + vec2(clamp(q.x, 0.004, 0.996), 1.0 - clamp(q.y, 0.004, 0.996))) / u_texInfo.xy;
  uv.y = 1.0 - uv.y;
  float glyph = texture2D(u_tex, uv).r * inside;
  // under the words the list is still there, its ink most of the way back into the field
  float kout = 1.0 - mix(0.72, 0.92, u_paper) * textHold();
  lab = mix(lab, ink, glyph * kout);

  // the small photograph: a square crop of the cover in the poster's two inks, under the list
  if (u_b.z * u_live[0] > 0.5) {
    float th = (1.0 - u_texInfo.z) * 0.86;
    vec2 t0 = vec2(0.036, 0.03);
    vec2 tq = (q - t0) / th;
    float tin = step(0.0, tq.x) * step(tq.x, 1.0) * step(0.0, tq.y) * step(tq.y, 1.0) * inside;
    vec3 cv = texture2D(u_dyn, vec2(tq.x, tq.y) * 0.7 + 0.15).rgb;
    float l = dot(cv, vec3(0.2126, 0.7152, 0.0722));
    // two tones only, with a coarse line screen between them (a cheap repro, on purpose)
    float scr = 0.5 + 0.5 * sin((tq.y) * 6.2831853 * 46.0);
    float tone = smoothstep(0.02, 0.1, l - 0.18 - 0.2 * scr);
    vec3 photo = mix(ink, vec3(mix(ink.x, ground.x, 0.75), ground.yz), tone);
    lab = mix(lab, photo, tin * kout);
  }
  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  return oklabToLinear(lab);
}
`;

class TitleListLive implements SceneLive {
  texture: SceneLive['texture'] = null;
  update(input: SceneLiveInput, out: Float32Array): void {
    this.texture = input.cover;
    out[0] = input.cover ? 1 : 0;
  }
  dispose(): void { this.texture = null; }
}

/** layout state of a section (changes only at a section cut): hash of its lyric box + chorus flag */
export function sectionState(d: Pick<SceneDrive, 'textBoxSection' | 'warm'>): number {
  const tb = d.textBoxSection;
  const key = Math.abs(Math.round(tb[0] * 40) * 7 + Math.round(tb[1] * 40) * 13 + Math.round(tb[2] * 40) * 3 + Math.round(tb[3] * 40)) % 97;
  return key + (d.warm > 0.5 ? 100 : 0);
}

const hash01 = (n: number) => { const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

export const titleListScene: SceneDef = {
  meta: {
    id: 'title-list', label: 'Başlık listesi', mood: 'hip-hop, alternatif, art-pop; düz renk, kimlik afişi', resolution: 0.6, rtMax: 2048,
    fog: 0.2, paperNative: true, families: ['editorial', 'raw'],
    cut: { key: (p) => p.b[3], delta: 0.05 },
  },
  fragment,
  params(d, v) {
    const state = sectionState(d);
    const [cx, cy, size] = posterPlace(d, hash01(state + v.r[0] * 31), hash01(state * 1.7 + v.r[1] * 17));
    return {
      a: [cx, cy, size, Math.floor(hash01(state * 2.3 + v.r[2] * 11) * 4) % 4],
      b: [v.r[1], v.r[2], 1, state],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.001, 0.0025], opacity: 0.04, colors: ['glow', 'text'], speed: 0.2 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.03, colors: ['text', 'glow'], speed: 0.5,
  }),
  texture: buildTitleListTexture,
  prepareTexture: (input) => { prepareTitleList(input); },
  live: () => new TitleListLive(),
};
