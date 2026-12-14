// "Yığın kurma + çöküş" (stack build → collapse) — at the end of a verse the last line, set as a
// stacked block, first settles under its own weight (a short squash: the anticipation), then
// gives way: the rows drop out from the bottom up, each tipping a little, like a pile of type
// knocked over. The next section's first line then enters on its own.
import { easeIn3, hash01, smooth, span01, toWordOffset, type Transition, type TransitionMeta } from './types';

const SETTLE = 0.25;

export const stackCollapse: Transition = {
  apply(f, p) {
    const out = f.out;
    if (!out) return;
    const H = p.viewport.height;
    const a = smooth(span01(p.progress, 0, SETTLE));
    const q = span01(p.progress, SETTLE, 1);
    // bottom rows go first
    const order = out.words.map((w, i) => ({ i, y: w.y })).sort((u, v) => u.y - v.y || u.i - v.i);
    const rank = new Map(order.map((o, k) => [o.i, k / Math.max(1, order.length - 1)]));
    out.words.forEach((w, i) => {
      const pose = w.target.pose;
      // settle: a small drop + squash (word units)
      if (a > 0 && q === 0) {
        pose.scaleY *= 1 - 0.07 * a * Math.sin(Math.PI * a);
        pose.y -= 4 * a;
      }
      if (q <= 0) return;
      const d = (rank.get(i) ?? 0) * 0.35;
      const k = span01(q, d, d + 0.65);
      const fall = easeIn3(k);
      const [ox, oy] = toWordOffset(w, (hash01(p.seed, i, 1) - 0.5) * H * 0.12 * fall, -H * 1.25 * fall);
      pose.x += ox;
      pose.y += oy - 4;
      pose.rotZ += (hash01(p.seed, i, 2) - 0.5) * 1.1 * fall;
      pose.opacity *= 1 - smooth(span01(k, 0.55, 1));
    });
    if (p.progress >= 1) out.group.opacity = 0;
  },
};

export const stackCollapseMeta: TransitionMeta = {
  label: 'Yığın + çöküş',
  weight: 2,
  bestFor: ['verse', 'bridge'],
  energy: [0.3, 1],
  isBig: false,
  families: ['raw', 'kinetic', 'editorial'],
  directions: ['down'],
  cameraModes: ['static', 'track'],
  durationBeats: 1.5,
  transition: { lead: 0.6 },
  transitionUse: { at: 'block', verseEnd: 2.5, otherwise: 0 },
};
