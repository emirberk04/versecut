// "3D devrilme" (letters flip in) — energetic pop: each letter swings up from lying flat
// (−90° around its own horizontal axis, edge-on = invisible) to upright, with a small
// overshoot (back.out), ~30 ms after the previous one.
//   direction 'up'   letters swing up towards the viewer (default)   'down' they fall forward
//   intensity → overshoot and a little lift
// Exit: they keep turning and lie down the other way, first letter first.
import { clamp01, getEase } from '../easing';
import { letterProgress, stagger } from './stagger';
import type { Entrance, EntranceMeta, Pose } from './types';

function flip(pose: Pose, p: number, sign: number, k: number, ease: (t: number) => number, em: number): void {
  if (p >= 1) return;
  const e = ease(p);
  pose.rotX = sign * (Math.PI / 2) * (1 - e);
  pose.y = -sign * em * 0.12 * k * (1 - e);
  pose.opacity = clamp01(p * 4);
}

export const flip3d: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const ease = getEase(params.easing ?? `back.out(${(1.1 + 0.9 * k).toFixed(2)})`);
    const base = params.direction === 'down' ? 1 : -1;
    const sign = params.phase === 'out' ? -base : base;
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      flip(target.pose, clamp01(progress), sign, k, ease, target.em);
      return;
    }
    const s = stagger(glyphs.length, params, 0.03, 0.55);
    const n = glyphs.length;
    for (const g of glyphs) {
      const order = params.phase === 'out' ? n - 1 - g.index : g.index;
      flip(g.pose, letterProgress(progress, order, s), sign, k, ease, target.em);
    }
  },
};

export const flip3dMeta: EntranceMeta = {
  label: '3D devrilme',
  perGlyph: true,
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.4, 1],
  isBig: false,
  role: 'any',
  directions: ['up', 'down'],
  families: ['kinetic'],
};
