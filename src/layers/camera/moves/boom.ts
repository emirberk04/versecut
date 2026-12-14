// "Kren / boom" — a crane move that lands on a new section: the camera rises (or sinks) on an
// arc around the look-at point while the old section clears, then descends (rises) onto the new
// line as it enters and settles level. The orbit gives the flat text a true keystone for a
// moment, which a plain tilt cannot. Rest at 0 and 1: out over the first 35 % (screen usually
// empty / old line leaving), the long landing over the rest (expo-like ease out).
// sign +1 = crane DOWN onto the line (camera starts above, looking down), −1 = crane up.
// Craft: the section-opening crane of title sequences and Spike Jonze / Hype Williams videos —
// the frame "arrives" on the new part of the song instead of cutting to it.
import { easeInOutSine, easeOutCubic } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const BOOM_MIN = 3 * DEG;
export const BOOM_MAX = 6 * DEG;
const RISE_END = 0.35;

export function boomShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < RISE_END) return easeInOutSine(p / RISE_END);
  return 1 - easeOutCubic((p - RISE_END) / (1 - RISE_END));
}

export const boom: CameraMove = {
  apply(out, cue) {
    const s = boomShape(cue.progress);
    if (s === 0) return;
    const down = cue.sign < 0 ? -1 : 1;
    const amp = BOOM_MIN + (BOOM_MAX - BOOM_MIN) * cue.intensity;
    // orbitPitch < 0: camera above the look-at point, looking down
    out.orbitPitch -= down * amp * s;
    out.y += down * 14 * cue.intensity * s;
    out.zoom -= 0.03 * cue.intensity * s; // a crane opens the frame a little
  },
};

export const boomMeta: CameraMoveMeta = {
  label: 'Kren (boom)', kind: 'accent', defaultBeats: 4,
  bestFor: ['intro', 'verse', 'bridge', 'outro'], energy: [0, 0.8], isBig: false, families: ['cinematic', 'editorial'],
};
