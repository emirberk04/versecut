// Legibility timing of the line-to-line transitions (see ../entrances/readable.ts). The first
// word of the in-line is sung right after the line appears; a transition that is still
// sliding / growing / assembling the in-line at that moment makes the word late. Each
// transition carries the progress of its window at which the in-line's first word is readable
// (`TRANSITION_READABLE_AT`, measured by `measureTransitionReadableAt`, checked by
// readable.test.ts); timeline.transitionSpan places the window so that point is at the onset.
// Pure and light (no three / troika / gsap): the Director imports the table.
import { READABLE } from '../entrances/readable';
import { restPose, type Pose, type Rect, type WordTarget } from '../entrances/types';
import type { MotionDirection } from '../../../core/types';
import type { Transition, TransitionFrame, TransitionLine, TransitionMeta, TransitionWord } from './types';
import { restLineTransform } from './types';

/**
 * Window progress (0..1) at which the in-line's first word is readable (worst direction,
 * intensity 0.3 / 1, three seeds). Transitions that do not own the entrance also need the word's own
 * entrance to be readable (the Director takes the later of both).
 */
export const TRANSITION_READABLE_AT: Readonly<Record<string, number>> = {
  push: 0.83,
  morph: 0.53,
  journey: 0.54,
  // the line itself is readable at 0.36; the camera's world roll (power3.inOut over the window,
  // 90°) is within 20° of level from 0.62 on — the measurement only sees the line
  'world-turn': 0.62,
  'fly-through': 0.86,
  'stack-collapse': 0,
  'card-flip': 0.63,
  shatter: 0.65,
  ticker: 0.89,
  'shape-match': 0.61,
  // Package 12A
  'call-response': 0,
  'bars-carry': 0.84,
  'flap-swap': 0.37,
  'iris-cut': 0.72,
  'lap-dissolve-luma': 0.66,
  'match-cut': 0,
  'scale-cut': 0.5,
  'stack-to-poster': 0,
  'wipe-ink': 0.5,
};

/** transitions whose table value is above the line-only measurement, and why */
export const TRANSITION_READABLE_EXTRA: Readonly<Record<string, string>> = {
  'world-turn': 'camera world roll',
  'bars-carry': 'the bars still cover the first word after the swap',
  'iris-cut': 'the iris has to open past the first word',
  'wipe-ink': 'the brush itself covers the word it has just revealed',
};

export const DEFAULT_TRANSITION_READABLE_AT = 0.75;

export function transitionReadableAt(id: string): number {
  return TRANSITION_READABLE_AT[id] ?? DEFAULT_TRANSITION_READABLE_AT;
}

// ---- measurement ------------------------------------------------------------------------------

const DEG = Math.PI / 180;
const VIEW = { width: 1778, height: 1000 };
const WORD_SCALE = 0.8;

function word(i: number, n: number, x: number, y: number, glyphs: boolean, text: string): TransitionWord {
  const w = text.length * 40;
  const target = {
    pose: restPose(), bounds: [-w / 2, -20, w / 2, 80] as Rect, width: w, height: 100, em: 100, text,
    isHero: i === 1, index: i, count: n, glyphs: null, mesh: null as never, object: null as never,
  } as WordTarget;
  const letters = [...text].map((_, k) => [x - (w / 2) * WORD_SCALE + (k + 0.5) * 40 * WORD_SCALE, y] as [number, number]);
  return {
    target, x, y, scale: WORD_SCALE, rotation: 0, halfW: (w / 2) * WORD_SCALE, halfH: 50 * WORD_SCALE, visible: true,
    isHero: i === 1, letters, glyphs: glyphs ? letters.map(([gx, gy]) => ({ pose: restPose(), x: gx, y: gy })) : null,
  };
}

function line(dy: number, glyphs: boolean): TransitionLine {
  const words = [word(0, 3, -300, dy, glyphs, 'river'), word(1, 3, 0, dy, glyphs, 'running'), word(2, 3, 280, dy, glyphs, 'cold')];
  return { words, bounds: [-400, dy - 40, 380, dy + 40], hero: 1, group: restLineTransform() };
}

