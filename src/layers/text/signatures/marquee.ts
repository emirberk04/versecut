// "Marki" (sig-marquee) — the hook as a film title card: the title words on one wide row (two
// when long), generous air above and below, the run-in and run-out words set small and tracked
// (the detail face of the type system) and centred on it. Restraint: one size step only.
import type { Layout, LayoutMeta } from '../layouts/types';
import { MARGIN_X, balanceRows, composeRows, rowEm, sigParts, wrapRows, type SigRow } from './rows';

const KEY_CAP: [number, number] = [0.18, 0.27];
const KEY_W = 0.9; // × safe width
const SMALL_CAP = 0.04;
const SMALL_VS_KEY = 0.3;
/** a key run narrower than this at the full key size stays on one row */
const ONE_ROW_MIN = 0.55;

export const sigMarquee: Layout = {
  place(input) {
    const { viewport, font, intensity } = input;
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const { pre, key, post } = sigParts(input);
    const avail = W * (1 - 2 * MARGIN_X) * KEY_W;
    const keyMax = (H * (KEY_CAP[0] + (KEY_CAP[1] - KEY_CAP[0]) * intensity)) / cap;
    // one row unless that would shrink the title far below its size
    const oneRow = Math.min(avail / Math.max(rowEm(key, font), 0.01), keyMax);
    const keyRows = key.length >= 2 && oneRow < keyMax * ONE_ROW_MIN ? balanceRows(key, 2, font) : [key];
    const keySize = Math.min(keyMax, ...keyRows.map((r) => avail / Math.max(rowEm(r, font), 0.01)));
    const small = Math.min((H * SMALL_CAP) / cap, keySize * SMALL_VS_KEY);
    const smallRows = (ws: typeof pre): SigRow[] => wrapRows(ws, small, avail * 0.85, font).map((r) => ({ words: r, size: small, key: false }));
    const pr = smallRows(pre);
    const po = smallRows(post);
    const rows: SigRow[] = [
      ...pr,
      ...keyRows.map((r, i) => ({ words: r, size: keySize, key: true, gapAbove: i === 0 && pr.length ? 0.7 : 0.18 })),
      ...po.map((r, i) => ({ ...r, gapAbove: i === 0 ? 0.7 : 0.35 })),
    ];
    return { words: composeRows(rows, input, { gap: 0.35, smallOpacity: 0.86 }) };
  },
};

export const sigMarqueeMeta: LayoutMeta = {
  label: 'Marki',
  bestFor: ['chorus', 'verse', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['cinematic', 'neon'],
};
