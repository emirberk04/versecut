// The lyric's real on-screen box for the background (Stage 4d). CLAUDE.md §4: decorations never
// enter the text's bounding box; large graphic background shapes obey the same rule.
// The TextLayer publishes the rest box of every word each frame (../shared/focus.ts); here the
// on-screen line's words are projected through the camera to SCREEN space (screen-height units,
// centre 0, +y up — the space `screenPos()` / `toScreen(p)` use in the scene shaders), merged into
// one box and smoothed: it grows fast (the shapes clear out before the words land), shrinks and
// moves slowly (glides, never jumps), and holds the last box while the screen is empty (breaths).
// A section latch keeps a copy that only changes at section cuts, for layout decisions
// (which side a silhouette sits on) that must not drift every frame.
// Pure maths, no three.js: the camera arrives as a column-major view-projection matrix.
import { boxCorners, type FocusBox, type LineFocus } from '../shared/focus';

/** centre + half size, screen heights */
export type ScreenBox = [cx: number, cy: number, hx: number, hy: number];

/** before any lyric: the usual lyric area in the middle */
export const DEFAULT_TEXT_BOX: ScreenBox = [0, 0, 0.5, 0.18];
/** keep-out padding scenes add around the box (screen heights) */
export const TEXT_BOX_PAD = 0.04;
/** smoothing rates (1/s): edges moving outwards / inwards */
export const GROW_RATE = 8;
export const SHRINK_RATE = 3;

/** Project a world point with a column-major 4×4 view-projection; null when behind the camera. */
export function projectToScreen(m: ArrayLike<number>, x: number, y: number, z: number, aspect: number): [number, number] | null {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 1e-3) return null;
  const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  return [(nx * aspect) / 2, ny / 2];
}

/**
 * Screen box of the lines on screen: the union of their words' rest boxes.
 *   'shown' — the words already shown + the next one (cleared just before it lands): the
 *             keep-out, tight to where the lyric actually is;
 *   'line'  — every word of the line: where the whole line will be (layout decisions).
 * Words (partly) behind the camera or off screen are skipped; each word is clipped to the
 * screen (+ a small margin). Null when nothing is on screen.
 */
export function lineScreenBox(
  lines: readonly LineFocus[], m: ArrayLike<number>, aspect: number, which: 'shown' | 'line' = 'line',
): ScreenBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const hx = aspect / 2 + 0.02;
  const hy = 0.52;
  for (const line of lines) {
    if (!line.onScreen) continue;
    let last = line.words.length - 1;
    if (which === 'shown') {
      last = -1;
      line.words.forEach((w, i) => { if (w.visible) last = i; });
      last = Math.min(line.words.length - 1, last + 1);
    }
    // Stage 6D: keep-out layout repeats (echo grid copies) count as lyric too
    const boxes: FocusBox[] = line.words.slice(0, last + 1);
    if (line.extras) boxes.push(...line.extras);
    for (const w of boxes) {
      const pts: [number, number][] = [];
      for (const [x, y, z] of boxCorners(w)) {
        const s = projectToScreen(m, x, y, z, aspect);
        if (!s) { pts.length = 0; break; }
        pts.push(s);
      }
      if (!pts.length) continue;
      // this word's screen rect, clipped to the screen; words off screen (camera zoomed in on
      // another word of the line) do not count
      let wx0 = Infinity, wy0 = Infinity, wx1 = -Infinity, wy1 = -Infinity;
      for (const [sx, sy] of pts) {
        wx0 = Math.min(wx0, sx); wx1 = Math.max(wx1, sx);
        wy0 = Math.min(wy0, sy); wy1 = Math.max(wy1, sy);
      }
      wx0 = Math.max(wx0, -hx); wx1 = Math.min(wx1, hx);
      wy0 = Math.max(wy0, -hy); wy1 = Math.min(wy1, hy);
      if (wx1 <= wx0 || wy1 <= wy0) continue;
      x0 = Math.min(x0, wx0); x1 = Math.max(x1, wx1);
      y0 = Math.min(y0, wy0); y1 = Math.max(y1, wy1);
    }
  }
  if (!(x1 > x0 && y1 > y0)) return null;
  return [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
}

/** Both boxes of this frame (see lineScreenBox). */
export function lineScreenBoxes(lines: readonly LineFocus[], m: ArrayLike<number>, aspect: number): { shown: ScreenBox | null; line: ScreenBox | null } {
  return { shown: lineScreenBox(lines, m, aspect, 'shown'), line: lineScreenBox(lines, m, aspect, 'line') };
}

