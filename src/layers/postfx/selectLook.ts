// Look selection (Yön ilkesi: every song should look edited for itself). Pure:
// (SongMood | null, seed) → look id + per-song parameter variation. Same song → same look,
// two songs with the same look still differ (tint hue, warmth, grain, bloom, bars…).
//
// Scoring table (highest score wins; the seed chooses among the looks that fit: pickAmongFits). e = energy,
// tri(x, c, w) = max(0, 1 − |x − c| / w):
//
//  | look      | genre tags (+3)                                     | energy              | valence / mode / tempo          | motifs (+0.6 each, max 2)          |
//  |-----------|-----------------------------------------------------|---------------------|---------------------------------|------------------------------------|
//  | sinema    | ballad, soul, singer-songwriter, soundtrack, score,  | +2.4 × (1 − e)      | minor / valence < 0: +0.6       | love, heart, rain, tears, ocean,   |
//  |           | classical, jazz, acoustic, folk, country, blues,     |                     |                                 | memory, goodbye, alone             |
//  |           | indie, piano, chanson                                |                     |                                 |                                    |
//  | neon-gece | electronic, dance, edm, house, techno, synth*,       | +2.5 × tri(e,.7,.35)| tempo 95–135 and e ≥ 0.45: +0.5 | night, city, neon, star, moon,     |
//  |           | disco, r&b, rnb, k-pop, j-pop, trance, garage         |  (0 below e = 0.35) |                                 | dream, light, dance, sky           |
//  | ham       | hip-hop, hip hop, rap, trap, drill, rock, metal,     | +3 × max(0, e − .5) | valence < 0 and e > 0.6: +0.8   | fire, fight, war, blood, gun,      |
//  |           | punk, grunge, hardcore, industrial                   |                     |                                 | break, burn, scream, money         |
//
//  | vhs       | lo-fi, lofi, chillwave, vaporwave, synthwave,       | +1.8 × tri(e,.48,.2) | 0.8 × tri(v,−.1,.5);            | memory, remember, young, summer,   |
//  |           | city pop, bedroom, retro, hypnagogic                 |                     | tempo 70–100: +0.6 × tri(85,15) | tape, old, video                   |
//  | ruya      | dream pop, dream, shoegaze, ambient, new age,        | +1.4 × tri(e,.3,.3) | +0.4 × max(0, v)                | dream, sky, fly, float, cloud,     |
//  |           | downtempo, chill                                     |                     |                                 | star, angel, heaven                |
//  | kagit     | folk, americana, country, acoustic, indie,           | +1.6 × tri(e,.4,.3) | +0.8 × max(0,v), major +0.4     | home, road, letter, paper, words,  |
//  |           | singer-songwriter, jazz, bluegrass                    |                     |                                 | write, book, garden                |
//  | temiz     | kids, latin, reggae, gospel, holiday, j-pop, k-pop   | +1.5 × tri(e,.62,.3)| +1.2 × max(0,v), major +0.4     | sun, summer, smile, happy, dance   |
//  |           | ('pop' counts 1.5 × tri(e,.62,.3))                    |                     |                                 |                                    |
//
//  Package 11D (genre +3 only for the precise tags in GENRES, broad tags a part of it: BROAD):
//   gumus       +1.2 × tri(e,.38,.3), +.8 × max(0,−v), minor +.3       cinematic / raw
//   xerox       +1.7 × tri(e,.72,.28)                                   raw / editorial
//   bleach      +1.9 × tri(e,.72,.36) × dark, +.7 × max(0,−v)           cinematic / raw
//   aerochrome  +1.9 × tri(e,.5,.24) , +.5 × tri(v,.15,.5)              dreamy / neon
//   kirlian     +2.6 × tri(e,.88,.22) × (1 − .6 max(0,−v)), tempo 122–180 +.5                neon
//   capraz      +1.5 × tri(e,.58,.24), +.7 × max(0,v)                   kinetic / raw
//
//  Stage 6 — one edit: every score is multiplied by familyAffinity(plan.styleKit, look.families)
//  (0.3 off-family … 1.6 the kit's primary; sinema cinematic, neon-gece neon, ham raw, vhs neon /
//  raw, ruya dreamy, kagit editorial, temiz kinetic). The kit is known at plan time (genre +
//  lyrics + seed), so a folk song with a paper / print kit lands on Kâğıt and its scene and
//  camera lean the same way; without a kit (tests, no plan yet) the multiplier is 1.
//
//  The vaguest tags count half: 'pop' alone +1.5 for neon-gece, 'alternative' alone +1.5 for ham
//  (it spans Bon Iver to Imagine Dragons). No mood → 'neutral'.
//
//  Recalibrated with the energy scale after the 10-song test of 8 Dec 2026 (8 of 10 songs were
//  neon-gece: its energy term peaked exactly where every song sat, 0.55–0.65, and 'pop' + the
//  tempo bonus outweighed everything a ballad had). Replay of the test songs with the audio
//  statistics they are expected to give (src/plan/tenSongs.test.ts): sinema for the three quiet
//  songs, neon-gece for the dance-pop songs, ham for rap and loud rock; a slow, dark
//  alternative-rock song (energy ≈ 0.5) sits between sinema and ham and the seed decides.
//
// Variation (seeded, then nudged by the mood):
//  • every look: grain ×0.8–1.25, grain size ±0.3 px, vignette ±0.06, impact scaled by energy
//  • sinema: tint hues rotated ±14°, warmer highlights for valence > 0 / colder shadows for < 0,
//            bars aspect 2.0–2.35
//  • neon-gece: the neon hue (magenta ↔ violet ↔ cyan-blue) rotated ±35° by seed and valence,
//            bloom threshold ±0.08, bloom × (0.75 + 0.5 e)
//  • ham: faint cold / warm / sepia tint (or none), saturation 0–0.16, contrast 1.35–1.6,
//            glitch strength by energy
import type { SongMood } from '../../core/types';
import { genreLooks, liftRepertoire, repertoire } from '../../plan/repertoire';
import { pickAmongFits, rng } from '../../plan/seed';
import { familyAffinity, type StyleKit } from '../../plan/styleKit';
import { LOOKS, cloneParams, type LookId, type LookParams, type RGB } from './looks';

