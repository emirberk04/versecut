// "Dizgi" (typeset) — the composing stick of lead type; Wim Crouwel / Experimental Jetset's
// typesetting aesthetic (docs E22): letters arrive one by one from the right and are set against
// the left edge, each with a short decisive stop (power4.out, then one frame of hold) — the word
// is SET letter by letter, not tracked in.
//   intensity → distance the letters travel
// Exit: the letters are taken out of the stick in reverse order.
import { clamp01, getEase } from '../easing';
import { letterProgress, stagger } from './stagger';
import type { Entrance, EntranceMeta } from './types';

const STAGGER_SEC = 0.028;

export const typeset: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const k = clamp01(params.intensity);
    const em = target.em;
    const ease = getEase(params.easing ?? 'power4.out');
    const glyphs = target.glyphs;
    const travel = (0.35 + 0.35 * k) * em;
    if (!glyphs || glyphs.length === 0) {
      const e = ease(p);
      target.pose.x = travel * (1 - e);
      target.pose.opacity = p <= 0 ? 0 : 1;
      return;
    }
    const s = stagger(glyphs.length, params, STAGGER_SEC, 0.55);
    for (const g of glyphs) {
      const q = letterProgress(p, g.index, s);
      if (q <= 0) { g.pose.opacity = 0; continue; }
      // the click: the last stretch is held at the stop
      g.pose.x = q >= 0.86 ? 0 : travel * (1 - ease(q / 0.86));
    }
    if (p <= 0) target.pose.opacity = 0;
  },
};

export const typesetMeta: EntranceMeta = {
  label: 'Dizgi',
  perGlyph: true,
  bestFor: ['verse', 'bridge', 'outro'],
  energy: [0, 0.8],
  isBig: false,
  role: 'any',
  directions: ['left'],
  families: ['editorial'],
};
