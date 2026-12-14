// Hero word scoring (CLAUDE.md §4): exactly one hero per line.
//   non-stopword +1 · long +1 · repeats in the song (hook) +1 · concept +2 · line end +1 · on beat +1
//
// The first five are static and computed by PlanBuilder. "On beat" needs the live beat grid,
// which does not exist when the plan is built, so it is applied in two possible places:
//   • PlanBuilder accepts an optional `beatScorer` hook (for tests / a future offline grid);
//   • at runtime the Director adds ON_BEAT_BONUS with isOnBeat() the first time a line comes
//     up while the grid is locked, and then keeps that hero for the rest of the song
//     (see Director.resolveHero). The plan itself is never mutated, so it stays deterministic.
import type { BeatGrid, LyricLine, LyricWord } from '../core/types';
import type { ConceptLookup } from './concepts';
import { isStopword, normalizeWord } from './stopwords';

export const LONG_WORD_LETTERS = 6;
/** a non-stopword that occurs at least this often in the song counts as a hook word */
export const HOOK_MIN_COUNT = 3;
export const ON_BEAT_BONUS = 1;
export const ON_BEAT_TOLERANCE_MS = 70;

export interface HeroScoreParts {
  nonStopword: number;
  long: number;
  repeats: number;
  concept: number;
  lineEnd: number;
  onBeat: number;
}

export interface HeroScore {
  total: number;
  parts: HeroScoreParts;
  conceptId: string | null;
}

/** Optional plan-time on-beat hook: return the bonus (normally 0 or ON_BEAT_BONUS). */
export type BeatScorer = (word: LyricWord, line: LyricLine) => number;

export interface HeroContext {
  /** normalised word → occurrences in the whole song */
  wordCounts: ReadonlyMap<string, number>;
  concepts: ConceptLookup;
  beatScorer?: BeatScorer;
}

export function countWords(lines: readonly LyricLine[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of lines) for (const w of l.words) {
    const n = normalizeWord(w.text);
    if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return counts;
}

export function scoreLineWords(line: LyricLine, ctx: HeroContext): HeroScore[] {
  const last = line.words.length - 1;
  // fine concept ids with the dictionary's exclude phrases applied in context ("fall in love")
  const concepts = ctx.concepts.matchLine(line.words.map((w) => w.text));
  return line.words.map((w, i) => {
    const n = normalizeWord(w.text);
    const stop = !n || isStopword(n);
    const conceptId = concepts[i];
    const parts: HeroScoreParts = {
      nonStopword: stop ? 0 : 1,
      long: n.length >= LONG_WORD_LETTERS ? 1 : 0,
      repeats: !stop && (ctx.wordCounts.get(n) ?? 0) >= HOOK_MIN_COUNT ? 1 : 0,
      concept: conceptId ? 2 : 0,
      lineEnd: i === last ? 1 : 0,
      onBeat: ctx.beatScorer ? ctx.beatScorer(w, line) : 0,
    };
    const total = parts.nonStopword + parts.long + parts.repeats + parts.concept + parts.lineEnd + parts.onBeat;
    return { total, parts, conceptId };
  });
}

/**
 * Index of the best score, −1 for an empty line. Ties: the longer word wins, then the later
 * one (the end of a line carries the stress more often than the start).
 */
export function pickHero(scores: readonly number[], words: readonly { text: string }[]): number {
  let best = -1;
  for (let i = 0; i < scores.length; i++) {
    if (best < 0) { best = i; continue; }
    const d = scores[i] - scores[best];
    if (d > 0) best = i;
    else if (d === 0) {
      const li = normalizeWord(words[i].text).length;
      const lb = normalizeWord(words[best].text).length;
      if (li >= lb) best = i;
    }
  }
  return best;
}

/** Is `songSec` within `toleranceMs` of a beat of `grid` (grid on the SONG timeline, see gridToSongTime)? */
export function isOnBeat(
  songSec: number,
  grid: BeatGrid | null,
  toleranceMs: number = ON_BEAT_TOLERANCE_MS,
  minConfidence = 0.25,
): boolean {
  if (!grid || grid.bpm === null || grid.bpm <= 0 || grid.phaseMs === null || grid.confidence < minConfidence) return false;
  const period = 60000 / grid.bpm;
  const d = (((songSec * 1000 - grid.phaseMs) % period) + period) % period;
  return Math.min(d, period - d) <= toleranceMs;
}

/** Hero index with the live on-beat bonus added to the plan's static scores. */
export function rescoreHeroWithBeat(
  staticScores: readonly number[],
  words: readonly LyricWord[],
  songGrid: BeatGrid | null,
): number {
  const scores = staticScores.map((s, i) => s + (words[i] && isOnBeat(words[i].start, songGrid) ? ON_BEAT_BONUS : 0));
  return pickHero(scores, words);
}
