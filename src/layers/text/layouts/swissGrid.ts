// "Modüler ızgara" (swiss-grid) — Josef Müller-Brockmann, Grid Systems; Experimental Jetset
// (docs L6): an invisible 6-column grid. The hero spans 3–4 columns and is sized to its span; the
// words sung before it sit small, flush left on the hero's first column, above it; the words after
// it start one column in, below it — asymmetric but ordered, and read in order. Everything snaps
// to the columns; the vertical position snaps to thirds of the safe area.
import { rng } from '../../../plan/seed';
import { overshoot, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const COLS = 6;
const MARGIN_X = 0.07;
const MARGIN_Y = 0.1;
/** gutter × viewport width */
const GUTTER = 0.018;
const HERO_CAP_MAX = 0.24;
const SMALL = 0.3;
const SMALL_MIN_CAP = 0.028;
const SMALL_MAX_CAP = 0.05;
const GAP = 0.85;

export const swissGrid: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    const availW = W - 2 * Math.max(W, H) * MARGIN_X;
    const availH = H * (1 - 2 * MARGIN_Y);
    const g = W * GUTTER;
    const cw = (availW - (COLS - 1) * g) / COLS;
    const colX = (c: number) => -availW / 2 + c * (cw + g);
    const hero = words[heroIndex] ?? words[0];
    const span = 3 + (random() < 0.5 ? 1 : 0);
    const c0 = Math.floor(random() * (COLS - span + 1));
    const spanW = span * cw + (span - 1) * g;
    let heroSize = Math.min(spanW / Math.max(hero.emWidth, 0.01), (H * HERO_CAP_MAX * (0.7 + 0.3 * intensity)) / cap);
    const pre = words.filter((w) => w.index < hero.index);
    const post = words.filter((w) => w.index > hero.index);
    let small = Math.min(Math.max(heroSize * SMALL, (H * SMALL_MIN_CAP) / cap), (H * SMALL_MAX_CAP) / cap);
    // rows of small words inside a column range (greedy, in order)
    const wrap = (r: LayoutWord[], width: number, size: number): LayoutWord[][] => {
      const rows: LayoutWord[][] = [];
      let cur: LayoutWord[] = [];
      let acc = 0;
      for (const w of r) {
        const prev = cur[cur.length - 1];
        const add = (w.emWidth + (prev ? wordGap(prev, w, font) : 0)) * size;
        if (cur.length && acc + add > width) { rows.push(cur); cur = []; acc = 0; }
        cur.push(w);
        acc += (w.emWidth + (cur.length > 1 ? wordGap(prev, w, font) : 0)) * size;
      }
      if (cur.length) rows.push(cur);
      return rows;
    };
    const preW = Math.max(spanW, (COLS - c0) * (cw + g) - g);
    const postC = Math.min(COLS - 1, c0 + 1);
    const postW = (COLS - postC) * (cw + g) - g;
    // a single small word wider than its columns shrinks the small size
    for (const w of [...pre, ...post]) small = Math.min(small, Math.min(preW, postW) / Math.max(w.emWidth, 0.01));
    let preRows = wrap(pre, preW, small);
    let postRows = wrap(post, postW, small);
    const lineH = small * cap * 1.9;
    const over = (sz: number) => Math.max(0, font.ascender - cap) * sz + Math.max(0, -font.descender) * sz;
    const hero0 = overshoot(hero, font);
    // the hero's own stems / tails stay clear of the small rows (the row pitch already gives 0.9 cap)
    const clear = (reachEm: number, hs: number, sm: number) => Math.max(GAP * sm * cap, reachEm * hs + 0.15 * sm * cap);
    const preGap = (hs: number, sm: number) => Math.max(0, clear(hero0.above, hs, sm));
    const postGap = (hs: number, sm: number) => Math.max(0, clear(hero0.below, hs, sm));
    const height = () => over(preRows.length ? small : heroSize) + heroSize * cap + (preRows.length ? preRows.length * lineH + preGap(heroSize, small) : 0)
      + (postRows.length ? postRows.length * lineH + postGap(heroSize, small) : 0);
    if (height() > availH) {
      const k = availH / height();
      heroSize *= k;
      small *= k;
      preRows = wrap(pre, preW, small);
      postRows = wrap(post, postW, small);
    }
    const lh = small * cap * 1.9;
    const h = over(preRows.length ? small : heroSize) + heroSize * cap + (preRows.length ? preRows.length * lh + preGap(heroSize, small) : 0) + (postRows.length ? postRows.length * lh + postGap(heroSize, small) : 0);
    // top snapped to a third of the safe area (that keeps the block inside)
    const third = Math.floor(random() * 3);
    const free = Math.max(0, availH - h);
    const top = availH / 2 - (free * third) / 2 - Math.max(0, font.ascender - cap) * (preRows.length ? small : heroSize);
    const out: WordPlacement[] = new Array(words.length);
    let y = top;
    const setRows = (rows: LayoutWord[][], x0: number) => {
      for (const r of rows) {
        y -= small * cap;
        let x = x0;
        r.forEach((w, j) => {
          out[w.index] = { x, y, fontSize: small, anchor: { x: 0, y: 0 }, opacity: 0.92 };
          x += (w.emWidth + wordGap(w, r[j + 1], font)) * small;
        });
        y -= lh - small * cap;
      }
    };
    setRows(preRows, colX(c0));
    if (preRows.length) y -= preGap(heroSize, small);
    y -= heroSize * cap;
    out[hero.index] = { x: colX(c0), y, fontSize: heroSize, anchor: { x: 0, y: 0 } };
    if (postRows.length) y -= postGap(heroSize, small) + (lh - small * cap);
    setRows(postRows, colX(postC));
    return { words: out };
  },
};

export const swissGridMeta: LayoutMeta = {
  label: 'Modüler ızgara',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.1, 0.85],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['editorial', 'neon', 'cinematic'],
};
