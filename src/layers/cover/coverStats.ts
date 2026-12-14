// Album cover as material (package 2A) — pure analysis of the cover pixels: how much tonal range
// and detail it has (whether a treatment can show anything of it at all) and where its details
// are (the tight crops of the "cover crop cut" and the collage pieces).
//
// Input: an RGBA array of an n×n downsample (the DOM side, ./coverImage.ts, draws the artwork
// into a 64×64 canvas). Output is deterministic and small; no three.js here (unit tests).
//
// A flat cover (one colour, a soft gradient) shows nothing when it fills a word, is printed as a
// duotone or is cut up: the treatments check `viable` and simply do not fire — no image is ever
// invented in its place (CLAUDE.md: the cover is the one image that is unique to the song).
import { contrastRatio, srgbToOklab, type RGB } from '../shared/color';

/** A square region of the cover, in image fractions (x, y from the top-left), plus its interest score. */
export interface CoverCrop {
  x: number;
  y: number;
  /** side length (fraction of the cover width = height) */
  s: number;
  score: number;
}

export interface CoverStats {
  /** mean / standard deviation of OKLab L (0..1) */
  meanL: number;
  stdL: number;
  /** mean OKLab chroma */
  chroma: number;
  /** mean |∇L| between neighbouring samples (edge / texture energy) */
  detail: number;
  /** too flat to show anything (a single colour, a soft gradient) */
  flat: boolean;
  /** the most detailed square regions, best first, barely overlapping (≤ COVER_STATS.maxCrops) */
  crops: CoverCrop[];
}

/** Tuning (thresholds on a 64×64 downsample). */
export const COVER_STATS = {
  /** below both: flat */
  flatStd: 0.04,
  flatDetail: 0.006,
  /** crop sizes (fraction of the cover) and how many to keep */
  cropSizes: [0.3, 0.42] as readonly number[],
  maxCrops: 6,
  /** two crops may share at most this much of the smaller one */
  maxOverlap: 0.3,
};

/** Per-treatment minimums (see ./treatments.ts). */
export const VIABLE = {
  /** the word filled with the cover needs some tonal / colour variation to read as an image */
  inType: { std: 0.05, detail: 0.008, chroma: 0.05 },
  /** a duotone needs tonal range (it throws the colour away) */
  duotone: { std: 0.07 },
  /** crops / collage pieces need detail to show (tight crops of a gradient are just colour) */
  crops: { detail: 0.009, std: 0.08 },
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Stats of an n×n RGBA downsample (row-major, top row first). Pure. */
export function coverStats(rgba: ArrayLike<number>, n: number): CoverStats {
  const N = n * n;
  const L = new Float32Array(N);
  const C = new Float32Array(N);
  let sumL = 0;
  let sumC = 0;
  for (let i = 0; i < N; i++) {
    const a = rgba[i * 4 + 3] / 255;
    // transparent pixels read as black (Apple Music covers are opaque; data URLs of PNG may not be)
    const rgb: RGB = [(rgba[i * 4] / 255) * a, (rgba[i * 4 + 1] / 255) * a, (rgba[i * 4 + 2] / 255) * a];
    const lab = srgbToOklab(rgb);
    L[i] = lab[0];
    C[i] = Math.hypot(lab[1], lab[2]);
    sumL += lab[0];
    sumC += C[i];
  }
  const meanL = sumL / N;
  let varL = 0;
  for (let i = 0; i < N; i++) varL += (L[i] - meanL) ** 2;
  const stdL = Math.sqrt(varL / N);
  // gradient magnitude (forward differences) — also kept per pixel for the crop search
  const G = new Float32Array(N);
  let sumG = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = x + 1 < n ? L[i + 1] - L[i] : 0;
      const dy = y + 1 < n ? L[i + n] - L[i] : 0;
      // colour edges count too (a red shape on a blue field of the same lightness)
      const dc = (x + 1 < n ? Math.abs(C[i + 1] - C[i]) : 0) + (y + 1 < n ? Math.abs(C[i + n] - C[i]) : 0);
      G[i] = Math.hypot(dx, dy) + 0.5 * dc;
      sumG += G[i];
    }
  }
  const detail = sumG / N;
  const flat = stdL < COVER_STATS.flatStd && detail < COVER_STATS.flatDetail;
  return { meanL, stdL, chroma: sumC / N, detail, flat, crops: flat ? [] : findCrops(L, G, n) };
}

