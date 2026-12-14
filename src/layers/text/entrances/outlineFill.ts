// "Kontur → dolgu" (outline then fill) — elegant, slow: first only the letter contour appears
// (troika inner stroke, Pose.stroke = 1), drifting in from 103 %; then the fill pours in.
// On neon looks this reads as a sign lighting up.
//   intensity → how long the outline holds before the fill
// Exit: the fill drains, the outline fades.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const outlineFill: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const ease = getEase(params.easing ?? 'power2.out');
    const split = 0.4 + 0.15 * k; // outline phase ends, fill starts
    const a = ease(clamp01(p / split));
    const b = ease(clamp01((p - split * 0.8) / (1 - split * 0.8)));
    target.pose.opacity = a;
    target.pose.stroke = 1 - b;
    const s = 1 + 0.03 * (1 - a);
    target.pose.scaleX = s;
    target.pose.scaleY = s;
  },
};

export const outlineFillMeta: EntranceMeta = {
  label: 'Kontur → dolgu',
  bestFor: ['verse', 'intro', 'bridge', 'outro'],
  energy: [0, 0.65],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['editorial', 'cinematic', 'neon'],
};
