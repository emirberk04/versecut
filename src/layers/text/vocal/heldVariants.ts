// Held-word ("uzatma") variants and when to use which. Pure.
//
// Every variant keeps the letterforms intact (no non-uniform glyph scaling) and is at rest at
// progress 1. They differ in HOW the duration is drawn:
//
//   track     tracking out: the letters drift apart evenly while the note lasts; sung fill
//             sweeps left → right, lit letters lift + glow. Calm, cinematic. (ballads, weak holds)
//   multiply  the held letter multiplies: "hello" → "helllllo". A new copy of the letter slides
//             out every ~0.15–0.3 s with a small pop, the rest of the word makes room; at the end
//             the copies fold back into the letter. (written stretches, double letters)
//   swell     the held vowel grows (UNIFORM scale, never stretched) and pushes its neighbours
//             apart, breathing slightly; then settles. (energetic, short-to-mid holds)
//   wave      a slow wave travels through the letters (rise/fall), amplitude grows with the
//             hold, plus the sung fill. (long sustained notes)
//   push      the whole word slowly comes forward (uniform scale + depth) while lit; the line's
//             held last word "lands" on the listener. (long final words)
//   arc       the word bends into a shallow arch, letters leaning along it, and lies flat again.
//   climb     the letters go up one after another and stay there; the end drops them together.
//   drift     weightless: every letter floats off on its own slow path and comes home.
//   pour      the word stands as an outline; the note fills it with ink. (known before it is sung)
// and, for SHORT holds (one gesture, no build-up — there is no time for one):
//   snap      the letters spring apart on the attack and draw together again.
//   hop       the held vowel jumps once and lands.
//   lean      the letters lean into the note one after another, then stand up.
//   gleam     nothing moves but light: a bright edge crosses the word.
//
// SHORT and LONG are separate pools (HELD_SHORT_SEC): what needs seconds to unfold looked cut
// off on a 0.7 s hold, and a quick gesture leaves a 3 s note empty (user, 22 Dec 2026).
// `swell` lives in both: it has one shape at any length.
//
// Choice (deterministic per word, `seed`): a lyric that is written stretched ("sooo",
// "helllo") always multiplies. Otherwise every variant that fits the hold gets a weight from
// the song's energy, its style kit and the word's place / length; the last few held words'
// variants are penalised (repetition rule, CLAUDE.md §4), and the seed picks.
import { familyAffinity, type StyleFamily, type StyleKit } from '../../../plan/styleKit';
import { rng } from '../../../plan/seed';

export type HeldVariant = 'track' | 'multiply' | 'swell' | 'wave' | 'push' | 'arc' | 'climb' | 'drift' | 'pour' | 'snap' | 'hop' | 'lean' | 'gleam';
export const HELD_SHORT: readonly HeldVariant[] = ['swell', 'snap', 'hop', 'lean', 'gleam'];
export const HELD_LONG: readonly HeldVariant[] = ['track', 'multiply', 'swell', 'wave', 'push', 'arc', 'climb', 'drift', 'pour'];
export const HELD_VARIANTS: readonly HeldVariant[] = [...new Set([...HELD_LONG, ...HELD_SHORT])];
/** a hold shorter than this is short, seconds */
export const HELD_SHORT_SEC = 1.15;
export const isShortHold = (durSec: number) => durSec < HELD_SHORT_SEC;

const FAMILIES: Partial<Record<HeldVariant, readonly StyleFamily[]>> = {
  track: ['cinematic', 'editorial', 'dreamy'], multiply: ['kinetic', 'raw'], swell: ['kinetic', 'raw'], wave: ['dreamy', 'neon'],
  push: ['cinematic', 'raw'], arc: ['dreamy', 'editorial'], climb: ['kinetic', 'editorial'], drift: ['dreamy', 'cinematic'],
  pour: ['editorial', 'neon', 'cinematic'],
  snap: ['kinetic', 'raw', 'neon'], hop: ['kinetic'], lean: ['editorial', 'raw', 'dreamy'], gleam: ['cinematic', 'neon', 'dreamy'],
};

const LETTER = /\p{L}/u;

/** a letter written ≥ 3 times in a row ("sooo", "helllo"): index of its last copy, or −1 */
export function writtenRunEnd(text: string): number {
  const chars = [...text];
  for (let i = 0; i + 2 < chars.length; i++) {
    const c = chars[i].toLowerCase();
    if (!LETTER.test(c) || chars[i + 1].toLowerCase() !== c || chars[i + 2].toLowerCase() !== c) continue;
    let j = i + 2;
    while (j + 1 < chars.length && chars[j + 1].toLowerCase() === c) j++;
    return j;
  }
  return -1;
}

/**
 * Which letter multiplies: a written run ("sooo" → the last o), else a double letter
 * ("hello" → the second l, "need" → the second e), else the held vowel group's last letter.
 */
export function multiplyIndex(text: string, stretchRange: [number, number]): number {
  const run = writtenRunEnd(text);
  if (run >= 0) return run;
  const chars = [...text];
  for (let i = 1; i < chars.length; i++) {
    if (LETTER.test(chars[i]) && chars[i].toLowerCase() === chars[i - 1].toLowerCase()) return i;
  }
  return Math.max(0, Math.min(chars.length - 1, stretchRange[1] - 1));
}

/** how many copies a hold of `durSec` gets (one per ~0.22 s, more for strong holds), 2…7 */
export function multiplyCount(durSec: number, strength: number): number {
  const n = Math.round((durSec / 0.22) * (0.55 + 0.45 * strength));
  return Math.max(2, Math.min(7, n));
}

