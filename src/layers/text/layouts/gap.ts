// Word gaps of a row. The primary's own space, widened next to tracked words (the small,
// letter-spaced detail caps of a type system): their letters already stand almost a normal
// space apart, so with the plain space "ON THE floor" reads "ONTHEfloor". Widths are in em at
// the row's font size, like LayoutWord.emWidth.
import type { LayoutFontMetrics, LayoutWord } from './types';

/** a gap next to a tracked word grows by this many letter spacings (clearly wider than one) */
export const TRACKED_SPACE = 3;

/** Gap between two neighbouring words of a row, em: a full primary space, plus TRACKED_SPACE × the wider tracking. */
export function wordGap(a: LayoutWord, b: LayoutWord | undefined, font: LayoutFontMetrics): number {
  return font.space + TRACKED_SPACE * Math.max(a.tracking ?? 0, b?.tracking ?? 0);
}

/** Sum of the gaps inside a row (words in order). */
export function rowGaps(ws: readonly LayoutWord[], font: LayoutFontMetrics): number {
  let s = 0;
  for (let i = 1; i < ws.length; i++) s += wordGap(ws[i - 1], ws[i], font);
  return s;
}

/**
 * How far a mixed / lower-case word may reach past its capitals' box, em: `above` the cap line
 * (an accent italic or script set by its x-height has tall stems) and `below` the baseline
 * (real descenders only). Measured ink when the word
 * carries it, else estimated from the primary. Rows next to the big hero keep this clear so no letter touches another row.
 */
export function overshoot(w: LayoutWord, font: LayoutFontMetrics): { above: number; below: number } {
  if (w.ink) return { above: Math.max(0, w.ink[1] - font.capHeight), below: Math.max(0, -w.ink[0]) };
  const lower = w.text !== w.text.toUpperCase();
  return {
    above: lower ? Math.max(font.capHeight * 0.2, (font.ascent ?? 0) - font.capHeight) * (/[bdfhkltA-Z]/.test(w.text) ? 1 : 0) : 0,
    below: lower && /[gjpqyf,;]/.test(w.text) ? -font.descender * 0.8 : 0,
  };
}
