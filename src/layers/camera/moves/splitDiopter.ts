// "Çift odak / split diopter" — half a close-up lens in front of the camera, as in Brian De
// Palma's split-diopter shots: both the near subject and the far one are sharp, each in its half
// of the frame, and where the half lens ends a soft, slightly doubled seam runs through the
// picture. Here: one side is magnified a hair (the "near" half), a narrow blurred band marks the
// seam (PostFX, effects/OpticsEffect.ts). The CameraLayer moves the seam into the widest gap
// between the words, so no word is read through it.
// For a question and its answer, a duet, a line set in front of its giant copy.
// Shape: in over 18 %, held, out over the last 18 %.
import { smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

export const DIOPTER_MIN = 0.55;
export const DIOPTER_MAX = 1;
/** seam: degrees from vertical, and where it sits (fraction of the screen width from the centre) */
export const DIOPTER_ANGLE = 6 * DEG;
export const DIOPTER_OFFSET = 0.12;

/** half width of the blurred band a letter must stay clear of, screen heights (OpticsEffect: σ 0.03) */
export const SEAM_CLEAR = 0.045;

/**
 * Where the (tilted) seam can run without touching a word: `rects` = the words' screen boxes
 * [x0, y0, x1, y1], uv. Returns the offset from the centre (screen widths) nearest to `wanted`
 * with the most air, or null when every place in the middle of the frame cuts a word — then there
 * is no diopter at all (a blurred letter is worse than no effect). The seam is the line
 * x = offset·aspect + tan(angle)·y in screen heights from the centre.
 */
export function seamBetween(rects: readonly (readonly [number, number, number, number])[], wanted: number, aspect: number, angle: number): number | null {
  const k = Math.tan(angle);
  let best: number | null = null;
  let bestScore = -Infinity;
  for (let i = -30; i <= 30; i++) {
    const off = i / 100;
    let room = Infinity;
    let left = false, right = false;
    for (const [x0, y0, x1, y1] of rects) {
      const sa = (off * aspect + k * (y0 - 0.5)), sb = (off * aspect + k * (y1 - 0.5));
      const lo = (x0 - 0.5) * aspect - Math.max(sa, sb);
      const hi = Math.min(sa, sb) - (x1 - 0.5) * aspect;
      room = Math.min(room, Math.max(lo, hi));
      if (lo > hi) right = true; else left = true;
    }
    if (room < SEAM_CLEAR || !left || !right) continue; // words on both halves, or there is nothing to split
    const score = Math.min(room, 0.12) - 0.25 * Math.abs(off - wanted);
    if (score > bestScore) { bestScore = score; best = off; }
  }
  return best;
}

export function diopterShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  return Math.min(smoothstep(0, 0.18, p), 1 - smoothstep(0.82, 1, p));
}

export const splitDiopter: CameraMove = {
  apply(out, cue) {
    const s = diopterShape(cue.progress);
    if (s === 0) return;
    const k = Math.min(1, cue.intensity / 0.15);
    const dir = cue.sign < 0 ? -1 : 1;
    out.diopter += (DIOPTER_MIN + (DIOPTER_MAX - DIOPTER_MIN) * cue.intensity) * k * s;
    out.diopterAngle += dir * DIOPTER_ANGLE;
    out.diopterOffset += dir * DIOPTER_OFFSET;
  },
};

export const splitDiopterMeta: CameraMoveMeta = {
  label: 'Çift odak (split diopter)', kind: 'continuous', defaultBeats: 8,
  bestFor: ['verse', 'bridge', 'chorus'], energy: [0, 0.75], isBig: false, families: ['cinematic'],
};
