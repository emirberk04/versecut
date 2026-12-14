// "Whip pan" — fast lateral whip with motion blur that lands on the next line. The camera
// accelerates sideways (power-in), at the midpoint (the cut, ideally on the line change)
// it wraps to the opposite side and decelerates into rest (power-out). Velocity keeps one
// direction throughout; blur peaks around the cut so the jump is hidden. `sign` = direction.
import { easeInCubic, easeOutCubic } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** lateral travel at intensity 0 / 1, stage units at the text plane */
export const WHIP_MIN = 420;
export const WHIP_MAX = 820;

export const whipPan: CameraMove = {
  apply(out, cue) {
    const p = cue.progress;
    if (p <= 0 || p >= 1) return;
    const dir = cue.sign < 0 ? -1 : 1;
    const amp = WHIP_MIN + (WHIP_MAX - WHIP_MIN) * cue.intensity;
    let offset: number;
    let blur: number;
    if (p < 0.5) {
      const q = p / 0.5;
      offset = amp * easeInCubic(q);
      blur = q * q; // ∝ velocity of a cubic-in
    } else {
      const q = (p - 0.5) / 0.5;
      offset = -amp * (1 - easeOutCubic(q));
      blur = (1 - q) * (1 - q);
    }
    out.x += dir * offset;
    out.rotY -= dir * 2 * DEG * blur; // a touch of real pan for parallax
    out.roll += dir * 0.8 * DEG * blur;
    // camera moves +x → the image streaks along x
    out.blurX += dir * blur * (0.6 + 0.4 * cue.intensity);
  },
};

export const whipPanMeta: CameraMoveMeta = {
  label: 'Whip pan', kind: 'accent', defaultBeats: 1,
  bestFor: ['chorus', 'verse'], energy: [0.4, 1], isBig: true, families: ['kinetic', 'raw'],
};
