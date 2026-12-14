// "Maske yukarı" (mask up) — the default entrance: the word rises from below an invisible
// line. The clip rect stays at the word's rest box while the glyphs slide, so the word is
// revealed bottom-up with a hard edge. expo.out.
//   direction 'up'    rises from below (default)      'down'  drops in from above
//   direction 'left'  slides in from the right        'right' slides in from the left
// On exit the word keeps travelling the same way and disappears behind the opposite edge.
// The mask only bounds the axis of travel (the cross axis is left open, so overhanging letters
// — a serif "f", italics — and vocal treatments that widen the word are never cut), and it is
// removed once the word is at rest (progress 1): nothing may crop a settled word.
import { getEase } from '../easing';
import type { Entrance, EntranceMeta, Rect } from './types';

/** the mask is a little larger than the font's ascender–descender box (accents, overshoot) */
const PAD_EM = 0.2;
/** the axis the word does not travel on stays effectively unclipped */
const OPEN_EM = 20;

export const maskUp: Entrance = {
  apply(target, progress, params) {
    const e = getEase(params.easing ?? 'expo.out')(progress);
    if (progress >= 1) return; // at rest: no mask (the TextLayer reset the pose)
    const pad = PAD_EM * target.em;
    const open = OPEN_EM * target.em;
    const [minX, minY, maxX, maxY] = target.bounds;
    const vertical = params.direction !== 'left' && params.direction !== 'right';
    const mask: Rect = [minX - pad, minY - pad, maxX + pad, maxY + pad];
    const clip: Rect = vertical
      ? [minX - open, mask[1], maxX + open, mask[3]]
      : [mask[0], minY - open, mask[2], maxY + open];
    // travel = the full mask size, a touch more when intense so it starts faster
    const k = (1 - e) * (1 + 0.25 * params.intensity);
    // entering comes from the "from" side; leaving continues to the far side
    const side = params.phase === 'out' ? -1 : 1;
    const h = mask[3] - mask[1];
    const w = mask[2] - mask[0];
    switch (params.direction) {
      case 'down': target.pose.y = side * h * k; break;
      case 'left': target.pose.x = side * w * k; break;
      case 'right': target.pose.x = -side * w * k; break;
      default: target.pose.y = -side * h * k;
    }
    target.pose.clip = clip;
    // fully hidden at 0 even if a glyph overshoots the padded mask
    if (progress <= 0) target.pose.opacity = 0;
  },
};

export const maskUpMeta: EntranceMeta = {
  label: 'Maske yukarı',
  bestFor: ['intro', 'verse', 'chorus', 'bridge', 'outro'],
  energy: [0, 1],
  isBig: false,
  role: 'any',
  directions: ['up'],
  families: ['cinematic', 'editorial', 'raw', 'kinetic'],
};
