// Word timing (pure): syllable-weighted split of a line, beat/onset quantize, active
// line/word lookup and the mapping between performance.now() and song (lyric) time.
import type { BeatGrid, LyricLine, LyricWord, NowPlayingInfo } from '../types';
import { positionAt } from '../nowplaying/position';
import { countSyllables, tokenizeLine } from './syllables';

export { countSyllables, tokenizeLine };

/** Words become active this long before they are sung (CLAUDE.md: ~30–60 ms). */
export const WORD_LEAD_MS = 45;
export const DEFAULT_MAX_SHIFT_MS = 120;

export interface SplitOptions {
  /** A syllable never gets more than this (s); extra line time goes to the last word / the gap. Default 0.55. */
  maxSyllableSec?: number;
  /** The last word is "held" when it lasts at least this long (s)… Default 0.8. */
  heldMinSec?: number;
  /** …and at least this many times its natural length. Default 1.8. */
  heldRatio?: number;
  /** A held word never lasts longer than this (s). Default 4. */
  maxHeldSec?: number;
}

/**
 * Distribute a line's duration over its words by syllable count (line-synced LRC).
 * Words are contiguous from `line.start`. When the line is longer than its syllables can
 * plausibly fill, words keep a natural pace and the last word takes the remaining time
 * (up to `maxHeldSec`) and is marked `held`.
 */
/**
 * Line-synced lyrics: how long one sung syllable takes. A line's LRC span also holds the held
 * last note and the rest before the next line, so spreading the words over the whole span made
 * them run 1–2 s late (10-song test: a four-word disco line spans 4 s, sung in ~1.5 s).
 * Singers place syllables on 8th notes far more often than on quarters → half a beat, clamped;
 * 0.3 s while the tempo is unknown. The span left over goes to the last word (held / rest).
 */
export function syllableSecForTempo(bpm: number | null | undefined, syllableRate?: number | null): number {
  const tempoSec = !bpm || !Number.isFinite(bpm) || bpm <= 0 ? 0.3 : Math.max(0.16, Math.min(0.42, 30 / bpm));
  return Math.max(tempoSec, slowSongSyllableSec(syllableRate));
}

/**
 * Very slow songs (a slow 10-song-test ballad: ≈0.75 sung syllables/s over the line spans) stretch every
 * syllable over seconds; the half-beat rule then lit its five-word opening line in 1.6 s while it
 * is sung over ~9 s. Below SLOW_SYLLABLE_RATE the song's own pace is a floor for the syllable
 * length: PACE_SHARE of the mean syllable spacing (the rest of the span is the held note / rest).
 * Ordinary songs (≥ 1.1 syl/s: ballads 1.2–1.9, pop 2–3.5) are unaffected. 0 = no floor.
 */
export const SLOW_SYLLABLE_RATE = 1.1;
const PACE_SHARE = 0.6;
const MAX_SLOW_SYLLABLE_SEC = 0.9;
export function slowSongSyllableSec(syllableRate: number | null | undefined): number {
  if (!syllableRate || !Number.isFinite(syllableRate) || syllableRate >= SLOW_SYLLABLE_RATE) return 0;
  return Math.min(MAX_SLOW_SYLLABLE_SEC, PACE_SHARE / Math.max(syllableRate, 0.3));
}

/**
 * Sung syllables per second over the whole song, from line starts only (works for line- and
 * word-synced lyrics alike and does not depend on the tempo): per line, syllables / time to the
 * next line; the median over the lines. Rests inside that span pull every song down alike —
 * ballads read ≈ 1.2–1.9, pop 2–3.5, rap 4–5 (logs of the 10-song test). Null with too few lines.
 * Used by the felt-tempo decision (audio/feltTempo.ts).
 */
export function lyricSyllableRate(lines: readonly { text: string; start: number }[]): number | null {
  const rates: number[] = [];
  const sung = lines.filter((l) => l.text.trim() && Number.isFinite(l.start));
  for (let i = 0; i + 1 < sung.length; i++) {
    const span = sung[i + 1].start - sung[i].start;
    if (!(span > 0.5 && span <= 12)) continue; // instrumental break, or two stamps on one moment
    let syl = 0;
    for (const t of tokenizeLine(sung[i].text)) syl += Math.max(1, countSyllables(t));
    if (syl > 0) rates.push(syl / span);
  }
  if (rates.length < 4) return null;
  rates.sort((a, b) => a - b);
  const mid = rates.length >> 1;
  return rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2;
}

