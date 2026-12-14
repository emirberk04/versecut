// "Tepeden / overhead" (big) — the camera goes up over the scene and looks straight down, as in
// Busby Berkeley's top shots and the overhead plan of the Donda stadium streams: the floor
// becomes the picture and turns slowly under the lyric. The lyric is not laid on the floor (it
// could not be read): it stays a billboard facing the lens, and the WORLD tips by `worldPitch`
// (the backdrop is seen from above) and turns slowly by `worldYaw`. The real camera rises a
// little on its arc and opens the frame, so the move is felt on the lyric too.
// Shape: up over 25 %, held, down over the last 25 %.
import { smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** how far the world tips at intensity 1 (90° = straight down) */
export const OVERHEAD_TIP = 81 * DEG;
/** slow turn of the floor over the whole cue, radians */
export const OVERHEAD_TURN = 0.5;
/** real rise of the camera on its arc at intensity 0 / 1 */
export const OVERHEAD_RISE_MIN = 6 * DEG;
export const OVERHEAD_RISE_MAX = 12 * DEG;

export function overheadShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  return Math.min(smoothstep(0, 0.25, p), 1 - smoothstep(0.75, 1, p));
}

export const overhead: CameraMove = {
  apply(out, cue) {
    const s = overheadShape(cue.progress);
    if (s === 0) return;
    const k = Math.min(1, cue.intensity / 0.15);
    const dir = cue.sign < 0 ? -1 : 1;
    out.worldPitch -= OVERHEAD_TIP * (0.75 + 0.25 * cue.intensity) * k * s;
    out.worldYaw += dir * OVERHEAD_TURN * (cue.progress - 0.5) * k * s;
    out.orbitPitch -= (OVERHEAD_RISE_MIN + (OVERHEAD_RISE_MAX - OVERHEAD_RISE_MIN) * cue.intensity) * k * s;
    out.zoom -= 0.06 * k * s;
  },
};

export const overheadMeta: CameraMoveMeta = {
  label: 'Tepeden', kind: 'accent', defaultBeats: 8,
  bestFor: ['bridge', 'verse'], energy: [0.2, 0.85], isBig: true, families: ['kinetic', 'editorial', 'dreamy'],
  caps: { orbitPitch: 12 * DEG },
};
