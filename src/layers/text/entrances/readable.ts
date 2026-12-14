// Legibility timing of the entrances. Viewers judge lyric timing by when a word can be READ,
// not by its first motion: an entrance that starts 45 ms before the word is sung but needs
// half a beat to become legible looks late. Every entrance therefore carries the progress at
// which its word is readable (`READABLE_AT`, measured with `measureReadableAt` below — the
// table is checked against the measurement by readable.test.ts), and the Director starts the
// entrance that much earlier so legibility lands on the sung onset (src/director/timeline.ts
// `readLead`).
//
// "Readable" (READABLE): ≥ 85 % opacity, apparent scale 0.8–1.5 (depth included), rotation
// < 20° on every axis, blur ≤ 0.05 em, outline-only ≤ 50 %, offset ≤ 0.35 em, ≥ 90 % of the word
// box unclipped, scrambled letters resolved; a split word needs ≥ 90 % of its letters readable.
// The measurement is on a 10-letter word, the worst case of every direction and of two lengths.
//
// This file is pure and light (no three / troika / gsap at runtime): the Director imports the
// table. `measureReadableAt` takes the entrance as an argument.
import type { Entrance, EntranceMeta, EntranceParams, GlyphTarget, Pose, Rect, WordTarget } from './types';
import { REF_FONT_SIZE, resetPose, restPose } from './types';
import type { MotionDirection } from '../../../core/types';

export const READABLE = {
  opacity: 0.85,
  scale: [0.8, 1.5] as [number, number],
  rotDeg: 20,
  /** em */
  blur: 0.05,
  stroke: 0.5,
  /** Paket 11A: ink not gathered yet (Pose.bleed) / corona flicker (Pose.corona) */
  bleed: 0.12,
  corona: 0.35,
  /** em */
  offset: 0.35,
  /** share of the (moved) word box inside the clip */
  clipKeep: 0.9,
  /** share of the letters of a split word */
  letters: 0.9,
  /**
   * Depth → apparent size: camera distance and font size (stage units) used to turn a pose z
   * (word units) into a size factor D / (D − z·fontSize/100). Typical stage values.
   */
  cameraDist: 1100,
  fontSize: 150,
} as const;

/**
 * Progress (0..1) at which each entrance's word is readable at intensity 0 / 0.5 / 1 (linear
 * between). Measured by `measureReadableAt` (rounded up to 0.01); readable.test.ts
 * fails when an entrance changes and the table no longer matches. Unknown ids → DEFAULT.
 */
export const READABLE_AT: Readonly<Record<string, readonly [number, number, number]>> = {
  'mask-up': [0.24, 0.26, 0.27],
  'letter-rise': [0.67, 0.67, 0.67],
  'zoom-punch': [0.06, 0.06, 0.06],
  'from-behind-camera': [0.22, 0.29, 0.33],
  'blur-in': [0.27, 0.36, 0.43],
  'drop-bounce': [0.2, 0.25, 0.66],
  'tracking-in': [0.39, 0.39, 0.39],
  'random-letters': [0.76, 0.78, 0.81],
  typewriter: [0.81, 0.81, 0.81],
  scramble: [0.93, 0.93, 0.94],
  'flip-3d': [0.62, 0.6, 0.59],
  'split-center': [0.26, 0.26, 0.26],
  'elastic-pop': [0.11, 0.11, 0.14],
  'outline-fill': [0.47, 0.51, 0.56],
  'sweep-reveal': [0.39, 0.39, 0.39],
  'glitch-in': [0.6, 0.6, 0.6],
  'spin-in': [0.37, 0.4, 0.43],
  'echo-trail': [0.35, 0.39, 0.42],
  'slice-in': [0.47, 0.51, 0.54],
  liquid: [0.48, 0.48, 0.48],
  'from-afar': [0.31, 0.35, 0.38],
  'slide-blur': [0.37, 0.41, 0.44],
  'rise-tilt': [0.29, 0.29, 0.29],
  'turn-y': [0.33, 0.29, 0.26],
  // Paket 11A
  // measured 0.01; a ghosted cut-on word is resolved over GHOST.rampMin (ghost.ts) — the table
  // keeps that so the in-line ghost is read on the onset too
  'cut-on': [0.1, 0.1, 0.1],
  'syllable-step': [0.12, 0.12, 0.12],
  'bass-bars': [0.39, 0.39, 0.39],
  'quick-cut-in': [0.17, 0.5, 0.67],
  'kirlian-burn': [0.52, 0.52, 0.52],
  'light-pen': [0.52, 0.52, 0.52],
  searchlight: [0.53, 0.53, 0.53],
  'smear-snap': [0.33, 0.35, 0.36],
  stamp: [0.32, 0.32, 0.32],
  'ink-bloom': [0.51, 0.51, 0.51],
  expose: [0.09, 0.09, 0.12],
  'iris-in': [0.56, 0.56, 0.45],
  'scratch-etch': [0.37, 0.46, 0.55],
  typeset: [0.49, 0.52, 0.54],
};

