// What the singing should look like according to the lyric timing — the lyric half of the
// automatic sync (lag.ts compares it with the vocal-like level heard live, audio/vocal.ts).
// Pure; unit-tested.
import type { LyricLine } from '../types';

/** bin width of every curve of the aligner, seconds */
export const SYNC_BIN_SEC = 0.02;

export interface ExpectedCurves {
  /** lyric time of bin 0 is 0; value per SYNC_BIN_SEC */
  onset: Float32Array;
  activity: Float32Array;
  /** lyric-time seconds of every expected onset (word / syllable starts, or line starts) */
  onsetTimes: number[];
  wordSynced: boolean;
}

/** a sung word without a known end is assumed to sound this long at most */
const MAX_IMPLIED_WORD_SEC = 1.2;
/** triangular onset kernel: ± this many bins */
const ONSET_HALF_BINS = 3;

function stamp(curve: Float32Array, timeSec: number, weight: number): void {
  const c = timeSec / SYNC_BIN_SEC;
  const k0 = Math.round(c);
  for (let d = -ONSET_HALF_BINS; d <= ONSET_HALF_BINS; d++) {
    const k = k0 + d;
    if (k < 0 || k >= curve.length) continue;
    const w = 1 - Math.abs(k - c) / (ONSET_HALF_BINS + 1);
    if (w > 0 && weight * w > curve[k]) curve[k] = weight * w;
  }
}

function fill(curve: Float32Array, from: number, to: number): void {
  const a = Math.max(0, Math.round(from / SYNC_BIN_SEC));
  const b = Math.min(curve.length, Math.round(to / SYNC_BIN_SEC));
  for (let k = a; k < b; k++) curve[k] = 1;
}

/**
 * Expected vocal onsets and vocal activity over the song.
 *
 * Word-synced lyrics: an onset at every word start (and at every syllable fragment the record
 * times), activity for as long as each word is sung. Line-synced lyrics: the word times are our
 * own guess (syllable split), so only what the record really says is used — an onset at each
 * line start, activity from there to the guessed end of the line's last word.
 */
export function buildExpected(lines: readonly LyricLine[], wordSynced: boolean, durationSec: number): ExpectedCurves {
  const last = lines.length ? lines[lines.length - 1] : null;
  const span = Math.max(durationSec || 0, last ? last.end : 0, 1) + 10;
  const n = Math.ceil(span / SYNC_BIN_SEC);
  const onset = new Float32Array(n);
  const activity = new Float32Array(n);
  const onsetTimes: number[] = [];
  for (const line of lines) {
    if (!line.text.trim()) continue;
    const words = line.words;
    if (wordSynced && words.length) {
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        // the first word of a line follows a breath: the clearest onset there is
        stamp(onset, w.start, i === 0 ? 1 : 0.7);
        onsetTimes.push(w.start);
        for (const f of w.syllableTimes?.slice(1) ?? []) {
          stamp(onset, f.start, 0.4);
        }
        const end = w.endImplied ? Math.min(w.end, w.start + MAX_IMPLIED_WORD_SEC) : w.end;
        fill(activity, w.start, Math.max(end, w.start + 0.12));
      }
    } else {
      stamp(onset, line.start, 1);
      onsetTimes.push(line.start);
      const sungEnd = words.length ? Math.min(line.end, words[words.length - 1].end) : Math.min(line.end, line.start + 2.5);
      fill(activity, line.start, Math.max(sungEnd, line.start + 0.4));
    }
  }
  return { onset, activity, onsetTimes, wordSynced };
}
