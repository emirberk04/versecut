// "Yankı izi" (echo trail) — fast moves: the word whips in from the side and four faint copies
// trail it along the same path, each a few frames behind, fading as the word lands
// (expo.out). The copies are the entrance's own (meta.copies), never the vocal echoes.
//   direction 'left' comes in from the right, 'right' from the left, 'up' from below, 'down' from above
//   intensity → travel distance and trail strength
// Exit: it whips on out of the other side, the trail following.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const ECHO_COPIES = 4;
/** progress lag between two trail copies */
const LAG = 0.06;

export const echoTrail: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const ease = getEase(params.easing ?? 'expo.out');
    const [minX, minY, maxX, maxY] = target.bounds;
    const horizontal = params.direction === 'left' || params.direction === 'right';
    const size = horizontal ? maxX - minX : maxY - minY;
    const travel = horizontal ? size * (0.5 + 0.5 * k) + target.em : size * (1.2 + 0.8 * k);
    // +1: starts on the positive side (right / above)
    const from = params.direction === 'left' || params.direction === 'down' ? 1 : -1;
    const side = params.phase === 'out' ? -from : from;
    const off = (q: number) => side * travel * (1 - ease(clamp01(q)));
    const o = off(p);
    if (horizontal) target.pose.x = o;
    else target.pose.y = o;
    target.pose.opacity = clamp01(p / 0.08);
    const copies = target.copies;
    if (!copies) return;
    const fade = 1 - ease(p);
    for (const c of copies) {
      const q = p - LAG * (c.index + 1);
      if (q <= 0) continue;
      const rel = off(q) - o;
      if (horizontal) c.pose.x = rel;
      else c.pose.y = rel;
      c.pose.opacity = (0.5 + 0.2 * k) * (1 - (c.index + 1) / (copies.length + 1)) * fade;
    }
  },
};

export const echoTrailMeta: EntranceMeta = {
  label: 'Yankı izi',
  copies: ECHO_COPIES,
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.4, 1],
  isBig: false,
  role: 'any',
  directions: ['left', 'right'],
  families: ['neon', 'kinetic'],
};
