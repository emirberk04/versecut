// "Yavaş itme" — an imperceptibly slow approach over a line (2–5 %). Sine in-out up over the
// first 85 % of the cue, then a soft return over the rest (usually while the line exits), so
// the cue starts and ends at rest.
import { easeInOutSine } from './ease';
import { type CameraMove, type CameraMoveMeta } from './types';

export const PUSH_IN_MIN = 0.02;
export const PUSH_IN_MAX = 0.05;
const HOLD_END = 0.85;

export function pushInShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < HOLD_END) return easeInOutSine(p / HOLD_END);
  return 1 - easeInOutSine((p - HOLD_END) / (1 - HOLD_END));
}

export const pushIn: CameraMove = {
  apply(out, cue) {
    out.zoom += (PUSH_IN_MIN + (PUSH_IN_MAX - PUSH_IN_MIN) * cue.intensity) * pushInShape(cue.progress);
  },
};

export const pushInMeta: CameraMoveMeta = {
  label: 'Yavaş itme', kind: 'continuous', defaultBeats: 8,
  bestFor: ['verse', 'intro', 'bridge'], energy: [0, 0.7], isBig: false, families: ['cinematic', 'dreamy', 'editorial'],
};
