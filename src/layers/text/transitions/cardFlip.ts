// "Kart çevirme" (card flip) — the line is printed on a card; the card turns over on its
// vertical axis and the next line is on its back. A question / answer pair ("Who…?" → "…").
// The turn falls in (ease in) to edge-on, the back lands with a small overshoot.
import { easeIn3, span01, type Transition, type TransitionMeta } from './types';

const backOut = (t: number) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };

export const cardFlip: Transition = {
  apply(f, p) {
    const sgn = p.direction === 'left' ? -1 : 1;
    const lift = p.progress >= 1 ? 0 : p.viewport.height * 0.06 * Math.sin(Math.PI * p.progress);
    if (f.out) {
      const a = easeIn3(span01(p.progress, 0, 0.5));
      const [x0, y0, x1, y1] = f.out.bounds;
      f.out.group.pivotX = (x0 + x1) / 2;
      f.out.group.pivotY = (y0 + y1) / 2;
      f.out.group.rotY = sgn * (Math.PI / 2) * a;
      f.out.group.z = lift;
      f.out.group.opacity = p.progress < 0.5 ? 1 : 0;
    }
    const b = backOut(span01(p.progress, 0.5, 1));
    const [x0, y0, x1, y1] = f.in.bounds;
    f.in.group.pivotX = (x0 + x1) / 2;
    f.in.group.pivotY = (y0 + y1) / 2;
    f.in.group.rotY = p.progress < 1 ? -sgn * (Math.PI / 2) * (1 - b) : 0;
    f.in.group.z = lift;
    f.in.group.opacity = p.progress >= 0.5 ? 1 : 0;
  },
};

export const cardFlipMeta: TransitionMeta = {
  label: 'Kart çevirme',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.2, 0.9],
  isBig: false,
  families: ['editorial', 'kinetic'],
  directions: ['left', 'right'],
  cameraModes: ['static', 'track'],
  durationBeats: 1,
  transition: { lead: 0.5, ownsEntrance: true },
  transitionUse: { at: 'any', question: 5, repeat: 1.3, otherwise: 0.4 },
};
