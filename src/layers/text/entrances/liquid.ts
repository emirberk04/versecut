// "Sıvı giriş" (liquid) — water / sea / dream lines: a slow wave runs through the letters while
// they come out of a blur; the wave calms down as the word sharpens (sine.out). Letters only
// move (rise / fall, a little sway) — their shapes are never distorted.
//   intensity → wave height and blur
// Exit: the wave picks up again and the word dissolves.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const liquid: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'sine.out')(p);
    const calm = 1 - e;
    const blur = target.em * (0.06 + 0.08 * k) * calm;
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      target.pose.opacity = clamp01(e * 1.6);
      target.pose.blur = blur;
      target.pose.y = -target.em * 0.1 * calm;
      return;
    }
    const amp = target.em * (0.08 + 0.12 * k) * calm;
    const phase = p * Math.PI * 3;
    for (const g of glyphs) {
      const ph = phase - g.index * 0.85;
      g.pose.y = amp * Math.sin(ph);
      g.pose.rotZ = 0.12 * calm * Math.cos(ph);
      g.pose.opacity = clamp01(e * 1.6 - g.index * 0.03);
      g.pose.blur = blur;
    }
  },
};

export const liquidMeta: EntranceMeta = {
  label: 'Sıvı giriş',
  perGlyph: true,
  bestFor: ['verse', 'bridge', 'intro', 'outro'],
  energy: [0, 0.55],
  isBig: false,
  role: 'any',
  weight: 0.85,
  directions: ['in'],
  families: ['dreamy'],
};