export interface LookChoice {
  id: LookId;
  params: LookParams;
  /** per-look scores (debug / tests) */
  scores: Record<Scored, number>;
}

type Scored = Exclude<LookId, 'neutral'>;

const GENRES: Record<Scored, string[]> = {
  sinema: ['ballad', 'soul', 'singer-songwriter', 'singer/songwriter', 'soundtrack', 'score', 'classical', 'jazz', 'acoustic',
    'folk', 'country', 'blues', 'indie', 'piano', 'chanson'],
  'neon-gece': ['electronic', 'electronica', 'dance', 'edm', 'house', 'techno', 'synth', 'disco', 'r&b', 'rnb', 'k-pop',
    'j-pop', 'trance', 'garage', 'dubstep', 'drum and bass'],
  ham: ['hip-hop', 'hip hop', 'hiphop', 'rap', 'trap', 'drill', 'rock', 'metal', 'punk', 'grunge', 'hardcore', 'industrial'],
  vhs: ['lo-fi', 'lofi', 'chillwave', 'vaporwave', 'synthwave', 'city pop', 'bedroom', 'retro', 'hypnagogic'],
  ruya: ['dream pop', 'dream', 'shoegaze', 'ambient', 'new age', 'downtempo', 'chill'],
  kagit: ['folk', 'americana', 'country', 'acoustic', 'indie', 'singer-songwriter', 'singer/songwriter', 'jazz', 'bluegrass'],
  temiz: ['kids', 'children', 'latin', 'reggae', 'gospel', 'holiday', 'christmas', 'j-pop', 'k-pop'],
  gumus: ['post-punk', 'new wave', 'goth', 'darkwave', 'spoken', 'bebop', 'torch'],
  xerox: ['punk', 'garage rock', 'hardcore', 'noise', 'riot', 'emo', 'grunge'],
  bleach: ['metal', 'doom', 'industrial', 'drill', 'hard rock', 'metalcore', 'phonk'],
  aerochrome: ['psychedel', 'shoegaze', 'dream pop', 'krautrock', 'space rock', 'trip-hop', 'trip hop'],
  kirlian: ['techno', 'rave', 'trance', 'hardstyle', 'drum and bass', 'jungle', 'idm', 'breakbeat'],
  capraz: ['britpop', 'indie rock', 'madchester', 'college rock', 'alternative rap', 'new jack', 'ska', 'surf'],
};

