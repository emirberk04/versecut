// "İçinden geçme" (fly through a letter) — the camera dives into the counter of a letter of the
// old line (O, 0, D, Q, a, e…): the line scales up around the counter until the hole fills the
// frame, and the new line is already there inside it, settling as the old ink clears. A classic
// of title design (the counter as a doorway); for chorus entries. A big move.
import { easeIn3, easeOut3, smooth, span01, type Transition, type TransitionLine, type TransitionMeta } from './types';

/** letters with a usable counter, best first */
const COUNTERS = 'O0QDoQqpdbaegBPRA69@8'.split('');

/** line-space pivot: the counter of the best letter (hero word first), else the hero's centre */
export function counterPivot(line: TransitionLine): [number, number] {
  let best: [number, number] | null = null;
  let bestRank = Infinity;
  const order = line.hero >= 0 ? [line.hero, ...line.words.keys()] : [...line.words.keys()];
  for (const wi of order) {
    const w = line.words[wi];
    if (!w || !w.visible) continue;
    [...w.target.text].forEach((ch, i) => {
      const r = COUNTERS.indexOf(ch);
      const rank = r < 0 ? Infinity : r + (wi === line.hero ? 0 : 20);
      if (rank < bestRank && w.letters[i]) { bestRank = rank; best = w.letters[i]; }
    });
  }
  if (best) return best;
  const h = line.words[line.hero] ?? line.words[0];
  return h ? [h.x, h.y] : [0, 0];
}

const MAX_SCALE = 70;

export const flyThrough: Transition = {
  apply(f, p) {
    if (f.out) {
      const [px, py] = counterPivot(f.out);
      const e = easeIn3(span01(p.progress, 0, 0.85));
      f.out.group.pivotX = px;
      f.out.group.pivotY = py;
      // the pivot also drifts to the screen centre so the hole ends up framing the shot
      f.out.group.x = -px * smooth(e);
      f.out.group.y = -py * smooth(e);
      f.out.group.scale = MAX_SCALE ** e;
      f.out.group.front = true;
      f.out.group.opacity = 1 - smooth(span01(p.progress, 0.82, 1));
    }
    // the new line shows only once the hole is wide open (small, so it reads INSIDE the counter,
    // not across the letter's stroke), then grows to rest as the old ink clears
    const a = easeOut3(span01(p.progress, 0.72, 1));
    const [x0, y0, x1, y1] = f.in.bounds;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    f.in.group.pivotX = cx;
    f.in.group.pivotY = cy;
    // centred in the hole (the pivot drifted to the frame centre), then glides to its own place
    f.in.group.x = -cx * (1 - a);
    f.in.group.y = -cy * (1 - a);
    f.in.group.scale = 0.4 + 0.6 * a;
    f.in.group.opacity = smooth(span01(p.progress, 0.5, 0.75));
  },
};

export const flyThroughMeta: TransitionMeta = {
  label: 'İçinden geçme',
  weight: 2,
  bestFor: ['chorus'],
  energy: [0.5, 1],
  isBig: true,
  families: ['cinematic', 'neon', 'kinetic'],
  directions: ['in'],
  cameraModes: ['static'],
  durationBeats: 1.5,
  transition: { lead: 0.75, ownsEntrance: true },
  transitionUse: { at: 'block', chorusEntry: 2.5, otherwise: 0 },
};
