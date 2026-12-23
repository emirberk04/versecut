// The aligner's worker side as a plain function: keeps what was heard of the current song and
// measures the words again after every new part. Same code in the worker and in unit tests.
import type { LyricLine } from '../types';
import { HeardTrack, measureWords, type Measurement } from './measure';

export type AlignRequest =
  | { t: 'load'; song: number; lines: LyricLine[]; wordSynced: boolean; durationSec: number; cols: number[] }
  | { t: 'rows'; song: number; rows: Float32Array; startSec: number; keepFrom: number; keepTo: number };

export interface AlignReply { song: number; m: Measurement; ms: number }

export function createAlignHandler(post: (r: AlignReply) => void, clock: () => number = () => 0): (m: AlignRequest) => void {
  let song = -1;
  let lines: LyricLine[] = [];
  let wordSynced = false;
  let track: HeardTrack | null = null;
  let shift: number | null = null;
  return (m) => {
    if (m.t === 'load') {
      ({ song, lines, wordSynced } = m);
      track = new HeardTrack(m.durationSec, m.cols);
      shift = null;
      return;
    }
    if (m.song !== song || !track) return;
    const t0 = clock();
    track.put(m.rows, m.startSec, m.keepFrom, m.keepTo);
    const r = measureWords(lines, track, wordSynced, shift);
    shift = r.shift;
    post({ song, m: r, ms: clock() - t0 });
  };
}
