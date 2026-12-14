import type { Rect } from './entrances/types';

/**
 * Rest-frame clip rect → the mesh's local clipRect. A mesh-local point m sits at
 * (tx, ty) + scale · (off + m) in the rest frame, so m = (r − t) / scale − off.
 */
export function toLocalClip(clip: Rect, tx: number, ty: number, sx: number, sy: number, offX: number, offY: number): Rect {
  const kx = Math.abs(sx) > 1e-6 ? 1 / sx : 0;
  const ky = Math.abs(sy) > 1e-6 ? 1 / sy : 0;
  const x0 = (clip[0] - tx) * kx - offX;
  const x1 = (clip[2] - tx) * kx - offX;
  const y0 = (clip[1] - ty) * ky - offY;
  const y1 = (clip[3] - ty) * ky - offY;
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}
