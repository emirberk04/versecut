// "Mürekkep açılması" (ink-bloom) — Imaginary Forces' Jessica Jones titles (Michelle Dougherty,
// from David W. Mack's watercolours; docs E13): the word opens like ink dropped on paper — at
// first only the cores of the letters hold pigment, ragged and soft-haloed; the ink spreads to
// the letter edges and the halo is drawn back in. Pose.bleed erodes the edge by a noisy
// threshold (the letter only ever gets thinner than itself, never distorted).
//   intensity → spread of the halo
// Exit: the ink dries back into its cores and fades.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const inkBloom: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const pose = target.pose;
    if (p <= 0) { pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const e = getEase(params.easing ?? 'power2.out')(p);
    pose.bleed = 1 - e;
    pose.blur = target.em * (0.06 + 0.06 * k) * (1 - e) ** 2;
    pose.opacity = clamp01(p / 0.12);
  },
};

export const inkBloomMeta: EntranceMeta = {
  label: 'Mürekkep açılması',
  bestFor: ['verse', 'bridge', 'outro', 'intro'],
  energy: [0, 0.6],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['dreamy', 'editorial'],
};
