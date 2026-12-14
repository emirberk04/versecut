// "Harf aralığı kapanması" (tracking in) — the cinematic title move: the letters start widely
// spaced around the word's centre and close up to their real spacing while fading in from a
// soft focus. The letter shapes never change (no scaling / stretching), only their spacing.
//   intensity 0 → starts at +45 % spacing, 1 → +120 %; blur grows with intensity
// Exit: the word opens up again and fades (expo.in).
// Without glyphs (the word could not be split) it only fades in from soft focus.
import { clamp01, getEase } from '../easing';
import { glyphsCentreX } from './stagger';
import type { Entrance, EntranceMeta } from './types';

export const trackingIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'expo.out')(p);
    const fade = clamp01(p * 2.2);
    const blur = target.em * (0.04 + 0.08 * k) * (1 - e);
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      target.pose.opacity = fade;
      target.pose.blur = blur;
      return;
    }
    const cx = glyphsCentreX(glyphs);
    const spread = 0.45 + 0.75 * k;
    for (const g of glyphs) {
      const gx = (g.bounds[0] + g.bounds[2]) / 2;
      g.pose.x = (gx - cx) * spread * (1 - e);
      g.pose.opacity = fade;
      g.pose.blur = blur;
    }
  },
};

export const trackingInMeta: EntranceMeta = {
  label: 'Harf aralığı kapanması',
  perGlyph: true,
  bestFor: ['intro', 'verse', 'bridge', 'outro'],
  energy: [0, 0.6],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['cinematic', 'dreamy'],
};
