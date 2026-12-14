// "Harf harf yükselme" (letters rise one by one) — calm verse entrance. The word is split into
// letters (perGlyph); each rises from below and fades in, ~20 ms after the previous one,
// power3.out. A tiny seeded tilt that settles to 0 keeps it from looking mechanical.
//   direction 'up'   letters rise from below (default)     'down' letters sink in from above
// Exit: letters keep travelling the same way and fade, first letter first.
// Without glyphs (the TextLayer could not split the word) the whole word does the same move.
import { rng } from '../../../plan/seed';
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta, EntranceParams, Pose } from './types';

/** delay between two letters (catalog: 20 ms) */
export const LETTER_STAGGER_SEC = 0.02;
/** the stagger never takes more than this share of the entrance, so long words still land */
const MAX_STAGGER_SPAN = 0.6;

function letter(pose: Pose, p: number, travel: number, tilt: number, params: EntranceParams): void {
  if (p >= 1) return;
  const e = getEase(params.easing ?? 'power3.out')(p);
  const from = params.direction === 'down' ? 1 : -1; // −1 = below
  // entering comes from `from`; leaving continues to the opposite side
  const side = params.phase === 'out' ? -from : from;
  pose.y = side * travel * (1 - e);
  pose.rotZ = tilt * (1 - e);
  pose.opacity = clamp01(p * 2.5);
}

export const letterRise: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const travel = target.em * (0.35 + 0.45 * k);
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      letter(target.pose, clamp01(progress), travel, 0, params);
      return;
    }
    const n = glyphs.length;
    const step = n > 1 ? Math.min(LETTER_STAGGER_SEC / Math.max(params.durationSec, 1e-3), MAX_STAGGER_SPAN / (n - 1)) : 0;
    const span = 1 - step * (n - 1);
    const random = rng(params.seed);
    for (const g of glyphs) {
      // on exit the first letter leaves first
      const order = params.phase === 'out' ? n - 1 - g.index : g.index;
      const p = clamp01((progress - order * step) / span);
      const tilt = (random() - 0.5) * 0.35 * k; // up to ±10° at full intensity
      letter(g.pose, p, travel, tilt, params);
    }
  },
};

export const letterRiseMeta: EntranceMeta = {
  label: 'Harf harf yükselme',
  perGlyph: true,
  bestFor: ['verse', 'intro', 'bridge', 'outro'],
  energy: [0, 0.65],
  isBig: false,
  role: 'any',
  directions: ['up'],
  families: ['editorial', 'dreamy', 'cinematic'],
};
