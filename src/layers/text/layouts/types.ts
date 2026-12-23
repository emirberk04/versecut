// Layout contract: where each word of a line rests, and how big. Pure (no three.js): given
// the words and the viewport it returns placements; the TextLayer applies them. Motion is
// not a layout's business — entrances animate relative to the rest placement.
import type { MotionMeta, SectionKind } from '../../../core/types';

export interface LayoutWord {
  /** index in the line */
  index: number;
  /** text as displayed (font transform such as uppercase already applied) */
  text: string;
  isHero: boolean;
  /** advance width at font size 1 — multiply by your fontSize */
  emWidth: number;
  /**
   * Package 1B, optional: letter spacing of the word's face, em at the layout font size (tracked
   * detail caps). Gaps next to a tracked word must be wider to read as words: every layout that
   * sets words in a row takes its gaps from ./gap.ts (tested across all layouts).
   */
  tracking?: number;
  /**
   * Package 1B, optional: advance width of the word's ink at rest, at font size 1, when it is
   * narrower than `emWidth` (a planned held word reserves a wider slot and sits centred in it).
   * Layouts that align rows to an edge align the ink, not the slot; absent = emWidth.
   */
  restEmWidth?: number;
  /**
   * Paket 12D, optional: the word's real ink, [bottom, top] from the baseline, em at the layout
   * font size (measured; an accent script's stems and tails are not the primary's). See overshoot() in ./gap.ts.
   */
  ink?: [number, number];
  /** the ink's [left, right] from the word's origin, em at the layout font size (a script's swash starts left of 0); see ./separate.ts */
  inkX?: [number, number];
}

/** Font metrics at font size 1 (em fractions). */
export interface LayoutFontMetrics {
  ascender: number;
  /** negative */
  descender: number;
  capHeight: number;
  xHeight: number;
  /** width of a space */
  space: number;
  /**
   * Stage 6, optional: ink top of the tallest letters (caps or lower-case ascenders "bdfhklt"),
   * ≥ capHeight. Scripts and old-style italics rise well above their caps.
   */
  ascent?: number;
  /**
   * Stage 6D, optional: the ink centre of "o" / "O" relative to the glyph's advance centre (x)
   * and the baseline (y), em units. An italic's counter sits right of the advance centre
   * (fly-through dives into the real hole, not beside it).
   */
  oCentre?: [number, number];
  OCentre?: [number, number];
}

export interface LayoutInput {
  words: LayoutWord[];
  /** index into words, −1 when the line has no hero (never for lines with words) */
  heroIndex: number;
  /** stage units: height is always 1000, width = 1000 × aspect; origin centre, +y up */
  viewport: { width: number; height: number };
  font: LayoutFontMetrics;
  /** 0..1 */
  intensity: number;
  section: SectionKind;
  /** deterministic; identical for every occurrence of a chorus line, so a chorus keeps its look */
  seed: number;
  /**
   * Stage 3b: camera mode the line is shown in (default 'static'). Under 'static' everything
   * must fit the viewport; under 'track' / 'journey' the camera frames single words, so a
   * layout built for it (meta.cameraModes) may be bigger than the screen.
   */
  cameraMode?: 'static' | 'track' | 'journey';
  /**
   * Package 1B, signature layouts (src/layers/text/signatures): indices of the hook's title words
   * (ascending, contiguous) set as the logotype. Other layouts ignore it; absent = [heroIndex].
   */
  keyWords?: number[];
}

export interface WordPlacement {
  /** stage units; the word's anchor point is put here */
  x: number;
  y: number;
  /** depth, 0 = stage plane, positive = towards the camera */
  z?: number;
  /** stage units per em */
  fontSize: number;
  /** radians, in the screen plane, around the anchor point */
  rotation?: number;
  /** Stage 3b, 3D layouts: tilt (around x) and turn (around y), radians. Keep small (≤ ~20°) so the word reads when framed. */
  rotX?: number;
  rotY?: number;
  /**
   * Point of the word that sits on (x, y) and is the pivot for rotation / scale:
   * x: 0 = left edge, 0.5 = centre, 1 = right edge of the advance width;
   * y: 0 = baseline, 0.5 = middle of the capitals, 1 = cap height.  Default { x: 0.5, y: 0.5 }.
   */
  anchor?: { x: number; y: number };
  /** rest opacity 0..1 (default 1) — e.g. dim the non-hero words */
  opacity?: number;
  /**
   * Stage 6D: extra copies of this word drawn by the layout (echo grid, giant back word). They
   * appear with the word (staggered by `delay`), never animate with its entrance, and are part
   * of the line (they leave with it).
   */
  repeats?: LayoutRepeat[];
  /** Stage 6D: the word slowly orbits (cx, cy) in the screen plane at `speed` rad/s from the line's start (circular layout) */
  orbit?: { cx: number; cy: number; speed: number };
  /**
   * Paket 11A (kruger-bar): a flat plate behind the word (palette accent pushed to WCAG ≥ 4.5
   * against the text). Pads in em of the placement's fontSize: x on each side (half a word space
   * makes neighbouring plates of a row one band), top above the capitals, bottom below the
   * baseline. The plate shows with the word and is part of the keep-out.
   */
  plate?: { padX: number; padTop: number; padBottom: number };
}

export interface LayoutRepeat {
  x: number;
  y: number;
  z?: number;
  fontSize: number;
  rotation?: number;
  anchor?: { x: number; y: number };
  /** rest opacity of the copy */
  opacity: number;
  /** 0..1 outline-only (Pose.stroke) */
  stroke?: number;
  /** seconds after the word appears that the copy fades in */
  delay?: number;
  /** the copy counts as lyric for the decor / background keep-out (faint background copies do not) */
  keepOut?: boolean;
}

export interface LayoutResult {
  /** one placement per input word, same order */
  words: WordPlacement[];
  /** package 12A (title drop): a hairline of the composition, line space, text colour */
  rule?: [number, number, number, number];
}

export interface Layout {
  /**
   * Must be pure and must return a placement for every word. Keep everything inside the
   * viewport — unless input.cameraMode is 'track' / 'journey' and the meta lists that mode.
   */
  place(input: LayoutInput): LayoutResult;
}

export interface LayoutMeta extends MotionMeta {
  /** catalog name, for the debug panel */
  label?: string;
}
