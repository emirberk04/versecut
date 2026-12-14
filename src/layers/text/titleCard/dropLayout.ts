// Title drop (package 12A): the line that sings the song's name for the first time, set like the
// song's title card (./card.ts) — the same face roles, case, letter spacing, alignment and
// stacking, so the name on the card and the name in the song are one logotype. The rest of the
// line takes the card's second row: small, above and below in reading order. Larger than the
// card (it is sung, not announced). One layout per card variant, ids `title-<variant>`
// (src/plan/choreography.ts applyTitleDrop); never picked as a normal layout.
import type { Rect } from '../entrances/types';
import type { Layout, LayoutInput } from '../layouts/types';
import { balanceRows, composeRows, reserveInset, rowInkEm, sigParts, wrapRows, type SigRow } from '../signatures/rows';
import { TITLE_CARDS, getTitleCard, type CardVariant } from './card';

/** title cap height × the card's, and its floor (× viewport height) */
const TITLE_GAIN = 1.55;
const TITLE_MIN = 0.085;
const SMALL_GAIN = 1.25;
const SMALL_MIN = 0.026;
const MAX_W = 0.8;

export function dropLayout(v: CardVariant): Layout {
  return {
    place(input: LayoutInput) {
      const { viewport, font } = input;
      const { width: W, height: H } = viewport;
      const cap = Math.max(font.capHeight, 0.01);
      const { pre, key, post } = sigParts(input);
      const target = (H * Math.max(TITLE_MIN, v.cap.title * TITLE_GAIN)) / cap;
      let keyRows = v.stack ? (key.length <= 3 ? key.map((w) => [w]) : balanceRows(key, 2, font)) : [key];
      // a long name on one row would come out small: two rows, like a poster would break it
      if (!v.stack && key.length > 1 && rowInkEm(key, font) * target > W * MAX_W * 0.95) keyRows = balanceRows(key, 2, font);
      const sizes = keyRows.map((r) => Math.min(target, (W * MAX_W) / Math.max(rowInkEm(r, font), 0.01)));
      if (v.stack) {
        // justified block, like the card's stack
        const block = Math.max(...keyRows.map((r, i) => rowInkEm(r, font) * sizes[i]));
        keyRows.forEach((r, i) => { sizes[i] = Math.min(target * 1.25, block / Math.max(rowInkEm(r, font), 0.01)); });
      } else sizes.fill(Math.min(...sizes));
      const small = (H * Math.max(SMALL_MIN, (v.cap.artist || 0.02) * SMALL_GAIN)) / cap;
      const rowsOf = (ws: typeof pre): SigRow[] => wrapRows(ws, small, W * 0.6, font).map((r) => ({ words: r, size: small, key: false, align: v.align, gapAbove: 1.1 }));
      const rows: SigRow[] = [
        ...rowsOf(pre),
        ...keyRows.map((r, i): SigRow => ({ words: r, size: sizes[i], key: true, align: v.align, gapAbove: i === 0 ? 1.3 : 0.26 })),
        ...rowsOf(post).map((r, i) => (i === 0 ? { ...r, gapAbove: v.rule ? 2.6 : 1.5 } : r)),
      ];
      const words = composeRows(rows, input, { gap: 0.26, smallOpacity: 0.86 });
      // centre what is seen: the empty reserve of a held word hangs past the composition
      let i0 = Infinity, i1 = -Infinity, s0 = Infinity, s1 = -Infinity;
      for (const w of input.words) {
        const p = words[w.index];
        if (!p) continue;
        const inset = reserveInset(w) * p.fontSize, right = p.x + w.emWidth * p.fontSize;
        i0 = Math.min(i0, p.x + inset); i1 = Math.max(i1, right - inset);
        s0 = Math.min(s0, p.x); s1 = Math.max(s1, right);
      }
      const lim = W * 0.47;
      const dx = Math.max(-lim - s0, Math.min(lim - s1, -(i0 + i1) / 2));
      if (Number.isFinite(dx)) for (const p of words) if (p) p.x += dx;
      // the card's hairline under the name
      let rule: Rect | undefined;
      if (v.rule) {
        const ks = key.map((w) => words[w.index]);
        const x0 = Math.min(...key.map((w) => words[w.index].x + reserveInset(w) * words[w.index].fontSize));
        const x1 = Math.max(...key.map((w) => words[w.index].x + (w.emWidth - reserveInset(w)) * words[w.index].fontSize));
        const base = Math.min(...ks.map((p) => p.y));
        const size = ks[0].fontSize;
        const y = base + font.descender * size * 0.75 - H * 0.012;
        rule = [x0, y - H * 0.0012, Math.max(x1, x0 + W * 0.22), y + H * 0.0012];
      }
      return { words, ...(rule ? { rule } : {}) };
    },
  };
}

const LAYOUTS = new Map(TITLE_CARDS.map((v) => [`title-${v.id}`, dropLayout(v)]));

export const getDropLayout = (id: string): Layout | undefined => LAYOUTS.get(id);
export const dropVariant = (id: string): CardVariant | undefined => getTitleCard(id);
