// "Parçalanma" (shatter) — the old line bursts into its letters, which fly out spinning; the new
// line's letters come in from the same burst and lock into the new words. For drops and the
// "break" concept. A big move with a trauma kick (shake + RGB split through the shared impact
// system). Needs per-letter meshes on both lines (meta.transition.perGlyph).
import type { Pose } from '../entrances/types';
import {
  boundsCentre, easeOutExpo, hash01, smooth, span01, toWordOffset, type Transition, type TransitionLine, type TransitionMeta,
  type TransitionWord,
} from './types';

interface Piece { pose: Pose; x: number; y: number }

function pieces(w: TransitionWord): Piece[] {
  return w.glyphs ? w.glyphs : [{ pose: w.target.pose, x: w.x, y: w.y }];
}

function scatter(line: TransitionLine, k: number, fade: number, seed: number, H: number, salt: number): void {
  const [cx, cy] = boundsCentre(line.bounds);
  let n = 0;
  line.words.forEach((w) => {
    for (const piece of pieces(w)) {
      const i = n++;
      let dx = piece.x - cx + (hash01(seed, i, salt) - 0.5) * H * 0.25;
      let dy = piece.y - cy + (hash01(seed, i, salt + 1) - 0.5) * H * 0.25;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const dist = H * (0.35 + 0.5 * hash01(seed, i, salt + 2)) * k;
      const [ox, oy] = toWordOffset(w, dx * dist, dy * dist);
      const pose = piece.pose;
      pose.x += ox;
      pose.y += oy;
      pose.rotZ += (hash01(seed, i, salt + 3) - 0.5) * 5 * k;
      pose.rotX += (hash01(seed, i, salt + 4) - 0.5) * 2.4 * k;
      pose.rotY += (hash01(seed, i, salt + 5) - 0.5) * 2.4 * k;
      const s = 1 - 0.35 * k;
      pose.scaleX *= s;
      pose.scaleY *= s;
      pose.opacity *= fade;
    }
  });
}

export const shatter: Transition = {
  apply(f, p) {
    const H = p.viewport.height * (0.7 + 0.3 * p.intensity);
    if (f.out && p.progress > 0) {
      const k = easeOutExpo(span01(p.progress, 0, 0.75));
      scatter(f.out, k, 1 - smooth(span01(p.progress, 0.2, 0.7)), p.seed, H, 10);
      if (p.progress >= 1) f.out.group.opacity = 0;
    }
    if (p.progress < 1) {
      const k = 1 - easeOutExpo(span01(p.progress, 0.3, 1));
      scatter(f.in, k, smooth(span01(p.progress, 0.3, 0.55)), p.seed, H, 30);
    }
  },
};

export const shatterMeta: TransitionMeta = {
  label: 'Parçalanma',
  weight: 0.55,
  bestFor: ['chorus', 'bridge'],
  energy: [0.6, 1],
  isBig: true,
  families: ['raw', 'neon', 'kinetic'],
  directions: ['out'],
  cameraModes: ['static', 'track'],
  durationBeats: 1.5,
  transition: { lead: 0.55, ownsEntrance: true, perGlyph: true, kick: 0.45 },
  transitionUse: { at: 'any', breakConcept: 4, drop: 1.2, chorusEntry: 1.2, otherwise: 0.15 },
};
