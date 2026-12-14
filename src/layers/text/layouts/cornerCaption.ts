// "Köşe yazısı" (corner-caption) — the "ye" lyric videos (cover + small type) and Donda's vast
// emptiness (docs L3): the line is SMALL, low on the screen like a film subtitle (lower left or
// lower third), and the rest of the frame is the scene. Being small is the decision; the size
// never grows with intensity. One row, two when it is long, flush left.
import { rng } from '../../../plan/seed';
import { rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

/** cap height × viewport height (≈ 30 px at 1000 px: still comfortably readable) */
const CAP = 0.03;
const MARGIN_X = 0.08;
const MARGIN_BOTTOM = 0.1;
/** a row never runs wider than this share of the screen */
const MAX_ROW = 0.62;
const ROW_GAP = 0.75;
/** the hero is still the line's one hero: a size up inside the caption (one hero per line, §4) */
const HERO_SCALE = 1.55;

export const cornerCaption: Layout = {
  place({ words, heroIndex, viewport, font, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    let size = (H * CAP) / cap;
    const k = (w: LayoutWord) => (w.index === heroIndex ? HERO_SCALE : 1);
    const rowEm = (r: LayoutWord[]) => r.reduce((s, w) => s + w.emWidth * k(w), 0) + rowGaps(r, font);
    const maxW = W * MAX_ROW;
    // greedy rows within the width (rarely more than two)
    const rows: LayoutWord[][] = [];
    let cur: LayoutWord[] = [];
    for (const w of words) {
      if (cur.length && rowEm([...cur, w]) * size > maxW) { rows.push(cur); cur = []; }
      cur.push(w);
    }
    if (cur.length) rows.push(cur);
    const widest = Math.max(...rows.map(rowEm));
    const availW = W * (1 - 2 * MARGIN_X);
    if (widest * size > availW) size = availW / widest;
    // lower left (most often) or the centred lower third of a subtitle
    const centred = random() < 0.35;
    const out: WordPlacement[] = new Array(words.length);
    const lineH = cap * size * (HERO_SCALE + ROW_GAP);
    let y = -H / 2 + H * MARGIN_BOTTOM - font.descender * size + (rows.length - 1) * lineH;
    for (const r of rows) {
      const w = rowEm(r) * size;
      let x = centred ? -w / 2 : -W / 2 + Math.max(W, H) * MARGIN_X * 0.75;
      r.forEach((word, j) => {
        out[word.index] = { x, y, fontSize: size * k(word), anchor: { x: 0, y: 0 } };
        x += (word.emWidth * k(word) + wordGap(word, r[j + 1], font)) * size;
      });
      y -= lineH;
    }
    return { words: out };
  },
};

export const cornerCaptionMeta: LayoutMeta = {
  label: 'Köşe yazısı',
  bestFor: ['intro', 'outro', 'bridge', 'verse'],
  energy: [0, 0.45],
  isBig: false,
  cameraModes: ['static'],
  families: ['cinematic', 'raw', 'editorial'],
};
