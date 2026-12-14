// "Dönerek gelme" (spin in) — transition hits: the word turns in a half circle in the screen
// plane while growing from 35–50 % into place (power3.out). A BIG move: limited by the
// per-section budget, hero only.
//   direction 'left' turns counter-clockwise, 'right' clockwise
//   intensity 0 → 120°, 1 → 180°
// Exit: it keeps turning the same way and shrinks out (power3.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const spinIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'power3.out')(p);
    const turn = (Math.PI * (2 / 3 + k / 3)) * (params.direction === 'right' ? -1 : 1);
    // leaving keeps the same sense of rotation
    target.pose.rotZ = (params.phase === 'out' ? -turn : turn) * (1 - e);
    const s = 0.5 - 0.15 * k + (0.5 + 0.15 * k) * e;
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    target.pose.opacity = clamp01(p / 0.12);
  },
};

export const spinInMeta: EntranceMeta = {
  label: 'Dönerek gelme',
  bestFor: ['chorus', 'bridge'],
  energy: [0.55, 1],
  isBig: true,
  ownsScale: true,
  role: 'hero',
  weight: 1.1,
  directions: ['left', 'right'],
  families: ['kinetic', 'raw'],
};