/** word pose readable after the line transform (group offsets in word units: ÷ slot scale) */
function readable(g: TransitionLine['group'], w: TransitionWord, pose: Pose, letter: Pose | null): boolean {
  const R = READABLE;
  const em = w.target.em;
  const opacity = g.opacity * pose.opacity * (letter ? letter.opacity : 1);
  if (opacity < R.opacity) return false;
  const z = g.z / w.scale + pose.z + (letter?.z ?? 0);
  const depth = R.cameraDist / Math.max(1, R.cameraDist - (z * R.fontSize) / 100);
  const s = g.scale * depth;
  const sx = Math.abs(s * pose.scaleX * (letter?.scaleX ?? 1));
  const sy = Math.abs(s * pose.scaleY * (letter?.scaleY ?? 1));
  if (Math.min(sx, sy) < R.scale[0] || Math.max(sx, sy) > R.scale[1]) return false;
  const rot = [g.rotX + pose.rotX + (letter?.rotX ?? 0), g.rotY + pose.rotY + (letter?.rotY ?? 0), g.rotZ + pose.rotZ + (letter?.rotZ ?? 0)];
  if (rot.some((r) => Math.abs(r) > R.rotDeg * DEG)) return false;
  if (Math.max(pose.blur, letter?.blur ?? 0) > R.blur * em) return false;
  if (Math.max(pose.stroke, letter?.stroke ?? 0) > R.stroke) return false;
  // the word's position: group offset + the scale about the pivot (line units) → word units
  const px = g.x + (w.x - g.pivotX) * (g.scale - 1);
  const py = g.y + (w.y - g.pivotY) * (g.scale - 1);
  const dx = px / w.scale + pose.x + (letter?.x ?? 0);
  const dy = py / w.scale + pose.y + (letter?.y ?? 0);
  if (Math.abs(dx) > R.offset * em || Math.abs(dy) > R.offset * em) return false;
  const c = pose.clip;
  if (c) {
    const b = w.target.bounds;
    const x0 = Math.max(c[0], b[0] + pose.x), x1 = Math.min(c[2], b[2] + pose.x);
    const y0 = Math.max(c[1], b[1] + pose.y), y1 = Math.min(c[3], b[3] + pose.y);
    const keep = (Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) / ((b[2] - b[0]) * (b[3] - b[1]));
    if (keep < R.clipKeep) return false;
  }
  return true;
}

/** Is the in-line's first word readable in this transition frame? */
export function firstWordReadable(f: TransitionFrame): boolean {
  const w = f.in.words[0];
  const g = f.in.group;
  if (!w.glyphs) return readable(g, w, w.target.pose, null);
  const ok = w.glyphs.filter((l) => readable(g, w, w.target.pose, l.pose)).length;
  return ok >= READABLE.letters * w.glyphs.length - 1e-9;
}

/** Smallest window progress from which the in-line's first word stays readable (worst case). */
export function measureTransitionReadableAt(t: Transition, meta: TransitionMeta | undefined, step = 0.005): number {
  const dirs: MotionDirection[] = meta?.directions?.length ? meta.directions : ['up'];
  const glyphs = !!meta?.transition.perGlyph;
  let worst = 0;
  for (const direction of dirs) {
    for (const intensity of [0.3, 1]) {
      for (const seed of [11, 1234, 98765]) {
        let at = 0;
        for (let i = 0; i * step <= 1 + 1e-9; i++) {
          const progress = Math.min(1, i * step);
          const f: TransitionFrame = { out: line(0, glyphs), in: line(-30, glyphs), shape: null };
          t.apply(f, { progress, direction, intensity, seed, viewport: VIEW, overlap: true });
          if (!firstWordReadable(f)) at = Math.min(1, progress + step);
        }
        worst = Math.max(worst, at);
      }
    }
  }
  return worst;
}
