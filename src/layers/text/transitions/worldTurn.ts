// "Dünya dönüşü" (world turn) — the whole world turns 90°: the camera rolls (Director
// frame.worldRoll, eased) and the next line is already written on the new "floor" (its own
// DirectorLine.worldRoll), so it reads level when the turn lands — and every line after it stays
// in the turned world (backgrounds and decor turn with it) until the next turn. The old line
// rides the turn and dims away. For section changes and drops; a big move; may run across a
// breath (then only the camera and the background turn while the screen is empty).
import { easeOut3, smooth, span01, type Transition, type TransitionMeta } from './types';

export const worldTurn: Transition = {
  apply(f, p) {
    if (f.out) {
      const [x0, y0, x1, y1] = f.out.bounds;
      f.out.group.pivotX = (x0 + x1) / 2;
      f.out.group.pivotY = (y0 + y1) / 2;
      f.out.group.scale = 1 - 0.12 * smooth(span01(p.progress, 0, 0.8));
      f.out.group.opacity = 1 - smooth(span01(p.progress, 0.3, 0.8));
    }
    // the new floor settles under the eye as the turn lands
    const a = easeOut3(span01(p.progress, 0.35, 1));
    const [x0, y0, x1, y1] = f.in.bounds;
    f.in.group.pivotX = (x0 + x1) / 2;
    f.in.group.pivotY = (y0 + y1) / 2;
    f.in.group.scale = 0.9 + 0.1 * a;
  },
};

export const worldTurnMeta: TransitionMeta = {
  label: 'Dünya dönüşü',
  weight: 0.55,
  bestFor: ['chorus', 'bridge'],
  energy: [0.45, 1],
  isBig: true,
  families: ['kinetic', 'raw', 'neon'],
  directions: ['left', 'right'],
  cameraModes: ['static', 'track'],
  durationBeats: 2,
  transition: { lead: 0.6, acrossBreath: true, turnDeg: 90 },
  transitionUse: { at: 'block', chorusEntry: 1.6, drop: 1.4, otherwise: 0.5 },
};
