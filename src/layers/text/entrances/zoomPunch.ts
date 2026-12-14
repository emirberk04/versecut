// "Zoom punch" — the word slams from 140 % down to 100 % (expo.out, ~0.25 beat). Made for a
// hero word that lands on the beat. NOT a big move: it is the hero entrance the plan can use
// when the big-move budget is spent.
//   intensity 0 → from 120 %, 1 → from 155 % (catalog value 140 % around a chorus' 0.6)
// The punch always takes ~0.25 beat: when the plan gives it longer, it plays at the start
// of the window and then holds (up to 3× faster than the window).
// Exit: holds, then punches out towards the camera while fading (expo.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const PUNCH_BEATS = 0.25;

export const zoomPunch: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const speed = params.durationBeats > PUNCH_BEATS ? Math.min(3, params.durationBeats / PUNCH_BEATS) : 1;
    const p = clamp01(progress * speed);
    if (p >= 1) return;
    const e = getEase(params.easing ?? 'expo.out')(p);
    const from = 1.2 + 0.35 * params.intensity;
    const s = 1 + (from - 1) * (1 - e);
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    // appear within the first frames, so progress 0 is "not there yet" (and the exit vanishes)
    target.pose.opacity = clamp01(p / 0.12);
  },
};

export const zoomPunchMeta: EntranceMeta = {
  label: 'Zoom punch',
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.35, 1],
  isBig: false,
  ownsScale: true,
  role: 'hero',
  weight: 1.2,
  directions: ['in'],
  families: ['kinetic', 'raw', 'neon'],
};
