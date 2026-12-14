// "Soru / cevap" (call-response, docs C7) — the question does not leave when the answer comes:
// it steps back to a small line above (or under) the place of the answer and waits there, faint,
// while the answer is sung into the open space; then it goes. Both are read together for a
// moment, like two people in one frame. Nothing overlaps: the question takes only the room the
// answer leaves; where there is none it simply fades.
import { easeInOut3, smooth, span01, type Transition, type TransitionMeta } from './types';

const ASIDE = 0.46;
const WAIT_OPACITY = 0.5;
const MAX_SCALE = 0.42;

/** where the question waits: a line transform target, or null when the answer fills the frame */
export function askPlace(out: readonly number[], inn: readonly number[], view: { width: number; height: number }): { x: number; y: number; scale: number } | null {
  const H = view.height;
  const top = H / 2 - H * 0.07 - inn[3];
  const bottom = inn[1] + H / 2 - H * 0.07;
  const above = top >= bottom;
  const room = Math.max(top, bottom) - H * 0.05;
  const w = out[2] - out[0], h = out[3] - out[1];
  const scale = Math.min(MAX_SCALE, (room * 0.9) / Math.max(1, h), (view.width * 0.5) / Math.max(1, w));
  if (room < H * 0.05 || scale < 0.14) return null;
  const left = Math.max(-view.width * 0.44, Math.min(inn[0], view.width * 0.44 - w * scale));
  const cy = above ? inn[3] + H * 0.05 + (h * scale) / 2 : inn[1] - H * 0.05 - (h * scale) / 2;
  return { x: left + (w * scale) / 2, y: cy, scale };
}

export const callResponse: Transition = {
  apply(f, p) {
    const out = f.out;
    if (!out) return;
    if (p.progress >= 1) { out.group.opacity = 0; return; }
    if (p.progress <= 0) return;
    const g = out.group;
    const to = askPlace(out.bounds, f.in.bounds, p.viewport);
    if (!to) { g.opacity = 1 - smooth(span01(p.progress, 0, 0.3)); return; }
    const e = easeInOut3(span01(p.progress, 0, ASIDE));
    const cx = (out.bounds[0] + out.bounds[2]) / 2, cy = (out.bounds[1] + out.bounds[3]) / 2;
    g.pivotX = cx; g.pivotY = cy;
    g.x = (to.x - cx) * e;
    g.y = (to.y - cy) * e;
    g.scale = to.scale ** e;
    g.opacity = (1 - (1 - WAIT_OPACITY) * e) * (1 - smooth(span01(p.progress, 0.86, 1)));
  },
};

export const callResponseMeta: TransitionMeta = {
  label: 'Soru / cevap',
  bestFor: ['verse', 'chorus', 'bridge', 'intro', 'outro'],
  energy: [0, 0.8],
  isBig: false,
  families: ['editorial', 'cinematic', 'dreamy', 'raw'],
  directions: ['up'],
  cameraModes: ['static', 'track'],
  durationBeats: 4,
  transition: { lead: 0.46 },
  transitionUse: { at: 'any', question: 6, otherwise: 0 },
};
