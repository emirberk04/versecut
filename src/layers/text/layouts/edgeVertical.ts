// "Kenar dikey" (edge vertical) — Swiss-poster spine type: the hero is big in the middle, the
// words before it run up the left edge and the words after it up the right edge, small and
// turned 90° (reading bottom → top, like a book spine). Lots of negative space.
import { rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const MARGIN = 0.06; // × viewport height
const EDGE_CAP = 0.042; // spine words, cap × viewport height
const HERO_CAP: [number, number] = [0.2, 0.3];
const RUN_MAX = 0.84; // a spine run's length limit × viewport height
const HERO_GAP = 0.05; // gap between a spine and the hero, × viewport height

export const edgeVertical: Layout = {
  place({ words, heroIndex, viewport, font, intensity }) {
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const out: WordPlacement[] = new Array(words.length);
    const hi = heroIndex >= 0 ? heroIndex : Math.floor(words.length / 2);
    const runs = [words.slice(0, hi), words.slice(hi + 1)];
    const runLen = (r: LayoutWord[], s: number) => r.reduce((a, w) => a + w.emWidth * s, 0) + rowGaps(r, font) * s;
    let s = (H * EDGE_CAP) / cap;
    const longest = Math.max(runLen(runs[0], 1), runLen(runs[1], 1));
    if (longest * s > H * RUN_MAX) s = (H * RUN_MAX) / Math.max(longest, 0.01);
    // spine column: cap height wide, centred on its line
    const colX = W / 2 - H * MARGIN - (s * cap) / 2;
    runs.forEach((run, side) => {
      if (!run.length) return;
      const x = (side === 0 ? -1 : 1) * colX;
      let y = -runLen(run, s) / 2;
      run.forEach((w, j) => {
        // anchor: left end, middle of the capitals → after the 90° turn the word grows upwards from (x, y)
        out[w.index] = { x, y, fontSize: s, rotation: Math.PI / 2, anchor: { x: 0, y: 0.5 }, opacity: 0.86 };
        y += (w.emWidth + wordGap(w, run[j + 1], font)) * s;
      });
    });
    const hero = words[hi];
    if (hero) {
      const spine = runs.some((r) => r.length) ? (W / 2 - colX + (s * cap) / 2 + H * HERO_GAP) * 2 : H * MARGIN * 2;
      const avail = W - spine;
      const hs = Math.min((H * (HERO_CAP[0] + (HERO_CAP[1] - HERO_CAP[0]) * intensity)) / cap, (avail * 0.94) / Math.max(hero.emWidth, 0.01));
      out[hi] = { x: 0, y: 0, fontSize: hs, anchor: { x: 0.5, y: 0.5 } };
    }
    return { words: out };
  },
};

export const edgeVerticalMeta: LayoutMeta = {
  label: 'Kenar dikey',
  bestFor: ['verse', 'bridge', 'chorus'],
  energy: [0.2, 0.85],
  isBig: false,
  weight: 0.75,
  cameraModes: ['static'],
  families: ['editorial', 'raw', 'neon'],
};
