// "Merkezden açılma" (opens from the centre) — symmetric, strong words: a vertical slit at the
// word's centre opens to both sides and reveals the word, which settles from 104–108 %
// (uniform, letters never distort). The mask only bounds the horizontal axis (accents,
// descenders and swashes are never cut) and is gone at rest (CLAUDE.md "Kırpma yasak").
// Exit: the slit closes back to the centre.
import { clamp01, getEase } from '../easing';
import { OPEN_EM } from './stagger';
import type { Entrance, EntranceMeta } from './types';

const PAD_EM = 0.25;

export const splitCenter: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'expo.out')(p);
    const [minX, minY, maxX, maxY] = target.bounds;
    const cx = (minX + maxX) / 2;
    const half = ((maxX - minX) / 2 + PAD_EM * target.em) * e;
    const open = OPEN_EM * target.em;
    target.pose.clip = [cx - half, minY - open, cx + half, maxY + open];
    const s = 1 + (0.04 + 0.04 * k) * (1 - e);
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    if (p <= 0) target.pose.opacity = 0;
  },
};

export const splitCenterMeta: EntranceMeta = {
  label: 'Merkezden açılma',
  bestFor: ['chorus', 'verse', 'bridge', 'intro'],
  energy: [0.2, 1],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['cinematic', 'editorial'],
};
