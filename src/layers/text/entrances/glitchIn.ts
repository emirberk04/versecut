// "Glitch girişi" — hard electronic / trap: for the first ~150 ms the letters jump between
// displaced positions in steps (24 fps), flickering, a few flashing white; then they snap
// clean and settle (expo.out). Readability first (CLAUDE.md §4): the chaos never lasts longer
// than GLITCH_SEC of real time, whatever the entrance length.
//   intensity → displacement and flicker
// Exit: the same played backwards (clean → glitch → gone).
import { clamp01, getEase } from '../easing';
import { hash01 } from './stagger';
import type { Entrance, EntranceMeta, Pose } from './types';

export const GLITCH_SEC = 0.15;
const STEP_FPS = 24;

function glitch(pose: Pose, p: number, win: number, tick: number, seed: number, i: number, k: number, em: number, e: number): void {
  if (p >= 1) return;
  if (p <= 0) { pose.opacity = 0; return; }
  // amplitude: full inside the window, then dies with the settle ease
  const amp = p < win ? 1 : (1 - e) ** 2;
  const h = (n: number) => hash01(seed, i, tick, n) - 0.5;
  pose.x = h(1) * em * (0.18 + 0.3 * k) * amp;
  pose.y = h(2) * em * (0.06 + 0.1 * k) * amp;
  if (p < win) {
    pose.opacity = hash01(seed, i, tick, 3) < 0.25 + 0.15 * k ? 0.2 : 1;
    pose.whiten = hash01(seed, i, tick, 4) > 0.82 ? 0.75 : 0;
  }
}

export const glitchIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const win = Math.min(0.6, GLITCH_SEC / Math.max(params.durationSec, 1e-3));
    const e = getEase(params.easing ?? 'expo.out')(clamp01((p - win) / (1 - win)));
    const tick = Math.floor(p * params.durationSec * STEP_FPS);
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      glitch(target.pose, p, win, tick, params.seed, 0, k, target.em, e);
      return;
    }
    for (const g of glyphs) glitch(g.pose, p, win, tick, params.seed, g.index, k, target.em, e);
  },
};

export const glitchInMeta: EntranceMeta = {
  label: 'Glitch girişi',
  perGlyph: true,
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.45, 1],
  isBig: false,
  role: 'any',
  weight: 0.85,
  directions: ['in'],
  families: ['raw', 'neon'],
};
