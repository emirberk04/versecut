// Flash governor (package 6A) — photosensitivity protection, WCAG 2.3.1 "Three Flashes or Below
// Threshold": no more than three flashes in any one-second period.
//
// A flash = a pair of opposing changes in relative luminance of ≥ 10 % over a large area (WCAG
// "general flash"; saturated-red changes count too). Every source of such a change in the edit
// is KNOWN and reports itself here ANALYTICALLY before it is drawn — nothing is measured on the
// GPU (a readPixels would stall the pipeline; WKWebView has no timer queries):
//
//   channel                                  delta reported (relative luminance, full frame)      gate
//   ---------------------------------------  ---------------------------------------------------  ----------------
//   hero flash (Director.heroHit)            peak × FLASH_GAIN (white mix over a dark frame)      attenuated
//   drop flash (+ background drop jump)      peak × FLASH_GAIN                                    attenuated
//   payoff flash (+ background lift)         peak × FLASH_GAIN                                    attenuated
//   glitch / RGB-split spike of a hit        rides on the hit's gate (frameScale)                 attenuated
//   hard scene cut (halftone plate swap,     SceneMeta.cut.delta                                  committed (counted,
//     glow-lines re-cut, metaball / dither /                                                         never attenuated —
//     cut-paper state change)                                                                       ≤ 1 per bar)
//
//   large lyric area cut / swapped (11C)    ink area × ink-to-ground contrast                    gateText: attenuated
//     (quick-cut entrances, stutter cuts,      (a hero filling the frame ≈ 0.12–0.2; a normal        observeText: committed
//     cut-on / cut-off of a big word)          line ≈ 0.03–0.05: below the threshold)                (counted as it happens)
//   blackout reopen (11C, T1 / C8)           Director commits it (the cut from black IS the flash)  committed
//
// Not reported (below the threshold by construction): the beat bloom pulse (adds light only to
// pixels above the bloom threshold — type and highlights, far less than the WCAG area), the
// film-grit back-beat flicker (≤ 0.05 L), riso / cut-paper jitter (a few pixels), slow
// background level changes (eased over ≥ 0.9 s).
//
// Rule: an event is decided once, the first time it is gated (its key), in song-time order:
//   1. a single jump is capped at SINGLE_MAX (any full-frame jump, also the first one);
//   2. if the capped delta is below THRESHOLD it is not a flash: passes, not counted;
//   3. else it is admitted while fewer than MAX_FLASHES counted events lie in (at − WINDOW, at];
//   4. otherwise it is attenuated to UNDER (below the threshold) — never deferred: a flash late
//      against the music is worse than none.
// Committed events (scene cuts) always count. Every decision is kept while its event is in the
// window, so all frames of one flash get the same scale. Song time = real time while playing;
// on a seek / jump the window is cleared (what happened "before" a seek never reached the eye),
// so the output is a pure function of the events reported since the last jump — deterministic.
// Disabled (settings().flashLimit off): everything passes at scale 1, events are still logged.

export const FLASH_LIMIT = {
  /** seconds of the sliding window */
  WINDOW_SEC: 1,
  /** flashes allowed in any window */
  MAX_FLASHES: 3,
  /** relative luminance change that makes a flash (WCAG: 10 %) */
  THRESHOLD: 0.1,
  /** an attenuated event is brought down to this (safely under the threshold) */
  UNDER: 0.07,
  /** cap of any single full-frame jump while the limiter is on */
  SINGLE_MAX: 0.4,
  /** white-flash amount → full-frame luminance delta (look.flash ≤ 0.6, FLASH_CAP 0.6: conservative) */
  FLASH_GAIN: 0.6,
  /** decisions older than this (s) are forgotten */
  KEEP_SEC: 2.5,
  /**
   * package 11C, observeText: changes of the lyric's ink coverage in the same direction are summed
   * while they follow each other within this many seconds (a fast fade is one change, not none)
   */
  TEXT_RUN_SEC: 0.2,
} as const;

export interface FlashDecision {
  key: string;
  /** song time the change happens */
  at: number;
  /** reported luminance delta (before the gate) */
  delta: number;
  /** amplitude scale applied (1 = as intended) */
  scale: number;
  /** counts as a flash in the window */
  counted: boolean;
  committed: boolean;
}

export class FlashGovernor {
  enabled = true;
  private decisions = new Map<string, FlashDecision>();
  /** smallest scale of the events gated this frame (glitch / chroma spikes ride on it) */
  private frameMin = 1;
  private lastT = -Infinity;
  /** observeText: last level (ink × contrast), the monotone run in progress */
  private textLevel: number | null = null;
  private textRun = { sum: 0, at: -Infinity, counted: false };

  reset(): void {
    this.decisions.clear();
    this.frameMin = 1;
    this.lastT = -Infinity;
    this.textLevel = null;
    this.textRun = { sum: 0, at: -Infinity, counted: false };
  }

  /** Once per frame, before any gate: forget old events; a jump clears the window. */
  begin(t: number, jumped: boolean): void {
    if (jumped || t < this.lastT) { this.decisions.clear(); this.textLevel = null; }
    this.lastT = t;
    this.frameMin = 1;
    for (const [k, d] of this.decisions) if (d.at < t - FLASH_LIMIT.KEEP_SEC) this.decisions.delete(k);
  }

