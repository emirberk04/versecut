// "Bantlı slogan" (kruger-bar) — Barbara Kruger (docs L1): the line is broken into a few bands,
// each word set on a flat plate (the palette accent pushed until the text on it reads, WCAG
// ≥ 4.5 — flats.ts labelColors). Neighbouring plates of a row close into one band; the bands are
// stacked tight and staggered flush left, the hero's band a size up. The plate never cuts a
// letter: it is the word box plus a pad. Plates are drawn by the TextLayer (WordPlacement.plate).
import { rng } from '../../../plan/seed';
import { balancedRows } from './diagonalStair';
import { rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const MARGIN_X = 0.08;
const MARGIN_Y = 0.12;
const CAP: [number, number] = [0.07, 0.11];
const HERO_SCALE = 1.6;
/** plate pads, em */
const PAD_TOP = 0.2;
const PAD_BOTTOM = 0.22;
/** vertical space between two bands × cap height */
const BAND_GAP = 0.55;

export const krugerBar: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    const availW = W - 2 * Math.max(W, H) * MARGIN_X;
    const availH = H * (1 - 2 * MARGIN_Y);
    // the hero has a band of its own (the loud one); the rest in bands of ≤ 3 words, in order
    const pre = words.filter((w) => w.index < heroIndex);
    const post = words.filter((w) => w.index > heroIndex);
    const heroW = words[heroIndex];
    const rows = [
      ...(pre.length ? balancedRows(pre, Math.ceil(pre.length / 3)) : []),
      ...(heroW ? [[heroW]] : []),
      ...(post.length ? balancedRows(post, Math.ceil(post.length / 3)) : []),
    ];
    const kOf = (r: LayoutWord[]) => (r.some((w) => w.index === heroIndex) ? HERO_SCALE : 1);
    const padX = font.space / 2 + 0.06;
    const rowEm = (r: LayoutWord[]) => (r.reduce((s, w) => s + w.emWidth, 0) + rowGaps(r, font) + 2 * padX) * kOf(r);
    const stagger = 0.35 + 0.5 * random();
    const widest = Math.max(...rows.map((r, i) => rowEm(r) + (i % 2) * stagger));
    const bandEm = (r: LayoutWord[]) => (cap + PAD_TOP + PAD_BOTTOM) * kOf(r);
    const stackEm = rows.reduce((s, r, i) => s + bandEm(r) + (i ? BAND_GAP * cap : 0), 0);
    const size = Math.min((H * (CAP[0] + (CAP[1] - CAP[0]) * intensity)) / cap, availW / widest, availH / stackEm);
    const blockW = widest * size;
    const blockH = stackEm * size;
    const left = -blockW / 2 + (random() - 0.5) * Math.max(0, availW - blockW) * 0.6;
    let y = blockH / 2 + (random() - 0.5) * Math.max(0, availH - blockH) * 0.5;
    const out: WordPlacement[] = new Array(words.length);
    rows.forEach((r, i) => {
      const k = kOf(r);
      const s = size * k;
      if (i) y -= BAND_GAP * cap * size;
      y -= (PAD_TOP + cap) * s;
      let x = left + ((i % 2) * stagger + padX) * size * k;
      r.forEach((w, j) => {
        out[w.index] = { x, y, fontSize: s, anchor: { x: 0, y: 0 }, plate: { padX, padTop: PAD_TOP, padBottom: PAD_BOTTOM } };
        x += (w.emWidth + wordGap(w, r[j + 1], font)) * s;
      });
      y -= PAD_BOTTOM * s;
    });
    return { words: out };
  },
};

export const krugerBarMeta: LayoutMeta = {
  label: 'Bantlı slogan',
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.3, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['editorial', 'raw'],
};
