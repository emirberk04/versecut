// "Dolly zoom / Vertigo" (big) — Hitchcock's Vertigo (1958) / Spielberg's Jaws (1975): the lens
// widens while the camera dollies in exactly enough to keep the subject the same size, so the
// world behind it stretches away (sign +1) — or the lens narrows while dollying out, the world
// closing in (sign −1). Here the subject is the lyric plane: its size holds (it grows a hair, so
// the build is felt), the backdrop (drawn at infinity, it follows the fov fully) and any 3D
// scatter recede / loom. Used as a build into a new block (pre-chorus), never with another big move.
// Shape: slow sine build over 80 % of the cue, a fast release in the last 20 % (lands on the
// downbeat of the new section). Rest at 0 and 1.
import { easeInCubic, easeInOutSine } from './ease';
import { BASE_FOV_DEG, type CameraMove, type CameraMoveMeta } from './types';

/** lens change at intensity 0 / 1, degrees (CAMERA_CAPS.fov allows 8) */
export const DOLLY_ZOOM_FOV_MIN = 4;
export const DOLLY_ZOOM_FOV_MAX = 7.5;
/** extra magnification of the text at the peak (so the build is felt, not only seen behind) */
const TEXT_GROW = 0.025;
const BUILD_END = 0.8;

export function dollyZoomShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < BUILD_END) return easeInOutSine(p / BUILD_END);
  return 1 - easeInCubic((p - BUILD_END) / (1 - BUILD_END));
}

/** zoom (dolly) that keeps the text plane the same size when the fov changes by `dFov` degrees */
export function dollyCompensation(fov0: number, dFov: number): number {
  const t0 = Math.tan((fov0 * Math.PI) / 360);
  const t1 = Math.tan(((fov0 + dFov) * Math.PI) / 360);
  return t1 / t0 - 1;
}

export const dollyZoom: CameraMove = {
  apply(out, cue, ctx) {
    const s = dollyZoomShape(cue.progress);
    if (s === 0) return;
    const out_ = cue.sign < 0 ? -1 : 1; // +1 world recedes (lens widens), −1 world closes in
    // the closing-in version is held shorter: the dolly-out it needs is capped at −12 %
    const max = out_ > 0 ? DOLLY_ZOOM_FOV_MAX : DOLLY_ZOOM_FOV_MAX * 0.55;
    const dFov = out_ * (DOLLY_ZOOM_FOV_MIN + (max - DOLLY_ZOOM_FOV_MIN) * cue.intensity) * s;
    const fov0 = ctx.fovDeg ?? BASE_FOV_DEG;
    out.fov += dFov;
    out.zoom += dollyCompensation(fov0, dFov) + TEXT_GROW * cue.intensity * s;
  },
};

export const dollyZoomMeta: CameraMoveMeta = {
  label: 'Dolly zoom (Vertigo)', kind: 'accent', defaultBeats: 6,
  bestFor: ['verse', 'bridge'], energy: [0.2, 1], isBig: true, families: ['cinematic', 'dreamy', 'raw'],
};
