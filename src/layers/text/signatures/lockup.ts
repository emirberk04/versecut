// "Logo bloğu" (sig-lockup) — the hook as a poster lockup: every title word on its own row,
// justified to one block width (Bass / Ferro credit lockups); the rest of the line as small
// justified rows above and below, never more than ~40 % of the title. All rows centred.
import type { Layout, LayoutMeta } from '../layouts/types';
import { MARGIN_X, balanceRows, composeRows, rowEm, sigParts, wrapRows, type SigRow } from './rows';

const BLOCK_H: [number, number] = [0.95, 1.3]; // block width × viewport height, by intensity
const KEY_CAP: [number, number] = [0.2, 0.3]; // key row cap height limit × viewport height
const SMALL_CAP = 0.06;
const SMALL_VS_KEY = 0.42;

export const sigLockup: Layout = {
  place(input) {
    const { viewport, font, intensity } = input;
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const { pre, key, post } = sigParts(input);
    const block = Math.min(W * (1 - 2 * MARGIN_X), H * (BLOCK_H[0] + (BLOCK_H[1] - BLOCK_H[0]) * intensity));
    const keyRows = key.length <= 3 ? key.map((w) => [w]) : balanceRows(key, 2, font);
    const keyMax = (H * (KEY_CAP[0] + (KEY_CAP[1] - KEY_CAP[0]) * intensity)) / cap;
    const keySizes = keyRows.map((r) => Math.min(block / Math.max(rowEm(r, font), 0.01), keyMax));
    const smallMax = Math.min((H * SMALL_CAP) / cap, Math.min(...keySizes) * SMALL_VS_KEY);
    const small = (ws: typeof pre): SigRow[] => wrapRows(ws, smallMax, block, font)
      .map((r) => ({ words: r, size: Math.min(block / Math.max(rowEm(r, font), 0.01), smallMax), key: false }));
    const rows: SigRow[] = [
      ...small(pre),
      ...keyRows.map((r, i) => ({ words: r, size: keySizes[i], key: true })),
      ...small(post),
    ];
    return { words: composeRows(rows, input, { gap: 0.26, refWidth: block }) };
  },
};

export const sigLockupMeta: LayoutMeta = {
  label: 'Logo bloğu',
  bestFor: ['chorus', 'verse', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['kinetic', 'raw', 'editorial'],
};
