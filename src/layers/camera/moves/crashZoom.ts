// "Crash zoom" (big) — very fast, hard zoom with anticipation and overshoot (CLAUDE.md §4:
// "zoom-in'den önce hafif geri çekilme"):
//   0.00–0.12  anticipation: pull back ~2 %
//   0.12–0.24  slam in to +(12–22) % with back.out overshoot, radial blur on the way in
//   0.24–0.70  hold (a hair of drift so it is not dead)
//   0.70–1.00  release back to rest (expo in-out feel)
// Also narrows the FOV a little during the slam (dolly-zoom bite) and kicks the roll.
import { easeInOutSine, easeOutBack } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const CRASH_ZOOM_MIN = 0.12;
export const CRASH_ZOOM_MAX = 0.22;
const A_END = 0.12;
const SLAM_END = 0.24;
const HOLD_END = 0.7;
const ANTICIPATION = 0.02;

export function crashZoomShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < A_END) return -ANTICIPATION * Math.sin((p / A_END) * Math.PI * 0.5);
  if (p < SLAM_END) {
    const q = (p - A_END) / (SLAM_END - A_END);
    return -ANTICIPATION + (1 + ANTICIPATION) * easeOutBack(q, 2.2);
  }
  if (p < HOLD_END) return 1;
  return 1 - easeInOutSine((p - HOLD_END) / (1 - HOLD_END));
}

export const crashZoom: CameraMove = {
  apply(out, cue) {
    const p = cue.progress;
    if (p <= 0 || p >= 1) return;
    const amp = CRASH_ZOOM_MIN + (CRASH_ZOOM_MAX - CRASH_ZOOM_MIN) * cue.intensity;
    out.zoom += amp * crashZoomShape(p);
    if (p >= A_END && p < SLAM_END) {
      const q = (p - A_END) / (SLAM_END - A_END);
      const burst = Math.sin(q * Math.PI); // 0 → 1 → 0 across the slam
      out.blurZoom += 0.8 * cue.intensity * burst;
      out.fov -= 2.5 * cue.intensity * burst;
      out.roll += (cue.sign < 0 ? -1 : 1) * 1.5 * DEG * cue.intensity * burst;
    }
  },
};

export const crashZoomMeta: CameraMoveMeta = {
  label: 'Crash zoom', kind: 'accent', defaultBeats: 2,
  bestFor: ['chorus'], energy: [0.6, 1], isBig: true, families: ['raw', 'kinetic'],
};
