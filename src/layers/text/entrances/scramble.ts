// "Çözülme" (scramble) — electronic / cyber: every letter flickers through the word's own
// letters (an anagram, so every character is one the font can draw) and they lock to the
// real word from left to right. Linear (CLAUDE.md §4: linear only for masks and scramble).
// The cycling is stepped at ~20 fps of real time; nothing moves, only the characters change.
//   intensity → how much of the entrance is pure scramble before the first letter locks
// Exit: the letters come loose from the right and scramble away.
// Needs the glyph meshes (escape hatch `glyph.text`); without them the word simply fades in.
// Every apply() writes every glyph's text (the troika setter only re-typesets on change).
import { clamp01, getEase } from '../easing';
import { hash01 } from './stagger';
import type { Entrance, EntranceMeta, GlyphTarget } from './types';

const CYCLE_FPS = 20;

function setChar(g: GlyphTarget, ch: string): void {
  if (g.text && g.text.text !== ch) g.text.text = ch;
}

export const scramble: Entrance = {
  apply(target, progress, params) {
    const glyphs = target.glyphs;
    if (progress >= 1) {
      if (glyphs) for (const g of glyphs) setChar(g, g.char);
      return;
    }
    const k = params.intensity;
    const p = getEase(params.easing ?? 'none')(clamp01(progress));
    if (!glyphs || glyphs.length === 0) {
      target.pose.opacity = clamp01(p * 3);
      return;
    }
    const n = glyphs.length;
    const pool = glyphs.map((g) => g.char).filter((c) => /\S/.test(c));
    const hold = 0.2 + 0.2 * k; // pure scramble before the first lock
    const tick = Math.floor(p * params.durationSec * CYCLE_FPS);
    const appear = clamp01(p / 0.12);
    for (const g of glyphs) {
      const lockAt = hold + (1 - hold) * ((g.index + 1) / n);
      if (p >= lockAt || pool.length < 2) {
        setChar(g, g.char);
        // a short light on the letter that just locked
        g.pose.whiten = 0.45 * (1 - clamp01((p - lockAt) / 0.12));
      } else {
        const r = hash01(params.seed, g.index, tick);
        setChar(g, pool[Math.floor(r * pool.length) % pool.length]);
        g.pose.opacity = appear * (0.55 + 0.45 * hash01(params.seed, g.index, tick, 7));
      }
      if (p <= 0) g.pose.opacity = 0;
    }
  },
};

export const scrambleMeta: EntranceMeta = {
  label: 'Çözülme (scramble)',
  perGlyph: true,
  bestFor: ['verse', 'chorus', 'bridge', 'intro'],
  energy: [0.2, 1],
  isBig: false,
  role: 'any',
  weight: 0.9,
  directions: ['in'],
  families: ['neon', 'raw'],
};
