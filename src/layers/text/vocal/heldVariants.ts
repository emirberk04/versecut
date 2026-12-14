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
//
// Choice (deterministic per word, `seed`): a lyric that is written stretched ("sooo",
// "helllo") always multiplies. Otherwise every variant that fits the hold gets a weight from
// the song's energy and the word's place / length, the previous held word's variant is
// penalised (repetition rule, CLAUDE.md §4), and the seed picks among the weighted ones.
import { rng } from '../../../plan/seed';

export type HeldVariant = 'track' | 'multiply' | 'swell' | 'wave' | 'push';
export const HELD_VARIANTS: readonly HeldVariant[] = ['track', 'multiply', 'swell', 'wave', 'push'];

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
  /** variant of the previous held word, if any */
  prev?: HeldVariant | null;
}

export function pickHeldVariant(inp: HeldPickInput): HeldVariant {
  const letters = [...inp.text].filter((c) => LETTER.test(c)).length;
  if (writtenRunEnd(inp.text) >= 0 && inp.durSec >= 0.4) return 'multiply';
  const e = Math.max(0, Math.min(1, inp.energy));
  const s = inp.strength;
  const d = inp.durSec;
  const hasDouble = /(\p{L})\1/iu.test(inp.text);
  const w: Record<HeldVariant, number> = {
    // calm songs, weak / unconfirmed holds: the quietest treatment
    track: 0.6 + 1.2 * (1 - e) + (s < 0.4 ? 1.5 : 0),
    multiply: s >= 0.4 && d >= 0.7 && letters >= 2 ? (hasDouble ? 2.2 : 0.9) + 0.6 * e : 0,
    swell: s >= 0.4 && d <= 2.2 && letters <= 7 ? 0.5 + 1.6 * e : 0,
    wave: s >= 0.45 && d >= 1.4 ? 0.7 + 0.8 * (1 - Math.abs(e - 0.5) * 2) + (d >= 2.5 ? 0.6 : 0) : 0,
    push: s >= 0.4 && inp.isLastWord && d >= 1.2 ? 1.1 + 0.4 * e : 0,
  };
  if (inp.prev && w[inp.prev] > 0) w[inp.prev] *= 0.25;
  const total = HELD_VARIANTS.reduce((a, v) => a + w[v], 0);
  let r = rng(inp.seed)() * total;
  for (const v of HELD_VARIANTS) {
    r -= w[v];
    if (r < 0 && w[v] > 0) return v;
  }
  return 'track';
}

/** widest the variant makes a word of `letters` letters (× rest width), for the camera's focus box */
export function heldVariantMaxWidth(v: HeldVariant, strength: number, letters: number, durSec = 2): number {
  const n = Math.max(1, letters);
  switch (v) {
    case 'multiply': return 1 + (0.92 * multiplyCount(durSec, strength)) / n + 0.02;
    case 'swell': return 1 + (0.45 * strength) / n + 0.03;
    case 'push': return 1.2;
    case 'wave': return 1.03;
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
  let r = heldVariantMaxWidth('track', s, letters, d);
  const multiply = (writtenRunEnd(text) >= 0 && d >= 0.4) || (s >= 0.4 && d >= 0.7 && letters >= 2);
  if (multiply) r = Math.max(r, heldVariantMaxWidth('multiply', s, letters, d));
  if (s >= 0.4 && d <= 2.2 && letters <= 7) r = Math.max(r, heldVariantMaxWidth('swell', s, letters, d));
  return r;
}
