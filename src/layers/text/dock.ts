// The docked column of accumulate-then-clear (docs C1 / T11): where a finished line is set down
// while the block goes on. Pure: shared by the transition (stack-to-poster flies the line there)
// and the TextLayer (which keeps it standing). The new lines are laid out in the part of the
// frame the column leaves free (`dockViewport`), so nothing ever overlaps.

/** the column: share of the viewport width / its left margin */
export const DOCK_WIDTH = 0.22;
const DOCK_LEFT = 0.07;
/** share of the width the sung line gives up on the left */
export const DOCK_RESERVE = 0.31;
const ROW_H = 0.15;
const ROW_GAP = 0.035;
const TOP = 0.38;
/** a docked line never reads larger than this share of its own size (it is the past) */
const MAX_SCALE = 0.4;
export const DOCK_OPACITY = 0.5;

export interface DockRow {
  row: number;
}

/** Line transform target (pivot = the line's own centre) of a line with rest bounds `b`. */
export function dockPlace(b: readonly number[], row: number, view: { width: number; height: number }): { x: number; y: number; scale: number } {
  const w = Math.max(1, b[2] - b[0]), h = Math.max(1, b[3] - b[1]);
  const scale = Math.min(MAX_SCALE, (DOCK_WIDTH * view.width) / w, (ROW_H * view.height) / h);
  const x = -view.width / 2 + DOCK_LEFT * view.width + (w * scale) / 2;
  // rows hang from the top on a fixed grid, each line at the top of its row
  const y = view.height * (TOP - row * (ROW_H + ROW_GAP)) - (h * scale) / 2;
  return { x, y, scale };
}

/** Layout viewport of a line sung next to the column, and how far right its result is shifted. */
export function dockViewport(view: { width: number; height: number }): { width: number; height: number; shift: number } {
  return { width: view.width * (1 - DOCK_RESERVE), height: view.height, shift: (view.width * DOCK_RESERVE) / 2 };
}
