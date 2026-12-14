// "Çubuk taşıma" (bars-carry) — Saul Bass's bars (The Man with the Golden Arm, North by
// Northwest; docs T3): four flat bars of uneven height shoot across the picture from one edge,
// one after another, close over the old line and push it along; behind them the new line is
// already set, and they run out of the far side uncovering it. A graphic wipe with the weight of
// cut paper: no fade anywhere. Bars are f.bars (line space of the in-line, drawn by the
// TextLayer in the plate colour) and cover the union of both lines while the swap happens.
import { clamp01, easeInOut3, hash01, span01, type Transition, type TransitionMeta } from './types';

const N = 4;
/** the swap: every bar covers the band between these progresses */
const COVERED: [number, number] = [0.42, 0.52];
/** how far apart the bars start: the wall is closed for a moment only */
const STAGGER = 0.17;
/** four sheets of paper, not one wall: share of the dark ground in each bar's ink */
const TONES = [0, 0.34, 0.14, 0.5];
const PAD = 0.05; // × viewport height
const easeIn3 = (t: number) => t * t * t;

/** uneven bar edges 0..1, top → bottom (N + 1 values), deterministic */
export function barEdges(seed: number): number[] {
  const h = Array.from({ length: N }, (_, i) => 0.55 + hash01(seed, i, 3) * 0.9);
  const sum = h.reduce((a, b) => a + b, 0);
  const out = [0];
  for (const v of h) out.push(out[out.length - 1] + v / sum);
  out[N] = 1;
  return out;
}

export const barsCarry: Transition = {
  apply(f, p) {
    const { progress } = p;
    const out = f.out;
    const left = p.direction === 'left';
    const { width: W, height: H } = p.viewport;
    const swap = (COVERED[0] + COVERED[1]) / 2;
    if (progress < 1) {
      if (progress < swap) f.in.group.opacity = 0;
      const ob = out?.bounds ?? f.in.bounds;
      const y0 = Math.min(ob[1], f.in.bounds[1]) - H * PAD;
      const y1 = Math.max(ob[3], f.in.bounds[3]) + H * PAD;
      // run past the frame on both sides, also for a line larger than the frame
      const reach = Math.max(W * 0.56, Math.abs(Math.min(ob[0], f.in.bounds[0])), Math.abs(Math.max(ob[2], f.in.bounds[2]))) + H * 0.04;
      const edges = barEdges(p.seed);
      if (progress > 0) {
        f.bars = [];
        for (let i = 0; i < N; i++) {
          const d = STAGGER * hash01(p.seed, i, 9);
          const inK = easeInOut3(span01(progress, d, COVERED[0] - (STAGGER - d) * 0.35));
          const outK = easeInOut3(span01(progress, COVERED[1] + d, 0.82 + d));
          const a = -reach + 2 * reach * outK;
          const b = -reach + 2 * reach * inK;
          if (b - a < 1) continue;
          const yb = y1 - (y1 - y0) * edges[i + 1];
          const yt = y1 - (y1 - y0) * edges[i];
          // half a unit of overlap: no hairline of text between two bars
          f.bars.push({ rect: left ? [-b, yb - 0.5, -a, yt + 0.5] : [a, yb - 0.5, b, yt + 0.5], opacity: 1, tone: TONES[i] });
        }
      }
    }
    if (out) {
      // the bars take the old line with them
      out.group.x = (left ? -1 : 1) * H * 0.16 * easeIn3(clamp01(progress / swap));
      if (progress >= swap) out.group.opacity = 0;
    }
  },
};

export const barsCarryMeta: TransitionMeta = {
  label: 'Çubuk taşıma',
  weight: 1.6,
  bestFor: ['verse', 'chorus', 'bridge', 'outro'],
  energy: [0.2, 0.95],
  isBig: false,
  families: ['cinematic', 'editorial'],
  directions: ['right', 'left'],
  cameraModes: ['static'],
  durationBeats: 2,
  transition: { lead: 0.75, ownsEntrance: true },
  transitionUse: { at: 'block', chorusEntry: 1.4, verseEnd: 1.3, otherwise: 1 },
};
