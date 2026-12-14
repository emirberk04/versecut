// "Eğilerek yükselme" (rise with tilt) — a card being stood up: the word rises from below
// leaning back (3D tilt around its horizontal axis) and a few degrees off level, and both
// settle as it lands (power4.out). Rigid: the word never skews or stretches.
//   direction 'up' rises from below (default)   'down' drops in from above
//   intensity → tilt and distance; the in-plane lean side is seeded
// Exit: it tips back and drops away.
import { rng } from '../../../plan/seed';
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const riseTilt: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'power4.out')(p);
    const from = params.direction === 'down' ? 1 : -1;
    const side = params.phase === 'out' ? -from : from;
    const [, minY, , maxY] = target.bounds;
    target.pose.y = side * (maxY - minY) * (0.5 + 0.4 * k) * (1 - e);
    target.pose.rotX = -side * (0.45 + 0.35 * k) * (1 - e);
    const lean = rng(params.seed)() < 0.5 ? -1 : 1;
    target.pose.rotZ = lean * (0.08 + 0.1 * k) * (1 - e);
    target.pose.opacity = clamp01(p * 3);
  },
};

export const riseTiltMeta: EntranceMeta = {
  label: 'Eğilerek yükselme',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.25, 0.9],
  isBig: false,
  role: 'any',
  directions: ['up', 'down'],
  families: ['kinetic', 'editorial'],
};
