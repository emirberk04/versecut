// Jitter buffer between the process tap's PCM blocks and the audio thread, which pulls 128
// frames every 2.7 ms. Pure: used by the AudioWorklet (tapWorklet.ts) and unit-tested on
// synthetic arrival patterns.
//
// The blocks (one per Core Audio callback, ~10 ms) reach the worklet through the page: WebKit
// hands every network response to the page's main thread first, so a block arrives up to one
// frame's worth of drawing late, and not at all while the main thread is stuck. Two cases:
//
//   jitter — ordinary lateness of a few ms. The buffer measures it (how far the fill before a
//     write dips below its mean, worst of the last ~30 s) and keeps that much audio, plus a
//     margin, in hand: `guard`. The mean fill is steered to the guard by reading a hair faster
//     or slower (≤ 0.5 %); inside the band it reads at exactly the source rate (bit-exact copy).
//     The same fractional read resamples when the tap's rate differs from the AudioContext's
//     and absorbs clock drift between the two.
//   stall — the page froze for longer than anything worth buffering. The buffer runs dry, emits
//     the STARVED marker instead of audio (the analyser side recognises it and holds its last
//     result instead of analysing a gap), and when the backlog arrives it skips to the live
//     edge. The guard is not raised for it.

/**
 * Written to the output while there is no audio to play (before the first block, after an
 * underrun, while the player is paused and the tap is idle). Inaudible (2^-100) and never
 * produced by real audio — digital silence from the tap is exactly 0 — so the analysis can tell
 * "the transport had nothing" from "the music is silent".
 */
export const STARVED = 2 ** -100;

/**
 * What an analysis window (the analyser's latest samples) holds of the STARVED marker:
 * `none` — only audio; `all` — nothing is arriving (paused / not started): plain silence;
 * `partial` — a gap in the stream next to real audio: not worth analysing.
 */
export function starvedState(window: Float32Array): 'none' | 'partial' | 'all' {
  let marks = 0;
  for (let i = 0; i < window.length; i++) if (window[i] === STARVED) marks++;
  return marks === 0 ? 'none' : marks === window.length ? 'all' : 'partial';
}

export interface JitterOptions {
  /** sample rate of the consumer (AudioContext) */
  outRate: number;
  /** ring size in frames (power of two); default 32768 */
  capacity?: number;
  /** smallest guard (mean fill wanted right before a block arrives), ms. Default 4 */
  minGuardMs?: number;
  /** guard before any jitter was measured, ms. Default 12 */
  startGuardMs?: number;
  /** the guard never grows beyond this, ms. Default 45 */
  maxGuardMs?: number;
  /** mean pre-write fill within guard ± this → no correction. Default 3 */
  bandMs?: number;
  /** control window, ms of consumed audio. Default 1500 */
  windowMs?: number;
  /** windows the measured jitter is remembered for. Default 20 (30 s) */
  memoryWindows?: number;
  /** largest rate correction (fraction). Default 0.005 */
  maxAdjust?: number;
  /** fill above the prime level + this → skip to the prime level (backlog after a stall). Default 50 */
  dropAboveMs?: number;
  /** running dry for longer than block + guard + this is a stall, not jitter. Default 25 */
  stallMs?: number;
}

export interface JitterStats {
  /** source frames written / output frames of real audio produced since the last reset */
  written: number;
  read: number;
  /** frames buffered now (source frames) */
  fill: number;
  /** lowest fill before a write in the last completed window, ms (NaN before the first) */
  troughMs: number;
  /** mean fill at read over the last completed window, ms */
  fillMs: number;
  /**
   * mean age of the sample being played over the last completed window, ms: wall clock at read
   * minus the wall clock at which Core Audio delivered that sample (NaN without timestamps)
   */
  ageMs: number;
  /** measured arrival jitter (mean − lowest pre-write fill), worst remembered window, ms */
  jitterMs: number;
  guardMs: number;
  /** current rate correction (0 = bit-exact) */
  adjust: number;
  /** ran dry because a block came later than the guard allowed (the guard grows) */
  underruns: number;
  /** ran dry because nothing came for a long time (page stall, tap idle) */
  stalls: number;
  /** backlogs skipped to stay near the live edge */
  drops: number;
  primed: boolean;
  srcRate: number;
  /** nominal block size, frames */
  block: number;
}

export class JitterBuffer {
  private readonly outRate: number;
  private readonly ring: Float32Array;
  private readonly mask: number;
  private readonly minGuardMs: number;
  private readonly startGuardMs: number;
  private readonly maxGuardMs: number;
  private readonly bandMs: number;
  private readonly windowMs: number;
  private readonly memoryWindows: number;
  private readonly maxAdjust: number;
  private readonly dropAboveMs: number;
  private readonly stallMs: number;

  private srcRate = 0;
  private guardMs: number;
  /** total source frames written */
  private w = 0;
  /** read position in source frames (fractional while correcting / resampling) */
  private r = 0;
  private primed = false;
  private adjust = 0;
  /** nominal block (frames): the smallest chunk seen; a late response carries several */
  private block = 0;
  /** wall clock (ms) at which frame `w - 1` was delivered */
  private endEpochMs = NaN;
  /** output frames asked for since the last write (how long the buffer waited for a block) */
  private sinceWrite = 0;
  /** ran dry and the cause (jitter / stall) is decided at the next write */
  private dryPending = false;

