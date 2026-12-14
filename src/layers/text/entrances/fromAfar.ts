// "Uzaktan gelme" (from afar) — build-ups: the word starts small and deep behind the stage
// plane, out of focus, and travels forward into place (power3.out — CLAUDE.md §4 entrances
// ease out; the catalog's power2.in "acceleration" is left to the exit).
//   intensity 0 → starts at 30 % size, 1 → 16 %; deeper and softer with intensity
// Exit: it recedes into the distance (power3.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const fromAfar: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'power3.out')(p);
    const s0 = 0.3 - 0.14 * k;
    const s = s0 + (1 - s0) * e;
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    target.pose.z = -target.em * (1.5 + 2.5 * k) * (1 - e);
    target.pose.opacity = clamp01(e * 1.8);
    target.pose.blur = target.em * 0.06 * (1 - e);
  },
};

export const fromAfarMeta: EntranceMeta = {
  label: 'Uzaktan gelme',
  bestFor: ['intro', 'verse', 'bridge', 'chorus'],
  energy: [0.2, 0.85],
  isBig: false,
  ownsScale: true,
  role: 'any',
  directions: ['in'],
  families: ['cinematic', 'dreamy', 'neon'],
};
