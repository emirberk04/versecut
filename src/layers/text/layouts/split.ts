// "Bölünmüş ekran" (split screen) — the line is cut in two at its contrast point ("you / me",
// "…but…", a comma, else the middle) and each half gets its own half of the screen, set as a
// small centred stack; the hero is the big word of its half. For contrasting pairs.
import { rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const MARGIN = 0.07; // × viewport height
/** gap between the halves, × viewport width */
const GUTTER = 0.05;
const HERO_CAP = 0.2;
const WORD_CAP = 0.085;
const MAX_H = 0.7; // stack height limit × viewport height
const ROW_GAP = 0.32; // × cap of the smaller row
/** words that open the second half of a contrast */
const PIVOTS = new Set(['but', 'and', 'or', 'yet', 'vs', 'versus', 'not', 'then', 'you', 'me', 'i', 'we', 'they', 'she', 'he', 'nor', 'so']);

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** index of the first word of the second half */
export function splitPoint(words: readonly LayoutWord[]): number {
  const n = words.length;
  if (n < 2) return n;
  let best = -1;
  let bestScore = -Infinity;
  for (let k = 1; k < n; k++) {
    const mid = 1 - Math.abs(k - n / 2) / n; // prefer the middle
    let s = mid;
    if (/[,;:—–/]$/.test(words[k - 1].text)) s += 1.5;
    if (PIVOTS.has(norm(words[k].text))) s += 1;
    if (s > bestScore) { bestScore = s; best = k; }
  }
  return best;
}

export const split: Layout = {
  place({ words, heroIndex, viewport, font }) {
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const out: WordPlacement[] = new Array(words.length);
    const k = splitPoint(words);
    const halves = [words.slice(0, k), words.slice(k)].filter((h) => h.length);
    const halfW = halves.length === 2 ? W / 2 - H * MARGIN - (W * GUTTER) / 2 : W - 2 * H * MARGIN;
    const hero = words[heroIndex];
    // one hero: every other row stays clearly smaller than it
    const heroSize = hero ? Math.min((H * HERO_CAP) / cap, (halfW * 0.92) / Math.max(hero.emWidth, 0.01)) : Infinity;
    halves.forEach((half, hi) => {
      // one word per row (≤ 3 words) else greedy rows of ≤ 2 words; the hero alone
      const rows: LayoutWord[][] = [];
      for (const w of half) {
        const last = rows[rows.length - 1];
        if (last && half.length > 3 && last.length < 2 && w.index !== heroIndex && !last.some((x) => x.index === heroIndex)) last.push(w);
        else rows.push([w]);
      }
      const rowEm = (r: LayoutWord[]) => r.reduce((a, w) => a + w.emWidth, 0) + rowGaps(r, font);
      const sizes = rows.map((r) => {
        if (r.some((w) => w.index === heroIndex)) return heroSize;
        return Math.min((H * WORD_CAP) / cap, (halfW * 0.92) / Math.max(rowEm(r), 0.01), heroSize / 1.6);
      });
      // stack height, scaled into MAX_H
      const desc = -font.descender * 0.7;
      let height = 0;
      sizes.forEach((s, i) => { height += s * cap + (i > 0 ? ROW_GAP * Math.min(s, sizes[i - 1]) * cap + sizes[i - 1] * desc : 0); });
      const k2 = height > H * MAX_H ? (H * MAX_H) / height : 1;
      const cx = halves.length === 2 ? (hi === 0 ? -1 : 1) * (halfW / 2 + (W * GUTTER) / 2) : 0;
      let y = (height * k2) / 2;
      rows.forEach((r, i) => {
        const s = sizes[i] * k2;
        if (i > 0) y -= ROW_GAP * Math.min(s, sizes[i - 1] * k2) * cap + sizes[i - 1] * k2 * desc;
        y -= s * cap;
        let x = cx - (rowEm(r) * s) / 2;
        r.forEach((w, j) => {
          out[w.index] = { x, y, fontSize: s, anchor: { x: 0, y: 0 }, opacity: w.index === heroIndex || heroIndex < 0 ? 1 : 0.9 };
          x += (w.emWidth + wordGap(w, r[j + 1], font)) * s;
        });
      });
    });
    return { words: out };
  },
};

export const splitMeta: LayoutMeta = {
  label: 'Bölünmüş ekran',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.2, 0.9],
  isBig: false,
  weight: 0.8,
  cameraModes: ['static', 'track'],
  families: ['editorial', 'cinematic', 'raw'],
};
