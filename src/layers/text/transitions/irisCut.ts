// "İris kapanışı" (iris-cut) — the silent film's iris out / iris in (Griffith, Murnau; Binder's
// gun barrel; docs T6): the picture closes in a circle on the old line's hero word, stays dark
// for a breath, and opens from the new line's hero. It is the whole picture that closes (scene,
// drawings and words), so it draws f.mask 'iris', an opaque field with a hard round hole.
import { easeInOut3, easeOut3, span01, type Transition, type TransitionMeta, type TransitionWord } from './types';

const CLOSE = 0.44;
const OPEN = 0.5;

export const irisCut: Transition = {
  apply(f, p) {
    if (p.progress <= 0) { f.in.group.opacity = 0; return; }
    if (p.progress >= 1) { if (f.out) f.out.group.opacity = 0; return; }
    const dark = p.progress >= (CLOSE + OPEN) / 2;
    const line = dark || !f.out ? f.in : f.out;
    const w: TransitionWord = line.words[line.hero] ?? line.words[0];
    const full = Math.hypot(p.viewport.width, p.viewport.height) * 0.5 + Math.hypot(w.x, w.y) + p.viewport.height * 0.1;
    let r: number;
    if (!dark) {
      // closes onto the word, rests on it an instant, then shuts
      const hold = Math.hypot(w.halfW, w.halfH) * 1.12;
      const a = easeInOut3(span01(p.progress, 0, CLOSE * 0.72));
      r = hold + (full - hold) * (1 - a);
      r *= 1 - easeInOut3(span01(p.progress, CLOSE * 0.8, CLOSE));
    } else r = full * (1 - (1 - easeOut3(span01(p.progress, OPEN, 1))) ** 0.8);
    f.mask = { kind: 'iris', x: w.x, y: w.y, r, seed: p.seed, dir: 1 };
    if (f.out && dark) f.out.group.opacity = 0;
    if (!dark) f.in.group.opacity = 0;
  },
};

export const irisCutMeta: TransitionMeta = {
  label: 'İris kapanışı',
  weight: 1.8,
  bestFor: ['bridge', 'outro', 'verse', 'chorus'],
  energy: [0, 0.75],
  isBig: true,
  families: ['cinematic'],
  directions: ['in'],
  cameraModes: ['static'],
  durationBeats: 2.5,
  transition: { lead: 0.7, ownsEntrance: true },
  transitionUse: { at: 'block', otherwise: 1 },
};
