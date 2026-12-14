// Package 11C — where the single light stands this frame (frame.light → OpticsEffect's pool).
// The Director says which word the light is on, where it came from and how long it travels
// (src/director/moments.ts); here those words' boxes are projected to the screen and the pool
// glides between them. Pure in (light, time, boxes, camera). Screen units as in the background's
// text box: centre 0, screen heights, +y up.
import type { FrameLight } from '../../core/types';
import { lineScreenBox, type ScreenBox } from '../background/textBox';
import type { FocusReader } from '../shared/focus';

export interface SpotState {
  /** 0..1: how far the scene has fallen to `ambient` */
  amount: number;
  ambient: number;
  /** 0..1: the light itself (0 between lines: only the ambient is left) */
  pool: number;
  /** centre and radii, screen heights from the centre */
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** penumbra share of the radius */
  soft: number;
}

/** room around the word's box (screen heights), and the smallest pool */
export const SPOT = {
  pad: 0.04, minRx: 0.17, minRy: 0.13,
  /** the word box's corners lie at this share of the radius: inside the bright part of the pool */
  corner: 0.92,
  /** penumbra (OpticsEffect softness) of a pool this wide; a wider pool keeps the same penumbra in screen size */
  soft: 0.62, softAt: 0.26,
} as const;

const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return 0.5 - 0.5 * Math.cos(Math.PI * t); };

type Target = NonNullable<FrameLight['target']>;

function boxOf(reader: FocusReader, t: Target | null, viewProj: ArrayLike<number>, aspect: number): ScreenBox | null {
  const line = t && reader.line(t.lineIndex);
  if (!t || !line) return null;
  const words = line.words.filter((w) => w.wordIndex >= t.wordIndex && w.wordIndex <= (t.toWordIndex ?? t.wordIndex))
    // a held word publishes the room it may grow into; the light only needs the letters
    .map((w) => (w.restWidth && w.width > w.restWidth ? { ...w, width: Math.min(w.width, w.restWidth * 1.2) } : w));
  return words.length ? lineScreenBox([{ ...line, onScreen: true, words, extras: undefined }], viewProj, aspect) : null;
}

/**
 * An ellipse around the box. Generous in height (a pool, not a slit), then only as wide
 * as the word needs for its corners to be in the light: √2 on both axes made the pool of a long
 * word reach across the whole frame (a lit strip, not a light).
 */
export function poolRadii(b: ScreenBox): [number, number] {
  const ry = Math.max(SPOT.minRy, b[3] * 1.85 + SPOT.pad);
  const left = Math.sqrt(Math.max(0.2, SPOT.corner ** 2 - (b[3] / ry) ** 2));
  return [Math.max(SPOT.minRx, b[2] / left), ry];
}
const radii = poolRadii;

/** Write this frame's pool into `out` (position held from the last frame while a box is unknown). */
export function spotAt(light: FrameLight | null | undefined, time: number, reader: FocusReader | null, viewProj: ArrayLike<number>, aspect: number, out: SpotState): SpotState {
  out.amount = light?.amount ?? 0;
  if (!light || out.amount <= 0) { out.amount = 0; out.pool = 0; return out; }
  out.ambient = light.ambient;
  const k = ease(light.travelSec > 0 ? (time - light.since) / light.travelSec : 1);
  const to = reader && boxOf(reader, light.target, viewProj, aspect);
  const from = reader && boxOf(reader, light.from, viewProj, aspect);
  out.pool = light.target === null ? (light.from ? 1 - k : 0) : light.from ? 1 : k;
  const a = from ?? to;
  const b = to ?? from;
  if (a && b) {
    const m = light.from && light.target ? k : 1;
    const ra = radii(a);
    const rb = radii(b);
    out.x = a[0] + (b[0] - a[0]) * m;
    out.y = a[1] + (b[1] - a[1]) * m;
    out.rx = ra[0] + (rb[0] - ra[0]) * m;
    out.ry = ra[1] + (rb[1] - ra[1]) * m;
    out.soft = SPOT.soft * Math.max(0.4, Math.min(1, SPOT.softAt / out.rx));
  }
  return out;
}

export const emptySpot = (): SpotState => ({ amount: 0, ambient: 0.05, pool: 0, x: 0, y: 0, rx: 0.3, ry: 0.2, soft: SPOT.soft });