  // window statistics
  private winOut = 0;
  private winPreMin = Infinity;
  private winPreSum = 0;
  private winPreN = 0;
  private winFillSum = 0;
  private winAgeSum = 0;
  private winAgeN = 0;
  private winReads = 0;
  private winDisturbed = false;
  /** jitter depth (frames) of the last `memoryWindows` undisturbed windows */
  private jitterHistory: number[] = [];
  /** extra guard after a jitter underrun, ms; forgotten with the history */
  private bumpMs = 0;
  private bumpWindows = 0;
  private outFrames = 0;
  private last: Pick<JitterStats, 'troughMs' | 'fillMs' | 'ageMs'> = { troughMs: NaN, fillMs: NaN, ageMs: NaN };
  private underruns = 0;
  private stalls = 0;
  private drops = 0;

  constructor(options: JitterOptions) {
    this.outRate = options.outRate;
    const cap = options.capacity ?? 32768;
    if ((cap & (cap - 1)) !== 0) throw new Error('capacity must be a power of two');
    this.ring = new Float32Array(cap);
    this.mask = cap - 1;
    this.minGuardMs = options.minGuardMs ?? 4;
    this.startGuardMs = options.startGuardMs ?? 12;
    this.maxGuardMs = options.maxGuardMs ?? 45;
    this.bandMs = options.bandMs ?? 3;
    this.windowMs = options.windowMs ?? 1500;
    this.memoryWindows = options.memoryWindows ?? 20;
    this.maxAdjust = options.maxAdjust ?? 0.005;
    this.dropAboveMs = options.dropAboveMs ?? 50;
    this.stallMs = options.stallMs ?? 25;
    this.guardMs = this.startGuardMs;
  }

  /** New stream (tap restarted, other sample rate): forget everything buffered and measured. */
  reset(srcRate: number): void {
    this.srcRate = srcRate;
    this.w = 0;
    this.r = 0;
    this.primed = false;
    this.adjust = 0;
    this.block = 0;
    this.endEpochMs = NaN;
    this.sinceWrite = 0;
    this.dryPending = false;
    this.guardMs = this.startGuardMs;
    this.jitterHistory = [];
    this.bumpMs = 0;
    this.bumpWindows = 0;
    this.clearWindow();
    this.last = { troughMs: NaN, fillMs: NaN, ageMs: NaN };
  }

  private clearWindow(): void {
    this.winOut = 0;
    this.winPreMin = Infinity;
    this.winPreSum = 0;
    this.winPreN = 0;
    this.winFillSum = 0;
    this.winAgeSum = 0;
    this.winAgeN = 0;
    this.winReads = 0;
    this.winDisturbed = false;
  }

  private ms(frames: number): number {
    return this.srcRate > 0 ? (frames / this.srcRate) * 1000 : 0;
  }

  private frames(ms: number): number {
    return (ms / 1000) * this.srcRate;
  }

  /** fill at which playback (re)starts: one block + the guard */
  private primeFill(): number {
    return this.block + this.frames(this.guardMs);
  }

  /** Append a block. `endEpochMs` = wall clock at which its last frame was captured (optional). */
  write(samples: Float32Array, endEpochMs = NaN): void {
    if (this.srcRate <= 0 || samples.length === 0) return;
    const n = samples.length;
    if (this.block === 0 || n < this.block) this.block = n;
    if (this.dryPending) {
      // how long did the buffer wait? longer than anything a guard should cover = a stall
      this.dryPending = false;
      const waitedMs = (this.sinceWrite / this.outRate) * 1000;
      if (waitedMs > this.ms(this.block) + this.guardMs + this.stallMs) {
        this.stalls++;
      } else {
        this.underruns++;
        this.bumpMs = Math.min(this.maxGuardMs, this.bumpMs + 3);
        this.bumpWindows = this.memoryWindows;
        this.guardMs = Math.min(this.maxGuardMs, this.guardMs + 3);
      }
    }
    this.sinceWrite = 0;
    if (this.primed) {
      const pre = this.w - this.r;
      if (pre < this.winPreMin) this.winPreMin = pre;
      this.winPreSum += pre;
      this.winPreN++;
    }
    const ring = this.ring;
    const mask = this.mask;
    // a chunk longer than the ring (the reader was away for a long time): only its tail matters
    const start = n > ring.length ? n - ring.length : 0;
    let w = this.w + start;
    for (let i = start; i < n; i++) ring[w++ & mask] = samples[i];
    this.w = w;
    this.endEpochMs = endEpochMs;
    // a backlog (the sender or the page stalled): playing it out would add its length as delay
    const fill = w - this.r;
    const limit = Math.min(this.primeFill() + this.frames(this.dropAboveMs), ring.length - 1);
    if (fill > limit) {
      this.r = w - Math.floor(this.primeFill());
      this.adjust = 0;
      if (this.primed) {
        this.drops++;
        this.winDisturbed = true;
      }
    }
  }

