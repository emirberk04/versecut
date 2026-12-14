// "Damga" (stamp) — letterpress / linocut, Kuntzel+Deygas' stamps for Catch Me If You Can,
// Barbara Kruger's stamped slogans (docs E12): the word is pressed onto the screen in two
// stepped frames (12 fps: 1.1 → 1.03 → 1) with the ink not fully taken at first (eaten edges,
// Pose.bleed), then it sits flat. Short, flat, textured — not a bright camera punch.
//   intensity → press size and how hungry the first impression is
// Exit: lifted off in the same steps.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

const FPS = 12;

export const stamp: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const pose = target.pose;
    if (p <= 0) { pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const frame = 1 / FPS / Math.max(params.durationSec, 1e-3);
    const f = Math.floor(p / Math.min(frame, 0.3));
    if (f === 0) {
      const s = 1.07 + 0.05 * k;
      pose.scaleX = s; pose.scaleY = s;
      pose.bleed = 0.2 + 0.08 * k;
      pose.opacity = 0.9;
      return;
    }
    if (f === 1) {
      const s = 1.02 + 0.015 * k;
      pose.scaleX = s; pose.scaleY = s;
      pose.bleed = 0.12;
      return;
    }
    // the ink settles into the paper
    const start = Math.min(2 * frame, 0.6);
    const e = getEase(params.easing ?? 'expo.out')(clamp01((p - start) / (1 - start)));
    pose.bleed = 0.07 * (1 - e);
  },
};

export const stampMeta: EntranceMeta = {
  label: 'Damga',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.3, 1],
  isBig: false,
  role: 'hero',
  ownsScale: true,
  directions: ['in'],
  families: ['editorial', 'raw'],
};
