// Adaptive quality governor (package 5) — pure logic, no three.js / DOM.
//
// It watches the frame intervals and walks a fixed LADDER of settings: down when frames are
// being missed because the frame costs too much, back up when there is headroom again. Only
// resolutions and sample counts move; nothing a song's deterministic plan decided (scene, look,
// material, motion) ever changes.
//
// Under vsync an interval only says "made it" or "missed", and WKWebView has no GPU timer
// queries. So intervals raise the question and a COST PROBE answers it: the Stage draws a few
// frames with the GPU forced to finish and reports the median real cost of a frame (reportCost).
//   down  the share of late frames in a WINDOW is over `downLate` for `downWindows` windows in
//         a row (one window when it is over `downLateHard`) → probe. Cost ≥ `downCost` × the
//         target period → one step down. A low cost means the frames are late for a reason
//         quality cannot fix (WebKit's 30 fps cap in Low Power Mode, another app, the
//         compositor): the level stays, and a steady slow cadence becomes the new target.
//   up    after `upCleanSec` of clean windows → probe. Cost ≤ `upCost` × the target → one step
//         up, else wait again. A step up that has to be taken back within `probeSec` doubles
//         the wait (up to `upCleanMaxSec`): no oscillation around a level that does not hold.
//   hold  after every change `settleSec` of frames are ignored (the change itself reallocates
//         buffers), and so are stalls (tab hidden, song change, seek): see `pause()`.
// The Stage applies a wanted level at a quiet moment (a breath, a section change) when it can —
// see applyDelaySec — so the step itself does not pop.
// Debug: `&quality=auto|high|medium|low` (fixed tiers do not adapt), shown in the perf overlay.

export interface QualitySettings {
  /** MSAA samples of the scene buffer */
  msaa: 0 | 2 | 4;
  /** bloom chain resolution relative to the drawing buffer (mip levels follow, the widest radius stays) */
  bloomScale: number;
  /** disc-blur taps of the lens effect (Pro-Mist halation, rack-focus defocus) */
  lensTaps: 12 | 8 | 5;
  /** background base-field render target resolution, relative to each scene's own */
  bgScale: number;
  /** soft halo (troika outline pass) of text materials on non-hero words */
  wordHalo: boolean;
  /** share of background particle / motif instances drawn */
  particles: number;
  /** device pixel ratio cap */
  pixelRatio: number;
}

/**
 * The ladder, best first. Order = cheapest to give up first (measured on an M5 Pro at 4K, see
 * CLAUDE.md "Paket 5"): each step changes one or two things.
 */
export const LADDER: readonly QualitySettings[] = [
  { msaa: 4, bloomScale: 0.5, lensTaps: 12, bgScale: 1, wordHalo: true, particles: 1, pixelRatio: 2 },
  { msaa: 2, bloomScale: 0.5, lensTaps: 12, bgScale: 1, wordHalo: true, particles: 1, pixelRatio: 2 },
  { msaa: 2, bloomScale: 0.5, lensTaps: 8, bgScale: 0.8, wordHalo: true, particles: 1, pixelRatio: 2 },
  { msaa: 2, bloomScale: 0.25, lensTaps: 8, bgScale: 0.8, wordHalo: true, particles: 1, pixelRatio: 1.75 },
  { msaa: 2, bloomScale: 0.25, lensTaps: 5, bgScale: 0.65, wordHalo: false, particles: 0.75, pixelRatio: 1.5 },
  { msaa: 0, bloomScale: 0.25, lensTaps: 5, bgScale: 0.65, wordHalo: false, particles: 0.5, pixelRatio: 1.25 },
  { msaa: 0, bloomScale: 0.25, lensTaps: 5, bgScale: 0.5, wordHalo: false, particles: 0.5, pixelRatio: 1 },
];

export type QualityMode = 'auto' | 'high' | 'medium' | 'low';
/** ladder index of the fixed tiers */
export const TIER_LEVEL: Record<Exclude<QualityMode, 'auto'>, number> = { high: 0, medium: 2, low: 5 };

export function parseQualityMode(v: string | null | undefined): QualityMode {
  return v === 'high' || v === 'medium' || v === 'low' ? v : 'auto';
}

