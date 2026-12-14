// Line-to-line transition contract (Stage 6D, docs "Kelimeden kelimeye geçişler"). Like an
// entrance, a transition is a PURE function of progress: given the out-line and the in-line
// (both already posed by their entrances) it writes
//   • a line-level transform per line (moves / turns / scales the whole line around a pivot),
//   • per-word (and per-glyph) pose changes composed on top of the entrance pose,
//   • optionally a shape (the shape-match ring).
// Progress is LINEAR 0..1 over the window the Director computed (timeline.transitionSpan).
// Contract (tested for every registered transition):
//   progress 0 → the out-line is exactly at its line pose (identity transform, poses untouched);
//   progress 1 → the in-line is exactly at its line pose, the out-line is gone (opacity 0).
// The out-line may be null (across a breath: it left on its own), the in-line never is.
import type { MotionDirection, MotionMeta, TransitionTiming, TransitionUse } from '../../../core/types';
import type { Pose, Rect, WordTarget } from '../entrances/types';

/** Line-level transform: applied to the line's group around (pivotX, pivotY), line space (stage units). */
export interface LineTransform {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  pivotX: number;
  pivotY: number;
  /** multiplied into every word's opacity */
  opacity: number;
  /** draw this line over the other one (fly-through: the out-line's ink frames the in-line) */
  front: boolean;
}

export function restLineTransform(): LineTransform {
  return { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 1, pivotX: 0, pivotY: 0, opacity: 1, front: false };
}

export function resetLineTransform(t: LineTransform): void {
  t.x = t.y = t.z = 0;
  t.rotX = t.rotY = t.rotZ = 0;
  t.scale = 1;
  t.pivotX = t.pivotY = 0;
  t.opacity = 1;
  t.front = false;
}

export function isRestTransform(t: LineTransform): boolean {
  return t.x === 0 && t.y === 0 && t.z === 0 && t.rotX === 0 && t.rotY === 0 && t.rotZ === 0 && t.scale === 1 && t.opacity === 1;
}

export interface TransitionGlyph {
  pose: Pose;
  /** line-space centre of the glyph at rest */
  x: number;
  y: number;
}

export interface TransitionWord {
  /** the word (pose already written by entrance / vocal / hero treatment; compose onto it) */
  target: WordTarget;
  /** line-space centre of the word at rest (stage units) */
  x: number;
  y: number;
  /** line units per word unit (the slot scale) and the slot's in-plane rotation (radians) */
  scale: number;
  rotation: number;
  /** half extents at rest, line units */
  halfW: number;
  halfH: number;
  visible: boolean;
  isHero: boolean;
  /** line-space centres of the letters (at half cap height), one per character */
  letters: [number, number][];
  /** per-letter targets when the word is split (meta.transition.perGlyph), else null */
  glyphs: TransitionGlyph[] | null;
}

export interface TransitionLine {
  words: TransitionWord[];
  /** line-space rest bounds of all words [minX, minY, maxX, maxY] */
  bounds: Rect;
  /** hero word index (−1 none) */
  hero: number;
  /** written by the transition (reset to rest before apply) */
  group: LineTransform;
}

/** The shape-match ring, line space of the in-line. */
export interface TransitionShape {
  cx: number;
  cy: number;
  r: number;
  /** stroke width, stage units */
  width: number;
  /** 0..1 share of the circle drawn (it draws itself on like a pen) */
  sweep: number;
  /** start angle of the stroke, radians */
  angle: number;
  opacity: number;
}

/** Package 12A: a flat bar of the transition (bars-carry), line space of the in-line, plate colour. */
export interface TransitionBar {
  rect: Rect;
  opacity: number;
  /** 0..1 share of the scene's dark in the plate ink */
  tone?: number;
}

/**
 * Package 12A: an opaque full-picture mask over everything (line space of the in-line).
 *   iris   a dark field with a hard round hole of radius r at (x, y)
 *   brush  a vertical stroke of ink around x, half width r, with ragged, streaked edges
 */
export interface TransitionMask {
  kind: 'iris' | 'brush';
  x: number;
  y: number;
  r: number;
  seed: number;
  /** travel direction of the brush (+1 → right) */
  dir: number;
}

export interface TransitionFrame {
  /** set by bar transitions */
  bars?: TransitionBar[] | null;
  /** set by mask transitions (iris-cut, wipe-ink); absent at progress 0 and 1 */
  mask?: TransitionMask | null;
  out: TransitionLine | null;
  in: TransitionLine;
  /** set by shape transitions, null otherwise */
  shape: TransitionShape | null;
}

export interface TransitionParams {
  /** linear 0..1 */
  progress: number;
  direction: MotionDirection;
  /** 0..1 (the in-line's intensity) */
  intensity: number;
  seed: number;
  /** stage units: height 1000, width = 1000 × aspect */
  viewport: { width: number; height: number };
  /** both lines on screen (false across a breath) */
  overlap: boolean;
  /** match-cut: [word index in the out-line, word index in the in-line] */
  match?: readonly [number, number];
  /** stack-to-poster: the out-line's row in the docked column */
  dock?: number;
}

export interface Transition {
  apply(f: TransitionFrame, p: TransitionParams): void;
}

export interface TransitionMeta extends MotionMeta {
  label: string;
  transition: TransitionTiming;
  transitionUse: TransitionUse;
  /** default window length in beats (chorus × 0.75) */
  durationBeats: number;
}

// ---- helpers (pure) ------------------------------------------------------------------------

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 before a, 1 after b, linear between */
export const span01 = (p: number, a: number, b: number) => clamp01((p - a) / Math.max(1e-6, b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const easeInOut3 = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeIn3 = (t: number) => t * t * t;
export const easeOut3 = (t: number) => 1 - (1 - t) ** 3;
export const easeInExpo = (t: number) => (t <= 0 ? 0 : 2 ** (10 * t - 10));
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

/** unit vector of a direction in the screen plane ('in' / 'out' → up) */
export function dirVec(d: MotionDirection): [number, number] {
  switch (d) {
    case 'down': return [0, -1];
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    default: return [0, 1];
  }
}

/**
 * A line-space offset as a word pose offset (word units: before the slot's scale and rotation).
 * Add the result to pose.x / pose.y.
 */
export function toWordOffset(w: TransitionWord, dx: number, dy: number): [number, number] {
  const c = Math.cos(-w.rotation), s = Math.sin(-w.rotation);
  const k = 1 / Math.max(1e-6, w.scale);
  return [(dx * c - dy * s) * k, (dx * s + dy * c) * k];
}

/** centre of the line's rest bounds */
export function boundsCentre(b: Rect): [number, number] {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/** deterministic 0..1 from (seed, i, k) */
export function hash01(seed: number, i: number, k = 0): number {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