const MOTIFS: Record<Scored, string[]> = {
  sinema: ['love', 'heart', 'rain', 'tears', 'ocean', 'memory', 'goodbye', 'alone'],
  'neon-gece': ['night', 'city', 'neon', 'star', 'stars', 'moon', 'dream', 'light', 'dance', 'sky'],
  ham: ['fire', 'fight', 'war', 'blood', 'gun', 'break', 'burn', 'scream', 'money'],
  vhs: ['memory', 'remember', 'young', 'summer', 'tape', 'old', 'video'],
  ruya: ['dream', 'sky', 'fly', 'float', 'cloud', 'star', 'angel', 'heaven'],
  kagit: ['home', 'road', 'letter', 'paper', 'words', 'write', 'book', 'garden'],
  temiz: ['sun', 'summer', 'smile', 'happy', 'dance'],
  gumus: ['alone', 'death', 'god', 'ghost', 'angel', 'memory', 'smoke'],
  xerox: ['fight', 'anger', 'scream', 'break', 'money', 'words', 'phone'],
  bleach: ['war', 'blood', 'gun', 'death', 'fear', 'pain', 'night'],
  aerochrome: ['dream', 'mind', 'garden', 'flower', 'forest', 'fly', 'drink'],
  kirlian: ['electric', 'light', 'spin', 'dance', 'body', 'fire', 'night'],
  capraz: ['young', 'summer', 'road', 'drive', 'party', 'city', 'sun'],
};

/**
 * Package 11D: the broad tags a song really carries (Apple Music says "Rock" or "Hip-Hop/Rap",
 * never "garage rock") give the six new looks only a part of the +3, so the older look of that
 * tag stays the default and the song's kit and mood have to ask for the rarer one.
 */
const BROAD: [string, Partial<Record<Scored, number>>][] = [
  ['rock', { xerox: 1.3, bleach: 1.3, capraz: 1.3 }],
  ['rap', { gumus: 1.3, bleach: 1.1, capraz: 1, vhs: 1.6 }],
  ['hip-hop', { gumus: 1.3, bleach: 1.1, capraz: 1 }],
  ['alternative', { capraz: 0.9, aerochrome: 0.5, xerox: 0.7 }],
  ['indie', { capraz: 1.4, aerochrome: 1.9, vhs: 2 }],
  ['r&b', { vhs: 2 }],
  ['electronic', { kirlian: 2.2, aerochrome: 1.1, vhs: 1.6 }],
  ['dance', { kirlian: 2 }],
  ['soul', { gumus: 1.3 }],
  ['jazz', { gumus: 2 }],
  ['blues', { gumus: 2 }],
  ['soundtrack', { gumus: 1.2, bleach: 1.2 }],
  ['funk', { capraz: 1.6 }],
  ['reggae', { capraz: 1.2 }],
];

/** mood.genres carries normalised tags (mood.ts); the tables here use the Apple Music spelling */
const TAG_SPELLING: Record<string, string> = { hiphop: 'hip-hop/rap', rnb: 'r&b', kpop: 'k-pop' };

/** how freely the seed chooses among the looks that fit (plan/seed.ts pickAmongFits) */
const LOOK_TEMPERATURE = 0.5;
const LOOK_GATE = 0.6;

const has = (tags: string[], words: string[]) => tags.some((t) => words.some((w) => t.includes(w)));

