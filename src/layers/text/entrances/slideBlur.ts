// "Hızlı kayma" (slide with motion blur) — the After Effects move: the word shoots in from the
// side and brakes hard into place (expo.out); its blur follows its speed, so it is smeared
// while fast and sharp the moment it stops.
//   direction 'left' comes in from the right, 'right' from the left
//   intensity → distance and blur
// Exit: accelerates away the same way, smearing out (expo.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const slideBlur: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'expo.out')(p);
    const [minX, , maxX] = target.bounds;
    const travel = (maxX - minX) * (0.6 + 0.6 * k) + target.em;
    const from = params.direction === 'right' ? -1 : 1;
    const side = params.phase === 'out' ? -from : from;
    target.pose.x = side * travel * (1 - e);
    // speed ∝ the remaining distance under expo.out
    target.pose.blur = target.em * (0.1 + 0.14 * k) * (1 - e) ** 1.5;
    target.pose.opacity = clamp01(p / 0.08);
  },
};

export const slideBlurMeta: EntranceMeta = {
  label: 'Hızlı kayma',
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.35, 1],
  isBig: false,
  role: 'any',
  directions: ['left', 'right'],
  families: ['kinetic', 'neon', 'raw'],
};
