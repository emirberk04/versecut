// "Kamera yolculuğu" (camera journey) — integrates the journey camera mode (Stage 3b) instead of
// duplicating it: the camera's own fly-to carries the eye to the in-line's first word in 3D, the
// transition only keeps the out-line in the same space so the flight has something to leave —
// it slides past the lens and to the side as the camera travels, while the in-line's
// constellation comes up out of the depth.
import { easeIn3, easeOut3, hash01, smooth, span01, type Transition, type TransitionMeta } from './types';

export const journey: Transition = {
  apply(f, p) {
    const H = p.viewport.height;
    const side = hash01(p.seed, 3) < 0.5 ? -1 : 1;
    if (f.out) {
      const e = easeIn3(p.progress);
      const [x0, y0, x1, y1] = f.out.bounds;
      f.out.group.pivotX = (x0 + x1) / 2;
      f.out.group.pivotY = (y0 + y1) / 2;
      f.out.group.z = H * 1.05 * e;
      f.out.group.x = side * p.viewport.width * 0.35 * e;
      f.out.group.opacity = 1 - smooth(span01(p.progress, 0.4, 0.95));
      if (p.progress >= 1) f.out.group.opacity = 0;
    }
    const a = easeOut3(span01(p.progress, 0.15, 1));
    f.in.group.z = -H * 0.9 * (1 - a);
  },
};

export const journeyMeta: TransitionMeta = {
  label: 'Kamera yolculuğu',
  bestFor: ['chorus', 'bridge', 'verse'],
  energy: [0.3, 1],
  isBig: false,
  families: ['cinematic', 'neon', 'kinetic', 'dreamy'],
  directions: ['in'],
  cameraModes: ['journey'],
  durationBeats: 1.5,
  transition: { lead: 0.5 },
  transitionUse: { at: 'any' },
};