export const GOVERNOR = {
  /** frames slower than this are not a 60 fps picture: 1.4 × the target period (23 ms: three 120 Hz vsyncs are late) */
  lateFactor: 1.4,
  /** the target never asks for more than this (120 Hz displays: 60 fps is the requirement) */
  targetMs: 1000 / 60,
  /** evaluation window, seconds */
  windowSec: 2,
  /** share of late frames in a window that counts as a bad window */
  downLate: 0.06,
  /** bad windows in a row before the cost is probed */
  downWindows: 2,
  /** a window this bad is probed at once */
  downLateHard: 0.25,
  /** probed frame cost (× target period) from which late frames are the picture's own fault */
  downCost: 0.72,
  /** probed frame cost (× target period) up to which the next level up is tried */
  upCost: 0.58,
  /** clean seconds before a step up is considered */
  upCleanSec: 30,
  upCleanMaxSec: 480,
  /** a step up taken back within this many seconds was a failed probe */
  probeSec: 20,
  /** frames ignored after a change, seconds */
  settleSec: 3,
  /** late frames that were not the picture's fault: seconds before the question is asked again */
  notLoadSec: 20,
  /** an interval longer than this is a stall (hidden tab, breakpoint), not load: ignored */
  stallMs: 250,
} as const;

export interface GovernorState {
  mode: QualityMode;
  /** ladder index wanted now */
  level: number;
  /** display refresh period estimate, ms (smallest plausible interval seen) */
  refreshMs: number;
  /** an outside frame-rate cap found by a probe (Low Power Mode: 33 ms), 0 = none */
  capMs: number;
  windowMs: number;
  windowFrames: number;
  windowLate: number;
  badWindows: number;
  cleanSec: number;
  /** clean seconds required before the next step up (doubles after a failed probe) */
  upWaitSec: number;
  /** seconds since the last step up; Infinity when the last change was a step down */
  sinceUpSec: number;
  /** frames are ignored until this many ms have passed */
  holdMs: number;
  /** a cost probe is wanted: the Stage measures and calls reportCost */
  probe: 'down' | 'up' | null;
  /** mean interval of the window that raised the question, ms */
  probeIntervalMs: number;
  /** last probed frame cost, ms (overlay) */
  costMs: number;
  /** counters for the overlay */
  downs: number;
  ups: number;
}

export function createGovernor(mode: QualityMode = 'auto', maxLevel = LADDER.length - 1): GovernorState {
  return {
    mode, level: mode === 'auto' ? 0 : Math.min(maxLevel, TIER_LEVEL[mode]), refreshMs: GOVERNOR.targetMs, capMs: 0,
    windowMs: 0, windowFrames: 0, windowLate: 0, badWindows: 0, cleanSec: 0, upWaitSec: GOVERNOR.upCleanSec,
    sinceUpSec: Infinity, holdMs: 0, probe: null, probeIntervalMs: 0, costMs: 0, downs: 0, ups: 0,
  };
}

/** Ignore the next `ms` of frames (song change, seek, resize: their hitch is not GPU load). */
export function pause(s: GovernorState, ms: number): void {
  s.holdMs = Math.max(s.holdMs, ms);
  s.windowMs = s.windowFrames = s.windowLate = 0;
  s.probe = null;
}

/** The period the governor holds the picture to: the display's (or an outside cap's), never faster than 60 fps. */
export function targetPeriod(s: GovernorState): number {
  return Math.max(GOVERNOR.targetMs, s.refreshMs, s.capMs);
}

/**
 * Feed one frame interval (ms). Returns the level wanted after it (also in `s.level`); may set
 * `s.probe` (the caller then measures the real frame cost and calls reportCost). Mutates `s`;
 * pure otherwise (no clock, no globals).
 */
