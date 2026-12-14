// "Çapraz basamak" (diagonal-stair) — The Life of Pablo cover (Peter De Potter, docs L2): the line
// is broken into 2–4 rows of plain grotesk, each row flush left and stepped right by the same
// indent as the one above — a staircase, not a rotated line (that is `diagonal`). The hero takes
// its own step, a size up (one hero per line); the other steps share one size. Rows break on balanced character counts; the
// indent and block position come from the seed (a chorus keeps its staircase).
import { rng } from '../../../plan/seed';
import { overshoot, rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const MARGIN_X = 0.07;
const MARGIN_Y = 0.1;
/** cap height limit × viewport height, grows with intensity */
const CAP: [number, number] = [0.085, 0.14];
const HERO_SCALE = 1.55;
/** gap between rows × cap height */
const ROW_GAP = 0.42;

/** split words into `rows` runs of balanced character count (keeps order) */
export function balancedRows<T extends { text: string }>(words: readonly T[], rows: number): T[][] {
  const n = words.length;
  rows = Math.max(1, Math.min(rows, n));
  const total = words.reduce((s, w) => s + w.text.length + 1, 0);
  const out: T[][] = [];
  let cur: T[] = [];
  let acc = 0;
  let made = 0;
  words.forEach((w, i) => {
    cur.push(w);
    acc += w.text.length + 1;
    const left = n - i - 1;
    const rowsLeft = rows - made - 1;
    if (rowsLeft > 0 && (acc >= (total * (made + 1)) / rows || left === rowsLeft)) {
      out.push(cur);
      cur = [];
      made++;
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

export const diagonalStair: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    const availW = W - 2 * Math.max(W, H) * MARGIN_X;
    const availH = H * (1 - 2 * MARGIN_Y);
    // the hero steps down on a row of its own, the others share the remaining steps (≤ 4 rows)
    const pre = words.filter((w) => w.index < heroIndex);
    const post = words.filter((w) => w.index > heroIndex);
    const heroW = words[heroIndex];
    const extra = random() < 0.35 ? 1 : 0;
    const preRows = pre.length ? Math.min(pre.length, post.length ? 1 : 1 + extra) : 0;
    const postRows = post.length ? Math.min(post.length, 3 - preRows, 1 + extra) : 0;
    const rows = [
      ...(preRows ? balancedRows(pre, preRows) : []),
      ...(heroW ? [[heroW]] : []),
      ...(postRows ? balancedRows(post, Math.max(1, postRows)) : []),
    ];
    const scaleOf = (w: LayoutWord) => (w.index === heroIndex ? HERO_SCALE : 1);
    const rowEm = (r: LayoutWord[]) => r.reduce((s, w) => s + w.emWidth * scaleOf(w), 0) + rowGaps(r, font);
    const indentEm = 0.9 + 0.9 * random();
    // one size for the block: the widest stepped row and the stack height must fit
    const widest = Math.max(...rows.map((r, i) => rowEm(r) + indentEm * i));
    // gap above row i: the usual step, or what the letters of the two rows need to stay apart
    const reach = (r: LayoutWord[], side: 'above' | 'below') => Math.max(...r.map((w) => overshoot(w, font)[side] * scaleOf(w)));
    const gapEm = rows.map((r, i) => (i ? Math.max(ROW_GAP * cap, reach(rows[i - 1], 'below') + reach(r, 'above') + 0.08 * cap) : 0));
    const stackEm = rows.reduce((s, r, i) => s + cap * Math.max(...r.map(scaleOf)) + gapEm[i], 0);
    let size = Math.min((H * (CAP[0] + (CAP[1] - CAP[0]) * intensity)) / cap, availW / widest, availH / Math.max(stackEm, 1e-3));
    size = Math.max(size, 1);
    const blockW = widest * size;
    const blockH = stackEm * size;
    const left = -blockW / 2 + (random() - 0.5) * Math.max(0, availW - blockW) * 0.5;
    let y = blockH / 2 + (random() - 0.5) * Math.max(0, availH - blockH) * 0.4;
    const out: WordPlacement[] = new Array(words.length);
    rows.forEach((r, i) => {
      const k = Math.max(...r.map(scaleOf));
      y -= (gapEm[i] + cap * k) * size;
      let x = left + indentEm * i * size;
      r.forEach((w, j) => {
        const s = size * scaleOf(w);
        out[w.index] = { x, y, fontSize: s, anchor: { x: 0, y: 0 } };
        x += (w.emWidth * scaleOf(w) + wordGap(w, r[j + 1], font)) * size;
      });
    });
    return { words: out };
  },
};

export const diagonalStairMeta: LayoutMeta = {
  label: 'Çapraz basamak',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.2, 0.9],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['editorial', 'raw'],
};
