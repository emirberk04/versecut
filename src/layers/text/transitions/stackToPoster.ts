// "Afişe birikme" (stack-to-poster, docs T11 + C1) — before a chorus the sung lines are not
// thrown away: each one is set down, small, under the one before it in a column at the left
// margin, like a bill being typeset line by line, while the next line is sung in the open space
// beside it (PlanLine.dock gives the line its row and keeps the new lines out of the column).
// On the chorus' first beat the whole column is gone in one cut: the empty frame is the drop.
// The TextLayer keeps the docked lines standing after the window (frame.docked).
import { dockPlace, DOCK_OPACITY } from '../dock';
import { easeInOut3, smooth, span01, type Transition, type TransitionMeta } from './types';

export const stackToPoster: Transition = {
  apply(f, p) {
    const out = f.out;
    if (!out) return;
    if (p.progress >= 1) { out.group.opacity = 0; return; } // from here the docked copy stands in
    if (p.progress <= 0) return;
    const g = out.group;
    if (p.dock === undefined) { g.opacity = 1 - smooth(span01(p.progress, 0, 0.6)); return; }
    const to = dockPlace(out.bounds, p.dock, p.viewport);
    const e = easeInOut3(p.progress);
    g.pivotX = (out.bounds[0] + out.bounds[2]) / 2;
    g.pivotY = (out.bounds[1] + out.bounds[3]) / 2;
    g.x = (to.x - g.pivotX) * e;
    g.y = (to.y - g.pivotY) * e;
    g.scale = to.scale ** e;
    g.opacity = 1 + (DOCK_OPACITY - 1) * e;
  },
};

export const stackToPosterMeta: TransitionMeta = {
  label: 'Afişe birikme',
  bestFor: ['verse', 'bridge'],
  energy: [0, 1],
  isBig: false,
  families: ['editorial', 'raw'],
  directions: ['left'],
  cameraModes: ['static'],
  durationBeats: 1,
  transition: { lead: 0.98 },
  transitionUse: { at: 'within', otherwise: 0 }, // only where the plan sets up the column (choreography.ts)
};
