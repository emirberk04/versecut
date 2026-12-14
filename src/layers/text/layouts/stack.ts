// "Yığın" (stack) — poster-like: the line is broken into left-aligned rows of different sizes,
// stacked into one block. The hero gets a row of its own and is by far the biggest; the other
// rows are set as large as the block width allows (justified, poster style) but stay well
// below the hero. Row breaks, block position and size jitter come from the seed, so a chorus
// line always stacks the same way.
//
// Fitting: rows never exceed the block width; when the stack is taller than the safe area the
// whole block is scaled down. Works at any aspect ratio.
import { rng } from '../../../plan/seed';
import { overshoot, rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

/** safe margins, × viewport height */
const MARGIN_X = 0.07;
const MARGIN_Y = 0.08;
/** hero cap height limit × viewport height, grows with intensity */
const HERO_CAP: [number, number] = [0.2, 0.32];
/** other rows: cap height limit × viewport height, and × hero size */
const ROW_CAP = 0.12;
const ROW_VS_HERO = 0.5;
/** rows never get smaller than this cap height × viewport height (unless a single word cannot fit) */
const MIN_CAP = 0.035;
/** most characters in a non-hero row before it breaks */
const ROW_CHARS = 14;
/** a row shorter than this (characters) always takes the next word too — no lonely "ON" rows */
const MIN_ROW_CHARS = 5;
/** gap between rows, × the smaller row's cap height */
const ROW_GAP = 0.3;

interface Row { words: LayoutWord[]; hero: boolean; em: number; size: number }

export const stack: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    const availW = W - 2 * Math.max(W, H) * MARGIN_X;
    const availH = H * (1 - 2 * MARGIN_Y);
    // a poster column: on wide screens the block is narrower than the screen
    const blockW = Math.min(availW, H * (0.95 + 0.35 * intensity + 0.15 * random()));
    const rowEm = (ws: LayoutWord[]) => ws.reduce((s, w) => s + w.emWidth, 0) + rowGaps(ws, font);

    const hero = words[heroIndex];
    const heroSize = hero
      ? Math.min(blockW / Math.max(hero.emWidth, 0.01), (H * (HERO_CAP[0] + (HERO_CAP[1] - HERO_CAP[0]) * intensity)) / cap)
      : 0;
    const maxSmall = Math.min((H * ROW_CAP) / cap, hero ? heroSize * ROW_VS_HERO : Infinity);
    const minSmall = Math.min((H * MIN_CAP) / cap, maxSmall);

    // ---- rows: hero alone; the others greedily, 1–3 words per row (seeded) ----------------
    const rows: Row[] = [];
    let cur: LayoutWord[] = [];
    let target = 1 + Math.floor(random() * 3);
    const flush = () => {
      if (cur.length) rows.push({ words: cur, hero: false, em: rowEm(cur), size: 0 });
      cur = [];
      target = 1 + Math.floor(random() * 3);
    };
    for (const w of words) {
      if (w.index === heroIndex) {
        flush();
        rows.push({ words: [w], hero: true, em: w.emWidth, size: heroSize });
        continue;
      }
      const next = [...cur, w];
      const chars = next.reduce((s, x) => s + x.text.length, 0) + next.length - 1;
      const curChars = chars - w.text.length - 1;
      const full = curChars >= MIN_ROW_CHARS && (cur.length >= target || chars > ROW_CHARS);
      if (cur.length && (full || rowEm(next) * minSmall > blockW)) flush();
      cur.push(w);
    }
    flush();

    // ---- sizes: justified to the block, capped below the hero ------------------------------
    for (const r of rows) {
      if (r.hero) continue;
      r.size = Math.min(blockW / Math.max(r.em, 0.01), maxSmall * (0.55 + 0.45 * random()));
    }

    // ---- vertical stacking (baselines, top → bottom) ---------------------------------------
    const descent = (r: Row) => (r.words.some((w) => w.text !== w.text.toUpperCase()) ? -font.descender * 0.8 : 0);
    const baselines: number[] = [];
    let y = 0;
    rows.forEach((r, i) => {
      if (i === 0) y = -r.size * cap;
      else {
        const prev = rows[i - 1];
        // the usual step, or what the real letters of the two rows need (a script hero's stems and tails)
        const reach = (q: Row, side: 'above' | 'below') => Math.max(...q.words.map((w) => overshoot(w, font)[side])) * q.size;
        y -= Math.max(prev.size * descent(prev) + ROW_GAP * Math.min(prev.size, r.size) * cap, reach(prev, 'below') + reach(r, 'above') + 0.1 * Math.min(prev.size, r.size) * cap) + r.size * cap;
      }
      baselines.push(y);
    });
    const last = rows[rows.length - 1];
    const height = last ? -y + last.size * descent(last) : 0;
    const scale = height > availH ? availH / height : 1;

    // ---- place the block: seeded offset inside the free space ------------------------------
    const width = rows.reduce((m, r) => Math.max(m, r.em * r.size * scale), 0);
    const freeX = Math.max(0, availW - width);
    const freeY = Math.max(0, availH - height * scale);
    const left = -width / 2 + (random() - 0.5) * freeX * 0.7;
    const top = (height * scale) / 2 + (random() - 0.5) * freeY * 0.5;

    const out: WordPlacement[] = new Array(words.length);
    rows.forEach((r, i) => {
      const size = r.size * scale;
      let x = left;
      r.words.forEach((w, j) => {
        out[w.index] = {
          x, y: top + baselines[i] * scale, fontSize: size, anchor: { x: 0, y: 0 }, opacity: r.hero || !hero ? 1 : 0.9,
        };
        x += (w.emWidth + wordGap(w, r.words[j + 1], font)) * size;
      });
    });
    return { words: out };
  },
};

export const stackMeta: LayoutMeta = {
  label: 'Yığın',
  bestFor: ['verse', 'intro', 'bridge', 'outro'],
  energy: [0, 0.8],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['editorial', 'raw', 'kinetic'],
};
