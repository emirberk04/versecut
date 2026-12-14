// Where cover pieces go on screen (package 2A) — pure, screen heights (centre 0, +y up, the
// screen is aspect × 1). Every placement keeps out of the lyric's box (+ PAD): a hard rule
// (CLAUDE.md §4); the shader also carves the live box, and the layer fades a piece a tracked word
// drifts onto. Collage pieces jump (a new layout per step index), never slide (Saul Bass).
import { rng } from '../../plan/seed';
import { mixSeed } from '../../plan/PlanBuilder';
import type { ScreenBox } from '../background/textBox';

/** gap kept between the lyric box and any piece, and the screen margin */
export const PAD = 0.06;
export const EDGE = 0.035;

export type Rect = [number, number, number, number];

export interface Spot { x: number; y: number; size: number; where: string }

const boxRect = (b: ScreenBox, pad = 0): Rect => [b[0] - b[2] - pad, b[1] - b[3] - pad, b[0] + b[2] + pad, b[1] + b[3] + pad];
export const rectOf = (x: number, y: number, hw: number, hh: number): Rect => [x - hw, y - hh, x + hw, y + hh];
export const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const inter = (a: Rect, b: Rect): Rect => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** The free region beside the box on `side` (or the larger band above / below when the side is too narrow). */
export function freeRegion(box: ScreenBox, side: number, aspect: number, minWidth = 0.2): { rect: Rect; where: string } | null {
  const b = boxRect(box, PAD);
  const sx: Rect = side > 0 ? [b[2], -0.5 + EDGE, aspect / 2 - EDGE, 0.5 - EDGE] : [-aspect / 2 + EDGE, -0.5 + EDGE, b[0], 0.5 - EDGE];
  if (sx[2] - sx[0] >= minWidth) return { rect: sx, where: side > 0 ? 'right' : 'left' };
  const other: Rect = side > 0 ? [-aspect / 2 + EDGE, -0.5 + EDGE, b[0], 0.5 - EDGE] : [b[2], -0.5 + EDGE, aspect / 2 - EDGE, 0.5 - EDGE];
  if (other[2] - other[0] >= minWidth) return { rect: other, where: side > 0 ? 'left' : 'right' };
  const above: Rect = [-aspect / 2 + EDGE, b[3], aspect / 2 - EDGE, 0.5 - EDGE];
  const below: Rect = [-aspect / 2 + EDGE, -0.5 + EDGE, aspect / 2 - EDGE, b[1]];
  const ha = above[3] - above[1];
  const hb = below[3] - below[1];
  if (Math.max(ha, hb) < minWidth * 0.75) return null;
  return ha >= hb ? { rect: above, where: 'above' } : { rect: below, where: 'below' };
}

/** A square plate as large as fits (≤ maxSize) in the free region, centred in it. Null: no room. */
export function plateSpot(box: ScreenBox, side: number, aspect: number, maxSize: number, minSize = 0.22): Spot | null {
  const reg = freeRegion(box, side, aspect, minSize);
  if (!reg) return null;
  const [x0, y0, x1, y1] = reg.rect;
  const size = Math.min(maxSize, x1 - x0, y1 - y0);
  if (size < minSize) return null;
  // pushed toward the outer edge a little (the inner edge breathes off the words)
  const cx = reg.where === 'right' ? x1 - size / 2 - 0.25 * (x1 - x0 - size) : reg.where === 'left' ? x0 + size / 2 + 0.25 * (x1 - x0 - size) : (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return { x: cx, y: cy, size, where: reg.where };
}

export interface CollagePiece {
  x: number;
  y: number;
  size: number;
  rot: number;
  /** index into the cover's crops */
  crop: number;
}

/** axis-aligned bounds of a rotated square */
export function pieceBounds(p: Pick<CollagePiece, 'x' | 'y' | 'size' | 'rot'>): Rect {
  const h = (p.size / 2) * (Math.abs(Math.cos(p.rot)) + Math.abs(Math.sin(p.rot)));
  return rectOf(p.x, p.y, h, h);
}

/**
 * A collage layout (deterministic in seed × step): `count` square cuts of the cover's details in
 * the free region beside the box, slightly turned, overlapping a little like pasted paper, never
 * inside the box (+ PAD) nor off screen. Pieces that find no room are left out.
 */
export function collageLayout(box: ScreenBox, side: number, aspect: number, count: number, crops: number, seed: number, step: number): CollagePiece[] {
  const reg = freeRegion(box, side, aspect, 0.18);
  if (!reg || crops <= 0) return [];
  const r = rng(mixSeed(seed, 0xc01a, step));
  const [x0, y0, x1, y1] = reg.rect;
  const keep = boxRect(box, PAD);
  const out: CollagePiece[] = [];
  for (let i = 0; i < count; i++) {
    const size = Math.min(0.17 + 0.13 * r(), 0.9 * (x1 - x0), 0.9 * (y1 - y0));
    const rot = (r() - 0.5) * 0.26;
    let placed: CollagePiece | null = null;
    for (let k = 0; k < 24 && !placed; k++) {
      const c: CollagePiece = { x: x0 + r() * (x1 - x0), y: y0 + r() * (y1 - y0), size, rot, crop: (i + step) % crops };
      const b = pieceBounds(c);
      if (b[0] < x0 - 0.02 || b[2] > x1 + 0.02 || b[1] < -0.5 + EDGE * 0.5 || b[3] > 0.5 - EDGE * 0.5) continue;
      if (overlaps(b, keep)) continue;
      if (out.some((o) => area(inter(pieceBounds(o), b)) > 0.35 * area(b))) continue;
      placed = c;
    }
    if (placed) out.push(placed);
  }
  return out;
}

/** Collage step: a new layout every `bars` bars (beat index, or song time when the grid is not locked). */
export function collageStep(beatIndex: number, bars: number): number {
  return Math.floor(beatIndex / (4 * Math.max(1, bars)));
}