const ZERO: Record<Scored, number> = {
  sinema: 0, 'neon-gece': 0, ham: 0, vhs: 0, ruya: 0, kagit: 0, temiz: 0,
  gumus: 0, xerox: 0, bleach: 0, aerochrome: 0, kirlian: 0, capraz: 0,
};

/**
 * Package 12C: additive balance on top of the fit terms, solved on the song grid of
 * scripts/calibration/shares.calib.ts with the song's own kit (|trim| ≤ 1.2).
 */
/** looks that take the colour out (saturation ≤ 0.82 with lifted blacks, or none at all) */
export const FADED_LOOKS: readonly Scored[] = ['vhs', 'gumus', 'bleach', 'xerox'];
export const LOOK_TRIM: Partial<Record<Scored, number>> = {
  sinema: -0.2, ham: -0.2, vhs: 0.2, kagit: -0.3, aerochrome: 0.25, kirlian: 0.2,
};

export function scoreLooks(mood: SongMood): LookChoice['scores'] {
  const tags = mood.genres.map((g) => TAG_SPELLING[g] ?? g.toLowerCase());
  const e = clamp01(mood.energy);
  const minorish = mood.mode === 'minor' || mood.valence < 0;
  const s: Record<Scored, number> = { ...ZERO };
  for (const id of Object.keys(s) as (keyof typeof s)[]) {
    if (has(tags, GENRES[id])) s[id] += 3;
    s[id] += 0.6 * Math.min(2, mood.motifs.filter((m) => MOTIFS[id].includes(m)).length);
  }
  if (tags.includes('pop') || tags.some((t) => /\bpop\b/.test(t) && !t.includes('k-pop') && !t.includes('j-pop'))) {
    if (!has(tags, GENRES['neon-gece'])) s['neon-gece'] += 1.5;
  }
  if (tags.some((t) => t.includes('alternative')) && !has(tags, GENRES.ham)) s.ham += 1.5;
  s.sinema += 2.4 * (1 - e) + (minorish ? 0.6 : 0);
  s['neon-gece'] += 2.5 * Math.max(0, 1 - Math.abs(e - 0.7) / 0.35);
  if (mood.tempo !== null && mood.tempo >= 95 && mood.tempo <= 135 && e >= 0.45) s['neon-gece'] += 0.5;
  s.ham += 3 * Math.max(0, e - 0.5) + (mood.valence < 0 && e > 0.6 ? 0.8 : 0);
  const v = Math.max(-1, Math.min(1, mood.valence));
  const major = mood.mode === 'major' ? 0.4 : 0;
  const tri = (x: number, c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w);
  s.vhs += 1.8 * tri(e, 0.48, 0.2) + 0.8 * tri(v, -0.1, 0.5) + (mood.tempo !== null ? 0.6 * tri(mood.tempo, 85, 15) : 0);
  s.ruya += 1.4 * tri(e, 0.3, 0.3) + 0.4 * Math.max(0, v);
  s.kagit += 1.6 * tri(e, 0.4, 0.3) + 0.8 * Math.max(0, v) + major;
  s.temiz += 1.5 * tri(e, 0.62, 0.3) + 1.2 * Math.max(0, v) + major;
  if (tags.some((t) => /\bpop\b/.test(t) && !t.includes('k-pop') && !t.includes('j-pop') && !t.includes('dream'))) {
    s.temiz += 1.5 * tri(e, 0.62, 0.3);
  }
  // package 11D
  for (const [word, add] of BROAD) {
    if (!has(tags, [word])) continue;
    for (const k of Object.keys(add) as Scored[]) if (!has(tags, GENRES[k])) s[k] += add[k]!;
  }
  s.gumus += 1.2 * tri(e, 0.38, 0.3) + 0.8 * Math.max(0, -v) + (mood.mode === 'minor' ? 0.3 : 0);
  s.xerox += 1.7 * tri(e, 0.72, 0.28) + 0.3 * tri(v, -0.1, 0.5);
  s.bleach += 1.9 * tri(e, 0.72, 0.36) * Math.min(1, Math.max(0, 0.35 - v)) + 0.7 * Math.max(0, -v);
  s.aerochrome += 1.9 * tri(e, 0.5, 0.24) + 0.5 * tri(v, 0.15, 0.5);
  s.kirlian += (2.6 * tri(e, 0.88, 0.22)) * (1 - 0.6 * Math.max(0, -v)) + (mood.tempo !== null && mood.tempo >= 122 && mood.tempo <= 180 ? 0.5 : 0);
  s.capraz += 1.5 * tri(e, 0.58, 0.24) + 0.7 * Math.max(0, v);
  for (const id of Object.keys(s) as Scored[]) s[id] = Math.max(0, s[id] + (LOOK_TRIM[id] ?? 0));
  // a clearly cheerful song keeps its colour: no bleached, faded or black-and-white stock
  const cheer = clamp01((v - 0.2) / 0.25);
  for (const id of FADED_LOOKS) s[id] *= 1 - 0.75 * cheer;
  return s;
}

