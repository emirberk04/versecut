// "İtme" (push) — the new line arrives from one side and shoves the old one off the other, the
// two moving as one rigid strip (a push in a film cut / Spider-Verse panel push). For quick,
// rhythmic line changes. A short directional blur at the middle sells the speed.
import { dirVec, easeInOut3, smooth, span01, type Transition, type TransitionMeta, type TransitionWord } from './types';

export const push: Transition = {
  apply(f, p) {
    const [dx, dy] = dirVec(p.direction);
    const axis = dx !== 0 ? p.viewport.width : p.viewport.height;
    // far enough that the out-line's far edge clears the screen
    const ext = (l: typeof f.in | null) => (l ? (dx !== 0 ? l.bounds[2] - l.bounds[0] : l.bounds[3] - l.bounds[1]) : 0);
    const dist = axis * 0.5 + Math.max(ext(f.out), ext(f.in)) * 0.5 + axis * 0.08;
    const e = easeInOut3(p.progress);
    const blur = 9 * Math.sin(Math.PI * p.progress) * (0.4 + 0.6 * p.intensity);
    const smear = (w: TransitionWord) => { if (w.visible && blur > 0.05) w.target.pose.blur = Math.max(w.target.pose.blur, blur); };
    if (f.out) {
      f.out.group.x = dx * dist * e;
      f.out.group.y = dy * dist * e;
      f.out.group.opacity = 1 - smooth(span01(p.progress, 0.85, 1));
      f.out.words.forEach(smear);
    }
    f.in.group.x = -dx * dist * (1 - e);
    f.in.group.y = -dy * dist * (1 - e);
    if (p.progress < 1) f.in.words.forEach(smear);
  },
};

export const pushMeta: TransitionMeta = {
  label: 'İtme',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.35, 1],
  isBig: false,
  families: ['kinetic', 'raw', 'neon'],
  directions: ['up', 'left', 'right', 'down'],
  cameraModes: ['static', 'track'],
  durationBeats: 1,
  transition: { lead: 0.5, ownsEntrance: true },
  transitionUse: { at: 'any', fast: 1.6, otherwise: 0.8 },
};
