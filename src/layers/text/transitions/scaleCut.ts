// "Ölçek kesmesi" (scale-cut) — the shock cut of scale (Godard's intertitles, Barbara Kruger;
// docs T13): the old line is tiny, the next one fills the frame, one hard cut between them. The
// contrast is the composition's (PlanBuilder sets the line before it as a small caption); the
// transition only adds the held breath: the small line draws back a hair, then the cut, and the
// big line lands 5 % large and settles.
import { boundsCentre, easeIn3, easeOutExpo, span01, type Transition, type TransitionMeta } from './types';

export const SCALE_CUT_AT = 0.5;

export const scaleCut: Transition = {
  apply(f, p) {
    if (f.out) {
      const g = f.out.group;
      [g.pivotX, g.pivotY] = p.progress > 0 ? boundsCentre(f.out.bounds) : [0, 0];
      g.scale = 1 - 0.08 * easeIn3(span01(p.progress, 0, SCALE_CUT_AT));
      if (p.progress >= SCALE_CUT_AT) g.opacity = 0;
    }
    if (p.progress >= 1) return;
    const g = f.in.group;
    if (p.progress < SCALE_CUT_AT) { g.opacity = 0; return; }
    g.scale = 1 + 0.05 * (1 - easeOutExpo(span01(p.progress, SCALE_CUT_AT, 1)));
  },
};

export const scaleCutMeta: TransitionMeta = {
  label: 'Ölçek kesmesi',
  weight: 2,
  bestFor: ['chorus', 'bridge'],
  energy: [0.2, 1],
  isBig: false,
  families: ['editorial', 'raw', 'kinetic', 'cinematic'],
  directions: ['in'],
  cameraModes: ['static'],
  durationBeats: 1,
  transition: { lead: 0.5, ownsEntrance: true },
  transitionUse: { at: 'block', chorusEntry: 1.6, verseEnd: 1.2, otherwise: 0.8 },
};
