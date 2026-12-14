// "Tek ışık" (searchlight) — Donda's stadium events and the Yeezus stage (one figure, one light;
// Es Devlin), theatre lighting (docs E10): the word stands in the dark, unseen; a soft pool of
// light comes onto it from the side, opens and settles — only what it lights is visible. When the
// light stops, the word is fully lit and the light (mask) is gone.
//   direction 'right' the light comes from the left (default), 'left' from the right
//   intensity → how far it travels
// Exit: the light leaves the same way and takes the word with it.
import { clamp01, getEase } from '../easing';
import { LIGHT_FULL } from './readable';
import type { Entrance, EntranceMeta } from './types';

export const searchlight: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    if (p <= 0) { target.pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const e = getEase(params.easing ?? 'power3.out')(p);
    const [minX, minY, maxX, maxY] = target.bounds;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const half = Math.hypot(maxX - minX, maxY - minY) / 2;
    const em = target.em;
    const r0 = 0.55 * em;
    // fully bright over the whole word a little before the end (then the mask can go unseen)
    const r1 = (half / LIGHT_FULL) * 1.08;
    const from = params.direction === 'left' ? 1 : -1;
    const travel = (maxX - minX) / 2 + (0.4 + 0.5 * k) * em;
    const m = getEase('power2.out')(clamp01(p / 0.75));
    target.pose.light = {
      x: cx + from * travel * (1 - m),
      y: cy + 0.15 * em * (1 - m),
      r: r0 + (r1 - r0) * e,
    };
  },
};

export const searchlightMeta: EntranceMeta = {
  label: 'Tek ışık',
  bestFor: ['bridge', 'intro', 'outro', 'verse'],
  energy: [0, 0.6],
  isBig: false,
  role: 'any',
  directions: ['right', 'left'],
  families: ['cinematic', 'raw'],
};
