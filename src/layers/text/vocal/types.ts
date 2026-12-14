// Vocal treatment contract (Stage 3b). Like entrances, a treatment is a PURE function: it
// reads the word's vocal state (how it is sung right now) and MODIFIES the pose the entrance
// already wrote (multiply scales / opacity, add offsets / whiten). It runs after the entrance
// and before the TextLayer's hero settle. Rules:
//   • at progress ≥ 1 (the hold / spelling / repeat is over) the pose is left exactly as the
//     entrance wrote it — the word is at rest; echoes stay invisible;
//   • without a vocal state (normal words) the TextLayer never calls a treatment;
//   • readability first: nothing hides the word for long, distortions stay below ~3× width.
import type { MotionMeta } from '../../../core/types';
import type { VocalState } from '../../shared/vocalState';
import type { WordTarget } from '../entrances/types';

export interface VocalContext {
  /** song time, seconds */
  time: number;
  /** deterministic per word */
  seed: number;
  /** line intensity 0..1 */
  intensity: number;
  /** held words: which variant to draw (./heldVariants.ts), picked by the TextLayer */
  variant?: string;
}

export interface VocalTreatment {
  apply(target: WordTarget, v: VocalState, ctx: VocalContext): void;
}

export interface VocalMeta extends Pick<MotionMeta, 'weight'> {
  label: string;
  /** needs per-letter meshes (the TextLayer splits the word, also lazily) */
  perGlyph: boolean;
  /** number of ghost copies (WordTarget.echoes) it uses */
  echoes: number;
  /**
   * Extra width the word may take at the peak (× rest width) for a given strength — the
   * TextLayer publishes the wider box so the camera never crops a stretched word.
   */
  maxWidth(strength: number): number;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
export function easeOutBack(t: number, s = 1.70158): number {
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

/**
 * Stretch the letters [from, to) of a glyph-split word by `factor` (scaleX), pushing the
 * following letters right and re-centring the whole word. Returns the extra width (word units).
 */
export function stretchGlyphs(target: WordTarget, range: [number, number], factor: number): number {
  const glyphs = target.glyphs;
  if (!glyphs || factor === 1) return 0;
  let total = 0;
  for (const g of glyphs) if (g.index >= range[0] && g.index < range[1]) total += (g.bounds[2] - g.bounds[0]) * (factor - 1);
  let cum = 0;
  for (const g of glyphs) {
    const inRange = g.index >= range[0] && g.index < range[1];
    const extra = inRange ? (g.bounds[2] - g.bounds[0]) * (factor - 1) : 0;
    g.pose.x += cum + extra / 2 - total / 2;
    cum += extra;
    if (inRange) g.pose.scaleX *= factor;
  }
  return total;
}

/** Share of the word's width taken by the characters [from, to). */
export function rangeShare(target: WordTarget, range: [number, number]): number {
  const n = Math.max(1, [...target.text].length);
  return Math.max(0, Math.min(n, range[1]) - Math.max(0, range[0])) / n;
}
