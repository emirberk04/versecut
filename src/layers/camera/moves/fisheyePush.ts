// "Balıkgözü / fisheye push" (big) — Hype Williams' signature lens: the camera comes very close
// on a wide, bulging lens, so the picture both grows and bends — the lyric "swells" out of the
// screen like a cartoon. Three things move together: the lens widens while the dolly closes in
// by the same amount (the lyric keeps its size, the world behind it shrinks away — a wide lens
// up close), a little real push on top, and the barrel channel bulges the centre.
// The barrel keeps the corners where they are: text near the edge is squeezed, never cropped;
// the lyric box sits in the middle, where the bulge only magnifies. Never on a ballad.
// Shape: fast in (ease-out over 22 %), held with a slow breath, out over the last 22 %.
import { dollyCompensation } from './dollyZoom';
import { easeInOutSine, easeOutCubic } from './ease';
import { BARREL_MAX, BASE_FOV_DEG, type CameraMove, type CameraMoveMeta } from './types';

/** barrel at intensity 0 / 1 */
export const FISHEYE_BARREL_MIN = 0.14;
export const FISHEYE_BARREL_MAX = BARREL_MAX;
/** lens widening at the peak, degrees (dolly-compensated) */
export const FISHEYE_FOV = 5;
/** real push on top at intensity 1 */
export const FISHEYE_PUSH = 0.05;
const IN_END = 0.22;
const OUT_START = 0.78;

export function fisheyeShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < IN_END) return easeOutCubic(p / IN_END);
  if (p > OUT_START) return 1 - easeInOutSine((p - OUT_START) / (1 - OUT_START));
  return 1;
}

export const fisheyePush: CameraMove = {
  apply(out, cue, ctx) {
    const s = fisheyeShape(cue.progress);
    if (s === 0) return;
    const k = Math.min(1, cue.intensity / 0.15);
    // a slow breath while held, so the frame is not frozen (± 6 % of the bulge)
    const breath = 1 + 0.06 * Math.sin(2 * Math.PI * cue.progress * 1.5) * (cue.progress > IN_END && cue.progress < OUT_START ? 1 : 0);
    out.barrel += (FISHEYE_BARREL_MIN + (FISHEYE_BARREL_MAX - FISHEYE_BARREL_MIN) * cue.intensity) * k * s * breath;
    const dFov = FISHEYE_FOV * k * s;
    out.fov += dFov;
    out.zoom += dollyCompensation(ctx.fovDeg ?? BASE_FOV_DEG, dFov) + FISHEYE_PUSH * cue.intensity * s;
  },
};

export const fisheyePushMeta: CameraMoveMeta = {
  label: 'Balıkgözü', kind: 'accent', defaultBeats: 4,
  bestFor: ['chorus'], energy: [0.5, 1], isBig: true, families: ['kinetic', 'raw', 'neon'],
};
