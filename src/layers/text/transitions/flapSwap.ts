// "Yapraklı tabela" (flap-swap) — the Solari split-flap board (docs T5): the letters flip over in
// place, a ripple running across the board, and land as the letters of the next line with the
// small hard bounce of a flap hitting its stop. Only between two lines that are set alike
// (PlanBuilder: same composition, similar length), so a letter turns into a letter.
// Rotation is around each letter's own horizontal axis (real 3D, no squash of the letterform).
import { easeIn3, easeOut3, hash01, span01, type Transition, type TransitionLine, type TransitionMeta } from './types';

const FLIP = 0.3;
const SPREAD = 1 - FLIP;

/** start of the flip at line position x (0..1 across both lines), with a hair of mechanical jitter */
function startOf(x: number, b: [number, number], seed: number, i: number): number {
  const u = Math.min(1, Math.max(0, (x - b[0]) / Math.max(1, b[1] - b[0])));
  return Math.min(SPREAD, SPREAD * (0.88 * u + 0.12 * hash01(seed, i, 5)));
}

function eachLetter(l: TransitionLine, cb: (pose: { rotX: number; opacity: number; whiten: number }, x: number, i: number) => void): void {
  let i = 0;
  for (const w of l.words) {
    if (w.glyphs) for (const g of w.glyphs) cb(g.pose, g.x, i++);
    else cb(w.target.pose, w.x, i++);
  }
}

export const flapSwap: Transition = {
  apply(f, p) {
    const ob = f.out?.bounds ?? f.in.bounds;
    const span: [number, number] = [Math.min(ob[0], f.in.bounds[0]), Math.max(ob[2], f.in.bounds[2])];
    if (p.direction === 'left') span.reverse();
    const at = (x: number, i: number) => {
      const u = span[0] <= span[1] ? startOf(x, span, p.seed, i) : startOf(-x, [-span[0], -span[1]], p.seed, i);
      return span01(p.progress, u, u + FLIP);
    };
    if (f.out) {
      eachLetter(f.out, (pose, x, i) => {
        const k = at(x, i);
        if (k <= 0) return;
        if (k >= 0.45) pose.opacity = 0;
        else pose.rotX -= easeIn3(k / 0.45) * (Math.PI / 2);
      });
      if (p.progress >= 1) f.out.group.opacity = 0;
    }
    if (p.progress >= 1) return;
    eachLetter(f.in, (pose, x, i) => {
      const k = at(x, i);
      if (k < 0.45) { pose.opacity = 0; return; }
      const e = easeOut3(span01(k, 0.45, 0.8));
      // the flap hits its stop and gives once (≤ 7°)
      const b = span01(k, 0.8, 1);
      pose.rotX += (Math.PI / 2) * (1 - e) - 0.12 * Math.sin(Math.PI * b) * (1 - b);
    });
  },
};

export const flapSwapMeta: TransitionMeta = {
  label: 'Yapraklı tabela',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.15, 0.9],
  isBig: false,
  families: ['editorial', 'kinetic', 'neon'],
  directions: ['right'],
  cameraModes: ['static', 'track'],
  durationBeats: 1.5,
  transition: { lead: 0.7, ownsEntrance: true, perGlyph: true },
  transitionUse: { at: 'within', repeat: 3, otherwise: 1 },
};