/** Look id → its family lean for this kit (1 without a kit). */
export function lookAffinity(id: Scored, kit: StyleKit | null | undefined): number {
  return kit ? familyAffinity(kit, LOOKS[id].families) : 1;
}

/**
 * Stage 6D: how well a look prints on light paper. Neon night is light-emitting glow on black —
 * never on paper; VHS tape bloom reads as dirt on paper; Kâğıt / Temiz are made for it.
 */
export const PAPER_LOOK_FIT: Record<Scored, number> = {
  sinema: 0.85, 'neon-gece': 0, ham: 0.8, vhs: 0.35, ruya: 1, kagit: 1.5, temiz: 1.3,
  // a corona and infrared glow are emitted light; the copy machine's home is paper
  gumus: 0.9, xerox: 1.5, bleach: 0.6, aerochrome: 0.5, kirlian: 0, capraz: 0.9,
};

/**
 * Package 6A: `pool` = the style profile's looks (null / empty = all). Inside it the mood scores
 * pick as usual; if no pool look can be used (neon night on paper), the best usable look outside
 * the pool is taken.
 */
export function selectLook(
  mood: SongMood | null, seed: number, forceId?: string, kit?: StyleKit | null, polarity: 'light' | 'dark' = 'dark',
  pool?: readonly string[] | null,
): LookChoice {
  const r = rng((seed ^ 0x51f15e) >>> 0);
  const zero: Record<Scored, number> = { ...ZERO };
  let id: LookId;
  let scores = zero;
  if (forceId && forceId in LOOKS) {
    id = forceId as LookId;
  } else if (!mood) {
    id = 'neutral';
  } else {
    scores = scoreLooks(mood);
    const keys = Object.keys(scores) as Scored[];
    // jitter drawn for every look in order (same stream as before pools existed)
    const values = keys.map((k) => {
      const fit = polarity === 'light' ? PAPER_LOOK_FIT[k] : 1;
      return { k, v: scores[k] * lookAffinity(k, kit) * fit, noise: r(), ok: !(polarity === 'light' && fit === 0) };
    });
    // the genre's hand-picked looks join the race (plan/repertoire.ts); the kit's taste stays a mild lean
    const lifted = Object.fromEntries(values.map((x) => [x.k, x.v])) as Record<string, number>;
    liftRepertoire(lifted, repertoire('look', mood), (k) => (lookAffinity(k as Scored, kit) / 1.6) ** 0.25 * (polarity === 'light' ? Math.min(1, PAPER_LOOK_FIT[k as Scored]) : 1));
    // …and a look from outside the genre's set needs a clearly better fit (no neon corona on loud rock)
    const home = new Set(genreLooks(mood));
    for (const x of values) x.v = lifted[x.k] * (home.size && !home.has(x.k) ? 0.6 : 1);
    const allowed = pool && pool.length ? new Set(pool) : null;
    const pick = (usePool: boolean): LookId | null => pickAmongFits(
      values.map((x) => ({ id: x.k, score: x.v, ok: x.ok && !(usePool && allowed && !allowed.has(x.k)) })),
      values.map((x) => x.noise), LOOK_TEMPERATURE, LOOK_GATE);
    id = pick(true) ?? pick(false) ?? 'sinema';
  }
  return { id, params: vary(id, mood, seed), scores };
}

