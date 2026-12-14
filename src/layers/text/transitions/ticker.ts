// "Akan bant" (ticker) — fast rap lines run on one horizontal band: the old line slides out and
// the new one follows right behind it, a fixed gap apart, as a single strip (news ticker /
// marquee). The band keeps moving at speed through the middle of the move, with a faint
// horizontal smear.
import { smooth, span01, type Transition, type TransitionMeta } from './types';

export const ticker: Transition = {
  apply(f, p) {
    const sgn = p.direction === 'right' ? 1 : -1;
    const gap = p.viewport.width * 0.08;
    const out = f.out;
    // shift of the band: the in-line starts a gap behind the out-line's trailing edge
    const S = out
      ? (sgn < 0 ? out.bounds[2] + gap - f.in.bounds[0] : f.in.bounds[2] + gap - out.bounds[0])
      : p.viewport.width * 0.6;
    const shift = Math.max(S, p.viewport.width * 0.35);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * p.progress); // sine in-out: continuous band speed
    const blur = 6 * Math.sin(Math.PI * p.progress);
    if (out) {
      out.group.x = sgn * shift * e;
      out.group.opacity = 1 - smooth(span01(p.progress, 0.7, 1));
      for (const w of out.words) if (w.visible) w.target.pose.blur = Math.max(w.target.pose.blur, blur);
    }
    f.in.group.x = -sgn * shift * (1 - e);
    if (p.progress < 1) for (const w of f.in.words) if (w.visible) w.target.pose.blur = Math.max(w.target.pose.blur, blur);
  },
};

export const tickerMeta: TransitionMeta = {
  label: 'Akan bant',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.3, 1],
  isBig: false,
  families: ['raw', 'kinetic', 'neon'],
  directions: ['left'],
  cameraModes: ['static', 'track'],
  durationBeats: 1,
  transition: { lead: 0.5, ownsEntrance: true },
  transitionUse: { at: 'within', fast: 6, otherwise: 0.05 },
};
