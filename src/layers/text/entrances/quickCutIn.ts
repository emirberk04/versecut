// "Hızlı kurgu" (quick-cut-in) — Pablo Ferro's quick cut (Dr. Strangelove trailer, docs E5): no
// tween at all. Before the word lands it is cut, frame by frame (24 fps), into 2–4 other framings
// — huge, small, off to a side — and then cut into its place. Rhythm by editing, not easing.
// Restraint: the in-between frames stay inside 1.1 em of the slot, ≤ 2× its size and at 85 %
// opacity, alternate big ↔ small (no strobing of one big area), and the last cut is the rest pose.
//   intensity → how far / how big the framings are, and how many (2 → 4)
// Exit: the same cuts backwards (the word leaves through them).
import { clamp01 } from '../easing';
import { hash01 } from './stagger';
import type { Entrance, EntranceMeta } from './types';

export const QUICK_CUT_FPS = 24;
/** the cuts never take more than this share of the entrance (the word rests the remainder) */
const MAX_SHARE = 0.7;

/** number of cut frames and their length in progress for an entrance of `durationSec` */
export function quickCuts(durationSec: number, intensity: number): { n: number; step: number } {
  const frames = Math.max(1, Math.round(durationSec * QUICK_CUT_FPS));
  const n = Math.max(2, Math.min(2 + Math.floor(2 * clamp01(intensity) + 1e-9), frames - 1, 4));
  const step = Math.min(1 / QUICK_CUT_FPS / Math.max(durationSec, 1e-3), MAX_SHARE / n);
  return { n, step };
}

export const quickCutIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    if (p <= 0) { target.pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const { n, step } = quickCuts(params.durationSec, k);
    const i = Math.floor(p / step);
    if (i >= n) return; // the last cut: at rest
    const em = target.em;
    const h = (m: number) => hash01(params.seed, i, m);
    // alternate a big and a small framing (never two big frames in a row)
    const big = (i + Math.floor(params.seed % 2)) % 2 === 0;
    const s = big ? 1.45 + (0.55 * k) * h(1) : 0.5 + 0.2 * h(1);
    const reach = (0.5 + 0.6 * k) * em;
    target.pose.x = (h(2) * 2 - 1) * reach;
    target.pose.y = (h(3) * 2 - 1) * reach * 0.45;
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    target.pose.opacity = 0.85;
  },
};

export const quickCutInMeta: EntranceMeta = {
  label: 'Hızlı kurgu',
  bestFor: ['chorus', 'verse'],
  energy: [0.5, 1],
  isBig: false,
  role: 'hero',
  ownsScale: true,
  directions: ['in'],
  families: ['kinetic', 'raw'],
};
