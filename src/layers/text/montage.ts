// Quick-cut montage before a strong payoff (docs T9; Pablo Ferro's trailers): in the last beat
// before the hit, when the music is building and the screen is already empty, 4–6 of the song's
// own words flash past on 24 fps film frames, each at another size and place, the last one
// smallest — then nothing for two frames, then the payoff. The scene stays; only words are cut.
// Pure timing (`montageAt`), so a seek shows the same frame. Every cut asks the flash governor.
import type { LyricLine } from '../../core/types';
import { hash01 } from './entrances/stagger';
import { isStopword, normalizeWord } from '../../plan/stopwords';

export const MONTAGE = {
  /** expected strength of the payoff and build-up level it takes */
  strength: 0.6,
  build: 0.35,
  fps: 24,
  /** film frames per word, and of black air before the hit */
  hold: 2,
  air: 2,
  words: [4, 6] as [number, number],
  /** cap height × viewport height: alternately large and small */
  big: [0.2, 0.3] as [number, number],
  small: [0.05, 0.09] as [number, number],
};

/** the song's most repeated content words (not the payoff's own), most frequent first */
export function montageWords(lines: readonly LyricLine[], avoid: ReadonlySet<string>, max = MONTAGE.words[1]): string[] {
  const n = new Map<string, { text: string; n: number }>();
  for (const l of lines) for (const w of l.words) {
    const k = normalizeWord(w.text);
    if (k.length < 4 || isStopword(k) || avoid.has(k)) continue;
    const e = n.get(k);
    if (e) e.n++;
    else n.set(k, { text: w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), n: 1 });
  }
  return [...n.values()].sort((a, b) => b.n - a.n || b.text.length - a.text.length).slice(0, max).map((e) => e.text);
}

export interface MontageCut {
  /** index into the words */
  i: number;
  /** start of this cut, song seconds */
  at: number;
  /** cap height × viewport height, centre (shares of the viewport, from the centre) */
  cap: number;
  x: number;
  y: number;
}

/** The word on screen at time `t` for a payoff at `hit` (null: none). */
export function montageAt(t: number, hit: number, beatSec: number, count: number, seed: number): MontageCut | null {
  const f = 1 / MONTAGE.fps;
  const end = hit - MONTAGE.air * f;
  const n = Math.min(count, Math.max(0, Math.floor((beatSec - MONTAGE.air * f) / (MONTAGE.hold * f) + 1e-6)), MONTAGE.words[1]);
  if (n < MONTAGE.words[0]) return null;
  const start = end - n * MONTAGE.hold * f;
  if (t < start || t >= end) return null;
  const i = Math.min(n - 1, Math.floor((t - start) / (MONTAGE.hold * f) + 1e-6));
  const big = (n - 1 - i) % 2 === 1; // the last word is small: the hit is the big one
  const [lo, hi] = big ? MONTAGE.big : MONTAGE.small;
  const side = (i + (seed & 1)) % 2 ? 1 : -1;
  return {
    i, at: start + i * MONTAGE.hold * f, cap: lo + (hi - lo) * hash01(seed, i, 1),
    x: big ? side * 0.06 * hash01(seed, i, 2) : side * (0.12 + 0.2 * hash01(seed, i, 2)), y: (hash01(seed, i, 3) - 0.5) * (big ? 0.16 : 0.5),
  };
}
