// "Rastgele harf" (letters in random order) — mysterious / dreamy parts: the letters surface
// one by one in a seeded random order out of a soft blur, drifting up a hair (sine.out).
// Exit: they dissolve again in another random order.
//   intensity → blur amount and how long each letter takes (calm = slower, more overlap)
import { rng } from '../../../plan/seed';
import { clamp01, getEase } from '../easing';
import { permutation } from './stagger';
import type { Entrance, EntranceMeta } from './types';

export const randomLetters: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const ease = getEase(params.easing ?? 'sine.out');
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      const e = ease(clamp01(progress));
      target.pose.opacity = e;
      target.pose.blur = target.em * 0.1 * (1 - e);
      return;
    }
    const n = glyphs.length;
    const order = permutation(n, rng(params.seed));
    // each letter takes `win` of the entrance; starts are spread over the rest
    const win = n > 1 ? 0.55 - 0.2 * k : 1;
    for (const g of glyphs) {
      const rank = order[g.index];
      const start = n > 1 ? (rank / (n - 1)) * (1 - win) : 0;
      const p = clamp01((progress - start) / win);
      if (p >= 1) continue;
      const e = ease(p);
      g.pose.opacity = e;
      g.pose.blur = target.em * (0.06 + 0.08 * k) * (1 - e);
      g.pose.y = -target.em * 0.06 * (1 - e);
    }
  },
};

export const randomLettersMeta: EntranceMeta = {
  label: 'Rastgele harf',
  perGlyph: true,
  bestFor: ['intro', 'verse', 'bridge', 'outro'],
  energy: [0, 0.5],
  isBig: false,
  role: 'any',
  weight: 0.8,
  directions: ['in'],
  families: ['dreamy', 'neon'],
};
