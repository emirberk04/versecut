// "İris" (iris-in) — Maurice Binder's gun-barrel opening (1962), the silent-film iris (docs
// E15): a circle opens from the word's "o" (its counter, when the word has one) or its centre and
// the word is seen inside it. The mask is a hard, anti-aliased circle (Pose.circleClip); at rest
// it is gone.
//   intensity → how fast the iris snaps open
// Exit: the iris closes on the same point.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

/** the circle's centre: the first o / O / 0 of the word (even letters estimate), else its centre */
function irisCentre(text: string, b: readonly number[]): [number, number] {
  const chars = [...text];
  const i = chars.findIndex((c) => c === 'o' || c === 'O' || c === '0');
  const cy = b[1] + (b[3] - b[1]) * 0.42;
  if (i < 0 || chars.length === 0) return [(b[0] + b[2]) / 2, cy];
  return [b[0] + ((i + 0.5) / chars.length) * (b[2] - b[0]), cy];
}

export const irisIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    if (p <= 0) { target.pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const e = getEase(params.easing ?? (k > 0.6 ? 'expo.out' : 'power3.out'))(p);
    const b = target.bounds;
    const [cx, cy] = irisCentre(target.text, b);
    // farthest corner from the centre, a touch more so the edge is clear of the letters
    let far = 0;
    for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) far = Math.max(far, Math.hypot(x - cx, y - cy));
    target.pose.circleClip = { x: cx, y: cy, r: far * 1.04 * e };
  },
};

export const irisInMeta: EntranceMeta = {
  label: 'İris',
  bestFor: ['verse', 'bridge', 'intro', 'chorus'],
  energy: [0, 0.8],
  isBig: false,
  role: 'hero',
  directions: ['in'],
  families: ['cinematic'],
};
