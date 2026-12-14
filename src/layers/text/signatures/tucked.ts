// "Köşe kilidi" (sig-tucked) — one hard block: the title words big and flush left (one or two
// rows); the run-in words tucked small onto its top-left corner, the run-out words hanging from
// its bottom-right corner — the eye reads diagonally through the block (Kyle Cooper / Elastic
// main-title lockups). Tight gaps: the small rows touch the block like part of one logo.
import type { Layout, LayoutMeta } from '../layouts/types';
import { MARGIN_X, balanceRows, composeRows, rowEm, rowInkEm, sigParts, wrapRows, type SigRow } from './rows';

const KEY_CAP: [number, number] = [0.22, 0.32];
const KEY_W = 0.84;
const SMALL_CAP = 0.05;
const SMALL_VS_KEY = 0.32;

export const sigTucked: Layout = {
  place(input) {
    const { viewport, font, intensity } = input;
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const { pre, key, post } = sigParts(input);
    const avail = W * (1 - 2 * MARGIN_X) * KEY_W;
    const keyRows = key.length <= 2 ? [key] : balanceRows(key, 2, font);
    const keyMax = (H * (KEY_CAP[0] + (KEY_CAP[1] - KEY_CAP[0]) * intensity)) / cap;
    const keySize = Math.min(keyMax, ...keyRows.map((r) => avail / Math.max(rowEm(r, font), 0.01)));
    // the run-out rows end flush with the key rows' ink (a held key word's reserve hangs past it)
    const ref = Math.max(...keyRows.map((r) => rowInkEm(r, font) * keySize));
    const small = Math.min((H * SMALL_CAP) / cap, keySize * SMALL_VS_KEY);
    const wrapW = Math.max(ref, W * 0.3);
    const rows: SigRow[] = [
      ...wrapRows(pre, small, wrapW, font).map((r): SigRow => ({ words: r, size: small, key: false, align: 'left' })),
      ...keyRows.map((r, i): SigRow => ({ words: r, size: keySize, key: true, align: 'left', gapAbove: i === 0 ? 0.3 : 0.16 })),
      ...wrapRows(post, small, wrapW, font).map((r, i): SigRow => ({ words: r, size: small, key: false, align: 'right', gapAbove: i === 0 ? 0.3 : 0.25 })),
    ];
    return { words: composeRows(rows, input, { gap: 0.25, refWidth: ref, smallOpacity: 0.9 }) };
  },
};

export const sigTuckedMeta: LayoutMeta = {
  label: 'Köşe kilidi',
  bestFor: ['chorus', 'verse', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['raw', 'kinetic', 'editorial'],
};
