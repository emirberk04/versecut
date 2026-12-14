// Shared helpers for per-letter entrances (Stage 6). Pure.
import { clamp01 } from '../easing';
import type { EntranceParams, GlyphTarget, Rect } from './types';

/**
 * Stagger of `n` letters: `step` = progress offset between two letters (`staggerSec` at the
 * entrance's real length), never more than `maxSpan` of the entrance in total, so long words
 * still land; `span` = progress length of one letter's own move.
 */
export function stagger(n: number, params: EntranceParams, staggerSec: number, maxSpan = 0.6): { step: number; span: number } {
  const step = n > 1 ? Math.min(staggerSec / Math.max(params.durationSec, 1e-3), maxSpan / (n - 1)) : 0;
  return { step, span: 1 - step * (n - 1) };
}

/** Local progress of the letter with stagger rank `order`. */
export function letterProgress(progress: number, order: number, s: { step: number; span: number }): number {
  return clamp01((progress - order * s.step) / s.span);
}

/** Deterministic permutation of 0..n-1 (seeded Fisher–Yates). */
export function permutation(n: number, random: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const rectCentreX = (r: Rect) => (r[0] + r[2]) / 2;
export const rectCentreY = (r: Rect) => (r[1] + r[3]) / 2;

/** Centre of the glyph run (the word's visible letters) in the word's rest frame. */
export function glyphsCentreX(glyphs: readonly GlyphTarget[]): number {
  if (glyphs.length === 0) return 0;
  return (glyphs[0].bounds[0] + glyphs[glyphs.length - 1].bounds[2]) / 2;
}

/** Small integer hash → 0..1 (stepped noise for glitch / scramble). */
export function hash01(...parts: number[]): number {
  let h = 0x9e3779b1;
  for (const p of parts) {
    h ^= Math.imul((p | 0) ^ 0x85ebca6b, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The axis is effectively open (mask only along the other axis): "Kırpma yasak". */
export const OPEN_EM = 20;
