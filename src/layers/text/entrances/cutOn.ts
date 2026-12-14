// "Kesme" (cut-on / cut-off) — the reduction language (docs/genisletme-hareket.md E1; Ye's "ye"
// lyric videos, Yeezus / Donda, Godard's hard cuts): the word is simply THERE on the frame it is
// sung, whole — no motion, no fade, no blur, no hero settle. The exit is the same: gone in one
// frame. Editing is cutting; when the type does not move, the weight of the line moves to the
// words themselves and the audio carries the beat.
//   intensity / direction: unused on purpose (a cut has no size)
// Usage rules (PlanBuilder, src/plan/motionRules.ts): raw / editorial verses, sparse in cinematic,
// at most half the lines of a block — never sprinkled into a kinetic song.
import type { Entrance, EntranceMeta } from './types';

export const cutOn: Entrance = {
  apply(target, progress) {
    // anything after the first instant is the word at rest; 0 = not there yet
    if (progress <= 0) target.pose.opacity = 0;
  },
};

export const cutOnMeta: EntranceMeta = {
  label: 'Kesme',
  bestFor: ['verse', 'bridge', 'intro', 'outro'],
  energy: [0, 1],
  isBig: false,
  role: 'any',
  // the hero is cut on like every other word: no generic settle scale
  ownsScale: true,
  directions: ['in'],
  families: ['raw', 'editorial', 'cinematic'],
};
