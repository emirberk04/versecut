// Debug forcing (`?cam=<moveId>`): a repeating cue aligned to the beat grid, so one move can
// be inspected in isolation. Pure in the frame.
import type { BeatState, CameraCueState } from '../../core/types';
import { getCameraMoveMeta } from './moves';

export function forcedCue(id: string, time: number, beat: BeatState): CameraCueState | null {
  const meta = getCameraMoveMeta(id);
  if (!meta) return null;
  const beats = meta.defaultBeats;
  const periodBeats = id === 'zoom-punch' ? 1 : meta.kind === 'continuous' ? beats : Math.max(4, beats * 2);
  const bs = beat.beatSec > 0 ? beat.beatSec : 0.5;
  // song time of beat 0 (only meaningful when the grid is locked; else an arbitrary origin)
  const origin = beat.locked ? time - (beat.index + beat.phase) * bs : 0;
  const period = periodBeats * bs;
  const n = Math.floor((time - origin) / period);
  const start = origin + n * period;
  const duration = beats * bs;
  const progress = (time - start) / duration;
  if (progress < 0 || progress > 1) return null;
  return {
    id, start, duration, progress, intensity: 0.8, sign: n % 2 === 0 ? 1 : -1, seed: n, big: meta.isBig,
  };
}