export function splitLineIntoWords(
  line: { text: string; start: number; end: number },
  options: SplitOptions = {},
): LyricWord[] {
  const maxSyllableSec = options.maxSyllableSec ?? 0.55; // callers with a tempo pass syllableSecForTempo()
  const heldMinSec = options.heldMinSec ?? 0.8;
  const heldRatio = options.heldRatio ?? 1.8;
  const maxHeldSec = options.maxHeldSec ?? 4;

  const tokens = tokenizeLine(line.text);
  if (tokens.length === 0) return [];
  const duration = Math.max(0, line.end - line.start);
  const syllables = tokens.map((t) => Math.max(1, countSyllables(t)));
  // A comma / full stop inside the line is a short breath.
  const weights = tokens.map((t, i) => syllables[i] + (i < tokens.length - 1 && /[,;:.!?…]$/.test(t) ? 0.5 : 0));
  const total = weights.reduce((a, b) => a + b, 0);

  const perWeight = Math.min(duration / total, maxSyllableSec);
  const words: LyricWord[] = [];
  let t = line.start;
  for (let i = 0; i < tokens.length; i++) {
    const natural = weights[i] * perWeight;
    let end = t + natural;
    let held = false;
    if (i === tokens.length - 1) {
      const remaining = line.end - t;
      const dur = Math.min(Math.max(natural, remaining), Math.max(natural, maxHeldSec));
      end = t + dur;
      held = dur >= heldMinSec && dur >= heldRatio * natural;
    }
    words.push({ text: tokens[i], start: t, end, syllables: syllables[i], quantizeShiftMs: 0, held });
    t = end;
  }
  return words;
}

export interface QuantizeOptions {
  /** grid points per beat that words may snap to (2 = eighth notes). Default 2. */
  subdivisions?: number;
  /** the grid is ignored below this confidence. Default 0.25. */
  minConfidence?: number;
  /** minimum distance between consecutive word starts / minimum word length, ms. Default 60. */
  minWordMs?: number;
}

/**
 * Snap word starts to the nearest beat (or subdivision) / onset within ±maxShiftMs.
 * Works for syllable-split words and for real word-synced words (use a smaller maxShiftMs,
 * e.g. 40). Pure and idempotent: the unquantized start is recovered from `quantizeShiftMs`,
 * so the result can be re-quantized whenever the live grid improves.
 *
 * @param grid beat grid on the SONG timeline: `phaseMs` is the song time (ms) of a beat —
 *             convert the live grid with `gridToSongTime()` first
 * @param onsets onset times in song-time seconds, ascending
 */
export function quantizeWords(
  words: readonly LyricWord[],
  grid: BeatGrid | null,
  onsets: readonly number[] = [],
  maxShiftMs: number = DEFAULT_MAX_SHIFT_MS,
  options: QuantizeOptions = {},
): LyricWord[] {
  const subdivisions = Math.max(1, Math.round(options.subdivisions ?? 2));
  const minConfidence = options.minConfidence ?? 0.25;
  const minWord = (options.minWordMs ?? 60) / 1000;
  const maxShift = Math.max(0, maxShiftMs) / 1000 + 1e-9; // tolerate float error at the bound

  const useGrid =
    grid !== null && grid.bpm !== null && grid.bpm > 0 && grid.phaseMs !== null && grid.confidence >= minConfidence;
  const step = useGrid ? 60 / grid!.bpm! / subdivisions : 0;
  const phase = useGrid ? grid!.phaseMs! / 1000 : 0;

  const originals = words.map((w) => w.start - w.quantizeShiftMs / 1000);
  // Words that were contiguous stay contiguous after the shift.
  const contiguous = words.map((w, i) => i < words.length - 1 && Math.abs(w.end - words[i + 1].start) < 0.02);

  const starts: number[] = [];
  let onsetIdx = 0;
  for (let i = 0; i < words.length; i++) {
    const orig = originals[i];
    let best = orig;
    let bestDist = Infinity;
    if (useGrid) {
      const k = Math.round((orig - phase) / step);
      const cand = phase + k * step;
      const dist = Math.abs(cand - orig);
      // tiny bias towards full beats over subdivisions
      const onBeat = ((k % subdivisions) + subdivisions) % subdivisions === 0;
      if (dist <= maxShift) {
        best = cand;
        bestDist = dist * (onBeat ? 0.85 : 1);
      }
    }
    while (onsetIdx < onsets.length - 1 && onsets[onsetIdx + 1] <= orig) onsetIdx++;
    for (let j = onsetIdx; j <= onsetIdx + 1 && j < onsets.length; j++) {
      const dist = Math.abs(onsets[j] - orig);
      if (dist <= maxShift && dist < bestDist) {
        best = onsets[j];
        bestDist = dist;
      }
    }
    // keep order and a minimum spacing
    const floor = i > 0 ? starts[i - 1] + minWord : -Infinity;
    if (best < floor) best = orig >= floor ? orig : floor;
    starts.push(best);
  }

  return words.map((w, i) => {
    const start = starts[i];
    const next = i < words.length - 1 ? starts[i + 1] : Infinity;
    let end = contiguous[i] ? next : Math.min(w.end, next);
    if (end < start + minWord) end = Math.min(start + minWord, next);
    if (end < start) end = start;
    return { ...w, start, end, quantizeShiftMs: (start - originals[i]) * 1000 };
  });
}

