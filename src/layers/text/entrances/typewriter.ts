// "Daktilo" (typewriter) — told / spoken lines, rap, narration: the letters are struck one by
// one in reading order, in discrete steps (no slide). A freshly struck letter lands with a
// tiny key-strike (from 112–124 % scale, the shape unchanged) and a short ink flash.
// Exit: the reverse — the line is "backspaced" from its last letter.
// Without glyphs: the word appears in one strike.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta, Pose } from './types';

function strike(pose: Pose, local: number, k: number): void {
  if (local >= 1) return;
  if (local <= 0) { pose.opacity = 0; return; }
  const f = (1 - local) ** 3;
  const s = 1 + (0.12 + 0.12 * k) * f;
  pose.scaleX = s;
  pose.scaleY = s;
  pose.whiten = 0.5 * f;
}

export const typewriter: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    // linear by default (steps come from the letter count), an override may shape the pace
    const p = getEase(params.easing ?? 'none')(clamp01(progress));
    const glyphs = target.glyphs;
    if (!glyphs || glyphs.length === 0) {
      strike(target.pose, clamp01(p * 2), k);
      return;
    }
    const n = glyphs.length;
    // letter i is struck at i / n and settles within one step
    for (const g of glyphs) strike(g.pose, clamp01(p * n - g.index), k);
  },
};

export const typewriterMeta: EntranceMeta = {
  label: 'Daktilo',
  perGlyph: true,
  bestFor: ['verse', 'intro', 'bridge', 'outro'],
  energy: [0, 0.7],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['editorial', 'raw'],
};
