// "Dutch açı / dutch-in" — the camera snaps to a canted angle on the hit and HOLDS it over the
// line, then levels out as the line leaves. Roll (Stage 3) is a tilt-and-settle accent; this is
// a held composition: the line plays out in an off-kilter frame (unease, swagger, tension).
// Snap in over the first 10 % (cubic out), hold, ease back over the last 20 %. Rest at 0 and 1.
// A small zoom keeps the corners covered. sign = direction of the cant.
// Craft: Carol Reed / Robert Krasker's The Third Man, Spike Lee's dutch angles, Kyle Cooper.
import { easeInOutSine, easeOutCubic } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const DUTCH_MIN = 4 * DEG;
export const DUTCH_MAX = 8 * DEG;
const SNAP_END = 0.1;
const HOLD_END = 0.8;

export function dutchShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < SNAP_END) return easeOutCubic(p / SNAP_END);
  if (p < HOLD_END) return 1;
  return 1 - easeInOutSine((p - HOLD_END) / (1 - HOLD_END));
}

export const dutchIn: CameraMove = {
  apply(out, cue) {
    const s = dutchShape(cue.progress);
    if (s === 0) return;
    const dir = cue.sign < 0 ? -1 : 1;
    out.roll += dir * (DUTCH_MIN + (DUTCH_MAX - DUTCH_MIN) * cue.intensity) * s;
    out.zoom += 0.025 * s;
  },
};

export const dutchInMeta: CameraMoveMeta = {
  label: 'Dutch açı', kind: 'accent', defaultBeats: 8,
  bestFor: ['chorus', 'verse'], energy: [0.45, 1], isBig: false, families: ['raw', 'neon'],
};