/** Interest of every candidate square (local L spread + edge energy), then a greedy non-overlapping pick. */
function findCrops(L: Float32Array, G: Float32Array, n: number): CoverCrop[] {
  // summed-area tables: L, L², G → O(1) per window
  const W = n + 1;
  const sL = new Float64Array(W * W);
  const sL2 = new Float64Array(W * W);
  const sG = new Float64Array(W * W);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const j = (y + 1) * W + (x + 1);
      sL[j] = L[i] + sL[j - 1] + sL[j - W] - sL[j - W - 1];
      sL2[j] = L[i] * L[i] + sL2[j - 1] + sL2[j - W] - sL2[j - W - 1];
      sG[j] = G[i] + sG[j - 1] + sG[j - W] - sG[j - W - 1];
    }
  }
  const sum = (t: Float64Array, x0: number, y0: number, x1: number, y1: number) => t[y1 * W + x1] - t[y0 * W + x1] - t[y1 * W + x0] + t[y0 * W + x0];
  const cands: CoverCrop[] = [];
  for (const s of COVER_STATS.cropSizes) {
    const k = Math.max(2, Math.round(s * n));
    const step = Math.max(1, Math.round(k / 3));
    for (let y0 = 0; y0 + k <= n; y0 += step) {
      for (let x0 = 0; x0 + k <= n; x0 += step) {
        const a = k * k;
        const m = sum(sL, x0, y0, x0 + k, y0 + k) / a;
        const v = Math.max(0, sum(sL2, x0, y0, x0 + k, y0 + k) / a - m * m);
        const g = sum(sG, x0, y0, x0 + k, y0 + k) / a;
        // a small crop must be clearly more interesting than a big one to win (tighter = riskier)
        const score = (Math.sqrt(v) + 2 * g) * (0.9 + 0.25 * (k / n));
        cands.push({ x: x0 / n, y: y0 / n, s: k / n, score });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  const out: CoverCrop[] = [];
  for (const c of cands) {
    if (out.length >= COVER_STATS.maxCrops) break;
    if (out.some((o) => overlapShare(o, c) > COVER_STATS.maxOverlap)) continue;
    out.push(c);
  }
  return out;
}

/** shared area / the smaller square's area */
export function overlapShare(a: CoverCrop, b: CoverCrop): number {
  const w = Math.min(a.x + a.s, b.x + b.s) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.s, b.y + b.s) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.s * a.s, b.s * b.s);
}

/** Crop in texture UV (v up, CanvasTexture flipY): [u0, v0, du, dv]. */
export function cropUv(c: Pick<CoverCrop, 'x' | 'y' | 's'>): [number, number, number, number] {
  return [c.x, 1 - c.y - c.s, c.s, c.s];
}

/** How "image-like" the cover is, 0..1 (debug / tie-breaks). */
export function coverRichness(s: CoverStats): number {
  return clamp01(0.5 * s.stdL / 0.2 + 0.3 * s.detail / 0.04 + 0.2 * s.chroma / 0.15);
}

/** cover-in-type fill bands (sRGB channel values; ./coverImage.ts remaps the fill into them) */
export const TYPE_FILL = { darkFloor: 0.5, lightCeil: 0.36, minContrast: 3 };

/**
 * The cover fill of a hero word still reads against the ground (large type: ≥ 3:1): the
 * darkest fill value (dark ground) / the lightest (paper) against the background ceiling.
 * False → the word keeps its normal fill. Pure.
 */
export function coverTypeReadable(ground: RGB, polarity: 'dark' | 'light'): boolean {
  const v = polarity === 'light' ? TYPE_FILL.lightCeil : TYPE_FILL.darkFloor;
  return contrastRatio([v, v, v], ground) >= TYPE_FILL.minContrast;
}