// ---------------------------------------------------------------------------------------
// performance.now() ↔ song time

/**
 * Lyric (song) time in seconds at `perfMs`. `lrcOffsetMs` is the user offset from the debug
 * panel: positive values make the lyrics run EARLIER (lyric time = position + offset).
 */
export function songTimeAt(info: NowPlayingInfo | null, perfMs: number, lrcOffsetMs = 0): number {
  if (!info) return 0;
  return positionAt(info, perfMs) + lrcOffsetMs / 1000;
}

/** Like songTimeAt but not clamped to the track and extrapolated even while paused (for mapping past events). */
export function perfToSongTime(info: NowPlayingInfo, perfMs: number, lrcOffsetMs = 0): number {
  const rate = info.playbackRate > 0 ? info.playbackRate : 1;
  return info.elapsed + ((perfMs - info.timestamp) / 1000) * rate + lrcOffsetMs / 1000;
}

/** performance.now() ms at which the lyric time `songSec` is (was) reached, assuming continuous playback. */
export function songTimeToPerf(info: NowPlayingInfo, songSec: number, lrcOffsetMs = 0): number {
  const rate = info.playbackRate > 0 ? info.playbackRate : 1;
  return info.timestamp + ((songSec - lrcOffsetMs / 1000 - info.elapsed) / rate) * 1000;
}

/** Move the live (performance.now()-based) beat grid onto the song timeline for quantizeWords(). */
export function gridToSongTime(grid: BeatGrid, info: NowPlayingInfo, lrcOffsetMs = 0): BeatGrid {
  if (grid.bpm === null || grid.phaseMs === null) return grid;
  const rate = info.playbackRate > 0 ? info.playbackRate : 1;
  return {
    bpm: grid.bpm / rate,
    confidence: grid.confidence,
    phaseMs: perfToSongTime(info, grid.phaseMs, lrcOffsetMs) * 1000,
  };
}

/** Onset times (performance.now() ms) → song-time seconds for quantizeWords(). */
export function onsetsToSongTime(onsetsPerfMs: readonly number[], info: NowPlayingInfo, lrcOffsetMs = 0): number[] {
  return onsetsPerfMs.map((t) => perfToSongTime(info, t, lrcOffsetMs));
}

// ---------------------------------------------------------------------------------------
// active line / word

export interface ActivePosition {
  /** index into `lines` of the line being sung, -1 before the first line / in no line */
  lineIndex: number;
  /** index into line.words of the newest started word, -1 when none started yet */
  wordIndex: number;
  line: LyricLine | null;
  word: LyricWord | null;
  /** 0..1 through the line */
  lineProgress: number;
  /** 0..1 through the word (1 once it ended) */
  wordProgress: number;
}

const NONE: ActivePosition = { lineIndex: -1, wordIndex: -1, line: null, word: null, lineProgress: 0, wordProgress: 0 };

/**
 * Line and word at `songTime` (seconds, already including the LRC offset). Words switch
 * `leadMs` early so the animation starts just before the word is sung. Lines must be sorted
 * by start.
 */
export function activeLineAndWord(
  lines: readonly LyricLine[],
  songTime: number,
  leadMs: number = WORD_LEAD_MS,
): ActivePosition {
  const t = songTime + leadMs / 1000;
  // last line with start <= t
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return NONE;
  const line = lines[found];
  if (t >= line.end && found === lines.length - 1) return NONE;
  if (t >= line.end && lines[found + 1].start > t) return NONE;

  const span = line.end - line.start;
  const lineProgress = span > 0 ? Math.min(1, Math.max(0, (t - line.start) / span)) : 1;
  let wordIndex = -1;
  for (let i = 0; i < line.words.length; i++) {
    if (line.words[i].start <= t) wordIndex = i;
    else break;
  }
  const word = wordIndex >= 0 ? line.words[wordIndex] : null;
  let wordProgress = 0;
  if (word) {
    const wspan = word.end - word.start;
    wordProgress = wspan > 0 ? Math.min(1, Math.max(0, (t - word.start) / wspan)) : 1;
  }
  return { lineIndex: found, wordIndex, line, word, lineProgress, wordProgress };
}
