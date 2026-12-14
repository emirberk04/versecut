// "Basamak" (sig-cascade) — the line steps down the page: run-in words, then each title word on
// its own large row, then the run-out words, every row indented a step further right (an
// editorial title page / dreamy lyric-video lockup). Reading order stays top → bottom.
import type { Layout, LayoutMeta } from '../layouts/types';
import { MARGIN_X, balanceRows, composeRows, rowEm, sigParts, wrapRows, type SigRow } from './rows';

const KEY_CAP: [number, number] = [0.15, 0.23];
const KEY_W = 0.66;
const SMALL_CAP = 0.05;
const SMALL_VS_KEY = 0.4;
/** indent step, × viewport width (shrinks when the rows are wide) */
const STEP = 0.1;

export const sigCascade: Layout = {
  place(input) {
    const { viewport, font, intensity } = input;
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const { pre, key, post } = sigParts(input);
    const availW = W * (1 - 2 * MARGIN_X);
    const keyRows = key.length <= 3 ? key.map((w) => [w]) : balanceRows(key, 2, font);
    const keyMax = (H * (KEY_CAP[0] + (KEY_CAP[1] - KEY_CAP[0]) * intensity)) / cap;
    const keySize = Math.min(keyMax, ...keyRows.map((r) => (availW * KEY_W) / Math.max(rowEm(r, font), 0.01)));
    const small = Math.min((H * SMALL_CAP) / cap, keySize * SMALL_VS_KEY);
    const smallRows = (ws: typeof pre) => wrapRows(ws, small, availW * 0.5, font).map((r): SigRow => ({ words: r, size: small, key: false, align: 'left' }));
    const rows: SigRow[] = [
      ...smallRows(pre),
      ...keyRows.map((r): SigRow => ({ words: r, size: keySize, key: true, align: 'left' })),
      ...smallRows(post),
    ];
    const widest = Math.max(...rows.map((r) => rowEm(r.words, font) * r.size));
    const n = rows.length;
    const step = n > 1 ? Math.max(0, Math.min(W * STEP, (availW - widest) / (n - 1))) : 0;
    rows.forEach((r, i) => { r.indent = i * step; });
    return { words: composeRows(rows, input, { gap: 0.3, refWidth: widest + step * (n - 1), smallOpacity: 0.88 }) };
  },
};

export const sigCascadeMeta: LayoutMeta = {
  label: 'Basamak',
  bestFor: ['chorus', 'verse', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['dreamy', 'editorial', 'cinematic'],
};
