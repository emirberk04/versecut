// "Yankı ızgarası" (echo grid) — the hero repeated 6–12 times in a grid, set in outline at low
// opacity, with one cell solid: the word itself (kinetic-type posters; Codrops' repetition
// studies). The copies cascade in from the solid cell outwards. The rest of the line runs small
// as a caption under the grid.
import { rng } from '../../../plan/seed';
import { wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutRepeat, LayoutWord, WordPlacement } from './types';

const MARGIN = 0.07; // × viewport height
const CAPTION_CAP = 0.045;
const CELL_GAP = 0.22; // × cap, between rows
const COL_GAP = 0.6; // em, between columns
const MAX_CAP = 0.16; // grid word cap × viewport height
const ECHO_OPACITY = 0.3;

export const echoGrid: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed ^ 0xec40);
    const cap = Math.max(font.capHeight, 0.01);
    const out: WordPlacement[] = new Array(words.length);
    const hi = heroIndex >= 0 ? heroIndex : 0;
    const hero = words[hi];
    const others = words.filter((w) => w.index !== hi);

    // caption row(s) under the grid
    const cs = (H * CAPTION_CAP) / cap;
    const capRows: { items: LayoutWord[]; width: number }[] = [];
    for (const w of others) {
      const ww = w.emWidth * cs;
      const r = capRows[capRows.length - 1];
      const sp = r ? wordGap(r.items[r.items.length - 1], w, font) * cs : 0;
      if (r && r.width + sp + ww <= W * 0.8) { r.items.push(w); r.width += sp + ww; } else capRows.push({ items: [w], width: ww });
    }
    const captionH = capRows.length ? capRows.length * cs * cap * 1.9 + H * 0.03 : 0;

    // grid: 6–12 cells; columns by how wide the word is
    const availW = W - 2 * H * MARGIN;
    const availH = H * (1 - 2 * MARGIN) - captionH;
    const count = 6 + Math.round((6 * intensity + random() * 3) / 1.5);
    const minCap = H * 0.06;
    let cols = Math.max(1, Math.min(3, Math.floor(availW / ((hero.emWidth + COL_GAP) * (minCap / cap)))));
    let rows = Math.ceil(count / cols);
    if (rows < 3 && cols > 1) { cols -= 1; rows = Math.ceil(count / cols); }
    const pitch = 1 + CELL_GAP; // row pitch in caps
    let size = Math.min(
      (H * MAX_CAP) / cap,
      availH / (rows * pitch * cap),
      availW / (cols * hero.emWidth + (cols - 1) * COL_GAP),
    );
    size = Math.max(size, 0.01);
    const cellW = hero.emWidth * size;
    const gridW = cols * cellW + (cols - 1) * COL_GAP * size;
    const gridH = rows * pitch * cap * size - CELL_GAP * cap * size;
    const top = (gridH + captionH) / 2;
    const solid = Math.floor(random() * rows * cols);
    const sr = Math.floor(solid / cols), sc = solid % cols;
    const repeats: LayoutRepeat[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = -gridW / 2 + c * (cellW + COL_GAP * size) + cellW / 2;
        const y = top - r * pitch * cap * size - (cap * size) / 2;
        if (r === sr && c === sc) {
          out[hi] = { x, y, fontSize: size, anchor: { x: 0.5, y: 0.5 } };
          continue;
        }
        const d = Math.hypot(r - sr, c - sc);
        repeats.push({ x, y, fontSize: size, anchor: { x: 0.5, y: 0.5 }, opacity: ECHO_OPACITY * (1 - 0.06 * d), stroke: 1, delay: 0.05 * d, keepOut: true });
      }
    }
    out[hi].repeats = repeats;
    let cy = top - gridH - H * 0.03 - cs * cap;
    for (const row of capRows) {
      let x = -row.width / 2;
      row.items.forEach((w, j) => {
        out[w.index] = { x, y: cy, fontSize: cs, anchor: { x: 0, y: 0 }, opacity: 0.9 };
        x += (w.emWidth + wordGap(w, row.items[j + 1], font)) * cs;
      });
      cy -= cs * cap * 1.9;
    }
    return { words: out };
  },
};

export const echoGridMeta: LayoutMeta = {
  label: 'Yankı ızgarası',
  bestFor: ['chorus'],
  energy: [0.45, 1],
  isBig: false,
  weight: 0.7,
  cameraModes: ['static'],
  families: ['kinetic', 'raw', 'neon'],
};
