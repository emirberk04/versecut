// "Yerinde değişim" (in-place morph) — the old words are masked away and the new ones masked in
// at the same spot, a hair later, each sliding a little along the wipe: the match-cut of title
// design (Saul Bass / Kuntzel + Deygas) rather than a crossfade. For lines that repeat their
// structure ("I want… I need…", "you… me…"). Clips cut only along the wipe axis and are gone at
// rest (no-crop rule).
import type { Rect } from '../entrances/types';
import { dirVec, easeIn3, easeOutExpo, span01, type Transition, type TransitionMeta, type TransitionWord } from './types';

const BIG = 1e5;
const SLIDE = 22; // word units (0.22 em)

/** the part of the word still shown when `k` (0..1) of it has been wiped along (dx, dy) */
function wipe(w: TransitionWord, k: number, dx: number, dy: number, keepFar: boolean): Rect {
  const [x0, y0, x1, y1] = w.target.bounds;
  if (dy !== 0) {
    // vertical wipe: up → the cut moves upwards
    const yc = dy > 0 ? y0 + (y1 - y0) * k : y1 - (y1 - y0) * k;
    return keepFar === dy > 0 ? [-BIG, yc, BIG, BIG] : [-BIG, -BIG, BIG, yc];
  }
  const xc = dx > 0 ? x0 + (x1 - x0) * k : x1 - (x1 - x0) * k;
  return keepFar === dx > 0 ? [xc, -BIG, BIG, BIG] : [-BIG, -BIG, xc, BIG];
}

function intersect(a: Rect | null, b: Rect): Rect {
  return a ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : b;
}

export const morph: Transition = {
  apply(f, p) {
    const [dx, dy] = dirVec(p.direction);
    if (f.out) {
      const eo = easeIn3(span01(p.progress, 0, 0.6));
      if (eo > 0) {
        for (const w of f.out.words) {
          const pose = w.target.pose;
          pose.clip = intersect(pose.clip, wipe(w, eo, dx, dy, true));
          pose.x += dx * SLIDE * eo;
          pose.y += dy * SLIDE * eo;
        }
      }
      f.out.group.opacity = 1 - span01(p.progress, 0.6, 0.65);
    }
    const ei = easeOutExpo(span01(p.progress, 0.3, 1));
    if (ei < 1) {
      for (const w of f.in.words) {
        const pose = w.target.pose;
        pose.clip = intersect(pose.clip, wipe(w, ei, dx, dy, false));
        pose.x -= dx * SLIDE * (1 - ei);
        pose.y -= dy * SLIDE * (1 - ei);
      }
    }
  },
};

export const morphMeta: TransitionMeta = {
  label: 'Yerinde değişim',
  bestFor: ['verse', 'chorus', 'bridge', 'intro', 'outro'],
  energy: [0, 0.85],
  isBig: false,
  families: ['editorial', 'cinematic', 'dreamy'],
  directions: ['up', 'down', 'right'],
  cameraModes: ['static', 'track'],
  durationBeats: 1,
  transition: { lead: 0.4, ownsEntrance: true },
  transitionUse: { at: 'any', repeat: 4, otherwise: 0.35 },
};
