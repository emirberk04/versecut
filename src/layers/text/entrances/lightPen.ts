// "Işık kalemi" (light-pen) — Gjon Mili's 1949 light drawings with Picasso, long-exposure
// writing (docs E2): a bright point writes the word left → right; what it has passed stays
// exposed and glows, then cools to the text colour. The mask bounds only the x axis (the cross
// axis is open, "Kırpma yasak") and is gone at rest. The point itself is a small additive sprite
// the TextLayer draws at Pose.glowHead (kept inside the word's own box + its radius).
//   direction 'right' writes left → right (default), 'left' right → left
//   intensity → glow of the fresh exposure
// Exit: the light runs back and the word goes dark behind it.
import { clamp01, getEase } from '../easing';
import { OPEN_EM } from './stagger';
import type { Entrance, EntranceMeta, Rect } from './types';

const PAD_EM = 0.12;

export const lightPen: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    if (p <= 0) { target.pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const e = getEase(params.easing ?? 'power2.out')(p);
    const [minX, minY, maxX, maxY] = target.bounds;
    const pad = PAD_EM * target.em;
    const open = OPEN_EM * target.em;
    const ltr = params.direction !== 'left';
    const len = maxX - minX + 2 * pad;
    const front = ltr ? minX - pad + len * e : maxX + pad - len * e;
    const clip: Rect = ltr ? [minX - open, minY - open, front, maxY + open] : [front, minY - open, maxX + open, maxY + open];
    target.pose.clip = clip;
    // the point burns brightest while writing and goes out as it reaches the end
    const strength = (0.7 + 0.3 * k) * (1 - clamp01((e - 0.82) / 0.18));
    target.pose.glowHead = strength > 0.001 ? { x: front, strength } : null;
  },
};

export const lightPenMeta: EntranceMeta = {
  label: 'Işık kalemi',
  bestFor: ['verse', 'chorus', 'bridge', 'outro'],
  energy: [0.15, 0.85],
  isBig: false,
  role: 'hero',
  directions: ['right', 'left'],
  families: ['neon', 'dreamy'],
};
