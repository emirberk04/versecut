// "Mürekkep silişi" (wipe-ink) — a wide brush loaded with ink is pulled once across the page
// (Kyle Cooper's hand-made titles, brush calligraphy; docs T10): the old line disappears under
// the stroke and the new one is on the page behind it. The stroke has dry, streaked edges and a
// ragged outline (f.mask 'brush', drawn by the TextLayer); the lines are cut along its middle,
// where it is opaque, so the cut itself is never seen.
import type { Rect } from '../entrances/types';
import { span01, type Transition, type TransitionMeta, type TransitionWord } from './types';

const BIG = 1e5;
/** half width of the opaque part of the stroke, × viewport height */
export const BRUSH_HALF = 0.2;

function intersect(a: Rect | null, b: Rect): Rect {
  return a ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : b;
}

/** keep the part of the word before (ahead of the brush) or behind the front at line x = `x` */
function cut(w: TransitionWord, x: number, keepRight: boolean): void {
  const pose = w.target.pose;
  const tilt = Math.abs(Math.sin(w.rotation));
  if (tilt > 0.35) { if (w.x < x === keepRight) pose.opacity = 0; return; } // a vertical word goes as a whole
  const b = w.target.bounds;
  const local = (b[0] + b[2]) / 2 + (x - w.x) / Math.max(1e-6, w.scale);
  pose.clip = intersect(pose.clip, keepRight ? [local, -BIG, BIG, BIG] : [-BIG, -BIG, local, BIG]);
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export const wipeInk: Transition = {
  apply(f, p) {
    if (p.progress <= 0) { f.in.group.opacity = 0; return; }
    if (p.progress >= 1) { if (f.out) f.out.group.opacity = 0; return; }
    const { width: W, height: H } = p.viewport;
    const reach = W / 2 + H * (BRUSH_HALF + 0.42);
    const x = -reach + 2 * reach * ease(span01(p.progress, 0, 0.96));
    for (const w of f.in.words) cut(w, x, false);
    if (f.out) for (const w of f.out.words) cut(w, x, true);
    f.mask = { kind: 'brush', x, y: 0, r: H * BRUSH_HALF, seed: p.seed, dir: 1 };
  },
};

export const wipeInkMeta: TransitionMeta = {
  label: 'Mürekkep silişi',
  weight: 1.8,
  bestFor: ['verse', 'bridge', 'chorus', 'outro'],
  energy: [0, 0.8],
  isBig: false,
  families: ['dreamy', 'editorial'],
  directions: ['right'],
  cameraModes: ['static'],
  durationBeats: 2,
  transition: { lead: 0.7, ownsEntrance: true },
  transitionUse: { at: 'block', verseEnd: 1.4, otherwise: 1 },
};