/** Smoothed lyric box: grows fast, shrinks / moves slowly, holds while nothing is on screen. */
export class TextBoxTracker {
  readonly box: ScreenBox = [...DEFAULT_TEXT_BOX];
  /** a real lyric box has been seen (since the last reset) */
  has = false;

  reset(): void {
    this.box.splice(0, 4, ...DEFAULT_TEXT_BOX);
    this.has = false;
  }

  /** raw: this frame's box (null = empty screen → hold); snap: seek / first box */
  update(raw: ScreenBox | null, dt: number, snap = false): ScreenBox {
    if (!raw) return this.box;
    if (snap || !this.has) {
      this.box.splice(0, 4, ...raw);
      this.has = true;
      return this.box;
    }
    const kg = 1 - Math.exp(-GROW_RATE * Math.max(0, dt));
    const ks = 1 - Math.exp(-SHRINK_RATE * Math.max(0, dt));
    const [cx, cy, hx, hy] = this.box;
    // edges: lo moves out when the target is lower, hi when it is higher
    const edge = (cur: number, tgt: number, outwards: boolean) => cur + (tgt - cur) * (outwards ? kg : ks);
    const l = edge(cx - hx, raw[0] - raw[2], raw[0] - raw[2] < cx - hx);
    const r = edge(cx + hx, raw[0] + raw[2], raw[0] + raw[2] > cx + hx);
    const b = edge(cy - hy, raw[1] - raw[3], raw[1] - raw[3] < cy - hy);
    const t = edge(cy + hy, raw[1] + raw[3], raw[1] + raw[3] > cy + hy);
    this.box[0] = (l + r) / 2; this.box[1] = (b + t) / 2;
    this.box[2] = (r - l) / 2; this.box[3] = (t - b) / 2;
    return this.box;
  }
}

/**
 * The box as of the current section: copied at every section cut, once more when the section's
 * first new line shows (the cut leads the first line a little), and once when the first real
 * lyric box arrives; constant otherwise — for layout decisions that must not drift.
 */
export class SectionBoxLatch {
  readonly box: ScreenBox = [...DEFAULT_TEXT_BOX];
  private key: number | null = null;
  private real = false;
  private lineAtCut = -1;
  private pending = false;

  reset(): void {
    this.box.splice(0, 4, ...DEFAULT_TEXT_BOX);
    this.key = null;
    this.real = false;
    this.pending = false;
  }

  /** lineKey: index of the line on screen (−1 none) */
  update(sectionKey: number, tracker: TextBoxTracker, lineKey = -1): ScreenBox {
    let take = false;
    if (sectionKey !== this.key) {
      this.key = sectionKey;
      this.lineAtCut = lineKey;
      this.pending = true;
      take = true;
    } else if (this.pending && lineKey >= 0 && lineKey !== this.lineAtCut) {
      this.pending = false;
      take = true;
    } else if (!this.real && tracker.has) {
      take = true;
    }
    if (take) {
      this.real = tracker.has;
      this.box.splice(0, 4, ...tracker.box);
    }
    return this.box;
  }
}

/** Side (±1) a large shape should sit on: away from the box; near the centre the seeded side. */
export function sideAwayFrom(box: ScreenBox, seededSide: number): number {
  if (box[0] > 0.06) return -1;
  if (box[0] < -0.06) return 1;
  return seededSide < 0 ? -1 : 1;
}

/**
 * Horizontal placement of a shape of half width `halfW` (at scale 1) beside the box on `side`:
 * the largest scale ≤ maxScale whose inner edge clears the box + pad, letting it bleed `bleed`
 * past the screen edge. Returns the centre x and the scale (≥ minScale; the caller fades a
 * shape squeezed to minScale).
 */
export function placeBeside(
  box: ScreenBox, side: number, aspect: number, halfW: number, maxScale: number,
  opts: { pad?: number; bleed?: number; minScale?: number } = {},
): { x: number; scale: number } {
  const pad = opts.pad ?? TEXT_BOX_PAD + 0.03;
  const bleed = opts.bleed ?? 0.12;
  const minScale = opts.minScale ?? 0.3;
  const inner = side * box[0] + box[2] + pad;
  const avail = aspect / 2 + bleed - inner;
  const scale = Math.max(minScale, Math.min(maxScale, avail / (2 * halfW)));
  return { x: side * (inner + halfW * scale), scale };
}
