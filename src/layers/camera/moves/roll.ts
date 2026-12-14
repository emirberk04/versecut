// "Roll (yatma)" — the camera tilts 10–20° around its axis and settles back with a slight
// overshoot (back.out), for chorus-internal transitions. A small zoom-in hides the corners.
import { easeOutBack, easeOutCubic } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const ROLL_MIN = 10 * DEG;
export const ROLL_MAX = 20 * DEG;
const PEAK = 0.3;

export function rollShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < PEAK) return easeOutCubic(p / PEAK);
  // 1 → slightly past 0 → 0 (back.out from 0 to 1, mirrored)
  return 1 - easeOutBack((p - PEAK) / (1 - PEAK), 1.4);
}

export const roll: CameraMove = {
  apply(out, cue) {
    const s = rollShape(cue.progress);
    if (s === 0) return;
    const dir = cue.sign < 0 ? -1 : 1;
    out.roll += dir * (ROLL_MIN + (ROLL_MAX - ROLL_MIN) * cue.intensity) * s;
    out.zoom += 0.04 * Math.abs(s);
  },
};

export const rollMeta: CameraMoveMeta = {
  label: 'Roll', kind: 'accent', defaultBeats: 2,
  bestFor: ['chorus'], energy: [0.4, 1], isBig: false, families: ['kinetic', 'neon'],
};
