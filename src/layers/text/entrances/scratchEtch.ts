// "Kazıma" (scratch-etch) — Kyle Cooper, Se7en (1995): type scratched by hand into the film,
// shaken in the transfer (docs E17). Every letter is scratched in at its own moment, top to
// bottom like a stylus (a vertical-only mask), shivering on twelves (±0.6°, ±0.01 em) with a
// two-frame double exposure — all of it inside the first 150 ms of real time; then it holds still.
//   intensity → shiver and how scattered the letters' moments are
// Exit: scratched out in reverse.
import { clamp01, getEase } from '../easing';
import { GLITCH_SEC } from './glitchIn';
import { OPEN_EM, hash01 } from './stagger';
import type { Entrance, EntranceMeta, Rect } from './types';

const DEG = Math.PI / 180;
const FPS = 12;

export const scratchEtch: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    if (p <= 0) { target.pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const em = target.em;
    const open = OPEN_EM * em;
    const win = Math.min(0.5, GLITCH_SEC / Math.max(params.durationSec, 1e-3));
    const tick = Math.floor(p * params.durationSec * FPS);
    const ease = getEase(params.easing ?? 'power3.out');
    const shiver = p < win ? 1 : 0;
    const glyphs = target.glyphs;
    const [, minY, , maxY] = target.bounds;
    const etch = (q: number): Rect => [-open, maxY - (maxY - minY + 0.2 * em) * ease(q), open, maxY + 0.1 * em];
    if (!glyphs || glyphs.length === 0) {
      const q = clamp01(p / 0.7);
      target.pose.clip = etch(q);
      target.pose.rotZ = shiver * (hash01(params.seed, tick, 1) - 0.5) * 1.2 * DEG * k;
    } else {
      for (const g of glyphs) {
        const start = hash01(params.seed, g.index, 7) * (0.25 + 0.2 * k);
        const q = clamp01((p - start) / 0.45);
        if (q <= 0) { g.pose.opacity = 0; continue; }
        g.pose.clip = etch(q);
        g.pose.rotZ = shiver * (hash01(params.seed, g.index, tick, 2) - 0.5) * 1.2 * DEG * (0.5 + 0.5 * k);
        g.pose.x = shiver * (hash01(params.seed, g.index, tick, 3) - 0.5) * 0.02 * em;
      }
    }
    // the double exposure: one ghost copy, two film frames inside the window
    const c = target.copies?.[0];
    if (c) {
      const on = p < win && tick % 3 === 1;
      c.pose.opacity = on ? 0.32 : 0;
      c.pose.x = 0.035 * em;
      c.pose.y = -0.015 * em;
    }
  },
};

export const scratchEtchMeta: EntranceMeta = {
  label: 'Kazıma',
  perGlyph: true,
  copies: 1,
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.25, 1],
  isBig: false,
  role: 'any',
  directions: ['down'],
  families: ['raw', 'cinematic'],
};