/** used for ids missing from the table (a new entrance before the table is updated) */
export const DEFAULT_READABLE_AT = 0.5;

/** Progress at which the entrance `id` is readable at line intensity `intensity` (0..1). */
export function readableAt(id: string, intensity: number): number {
  const r = READABLE_AT[id];
  if (!r) return DEFAULT_READABLE_AT;
  const k = Math.min(1, Math.max(0, intensity)) * 2;
  return k <= 1 ? r[0] + (r[1] - r[0]) * k : r[1] + (r[2] - r[1]) * (k - 1);
}

// ---- measurement (tests / table generation) --------------------------------------------------

const DEG = Math.PI / 180;
const WORD = 'LEGIBILITY';
const GLYPH_W = 60;
const BOUNDS: Rect = [-(WORD.length * GLYPH_W) / 2, -20, (WORD.length * GLYPH_W) / 2, 110];

/** the measurement's test word (10 letters), posed at rest — also used by the ghost tests */
export function makeTarget(perGlyph: boolean, copies: number, bars = 0): WordTarget {
  const glyphs: GlyphTarget[] | null = perGlyph
    ? [...WORD].map((char, index) => ({
        index, char, pose: restPose(),
        bounds: [BOUNDS[0] + index * GLYPH_W, BOUNDS[1], BOUNDS[0] + (index + 1) * GLYPH_W, BOUNDS[3]] as Rect,
        // the scramble writes characters through the troika mesh escape hatch
        text: { text: char } as never,
      }))
    : null;
  return {
    pose: restPose(), bounds: [...BOUNDS] as Rect, width: BOUNDS[2] - BOUNDS[0], height: BOUNDS[3] - BOUNDS[1],
    em: REF_FONT_SIZE, text: WORD, isHero: false, index: 1, count: 4, glyphs,
    copies: copies > 0 ? Array.from({ length: copies }, (_, index) => ({ index, pose: restPose() })) : null,
    bars: bars > 0 ? Array.from({ length: bars }, (_, index) => ({ index, rect: [0, 0, 0, 0] as Rect, opacity: 0 })) : null,
    mesh: { outlineWidth: 0, outlineOpacity: 0, strokeWidth: 0, strokeOpacity: 0, fillOpacity: 1 } as never,
    object: { scale: { set() {} }, position: { set() {} } } as never,
  };
}

/** share of the rect `box` (moved by dx, dy) inside `clip` (null = all of it) */
function clipKeep(clip: Rect | null, box: Rect, dx: number, dy: number): number {
  if (!clip) return 1;
  const x0 = Math.max(clip[0], box[0] + dx), x1 = Math.min(clip[2], box[2] + dx);
  const y0 = Math.max(clip[1], box[1] + dy), y1 = Math.min(clip[3], box[3] + dy);
  const a = (box[2] - box[0]) * (box[3] - box[1]);
  return a > 0 ? (Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) / a : 0;
}

/** the spotlight is fully bright inside this share of its radius (shader: smoothstep(LIGHT_FULL·r, r)) */
export const LIGHT_FULL = 0.55;

/** does the circle (null = no mask) cover the corners of the box moved by dx, dy (within `share` of its radius)? */
function circleCovers(c: { x: number; y: number; r: number } | null | undefined, box: Rect, dx: number, dy: number, share: number): boolean {
  if (!c) return true;
  const r = c.r * share;
  for (const x of [box[0] + dx, box[2] + dx]) {
    for (const y of [box[1] + dy, box[3] + dy]) {
      if (Math.hypot(x - c.x, y - c.y) > r) return false;
    }
  }
  return true;
}