export interface HeldPickInput {
  text: string;
  strength: number;
  /** length of the hold, seconds */
  durSec: number;
  /** song energy 0..1 (mood), 0.5 when unknown */
  energy: number;
  /** the held word ends its line */
  isLastWord: boolean;
  /** deterministic per word */
  seed: number;
  /** variants of the last held words, newest first */
  prev?: readonly HeldVariant[] | HeldVariant | null;
  /** the hold was known before the word began (only then may the word start unlit); default true */
  early?: boolean;
  kit?: StyleKit | null;
}

/** a variant used 1, 2, 3 held words ago keeps this much of its weight */
const REPEAT = [0.08, 0.3, 0.6];

export function pickHeldVariant(inp: HeldPickInput): HeldVariant {
  const letters = [...inp.text].filter((c) => LETTER.test(c)).length;
  if (writtenRunEnd(inp.text) >= 0 && inp.durSec >= 0.4) return 'multiply';
  const e = Math.max(0, Math.min(1, inp.energy));
  const s = inp.strength;
  const d = inp.durSec;
  const short = isShortHold(d);
  const early = inp.early ?? true;
  const hasDouble = /(\p{L})\1/iu.test(inp.text);
  // weak / unconfirmed holds: the quietest treatment of their length
  if (s < 0.4) return short ? 'gleam' : 'track';
  const w: Partial<Record<HeldVariant, number>> = short ? {
    swell: letters <= 7 ? 0.5 + 0.9 * e : 0,
    snap: letters >= 2 ? 0.5 + 0.9 * e : 0,
    hop: letters >= 2 && letters <= 8 ? 0.2 + 1.1 * e : 0,
    lean: letters >= 3 ? 0.9 : 0,
    gleam: 0.4 + 0.9 * (1 - e),
  } : {
    track: 0.4 + 0.9 * (1 - e),
    multiply: letters >= 2 ? (hasDouble ? 1.8 : 0.7) + 0.5 * e : 0,
    swell: d <= 2.2 && letters <= 7 ? 0.3 + 1.1 * e : 0,
    wave: d >= 1.4 && letters >= 3 ? 0.9 + (d >= 2.5 ? 0.4 : 0) : 0,
    push: inp.isLastWord ? 0.9 + 0.3 * e : 0,
    arc: letters >= 4 ? 1 : 0,
    climb: letters >= 3 && letters <= 9 ? 0.6 + 0.6 * e : 0,
    drift: d >= 1.5 && letters >= 3 ? 0.4 + 1.1 * (1 - e) : 0,
    pour: early ? 0.9 : 0,
  };
  const pool = short ? HELD_SHORT : HELD_LONG;
  const recent = typeof inp.prev === 'string' ? [inp.prev] : inp.prev ?? [];
  const weight = pool.map((v) => {
    const ago = recent.indexOf(v);
    return (w[v] ?? 0) * familyAffinity(inp.kit, FAMILIES[v]) * (ago >= 0 && ago < REPEAT.length ? REPEAT[ago] : 1);
  });
  let r = rng(inp.seed)() * weight.reduce((x, y) => x + y, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weight[i];
    if (r < 0 && weight[i] > 0) return pool[i];
  }
  return short ? 'gleam' : 'track';
}

/** widest the variant makes a word of `letters` letters (× rest width), for the camera's focus box */
export function heldVariantMaxWidth(v: HeldVariant, strength: number, letters: number, durSec = 2): number {
  const n = Math.max(1, letters);
  switch (v) {
    case 'multiply': return 1 + (0.92 * multiplyCount(durSec, strength)) / n + 0.02;
    case 'swell': return 1 + (0.45 * strength) / n + 0.03;
    case 'push': return 1.2;
    case 'wave': case 'hop': case 'lean': case 'gleam': case 'climb': case 'pour': return 1.03;
    case 'arc': return 1.05;
    case 'drift': return 1 + 0.2 / n + 0.03;
    case 'snap': return 1 + (0.04 + 0.08 * strength) / 0.55 + 0.02;
    default: return 1 + (0.05 + 0.11 * strength) / 0.55 + 0.02;
  }
}

/**
 * Width (× rest width) the line layout reserves for a word planned as held, so the variant it
 * gets at runtime opens into its own room instead of into its neighbours ("MONEY RAINIIIING").
 * The variant is picked live (energy, previous hold), so this is the widest one the word is
 * eligible for; weak holds only reserve the tracking-out.
 */
export function heldReserveWidth(text: string, strength: number, durSec: number): number {
  const letters = [...text].filter((c) => LETTER.test(c)).length;
  const s = strength, d = durSec;
  const run = writtenRunEnd(text) >= 0 && d >= 0.4;
  if (isShortHold(d)) {
    if (run) return heldVariantMaxWidth('multiply', s, letters, d);
    if (s < 0.4) return heldVariantMaxWidth('gleam', s, letters, d);
    return Math.max(heldVariantMaxWidth('snap', s, letters, d), letters <= 7 ? heldVariantMaxWidth('swell', s, letters, d) : 1);
  }
  let r = heldVariantMaxWidth('track', s, letters, d);
  if (run || (s >= 0.4 && letters >= 2)) r = Math.max(r, heldVariantMaxWidth('multiply', s, letters, d));
  if (s >= 0.4 && d <= 2.2 && letters <= 7) r = Math.max(r, heldVariantMaxWidth('swell', s, letters, d));
  return r;
}
