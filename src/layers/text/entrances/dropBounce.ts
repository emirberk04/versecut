// "Düşme + yaylanma" (drop + bounce) — happy / pop: the word falls from above, overshoots
// its rest line a little and springs back (back.out(1.7)); stretched while falling, squashed
// on the landing.
//   direction 'down' falls from above (default)   'up' pops up from below
//   'left' / 'right' come in from the right / left
//   intensity → drop height (0.9–1.8 × word height) and squash amount
// Exit: a small lift, then it falls on through the floor (back.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const dropBounce: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'back.out(1.7)')(p);
    const [minX, minY, maxX, maxY] = target.bounds;
    const vertical = params.direction !== 'left' && params.direction !== 'right';
    const travel = (vertical ? maxY - minY : maxX - minX) * (0.9 + 0.9 * k);
    // +1: comes from the positive side (above / right)
    const from = params.direction === 'up' || params.direction === 'right' ? -1 : 1;
    const side = params.phase === 'out' ? -from : from;
    const offset = side * travel * (1 - e); // e > 1 → past the rest line (the bounce)
    if (vertical) target.pose.y = offset;
    else target.pose.x = offset;

    // stretch along the motion while travelling, squash across it when overshooting
    const stretch = 0.14 * k * Math.max(0, 1 - e);
    const squash = 2.2 * k * Math.max(0, e - 1);
    const along = 1 + stretch - squash;
    const across = 1 - 0.5 * stretch + 0.6 * squash;
    target.pose.scaleY = vertical ? along : across;
    target.pose.scaleX = vertical ? across : along;
    target.pose.opacity = clamp01(p / 0.15);
  },
};

export const dropBounceMeta: EntranceMeta = {
  label: 'Düşme + yaylanma',
  bestFor: ['verse', 'chorus', 'bridge', 'intro', 'outro'],
  energy: [0.3, 1],
  isBig: false,
  role: 'any',
  weight: 0.9,
  directions: ['down'],
  families: ['kinetic'],
};