/** Composite pose (word ∘ letter) readable? `box` = the rest rect of what it draws. */
function poseReadable(w: Pose, g: Pose | null, box: Rect, em: number, letterClip = true): boolean {
  const R = READABLE;
  const opacity = w.opacity * (g ? g.opacity : 1);
  if (opacity < R.opacity) return false;
  const z = w.z + (g ? g.z : 0);
  const depth = R.cameraDist / Math.max(1, R.cameraDist - (z * R.fontSize) / REF_FONT_SIZE);
  const sx = Math.abs(w.scaleX * (g ? g.scaleX : 1)) * depth;
  const sy = Math.abs(w.scaleY * (g ? g.scaleY : 1)) * depth;
  if (Math.min(sx, sy) < R.scale[0] || Math.max(sx, sy) > R.scale[1]) return false;
  const rot = [w.rotX + (g?.rotX ?? 0), w.rotY + (g?.rotY ?? 0), w.rotZ + (g?.rotZ ?? 0)];
  if (rot.some((r) => Math.abs(r) > R.rotDeg * DEG)) return false;
  if (Math.max(w.blur, g?.blur ?? 0) > R.blur * em) return false;
  if (Math.max(w.stroke, g?.stroke ?? 0) > R.stroke) return false;
  const dx = w.x + (g?.x ?? 0), dy = w.y + (g?.y ?? 0);
  if (Math.abs(dx) > R.offset * em || Math.abs(dy) > R.offset * em) return false;
  // a word clip stays in the rest frame while the word moves; a letter clip moves with the word
  if (clipKeep(w.clip, box, dx, dy) < R.clipKeep) return false;
  // Paket 11A: circular masks / spotlight (rest frame, like the clip) must cover the moved box,
  // the ink must have gathered and the corona settled
  if (!circleCovers(w.circleClip, box, dx, dy, 1) || !circleCovers(w.light, box, dx, dy, LIGHT_FULL)) return false;
  if ((w.bleed ?? 0) > R.bleed) return false;
  if ((w.corona ?? 0) > R.corona) return false;
  if (g && letterClip && clipKeep(g.clip, box, g.x, g.y) < R.clipKeep) return false;
  return true;
}

/** Is the word, posed by its entrance, readable right now? */
export function isReadable(t: WordTarget): boolean {
  const em = t.em;
  // slice-in & co: the copies stand in for the hidden word
  if (t.pose.opacity < 0.1 && t.copies && t.copies.length) {
    // (each copy is a strip of the word: its own clip is the strip, not a crop)
    return t.copies.every((c) => poseReadable({ ...t.pose, opacity: 1 }, c.pose, t.bounds, em, false));
  }
  if (!t.glyphs || t.glyphs.length === 0) return poseReadable(t.pose, null, t.bounds, em);
  let ok = 0;
  for (const g of t.glyphs) {
    const text = (g.text as unknown as { text?: string } | null)?.text;
    if (text !== undefined && text !== g.char) continue; // still scrambled
    if (poseReadable(t.pose, g.pose, g.bounds, em)) ok++;
  }
  return ok >= READABLE.letters * t.glyphs.length - 1e-9;
}

/**
 * Smallest progress from which the entrance stays readable up to 1 (step 0.005), worst case over
 * the entrance's directions and two lengths (0.25 s / 0.6 s) at `intensity`.
 */
export function measureReadableAt(entrance: Entrance, meta: EntranceMeta | undefined, intensity: number, step = 0.005): number {
  const dirs: MotionDirection[] = meta?.directions?.length ? meta.directions : ['up'];
  let worst = 0;
  for (const direction of dirs) {
    for (const durationSec of [0.25, 0.6]) {
      const params: EntranceParams = {
        durationBeats: durationSec * 2, durationSec, intensity, direction, easing: null, phase: 'in', seed: 7,
      };
      let at = 0;
      for (let i = 0; i * step <= 1 + 1e-9; i++) {
        const p = Math.min(1, i * step);
        const t = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0, meta?.bars ?? 0);
        resetPose(t.pose);
        entrance.apply(t, p, params);
        if (!isReadable(t)) at = Math.min(1, p + step);
      }
      worst = Math.max(worst, at);
    }
  }
  return worst;
}

/** Is the entrance's word readable at `progress` with these parameters (the measurement's test word)? */
export function readableAtProgress(entrance: Entrance, meta: EntranceMeta | undefined, progress: number, params: EntranceParams): boolean {
  const t = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0, meta?.bars ?? 0);
  entrance.apply(t, Math.min(1, Math.max(0, progress)), params);
  return isReadable(t);
}
