// "Kelime eşleme" (match-cut) — the graphic match of film editing (Kubrick's bone → satellite;
// docs T2): two neighbouring lines share a word (the same word, or two words of one concept
// family). Everything else is cut on the spot, the shared word stays on the screen and glides to
// the place and size it has in the new line; the other new words then come in by themselves as
// they are sung. The one object the eye was on never disappears, so the cut is invisible.
// The same word in the same face is one continuous object; with another face (or another word of
// the family) the swap is a cut in the middle of the glide, both at the same place and height.
//   params.match = [word in the out-line, word in the in-line] (PlanBuilder findMatch)
import { easeInOut3, span01, toWordOffset, type Transition, type TransitionMeta, type TransitionWord } from './types';

export const MATCH_SWAP = 0.5;

/** pose `w` as if it stood at (x, y) with `k` × its rest size and `rot` more turn */
function carry(w: TransitionWord, x: number, y: number, k: number, rot: number): void {
  const pose = w.target.pose;
  // the pose scales about the word's anchor: keep the visual centre on (x, y)
  const [bx, by] = [(w.target.bounds[0] + w.target.bounds[2]) / 2, (w.target.bounds[1] + w.target.bounds[3]) / 2];
  const c = Math.cos(rot), s = Math.sin(rot);
  const [dx, dy] = toWordOffset(w, x - w.x, y - w.y);
  pose.x += dx + bx - (bx * c - by * s) * k;
  pose.y += dy + by - (bx * s + by * c) * k;
  pose.scaleX *= k;
  pose.scaleY *= k;
  pose.rotZ += rot;
}

export const matchCut: Transition = {
  apply(f, p) {
    if (p.progress <= 0) { for (const w of f.in.words) if (f.in.words.indexOf(w) === p.match?.[1]) w.target.pose.opacity = 0; return; }
    if (p.progress >= 1) { if (f.out) f.out.group.opacity = 0; return; }
    const a = f.out && p.match ? f.out.words[p.match[0]] : undefined;
    const b = p.match ? f.in.words[p.match[1]] : undefined;
    if (!f.out || !a || !b) { // nothing to carry: a plain cut
      if (f.out && p.progress >= MATCH_SWAP) f.out.group.opacity = 0;
      return;
    }
    for (const w of f.out.words) if (w !== a) w.target.pose.opacity = 0;
    // the rest of the new line waits until the word has nearly landed: one thing moves, alone
    const rest = span01(p.progress, 0.62, 0.95);
    for (const w of f.in.words) if (w !== b) w.target.pose.opacity *= rest;
    const e = easeInOut3(p.progress);
    const x = a.x + (b.x - a.x) * e;
    const y = a.y + (b.y - a.y) * e;
    // same text: match the width (the same letters), else the height
    const same = a.target.text.toLowerCase() === b.target.text.toLowerCase();
    const r = Math.max(0.05, same ? b.halfW / Math.max(1e-3, a.halfW) : b.halfH / Math.max(1e-3, a.halfH));
    const size = r ** e; // × the out-word's size, geometric: an even zoom
    const turn = b.rotation - a.rotation;
    if (p.progress < MATCH_SWAP) {
      carry(a, x, y, size, turn * e);
      b.target.pose.opacity = 0;
    } else {
      a.target.pose.opacity = 0;
      carry(b, x, y, size / r, -turn * (1 - e));
    }
  },
};

export const matchCutMeta: TransitionMeta = {
  label: 'Kelime eşleme',
  bestFor: ['verse', 'chorus', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  families: ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'], // every kit: editing, not style
  directions: ['in'],
  cameraModes: ['static', 'track'],
  durationBeats: 0.75,
  transition: { lead: 0.98 },
  transitionUse: { at: 'any', otherwise: 1 },
};
