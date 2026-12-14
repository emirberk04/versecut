// Decor placement (Stage 5) — pure maths, no three.js.
//
// Hard rules (CLAUDE.md §4, docs "Yerleştirme kuralları"):
//   • decor never enters the text's bounding box: the slot beside a word is searched in the
//     word's own plane against EVERY word of the line (+ padding);
//   • it goes into free space — beside / above the word, the side with the most room wins;
//   • nothing is clipped off-screen: with a view (the resting camera of a static line) a slot
//     that leaves the screen is rejected;
//   • emoji size 40–70 % of the hero word's height (the caller passes the size; when nothing
//     fits, the size steps down to the minimum before giving up).
// At runtime the layer additionally fades an item that the live camera pushes off screen or
// onto the text (screenFade), statelessly.
import { boxCorners, boxPoint, type FocusBox, type Vec3 } from '../shared/focus';

/** [minX, minY, maxX, maxY] */
export type Rect = [number, number, number, number];

/**
 * The visible glyph box of a word: the published box spans the font's line height (≈ 1.75 × the
 * capitals); the letters themselves sit in the middle, capitals ± half the cap height, plus the
 * descenders of lowercase text. Decor hugs THIS box (an underline under the letters, an emoji
 * beside them) and never enters it.
 */
export function glyphBox<T extends FocusBox & { text?: string }>(w: T): T {
  const cap = w.capHeight;
  if (!cap || cap >= w.height) return w;
  const text = w.text ?? '';
  const lower = text !== text.toUpperCase();
  const top = cap / 2 + (lower && /[bdfhklt]/.test(text) ? 0.08 * cap : 0);
  const bottom = -cap / 2 - (lower && /[gjpqy]/.test(text) ? 0.32 * cap : 0);
  const cy = (top + bottom) / 2;
  const [x, y, z] = boxPoint(w, 0, cy);
  return { ...w, x, y, z, height: Math.min(w.height, top - bottom) };
}

/** Inverse of rotateXYZ (focus.ts): world direction → the box plane's own axes. */
export function inverseRotateXYZ(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  let [x, y, z] = v;
  let c = Math.cos(-rx), s = Math.sin(-rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(-ry); s = Math.sin(-ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-rz); s = Math.sin(-rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x, y, z];
}

/** World point → (u, v) in the plane of `box` (u along its baseline, v up; origin = box centre). */
export function toPlane(box: FocusBox, p: Vec3): [number, number] {
  const [u, v] = inverseRotateXYZ([p[0] - box.x, p[1] - box.y, p[2] - box.z], box.rotX, box.rotY, box.rotZ);
  return [u, v];
}

/** Axis-aligned rect (in `plane`'s coordinates) of another box's corners. */
export function rectInPlane(plane: FocusBox, other: FocusBox): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of boxCorners(other)) {
    const [u, v] = toPlane(plane, c);
    x0 = Math.min(x0, u); x1 = Math.max(x1, u);
    y0 = Math.min(y0, v); y1 = Math.max(y1, v);
  }
  return [x0, y0, x1, y1];
}

export function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
}

/** Gap between two rects (0 when they touch / overlap). */
export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]);
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3]);
  return Math.hypot(dx, dy);
}

export type SlotId = 'right' | 'left' | 'above-right' | 'above-left' | 'above' | 'below-right' | 'below-left';

/** preference of each slot (right side reads first after the word; above like a superscript) */
const SLOT_PREF: Record<SlotId, number> = {
  right: 1, 'above-right': 0.95, left: 0.85, 'above-left': 0.8, above: 0.7, 'below-right': 0.5, 'below-left': 0.45,
};

export interface Placement {
  slot: SlotId;
  /** centre of the item in the word's plane (word units), relative to the word box centre */
  x: number;
  y: number;
  /** side of the (square) item, word units */
  size: number;
}

export interface PlaceOptions {
  /** padding between the item and any word, word units (default 0.12 × item size + 0.06 × word height) */
  pad?: number;
  /** world → screen (screen heights, centre 0); null = behind the camera. Absent: no screen check */
  project?: (p: Vec3) => [number, number] | null;
  aspect?: number;
  /** distance kept from the screen edge, screen heights (default 0.03) */
  margin?: number;
  /** smallest size as a fraction of `size` before giving up (default 0.6 → 70 % → 42 %) */
  minScale?: number;
  /** 0..1 seeded nudge between equally good slots */
  jitter?: number;
  /** slot preferences replacing SLOT_PREF (e.g. a camera-led line prefers above the word) */
  prefer?: Partial<Record<SlotId, number>>;
}

/** Camera-led lines (track / journey): the camera pans along the row, so the neighbours of a word
 * come into frame beside it — above / below the word is the free space that stays free. */
export const CAMERA_LED_PREF: Record<SlotId, number> = {
  'above-right': 1, 'above-left': 0.95, above: 0.9, right: 0.6, left: 0.55, 'below-right': 0.5, 'below-left': 0.45,
};