  /** Flashes counted in the window ending at `at` (inclusive), excluding `except`. */
  countAt(at: number, except?: string): number {
    let n = 0;
    for (const d of this.decisions.values()) {
      if (d.counted && d.key !== except && d.at > at - FLASH_LIMIT.WINDOW_SEC && d.at <= at + 1e-9) n++;
    }
    return n;
  }

  /**
   * Amplitude scale for an attenuable event (0..1). `delta` = its intended full-frame relative
   * luminance change at full amplitude. Decided once per key.
   */
  gate(key: string, at: number, delta: number): number {
    let d = this.decisions.get(key);
    if (!d) {
      d = this.decide(key, at, Math.max(0, delta));
      this.decisions.set(key, d);
    }
    this.frameMin = Math.min(this.frameMin, d.scale);
    return d.scale;
  }

  /** A change that cannot be attenuated (a hard scene cut): it is counted, other channels yield. */
  commit(key: string, at: number, delta: number): void {
    if (this.decisions.has(key)) return;
    this.decisions.set(key, { key, at, delta, scale: 1, counted: delta >= FLASH_LIMIT.THRESHOLD, committed: true });
  }

  /**
   * Package 11C — a hard change of a LARGE lyric area about to be drawn (a quick-cut swap, a
   * stutter cut, a big word cut on or off). `area` = share of the frame whose pixels change (for
   * a swap: the ink of the word that goes + the ink of the word that comes), `contrast` = the
   * relative-luminance step between ink and ground (0..1). Returns the amplitude scale for that
   * cut (the text layer draws it at this share of its contrast, e.g. as opacity towards the
   * ground): 1 = as intended. Decided once per key, like gate().
   */
  gateText(key: string, at: number, area: number, contrast: number): number {
    return this.gate(key, at, textDelta(area, contrast));
  }

  /**
   * Package 11C — passive input, once per frame: the lyric's ink coverage now (share of the
   * frame, 0..1) and its contrast against the ground. A change of coverage × contrast that
   * reaches the flash threshold within TEXT_RUN_SEC (one frame for a cut, a few for a fast fade)
   * is committed as a flash at the time it crossed the threshold: it has been drawn already, so
   * it cannot be attenuated — the attenuable channels (hero / drop / payoff flashes, gateText)
   * yield to it. `restart`: do not compare with the previous call (first frame, seek).
   */
  observeText(t: number, ink: number, contrast: number, restart = false): void {
    const level = textDelta(ink, contrast);
    const prev = this.textLevel;
    this.textLevel = level;
    if (restart || prev === null) { this.textRun = { sum: 0, at: t, counted: false }; return; }
    const d = level - prev;
    if (d === 0) return;
    const run = this.textRun;
    const same = Math.sign(d) === Math.sign(run.sum) && t - run.at <= FLASH_LIMIT.TEXT_RUN_SEC && t >= run.at;
    if (!same) { run.sum = 0; run.counted = false; }
    run.sum += d;
    run.at = t;
    if (!run.counted && Math.abs(run.sum) >= FLASH_LIMIT.THRESHOLD) {
      run.counted = true;
      this.commit(`text:${t.toFixed(3)}`, t, Math.abs(run.sum));
    }
  }

  /** scale of an event already decided (1 when unknown) */
  scaleOf(key: string): number {
    return this.decisions.get(key)?.scale ?? 1;
  }

  /** smallest scale gated this frame (1 when nothing was gated) */
  get frameScale(): number {
    return this.frameMin;
  }

  /** decisions in the window (debug panel, tests) */
  list(): FlashDecision[] {
    return [...this.decisions.values()].sort((a, b) => a.at - b.at);
  }

  private decide(key: string, at: number, delta: number): FlashDecision {
    const L = FLASH_LIMIT;
    if (!this.enabled || delta <= 0) {
      return { key, at, delta, scale: 1, counted: delta >= L.THRESHOLD, committed: false };
    }
    const cap = Math.min(1, L.SINGLE_MAX / delta);
    const capped = delta * cap;
    if (capped < L.THRESHOLD) return { key, at, delta, scale: cap, counted: false, committed: false };
    if (this.countAt(at) < L.MAX_FLASHES) return { key, at, delta, scale: cap, counted: true, committed: false };
    return { key, at, delta, scale: Math.min(cap, L.UNDER / delta), counted: false, committed: false };
  }
}

/** full-frame relative-luminance change of `area` (share of the frame) changing by `contrast` */
export function textDelta(area: number, contrast: number): number {
  return Math.min(1, Math.max(0, area)) * Math.min(1, Math.max(0, contrast));
}

/**
 * The live governor shared by the Director (which gates the flashes it emits) and the layers
 * that draw coupled changes (background jumps, scene cuts, post-processing spikes).
 */
export const liveFlash = new FlashGovernor();

/** Worst-case count of flashes in any `windowSec` window of a list of event times (tests / tools). */
export function maxFlashesInWindow(times: readonly number[], windowSec: number = FLASH_LIMIT.WINDOW_SEC): number {
  const s = [...times].sort((a, b) => a - b);
  let best = 0;
  let j = 0;
  for (let i = 0; i < s.length; i++) {
    while (s[i] - s[j] >= windowSec) j++;
    best = Math.max(best, i - j + 1);
  }
  return best;
}
