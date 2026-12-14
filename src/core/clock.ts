// The wall clock the picture runs on. Live it is performance.now(); while a clip is rendered
// offline (package 10, src/export) the exporter sets a virtual time that advances one output
// frame at a time, so everything a layer eases on the wall clock (palette and look crossfades,
// film grain, paused camera springs) is rendered exactly as it would have played — however long
// a frame takes to draw. Only code that DRAWS reads this; capture, now-playing and UI timing stay
// on the real clock.
//
// The clock never jumps: when the virtual time is released, the real clock continues from where
// the virtual one stopped (an offset is kept), so no layer sees a negative or huge step.

let virtualMs: number | null = null;
let offsetMs = 0;

/** ms, like performance.now() (plus a constant after an offline render) */
export function wallNow(): number {
  return virtualMs ?? performance.now() + offsetMs;
}

/** Offline rendering: freeze the drawing clock at `ms` (a value at or after wallNow()). */
export function setVirtualClock(ms: number): void {
  virtualMs = ms;
}

/** Back to the running clock, continuing from the virtual time. */
export function releaseVirtualClock(): void {
  if (virtualMs === null) return;
  offsetMs = virtualMs - performance.now();
  virtualMs = null;
}

export function isVirtualClock(): boolean {
  return virtualMs !== null;
}