/** Item rect in the plane for a slot. */
export function slotRect(slot: SlotId, w: number, h: number, s: number, gap: number): Rect {
  const hw = w / 2, hh = h / 2;
  let cx = 0, cy = 0;
  switch (slot) {
    case 'right': cx = hw + gap + s / 2; cy = 0.08 * h; break;
    case 'left': cx = -hw - gap - s / 2; cy = 0.08 * h; break;
    case 'above-right': cx = hw - 0.1 * s; cy = hh + gap + s / 2; break;
    case 'above-left': cx = -hw + 0.1 * s; cy = hh + gap + s / 2; break;
    case 'above': cx = 0; cy = hh + gap + s / 2; break;
    case 'below-right': cx = hw - 0.1 * s; cy = -hh - gap - s / 2; break;
    case 'below-left': cx = -hw + 0.1 * s; cy = -hh - gap - s / 2; break;
  }
  return [cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2];
}

export function onScreen(project: NonNullable<PlaceOptions['project']>, aspect: number, margin: number, pts: readonly Vec3[]): boolean {
  for (const p of pts) {
    const s = project(p);
    if (!s) return false;
    if (Math.abs(s[0]) > aspect / 2 - margin || Math.abs(s[1]) > 0.5 - margin) return false;
  }
  return true;
}

/**
 * Free slot of a square item of side `size` beside `target` (a word of the line), clear of
 * the target and every other box in `words` by `pad`. Null when nothing fits even at the
 * minimum size.
 */
export function placeBesideWord(target: FocusBox, words: readonly FocusBox[], size: number, opts: PlaceOptions = {}): Placement | null {
  const others = words.filter((b) => b !== target).map((b) => rectInPlane(target, b));
  const w = target.width, h = target.height;
  const own: Rect = [-w / 2, -h / 2, w / 2, h / 2];
  const minScale = opts.minScale ?? 0.6;
  const margin = opts.margin ?? 0.03;
  for (const scale of [1, 0.8, minScale]) {
    const s = size * scale;
    const pad = opts.pad ?? 0.12 * s + 0.06 * h;
    let best: Placement | null = null;
    let bestScore = -Infinity;
    const pref = { ...SLOT_PREF, ...opts.prefer };
    for (const slot of Object.keys(SLOT_PREF) as SlotId[]) {
      const r = slotRect(slot, w, h, s, pad);
      if (rectsOverlap(r, own, pad * 0.999)) continue;
      if (others.some((o) => rectsOverlap(r, o, pad))) continue;
      if (opts.project) {
        const pts = [boxPoint(target, r[0], r[1]), boxPoint(target, r[2], r[1]), boxPoint(target, r[2], r[3]), boxPoint(target, r[0], r[3])];
        if (!onScreen(opts.project, opts.aspect ?? 16 / 9, margin, pts)) continue;
      }
      // room: distance to the nearest other word (the own word is the anchor, not an obstacle)
      let room = s;
      for (const o of others) room = Math.min(room, rectGap(r, o));
      const score = pref[slot] + 0.25 * (room / s) + 0.08 * (((opts.jitter ?? 0) * 7919 + slot.length * 0.37) % 1);
      if (score > bestScore) {
        bestScore = score;
        best = { slot, x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2, size: s };
      }
    }
    if (best) return best;
  }
  return null;
}

// ---- runtime screen checks -------------------------------------------------------------

/** Screen rect of projected points; null when any is behind the camera. */
export function screenRect(project: NonNullable<PlaceOptions['project']>, pts: readonly Vec3[]): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    const s = project(p);
    if (!s) return null;
    x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]);
    y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]);
  }
  return [x0, y0, x1, y1];
}

const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const intersect = (a: Rect, b: Rect): Rect => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Stateless visibility of an item this frame: 1 when fully on screen and clear of the text,
 * fading as the live camera pushes it past the screen edge or onto a word (≈ 8 % overlap = gone).
 */
/**
 * `edge` for items that must stay visible however the camera moves (pop, drawing, bounce —
 * user, 8 Dec 2026: they vanished as the camera moved on to the next word). The screen edge
 * simply crops them like any object in the shot; only covering a word still fades them.
 */
export const NO_EDGE_FADE: [number, number] = [2, 3];

export function screenFade(item: Rect | null, words: readonly Rect[], aspect: number, pad = 0.01, edge: [number, number] = [0.02, 0.3]): number {
  if (!item) return 0;
  const a = area(item);
  if (!(a > 0)) return 0;
  const screen: Rect = [-aspect / 2, -0.5, aspect / 2, 0.5];
  const outside = 1 - area(intersect(item, screen)) / a;
  let over = 0;
  for (const w of words) over = Math.max(over, area(intersect(item, [w[0] - pad, w[1] - pad, w[2] + pad, w[3] + pad])) / a);
  return (1 - smooth(edge[0], edge[1], outside)) * (1 - smooth(0, 0.08, over));
}
