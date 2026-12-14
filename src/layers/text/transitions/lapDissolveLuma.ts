// "Işık sıralı geçiş" (lap-dissolve-luma) — an optical lap dissolve where the highlights win
// first (docs T12): on film two overlapping exposures do not mix evenly, the brightest parts of
// the new shot burn through while the rest is still dark. Here the line's heaviest word glows
// through first, the small words last; the old line goes the other way round, its small words
// first, its hero longest. Soft and slow, for ballads.
import { smooth, span01, type Transition, type TransitionLine, type TransitionMeta } from './types';

const LEN = 0.5;

/** rank 0 (brightest: the hero, then the largest ink) … 1 per word */
export function lumaRank(l: TransitionLine): number[] {
  const order = l.words.map((w, i) => ({ i, k: (i === l.hero ? 1e6 : 0) + w.halfH * 10 + w.halfW * 0.01 })).sort((a, b) => b.k - a.k);
  const out = new Array<number>(l.words.length).fill(0);
  order.forEach((o, r) => { out[o.i] = l.words.length > 1 ? r / (l.words.length - 1) : 0; });
  return out;
}

export const lapDissolveLuma: Transition = {
  apply(f, p) {
    if (f.out) {
      const rank = lumaRank(f.out);
      f.out.words.forEach((w, i) => {
        const a = (1 - rank[i]) * 0.36;
        const k = smooth(span01(p.progress, a, a + LEN));
        w.target.pose.opacity *= (1 - k) ** 1.5;
        w.target.pose.blur = Math.max(w.target.pose.blur, 9 * k);
      });
      if (p.progress >= 1) f.out.group.opacity = 0;
    }
    if (p.progress >= 1) return;
    const rank = lumaRank(f.in);
    f.in.words.forEach((w, i) => {
      const a = 0.14 + rank[i] * 0.3;
      const k = smooth(span01(p.progress, a, a + LEN));
      const pose = w.target.pose;
      pose.opacity *= k ** 0.8;
      pose.blur = Math.max(pose.blur, 11 * (1 - k));
      pose.whiten = Math.max(pose.whiten, 0.5 * (1 - k) * k * 2);
    });
  },
};

export const lapDissolveLumaMeta: TransitionMeta = {
  label: 'Işık sıralı geçiş',
  bestFor: ['verse', 'bridge', 'outro', 'intro'],
  energy: [0, 0.5],
  isBig: false,
  families: ['dreamy', 'cinematic'],
  directions: ['in'],
  cameraModes: ['static', 'track'],
  durationBeats: 2,
  transition: { lead: 0.75, ownsEntrance: true },
  transitionUse: { at: 'any', otherwise: 0.7 },
};
