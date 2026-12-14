// "Yörünge / arc" — the camera travels a slow arc AROUND the line (the position orbits the
// look-at point and keeps looking at the text), so the flat lyric turns in real perspective, a
// few degrees, like a dolly on a curved track. Not the hold-orbit of a held word (that one is a
// focus move); this is the line-level version for static lines in choruses / bridges.
// Shape: imperceptible start, sine in-out out to the side over the first 80 % of the cue, a
// soft return over the rest (usually while the line exits). Rest at 0 and 1.
// Craft: the slow lateral arcs of Roger Deakins / Emmanuel Lubezki around a still subject —
// the move is felt as depth, never noticed as a move.
import { easeInOutSine } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const ARC_MIN = 3 * DEG;
export const ARC_MAX = 7 * DEG;
const OUT_END = 0.8;

export function arcShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < OUT_END) return easeInOutSine(p / OUT_END);
  return 1 - easeInOutSine((p - OUT_END) / (1 - OUT_END));
}

export const arc: CameraMove = {
  apply(out, cue) {
    const s = arcShape(cue.progress);
    if (s === 0) return;
    const dir = cue.sign < 0 ? -1 : 1;
    out.orbitYaw += dir * (ARC_MIN + (ARC_MAX - ARC_MIN) * cue.intensity) * s;
    // a whisper of pitch so the arc is not perfectly flat, and a touch closer (hides nothing, adds intent)
    out.orbitPitch -= 0.8 * DEG * cue.intensity * s;
    out.zoom += 0.015 * s;
  },
};

export const arcMeta: CameraMoveMeta = {
  label: 'Yörünge (arc)', kind: 'continuous', defaultBeats: 8,
  bestFor: ['chorus', 'bridge', 'outro'], energy: [0, 0.85], isBig: false, families: ['cinematic', 'dreamy'],
};
