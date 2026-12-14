// "Dilimli giriş" (slice in) — tense moments: the word is cut into horizontal strips that
// slide in from alternating sides and lock together (power4.out). The strips are the
// entrance's own copies of the word (meta.copies), each clipped to its band; the real word is
// hidden until they have landed, and at rest only the real, unclipped word is drawn
// ("Kırpma yasak"). Outer bands are open-ended, so accents / descenders are never cut.
//   direction 'left' / 'right' — side the top strip comes from
//   intensity → slide distance
// Exit: the strips come apart again.
// Without copies (not built): the whole word slides in from the side.
import { clamp01, getEase } from '../easing';
import { OPEN_EM, letterProgress } from './stagger';
import type { Entrance, EntranceMeta } from './types';

export const SLICES = 5;

export const sliceIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const ease = getEase(params.easing ?? 'power4.out');
    const [minX, minY, maxX, maxY] = target.bounds;
    const travel = (maxX - minX) * (0.35 + 0.45 * k) + 0.5 * target.em;
    const first = params.direction === 'right' ? -1 : 1;
    const copies = target.copies;
    if (!copies || copies.length === 0) {
      target.pose.x = first * travel * (1 - ease(p));
      target.pose.opacity = clamp01(p / 0.1);
      return;
    }
    target.pose.opacity = 0; // the strips stand in for the word until it is at rest
    const n = copies.length;
    const open = OPEN_EM * target.em;
    const s = { step: 0.05, span: 1 - 0.05 * (n - 1) };
    for (const c of copies) {
      const b = c.index; // 0 = top band
      const y1 = b === 0 ? maxY + open : maxY - ((maxY - minY) * b) / n;
      const y0 = b === n - 1 ? minY - open : maxY - ((maxY - minY) * (b + 1)) / n;
      const q = letterProgress(p, b, s);
      const dir = b % 2 === 0 ? first : -first;
      c.pose.clip = [minX - open, y0, maxX + open, y1];
      c.pose.x = dir * travel * (1 - ease(q));
      c.pose.opacity = p <= 0 ? 0 : clamp01(q * 5);
    }
  },
};

export const sliceInMeta: EntranceMeta = {
  label: 'Dilimli giriş',
  copies: SLICES,
  bestFor: ['chorus', 'bridge', 'verse'],
  energy: [0.4, 1],
  isBig: false,
  role: 'any',
  weight: 0.85,
  directions: ['left', 'right'],
  families: ['raw', 'cinematic'],
};