  /**
   * Fill `out` (mono, consumer rate). `nowEpochMs` (wall clock of this call) feeds the age
   * statistic; pass NaN when no clock is available. Without audio to play the output is
   * [`STARVED`].
   */
  read(out: Float32Array, nowEpochMs = NaN): void {
    const n = out.length;
    this.sinceWrite += n;
    if (this.srcRate <= 0) { out.fill(STARVED); return; }
    if (!this.primed) {
      if (this.block === 0 || this.w - this.r < this.primeFill()) { out.fill(STARVED); return; }
      this.primed = true;
      // (re)starting is a discontinuity anyway: start exactly at the prime level, so a backlog
      // that arrived in pieces after a stall is not played out as extra delay
      const prime = Math.floor(this.primeFill());
      this.r = this.w - this.r > prime ? this.w - prime : Math.round(this.r);
    }
    const fillAtStart = this.w - this.r;
    if (!Number.isNaN(nowEpochMs) && !Number.isNaN(this.endEpochMs)) {
      this.winAgeSum += nowEpochMs - (this.endEpochMs - this.ms(fillAtStart));
      this.winAgeN++;
    }
    this.winFillSum += fillAtStart;
    this.winReads++;

    const ring = this.ring;
    const mask = this.mask;
    const step = (this.srcRate / this.outRate) * (1 + this.adjust);
    let r = this.r;
    const w = this.w;
    let i = 0;
    if (step === 1 && Number.isInteger(r)) {
      // the common case: same rate, no correction → plain copy
      const avail = w - r;
      const m = avail < n ? avail : n;
      for (; i < m; i++) out[i] = ring[(r + i) & mask];
      r += m;
    } else {
      for (; i < n; i++) {
        const i0 = Math.floor(r);
        if (i0 + 1 >= w) break;
        const f = r - i0;
        const a = ring[i0 & mask];
        out[i] = a + (ring[(i0 + 1) & mask] - a) * f;
        r += step;
      }
    }
    this.r = r;
    this.outFrames += i;
    if (i < n) {
      // ran dry: mark the gap, start again from one block + guard; whether it was jitter or a
      // stall is decided when the next block arrives
      for (; i < n; i++) out[i] = STARVED;
      this.primed = false;
      this.adjust = 0;
      this.dryPending = true;
      this.winDisturbed = true;
      return;
    }
    this.winOut += n;
    if ((this.winOut / this.outRate) * 1000 >= this.windowMs) this.control();
  }

  /** End of a control window: remember its jitter, set the guard, steer the mean fill to it. */
  private control(): void {
    const windowSrcFrames = (this.winOut / this.outRate) * this.srcRate;
    const mean = this.winPreN ? this.winPreSum / this.winPreN : NaN;
    this.last = {
      troughMs: Number.isFinite(this.winPreMin) ? this.ms(this.winPreMin) : NaN,
      fillMs: this.winReads ? this.ms(this.winFillSum / this.winReads) : NaN,
      ageMs: this.winAgeN ? this.winAgeSum / this.winAgeN : NaN,
    };
    if (this.winPreN >= 4 && !this.winDisturbed) {
      this.jitterHistory.push(mean - this.winPreMin);
      if (this.jitterHistory.length > this.memoryWindows) this.jitterHistory.shift();
    }
    if (this.bumpWindows > 0 && --this.bumpWindows === 0) this.bumpMs = 0;
    if (this.jitterHistory.length > 0) {
      let worst = 0;
      for (const j of this.jitterHistory) if (j > worst) worst = j;
      const want = this.ms(worst) * 1.25 + 2 + this.bumpMs;
      // down slowly (a calm half minute is no promise), up at once
      const next = want < this.guardMs ? Math.max(want, this.guardMs - 1) : want;
      this.guardMs = Math.min(this.maxGuardMs, Math.max(this.minGuardMs, next));
    }
    if (Number.isFinite(mean) && !this.winDisturbed) {
      const err = mean - this.frames(this.guardMs);
      let adjust = 0;
      if (Math.abs(err) > this.frames(this.bandMs)) {
        adjust = Math.max(-this.maxAdjust, Math.min(this.maxAdjust, err / windowSrcFrames));
      }
      if (adjust === 0 && this.adjust !== 0 && this.srcRate === this.outRate) this.r = Math.round(this.r);
      this.adjust = adjust;
    }
    this.clearWindow();
  }

  get stats(): JitterStats {
    let worst = 0;
    for (const j of this.jitterHistory) if (j > worst) worst = j;
    return {
      written: this.w,
      read: this.outFrames,
      fill: this.w - this.r,
      troughMs: this.last.troughMs,
      fillMs: this.last.fillMs,
      ageMs: this.last.ageMs,
      jitterMs: this.jitterHistory.length ? this.ms(worst) : NaN,
      guardMs: this.guardMs,
      adjust: this.adjust,
      underruns: this.underruns,
      stalls: this.stalls,
      drops: this.drops,
      primed: this.primed,
      srcRate: this.srcRate,
      block: this.block,
    };
  }
}
