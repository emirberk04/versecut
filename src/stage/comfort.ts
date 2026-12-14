// Live comfort state of the engine (package 6A) — written by main.ts every frame from the
// style store (src/style/store.ts settings + calm()), read by the layers. Like liveQuality
// (./qualityState.ts) it is a plain module singleton: layers stay independent of the UI store.
//
//   calm       0..1 EASED calm-mode level: the toggle (setting or macOS Reduce Motion) glides in
//              over CALM_EASE_SEC, so nothing pops; layers scale their violent parts by (1 − calm)
//   flashLimit the WCAG 2.3.1 flash governor is active (src/director/flashGovernor.ts)
//   textScale  lyric size multiplier 0.8…1.3 (layouts; never crops — src/layers/text/layouts/scale.ts)

export const CALM_EASE_SEC = 0.6;
export const TEXT_SCALE_RANGE: readonly [number, number] = [0.8, 1.3];

export interface ComfortState {
  calm: number;
  /** the calm target (the setting itself) */
  calmOn: boolean;
  flashLimit: boolean;
  textScale: number;
  /** bumps when textScale changes (layers re-layout) */
  version: number;
}

export const liveComfort: ComfortState = { calm: 0, calmOn: false, flashLimit: true, textScale: 1, version: 0 };

/** One step of the eased calm level towards its target (wall-clock dt, seconds). Pure. */
export function easeCalm(current: number, on: boolean, dt: number): number {
  const target = on ? 1 : 0;
  if (dt <= 0) return current;
  const step = dt / CALM_EASE_SEC;
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** Smoothstep of the linear calm level (what the layers use). */
export function calmCurve(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

export function clampTextScale(s: number): number {
  return Number.isFinite(s) ? Math.min(TEXT_SCALE_RANGE[1], Math.max(TEXT_SCALE_RANGE[0], s)) : 1;
}

/** main.ts: apply this frame's settings. Returns true when the text scale changed. */
export function updateComfort(next: { calmOn: boolean; flashLimit: boolean; textScale: number }, dt: number, snap = false): boolean {
  const c = liveComfort;
  c.calmOn = next.calmOn;
  c.flashLimit = next.flashLimit;
  // keep the linear level internally; expose the eased curve
  linear = snap ? (next.calmOn ? 1 : 0) : easeCalm(linear, next.calmOn, dt);
  c.calm = calmCurve(linear);
  const ts = clampTextScale(next.textScale);
  if (ts !== c.textScale) {
    c.textScale = ts;
    c.version++;
    return true;
  }
  return false;
}

let linear = 0;