/** Per-song parameter variation of a look (deterministic in seed + mood). */
export function vary(id: LookId, mood: SongMood | null, seed: number): LookParams {
  const r = rng((seed ^ 0x7a11c0de) >>> 0);
  const p = cloneParams(LOOKS[id].base);
  const e = clamp01(mood?.energy ?? 0.5);
  const val = Math.max(-1, Math.min(1, mood?.valence ?? 0));
  const span = (a: number, b: number) => a + (b - a) * r();
  if (id === 'neutral') return p;

  p.grain *= span(0.8, 1.25);
  p.grainSize = Math.max(1, p.grainSize + span(-0.3, 0.3));
  const dv = span(-0.06, 0.06);
  if (p.vignette > 0) p.vignette = Math.max(0.05, clamp01(p.vignette + dv)); // an off filter stays off
  const impact = 0.8 + 0.4 * e;
  p.caTrauma *= impact;
  p.caHero *= impact;

  if (id === 'sinema') {
    const hue = span(-14, 14);
    p.shadowTint = hueRotate(p.shadowTint, hue - val * 8);
    p.highlightTint = hueRotate(p.highlightTint, hue + val * 6);
    // valence: warm highlights (> 0) or colder, flatter shadows (< 0)
    p.gain = [p.gain[0] + 0.03 * val, p.gain[1], p.gain[2] - 0.03 * val];
    p.saturation = Math.max(0.6, p.saturation + 0.12 * val - 0.04);
    p.toneAmount = clamp01(p.toneAmount + span(-0.12, 0.12));
    p.barsAspect = span(2.0, 2.35);
  } else if (id === 'neon-gece') {
    const hue = span(-35, 35) + val * 15;
    p.shadowTint = hueRotate(p.shadowTint, hue * 0.6);
    p.highlightTint = hueRotate(p.highlightTint, hue);
    p.gain = hueRotate(p.gain, hue * 0.5);
    p.bloomThreshold = clamp01(p.bloomThreshold + span(-0.08, 0.08));
    p.bloom *= 0.75 + 0.5 * e;
    p.bloomPulse *= 0.7 + 0.6 * e;
  } else if (id === 'ham') {
    const tints: RGB[] = [[1, 1, 1], [0.9, 1.0, 1.12], [1.12, 1.0, 0.85], [1.15, 1.02, 0.8]];
    const t = tints[Math.floor(r() * tints.length) % tints.length];
    p.highlightTint = t;
    p.shadowTint = [2 - t[0], 2 - t[1], 2 - t[2]];
    p.toneAmount = t === tints[0] ? 0 : span(0.2, 0.45);
    p.saturation = span(0, 0.16);
    p.contrast = span(1.35, 1.6);
    p.glitch *= 0.6 + 0.4 * e;
  } else if (id === 'vhs') {
    // tape stock: warmer (consumer camcorder) or colder (rental tape) cast, scanline pitch, wear
    const hue = span(-25, 25) + val * 10;
    p.highlightTint = hueRotate(p.highlightTint, hue);
    p.shadowTint = hueRotate(p.shadowTint, -hue * 0.5);
    p.scanlines = Math.min(0.24, p.scanlines * span(0.8, 1.3));
    p.scanlineSize = span(2.5, 3.5);
    p.ca *= span(0.8, 1.2);
    p.glitch *= 0.5 + 0.5 * e;
    p.saturation = span(0.72, 0.9);
  } else if (id === 'ruya') {
    // leak from a seeded edge; its colour from rose-amber ↔ peach ↔ lilac (valence warms it)
    p.leakAngle = span(0, Math.PI * 2);
    p.leakColor = hueRotate(p.leakColor, span(-40, 25) + val * 20);
    p.leak = Math.min(0.45, p.leak * span(0.8, 1.25));
    p.mist = Math.min(0.5, p.mist * span(0.8, 1.2));
    p.shadowTint = hueRotate(p.shadowTint, span(-20, 20));
    p.bloom *= 0.8 + 0.4 * (1 - e);
  } else if (id === 'kagit') {
    // ink density, screen pitch and paper warmth
    p.halftone = Math.min(0.7, p.halftone * span(0.8, 1.2));
    p.halftoneSize = span(4, 6.5);
    p.paper = Math.min(0.65, p.paper * span(0.8, 1.25));
    p.highlightTint = hueRotate(p.highlightTint, span(-10, 10) + val * 6);
    p.toneAmount = clamp01(p.toneAmount + span(-0.1, 0.1));
  } else if (id === 'temiz') {
    // only the bloom and a hair of warmth (valence) move: it must stay clean
    p.bloom *= 0.8 + 0.5 * e;
    p.bloomPulse *= 0.7 + 0.6 * e;
    p.gain = [p.gain[0] + 0.015 * val, p.gain[1], p.gain[2] - 0.015 * val];
  } else if (id === 'gumus') {
    // the toning bath: sepia (warm songs) ↔ selenium (cold ones), or a plain print
    const bath = Math.max(-1, Math.min(1, val * 0.9 + span(-0.7, 0.7)));
    p.highlightTint = bath > 0 ? [1 + 0.12 * bath, 1, 1 - 0.2 * bath] : [1 + 0.02 * bath, 1, 1 - 0.1 * bath];
    p.shadowTint = bath > 0 ? [1 + 0.1 * bath, 1, 1 - 0.12 * bath] : [1 - 0.05 * bath, 1 + 0.03 * bath, 1 - 0.16 * bath];
    p.contrast = span(1.2, 1.36);
    p.halation *= span(0.8, 1.15);
  } else if (id === 'xerox') {
    // the machine: how hard its threshold is, and how much of the cover's ink survives
    p.threshold = span(0.82, 0.95);
    p.saturation = span(0.1, 0.6);
    p.paper = Math.min(0.65, p.paper * span(0.8, 1.2));
  } else if (id === 'bleach') {
    p.saturation = span(0.36, 0.54);
    p.contrast = span(1.36, 1.5);
    p.shadowTint = hueRotate(p.shadowTint, span(-25, 25));
    p.barsAspect = span(2.2, 2.39);
  } else if (id === 'aerochrome') {
    p.highlightTint = hueRotate(p.highlightTint, span(-18, 18));
    p.infra = span(0.8, 1);
    p.toneAmount = clamp01(p.toneAmount + span(-0.1, 0.1));
  } else if (id === 'kirlian') {
    p.corona *= span(0.85, 1.15);
    p.shadowTint = hueRotate(p.shadowTint, span(-30, 30));
    p.bloom *= 0.8 + 0.4 * e;
  } else if (id === 'capraz') {
    // which bath: yellow-green (C-41) or a redder, denser one
    const hue = span(-22, 22);
    p.highlightTint = hueRotate(p.highlightTint, hue);
    p.shadowTint = hueRotate(p.shadowTint, hue * 0.5);
    p.saturation = span(1.18, 1.36);
    p.leakAngle = span(0, Math.PI * 2);
    p.leak *= span(0.7, 1.3);
  }
  return p;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Rotate an RGB colour's hue by `deg` (YIQ rotation, keeps luma). */
export function hueRotate(c: RGB, deg: number): RGB {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const y = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const i = 0.596 * c[0] - 0.274 * c[1] - 0.322 * c[2];
  const q = 0.211 * c[0] - 0.523 * c[1] + 0.312 * c[2];
  const i2 = i * cos - q * sin;
  const q2 = i * sin + q * cos;
  return [
    Math.max(0, y + 0.956 * i2 + 0.621 * q2),
    Math.max(0, y - 0.272 * i2 - 0.647 * q2),
    Math.max(0, y - 1.106 * i2 + 1.703 * q2),
  ];
}