export function step(s: GovernorState, intervalMs: number): number {
  const G = GOVERNOR;
  if (!(intervalMs > 0)) return s.level;
  // refresh estimate: intervals cluster on multiples of the display period; follow the smallest.
  // It never rises above 60 Hz: a machine stuck at 30 fps must not read as a 30 Hz display.
  if (intervalMs > 3 && intervalMs < 40) {
    const iv = Math.min(intervalMs, G.targetMs);
    s.refreshMs += (iv - s.refreshMs) * (iv < s.refreshMs ? 0.2 : 0.002);
  }
  if (s.mode !== 'auto') return s.level;
  if (intervalMs > G.stallMs) { pause(s, 500); return s.level; }
  if (s.holdMs > 0) { s.holdMs -= intervalMs; return s.level; }
  if (s.sinceUpSec !== Infinity) s.sinceUpSec += intervalMs / 1000;
  if (s.probe) return s.level; // waiting for the cost

  s.windowMs += intervalMs;
  s.windowFrames++;
  if (intervalMs > targetPeriod(s) * G.lateFactor) s.windowLate++;
  if (s.windowMs < G.windowSec * 1000) return s.level;

  const late = s.windowLate / s.windowFrames;
  const lateFrames = s.windowLate;
  const windowSec = s.windowMs / 1000;
  const mean = s.windowMs / s.windowFrames;
  s.windowMs = s.windowFrames = s.windowLate = 0;
  // an outside cap that is gone (Low Power Mode off): frames clearly faster than it again
  if (s.capMs > 0 && mean < s.capMs * 0.75) s.capMs = 0;
  if (late > G.downLate) {
    s.badWindows++;
    s.cleanSec = 0;
    if (s.badWindows >= G.downWindows || late > G.downLateHard) {
      s.probe = 'down';
      s.probeIntervalMs = mean;
      s.badWindows = 0;
    }
    return s.level;
  }
  s.badWindows = 0;
  // a window with a stray late frame is neither bad nor clean
  if (lateFrames === 0) s.cleanSec += windowSec;
  // a step up that held for long enough: the next one may come at the normal pace again
  if (s.sinceUpSec !== Infinity && s.sinceUpSec > G.probeSec * 3) { s.upWaitSec = G.upCleanSec; s.sinceUpSec = Infinity; }
  if (s.level > 0 && s.cleanSec >= s.upWaitSec) {
    s.probe = 'up';
    s.probeIntervalMs = mean;
  }
  return s.level;
}

/**
 * The answer to `s.probe`: the real cost of a frame (ms, GPU forced to finish; the median of a
 * few frames). Decides the step. Returns the level wanted.
 */
export function reportCost(s: GovernorState, costMs: number, maxLevel = LADDER.length - 1): number {
  const G = GOVERNOR;
  const probe = s.probe;
  s.probe = null;
  s.costMs = costMs;
  if (!probe || s.mode !== 'auto') return s.level;
  const target = targetPeriod(s);
  if (probe === 'down') {
    if (costMs >= G.downCost * target) {
      if (s.level < maxLevel) {
        // a step up that did not hold: wait twice as long before the next one
        if (s.sinceUpSec < G.probeSec) s.upWaitSec = Math.min(G.upCleanMaxSec, s.upWaitSec * 2);
        s.level++;
        s.downs++;
        s.sinceUpSec = Infinity;
        s.holdMs = G.settleSec * 1000;
      }
    } else {
      // cheap frames arriving late: not the picture's fault. A steady slow cadence is an outside
      // cap (WebKit halves the frame rate in Low Power Mode) and becomes the target.
      if (s.probeIntervalMs > G.targetMs * 1.6 && costMs < 0.5 * G.targetMs) s.capMs = s.probeIntervalMs;
      s.holdMs = G.notLoadSec * 1000;
    }
    return s.level;
  }
  s.cleanSec = 0;
  if (costMs <= G.upCost * target && s.level > 0) {
    s.level--;
    s.ups++;
    s.sinceUpSec = 0;
    s.holdMs = G.settleSec * 1000;
  }
  return s.level;
}

/**
 * How long a wanted change may wait for a quiet moment (a breath or a section change) before
 * it is applied anyway: stepping down must not let the picture stutter for long, stepping up
 * can wait for the right moment.
 */
export function applyDelaySec(from: number, to: number): number {
  return to > from ? 1.5 : 45;
}

/** Settings of a ladder level (clamped). */
export function settingsAt(level: number): QualitySettings {
  return LADDER[Math.max(0, Math.min(LADDER.length - 1, Math.round(level)))];
}

export function describeGovernor(s: GovernorState, applied: number): string {
  const q = settingsAt(applied);
  return `quality ${s.mode} L${applied}${s.level !== applied ? `→${s.level}` : ''}/${LADDER.length - 1} · msaa ${q.msaa} · dpr ≤${q.pixelRatio} · bg ×${q.bgScale} · bloom ×${q.bloomScale} · lens ${q.lensTaps} · halo ${q.wordHalo ? 'all' : 'hero'} · particles ×${q.particles}`
    + (s.mode === 'auto' ? ` · ↓${s.downs} ↑${s.ups} · clean ${s.cleanSec.toFixed(0)}/${s.upWaitSec.toFixed(0)} s · target ${(1000 / targetPeriod(s)).toFixed(0)} fps${s.capMs ? ' (capped outside)' : ''}${s.costMs ? ` · probed cost ${s.costMs.toFixed(1)} ms` : ''}${s.probe ? ` · probing ${s.probe}` : ''}` : '');
}
