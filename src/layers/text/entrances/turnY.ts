// "Kart dönüşü" (turn in) — a sign or card turning to face us: the word swings in around its
// vertical axis from edge-on (90°) to flat, pivoting on its layout anchor, so left-aligned
// rows open like a door and centred words like a revolving sign (power3.out).
//   direction 'left' / 'right' — which side swings towards the viewer
//   intensity → a small overshoot past flat
// Exit: it keeps turning away, edge-on again.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const turnY: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? `back.out(${(0.6 + 0.8 * k).toFixed(2)})`)(p);
    const from = params.direction === 'right' ? -1 : 1;
    const side = params.phase === 'out' ? -from : from;
    target.pose.rotY = side * (Math.PI / 2) * (1 - e);
    target.pose.opacity = clamp01(p / 0.15);
  },
};

export const turnYMeta: EntranceMeta = {
  label: 'Kart dönüşü',
  bestFor: ['verse', 'bridge', 'chorus', 'intro'],
  energy: [0.2, 0.8],
  isBig: false,
  role: 'any',
  directions: ['left', 'right'],
  families: ['editorial', 'cinematic'],
};
