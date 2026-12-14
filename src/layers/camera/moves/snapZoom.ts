// "Mercek zoom'u / snap zoom" — the zoom LENS is cranked in three to five frames and then held:
// an optical zoom (only the field of view changes: no dolly, so no perspective shift, no blur)
// with no ease and no spring-back, released just as flat when the cue ends. The hard, held,
// "flat" zoom of 1970s Shaw Brothers kung-fu pictures and Sergio Leone, and of Hype Williams'
// aggressive reframing — unlike the crash zoom (dolly + radial blur + overshoot) and the zoom
// punch (springs back at once).
// Shape: linear ramp over SNAP_IN_SEC, hold, linear release over SNAP_OUT_SEC (rest at 0 and 1).
// The CameraLayer keeps the framed line inside the frame (no crop): a long line gets less of it.
import { type CameraMove, type CameraMoveMeta } from './types';

/** lens change at full intensity, degrees (base fov 40° → 26°: ×1.58) */
export const SNAP_FOV_MIN = 5;
export const SNAP_FOV_MAX = 14;
/** the crank: 4–5 frames at 60 fps */
export const SNAP_IN_SEC = 0.075;
export const SNAP_OUT_SEC = 0.06;

export function snapShape(p: number, durationSec: number): number {
  if (p <= 0 || p >= 1) return 0;
  const d = durationSec > 0 && Number.isFinite(durationSec) ? durationSec : 1;
  const tin = Math.min(0.4, SNAP_IN_SEC / d);
  const tout = Math.min(0.3, SNAP_OUT_SEC / d);
  if (p < tin) return p / tin;
  if (p > 1 - tout) return (1 - p) / tout;
  return 1;
}

export const snapZoom: CameraMove = {
  apply(out, cue) {
    const s = snapShape(cue.progress, cue.duration);
    if (s === 0) return;
    // fades out with the intensity (calm mode takes it to nothing)
    const k = Math.min(1, cue.intensity / 0.15);
    out.fov -= (SNAP_FOV_MIN + (SNAP_FOV_MAX - SNAP_FOV_MIN) * cue.intensity) * k * s;
  },
};

export const snapZoomMeta: CameraMoveMeta = {
  label: 'Mercek zoom (snap)', kind: 'accent', defaultBeats: 2,
  bestFor: ['chorus', 'verse'], energy: [0.5, 1], isBig: false, families: ['raw', 'kinetic'],
  caps: { fovMin: -SNAP_FOV_MAX },
};
