// "Esnek patlama" (elastic pop) — bass-heavy hits, bright pop: the word pops out of a point
// and springs into place (elastic.out). The catalog's "vertical stretch" without distortion:
// the scale is always uniform, so the letter shapes stay true (CLAUDE.md held v2 rule), and a
// seeded few-degree wobble dies with the spring.
//   intensity → springiness (amplitude) and wobble
// Exit: a small inhale, then it snaps shut into a point (elastic.in).
import { rng } from '../../../plan/seed';
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const elasticPop: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? `elastic.out(${(1 + 0.3 * k).toFixed(2)}, ${(0.55 - 0.2 * k).toFixed(2)})`)(p);
    target.pose.scaleX = e;
    target.pose.scaleY = e;
    target.pose.rotZ = (rng(params.seed)() - 0.5) * 0.16 * k * (1 - e);
    target.pose.opacity = clamp01(p / 0.08);
  },
};

export const elasticPopMeta: EntranceMeta = {
  label: 'Esnek patlama',
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.4, 1],
  isBig: false,
  ownsScale: true,
  role: 'any',
  weight: 0.9,
  directions: ['in'],
  families: ['kinetic'],
};
