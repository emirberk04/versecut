// "Renk süpürmesi" (light sweep reveal) — second emphasis: a hard vertical edge sweeps across
// the word and reveals it, its leading letters catching a band of light that fades behind it.
// The mask only bounds the horizontal axis and is removed at rest ("Kırpma yasak").
//   direction 'right' sweeps left → right (default)   'left' sweeps right → left
//   intensity → brightness of the light band
// Exit: the edge sweeps on and hides the word again.
import { clamp01, getEase } from '../easing';
import { OPEN_EM } from './stagger';
import type { Entrance, EntranceMeta, Rect } from './types';

const PAD_EM = 0.25;
/** width of the light band, em */
const BAND_EM = 0.9;

export const sweepReveal: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'power3.out')(p);
    const [minX, minY, maxX, maxY] = target.bounds;
    const pad = PAD_EM * target.em;
    const open = OPEN_EM * target.em;
    const fromLeft = params.direction !== 'left';
    // entering: the edge moves away from the start side; leaving: the hidden side grows back
    const front = fromLeft ? minX - pad + (maxX - minX + 2 * pad) * e : maxX + pad - (maxX - minX + 2 * pad) * e;
    const clip: Rect = fromLeft ? [minX - open, minY - open, front, maxY + open] : [front, minY - open, maxX + open, maxY + open];
    const light = (0.55 + 0.4 * k) * (1 - e * e);
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      target.pose.clip = clip;
      target.pose.whiten = light * 0.4;
    } else {
      const band = BAND_EM * target.em;
      for (const g of glyphs) {
        g.pose.clip = clip;
        const gx = (g.bounds[0] + g.bounds[2]) / 2;
        const behind = fromLeft ? front - gx : gx - front; // > 0: already revealed
        g.pose.whiten = behind < 0 ? 0 : light * Math.max(0, 1 - behind / band);
      }
    }
    if (p <= 0) target.pose.opacity = 0;
  },
};

export const sweepRevealMeta: EntranceMeta = {
  label: 'Renk süpürmesi',
  perGlyph: true,
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.15, 0.85],
  isBig: false,
  role: 'any',
  directions: ['right', 'left'],
  families: ['editorial', 'neon'],
};
