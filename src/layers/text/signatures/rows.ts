// Shared row maths of the signature compositions (package 1B). A composition is a list of rows
// (words in reading order, one size per row, an alignment); composeRows() stacks them on
// baselines, centres the block and scales it uniformly into the safe area — so nothing is ever
// off screen or cropped, at any aspect ratio, whatever the line.
import { wordGap } from '../layouts/gap';
import type { LayoutFontMetrics, LayoutInput, LayoutWord, WordPlacement } from '../layouts/types';

/** safe margins, × viewport width / height */
export const MARGIN_X = 0.06;
export const MARGIN_Y = 0.08;

export interface SigParts {
  /** words before the key run, the key run (the title as sung), the words after it */
  pre: LayoutWord[];
  key: LayoutWord[];
  post: LayoutWord[];
}

/** Split the line around its key run (input.keyWords, else the hero). */
export function sigParts(input: LayoutInput): SigParts {
  const n = input.words.length;
  const valid = (input.keyWords ?? []).filter((i) => i >= 0 && i < n);
  const ks = valid.length ? valid : [input.heroIndex >= 0 && input.heroIndex < n ? input.heroIndex : 0];
  const lo = Math.min(...ks);
  const hi = Math.max(...ks);
  return { pre: input.words.slice(0, lo), key: input.words.slice(lo, hi + 1), post: input.words.slice(hi + 1) };
}

/** width of a row at font size 1 (words + spaces) */
export function rowEm(ws: readonly LayoutWord[], font: LayoutFontMetrics): number {
  return ws.reduce((s, w, i) => s + w.emWidth + (i < ws.length - 1 ? wordGap(w, ws[i + 1], font) : 0), 0);
}

/** empty reserve on each side of a word's ink at rest, em (a held word sits centred in its slot) */
export function reserveInset(w: LayoutWord): number {
  return Math.max(0, w.emWidth - (w.restEmWidth ?? w.emWidth)) / 2;
}

/** ink width of a row at font size 1: rowEm minus the outer reserves of its first and last word */
export function rowInkEm(ws: readonly LayoutWord[], font: LayoutFontMetrics): number {
  if (!ws.length) return 0;
  return rowEm(ws, font) - reserveInset(ws[0]) - reserveInset(ws[ws.length - 1]);
}

/** Greedy wrap: as many words per row as fit `maxW` at `size` (a lone over-wide word gets its own row). */
export function wrapRows(ws: readonly LayoutWord[], size: number, maxW: number, font: LayoutFontMetrics): LayoutWord[][] {
  const rows: LayoutWord[][] = [];
  for (const w of ws) {
    const r = rows[rows.length - 1];
    if (r && rowEm([...r, w], font) * size <= maxW) r.push(w);
    else rows.push([w]);
  }
  return rows;
}

/** Split into `n` contiguous rows with widths as even as possible (n ≥ 1). */
export function balanceRows(ws: readonly LayoutWord[], n: number, font: LayoutFontMetrics): LayoutWord[][] {
  if (n <= 1 || ws.length <= 1) return [ws.slice()];
  if (n >= ws.length) return ws.map((w) => [w]);
  // n is small (2–3): try every split point set, keep the one with the smallest widest row
  let best: LayoutWord[][] = [ws.slice()];
  let bestW = Infinity;
  const rec = (start: number, left: number, acc: LayoutWord[][]) => {
    if (left === 1) {
      const rows = [...acc, ws.slice(start)];
      const w = Math.max(...rows.map((r) => rowEm(r, font)));
      if (w < bestW) { bestW = w; best = rows; }
      return;
    }
    for (let end = start + 1; end <= ws.length - left + 1; end++) rec(end, left - 1, [...acc, ws.slice(start, end)]);
  };
  rec(0, n, []);
  return best;
}

export interface SigRow {
  words: LayoutWord[];
  /** stage units per em */
  size: number;
  /** horizontal alignment against the reference width (default centre) */
  align?: 'left' | 'center' | 'right';
  /** extra x offset of the row, stage units (cascade indents) */
  indent?: number;
  /** a row of the key run (full opacity; the others sit slightly back) */
  key: boolean;
  /** gap above this row, × the smaller cap height of the two rows (default ComposeOptions.gap) */
  gapAbove?: number;
}

export interface ComposeOptions {
  /** gap between rows, × the smaller cap height of the two rows */
  gap: number;
  /** ink width the rows align against (default: the widest row's ink, see rowInkEm) */
  refWidth?: number;
  /** rest opacity of the non-key rows */
  smallOpacity?: number;
}

/** Stack the rows, centre the block, scale it into the safe area. One placement per input word. */
export function composeRows(rows: readonly SigRow[], input: LayoutInput, opts: ComposeOptions): WordPlacement[] {
  const { words, viewport, font } = input;
  const W = viewport.width;
  const H = viewport.height;
  const cap = Math.max(font.capHeight, 0.01);
  const out: WordPlacement[] = new Array(words.length);
  const live = rows.filter((r) => r.words.length > 0);
  if (!live.length) return out;
  // rows align on their ink: a held word's reserve hangs past the aligned edge (it only pushes
  // its neighbours), the slots still count for the safe-area fit below
  const widths = live.map((r) => rowEm(r.words, font) * r.size);
  const insetL = live.map((r) => reserveInset(r.words[0]) * r.size);
  const insetR = live.map((r) => reserveInset(r.words[r.words.length - 1]) * r.size);
  const inks = live.map((_, i) => widths[i] - insetL[i] - insetR[i]);
  const ref = opts.refWidth ?? Math.max(...inks);
  // descenders only matter for rows with lower-case letters
  const descent = (r: SigRow) => (r.words.some((w) => w.text !== w.text.toUpperCase()) ? -font.descender * 0.8 : 0.12) * r.size;

  const placed: { x: number; y: number; size: number; w: LayoutWord; key: boolean }[] = [];
  let y = 0;
  let top = -Infinity, bottom = Infinity, minX = Infinity, maxX = -Infinity;
  live.forEach((r, i) => {
    if (i === 0) y = -r.size * cap;
    else {
      const prev = live[i - 1];
      const gap = (r.gapAbove ?? opts.gap) * Math.min(prev.size, r.size) * cap;
      y -= descent(prev) + gap + r.size * cap;
    }
    const ink = inks[i];
    const align = r.align ?? 'center';
    const inkX = align === 'left' ? -ref / 2 : align === 'right' ? ref / 2 - ink : -ink / 2;
    let x = inkX - insetL[i] + (r.indent ?? 0);
    r.words.forEach((w, j) => {
      placed.push({ x, y, size: r.size, w, key: r.key });
      x += (w.emWidth + wordGap(w, r.words[j + 1], font)) * r.size;
    });
    top = Math.max(top, y + font.ascender * r.size);
    bottom = Math.min(bottom, y + font.descender * r.size);
  });
  for (const p of placed) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + p.w.emWidth * p.size);
  }
  const availW = W * (1 - 2 * MARGIN_X);
  const availH = H * (1 - 2 * MARGIN_Y);
  const k = Math.min(1, availW / Math.max(maxX - minX, 1e-6), availH / Math.max(top - bottom, 1e-6));
  const cx = (minX + maxX) / 2;
  const cy = (top + bottom) / 2;
  for (const p of placed) {
    out[p.w.index] = {
      x: (p.x - cx) * k, y: (p.y - cy) * k, fontSize: p.size * k, anchor: { x: 0, y: 0 },
      opacity: p.key ? 1 : opts.smallOpacity ?? 0.9,
    };
  }
  return out;
}
