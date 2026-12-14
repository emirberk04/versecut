// Live tempo + beat-phase estimation from an onset-strength envelope (pure, unit-tested).
//
// The envelope (spectral flux, pushed at display rate with timestamps) is resampled onto a
// fixed 100 Hz grid. Every ~0.5 s the last ≤12 s are analysed:
//   1. autocorrelation of the mean-removed, rectified envelope,
//   2. a comb score per candidate tempo (mean ACF at 1..4 beat periods, fractional lags
//      interpolated) over 70–180 BPM with a mild prior around 120,
//   3. octave folding: a sub-harmonic always scores as well as the true tempo, so the
//      double tempo wins whenever its comb is nearly as strong,
//   4. phase by folding the envelope modulo the beat period (recent audio weighted more).
// Estimates are smoothed and need to persist before they replace a stable tempo.
//
// Calibration (10-song test, 8 Dec 2026 + scripts/calibration/tempo.calib.ts on 29 Apple loops of
// known tempo; "correct" = the tempo or its octave, confidence ≥ 0.3):
//   • 2:3 errors on syncopated beats → 8-tooth comb (COMB_TEETH): correct seconds 602/725 → 713/725,
//     correct at 10 s 25/29 → 29/29. The first 2–4 s after the first estimate can still be the
//     2/3 tempo (the window is too short for the bar-length teeth); it corrects itself by ~8 s.
//   • songs without a steady beat (piano ballads, ambient) gave a tempo that jumped between
//     unrelated values at confidence 0.25–0.5 and still "locked" the grid → the reported
//     confidence is scaled by how much the last AGREE_WINDOW raw estimates agree with the tempo
//     in use (AGREE_FLOOR at none). Steady songs are unaffected (agreement 1).
//   • a result one octave away from the tempo in use is the same beat: it refines the grid
//     instead of flip-flopping 70 ↔ 140, and only replaces the tempo after OCTAVE_SWITCH_COUNT
//     consecutive results.
//   • a seek keeps the tempo (reset({ keepTempo })): only the phase is found again, from
//     PHASE_ONLY_SEC of audio instead of the full warm-up.
import type { BeatGrid } from '../types';

export const ENVELOPE_RATE = 100; // Hz
const SLOT_MS = 1000 / ENVELOPE_RATE;
/**
 * The double tempo replaces a candidate when its comb score reaches this fraction of the
 * candidate's. A kick/snare backbeat makes the half tempo score higher than the real one,
 * so this leans towards the faster reading (for visuals double-time is the safer error).
 */
const OCTAVE_UP_RATIO = 0.8;
/**
 * Comb teeth: the score of a tempo is the mean autocorrelation at 1..COMB_TEETH beat periods.
 * Eight (two 4/4 bars), not four: syncopated beats (trap / hip-hop "3-3-2", dotted patterns) have
 * their strongest short-lag peaks at 1.5 beats, so a 4-tooth comb locks onto 2/3 of the tempo
 * (10-song test: HUMBLE. 100 for 150, Blinding Lights 113 for 171, Bon Iver 98 for 148; the same
 * on Apple hip-hop loops, scripts/calibration/tempo.calib.ts). Only the true beat also divides
 * the bar, and the bar is the strongest long-lag peak, which teeth 5–8 reach.
 */
export const COMB_TEETH = 8;
/** raw estimates looked at for the agreement factor (one every ~0.5 s) */
export const AGREE_WINDOW = 8;
/** confidence factor when none of the recent raw estimates agrees with the tempo in use (1 when all do) */
export const AGREE_FLOOR = 0.35;
/** consecutive octave-related results needed before the tempo moves to that octave (~6 s) */
export const OCTAVE_SWITCH_COUNT = 12;
/** with a known tempo (after a seek) the phase alone is estimated from this much audio, seconds */
export const PHASE_ONLY_SEC = 2;
/**
 * Half-tempo grid (feltTempo.ts halves the tempo of slow songs without drums): consecutive
 * estimates that must prefer the other half of the beats before the half grid moves there (~3 s).
 */
export const HALF_PHASE_SWITCH_COUNT = 6;

/** 1 for the same tempo, 2 / 0.5 for an octave, else 0 (tolerance 3 %). */
function tempoRelation(a: number, b: number): number {
  for (const r of [1, 2, 0.5]) if (Math.abs(a / (b * r) - 1) < 0.03) return r;
  return 0;
}

export interface TempoOptions {
  minBpm?: number;
  maxBpm?: number;
  /** analysis window, seconds */
  windowSec?: number;
  /** first estimate after this much audio, seconds */
  minSec?: number;
  /** recompute at most this often, ms */
  intervalMs?: number;
}

export interface TempoAnalysis {
  bpm: number;
  /** comb score 0..1 (1 = perfectly periodic) */
  score: number;
  /** ms, time of one beat (same timeline as the pushed timestamps) */
  phaseMs: number;
}

/** Linear interpolation into an array at a fractional index. */
function lerpAt(arr: Float32Array, x: number): number {
  const i = Math.floor(x);
  if (i < 0) return arr[0];
  if (i >= arr.length - 1) return arr[arr.length - 1];
  const f = x - i;
  return arr[i] * (1 - f) + arr[i + 1] * f;
}

/** Smooth, remove the local mean (1 s) and half-wave rectify. */
export function conditionEnvelope(x: Float32Array): Float32Array {
  const n = x.length;
  const smooth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = x[Math.max(0, i - 2)];
    const b = x[Math.max(0, i - 1)];
    const d = x[Math.min(n - 1, i + 1)];
    const e = x[Math.min(n - 1, i + 2)];
    smooth[i] = (a + 2 * b + 3 * x[i] + 2 * d + e) / 9;
  }
  const half = Math.round(ENVELOPE_RATE / 2);
  const out = new Float32Array(n);
  let sum = 0;
  let lo = 0;
  let hi = 0; // window [lo, hi)
  for (let i = 0; i < n; i++) {
    const wantLo = Math.max(0, i - half);
    const wantHi = Math.min(n, i + half + 1);
    while (hi < wantHi) sum += smooth[hi++];
    while (lo < wantLo) sum -= smooth[lo++];
    const v = smooth[i] - sum / (hi - lo);
    out[i] = v > 0 ? v : 0;
  }
  return out;
}

/** Unbiased autocorrelation normalised by lag 0, for lags 0..maxLag. */
export function autocorrelate(y: Float32Array, maxLag: number): Float32Array {
  const n = y.length;
  const r = new Float32Array(maxLag + 1);
  let r0 = 0;
  for (let j = 0; j < n; j++) r0 += y[j] * y[j];
  r0 /= n;
  if (!(r0 > 0)) return r;
  for (let lag = 0; lag <= maxLag && lag < n; lag++) {
    let s = 0;
    const m = n - lag;
    for (let j = 0; j < m; j++) s += y[j] * y[j + lag];
    r[lag] = s / m / r0;
  }
  return r;
}

/**
 * Analyse a conditioned envelope sampled at ENVELOPE_RATE whose first sample is at `t0Ms`.
 * Returns null when there is no usable periodicity (silence).
 */
export function analyseTempo(
  y: Float32Array,
  t0Ms: number,
  minBpm = 70,
  maxBpm = 180,
): TempoAnalysis | null {
  const n = y.length;
  let energy = 0;
  for (let j = 0; j < n; j++) energy += y[j] * y[j];
  if (!(energy > 1e-12) || n < ENVELOPE_RATE * 2) return null;

  const maxUsableLag = Math.floor(n * 0.6);
  const maxLag = Math.min(maxUsableLag, Math.ceil((COMB_TEETH * 60 * ENVELOPE_RATE) / minBpm) + 1);
  const acf = autocorrelate(y, maxLag);

  const comb = (bpm: number): number => {
    const lag = (60 * ENVELOPE_RATE) / bpm;
    let sum = 0;
    let count = 0;
    for (let k = 1; k <= COMB_TEETH; k++) {
      const l = lag * k;
      if (l > maxLag) break;
      sum += lerpAt(acf, l);
      count++;
    }
    return count > 0 ? sum / count : 0;
  };
  const prior = (bpm: number): number => {
    const o = Math.log2(bpm / 120) / 1.2;
    return Math.exp(-0.5 * o * o);
  };
  /** best tempo in [lo, hi]: coarse scan then fine refinement; scored with or without prior */
  const search = (lo: number, hi: number, usePrior: boolean): { bpm: number; comb: number } => {
    let best = lo;
    let bestScore = -Infinity;
    for (let bpm = lo; bpm <= hi + 1e-9; bpm += 0.5) {
      const s = comb(bpm) * (usePrior ? prior(bpm) : 1);
      if (s > bestScore) {
        bestScore = s;
        best = bpm;
      }
    }
    const from = Math.max(lo, best - 0.5);
    const to = Math.min(hi, best + 0.5);
    for (let bpm = from; bpm <= to + 1e-9; bpm += 0.05) {
      const s = comb(bpm) * (usePrior ? prior(bpm) : 1);
      if (s > bestScore) {
        bestScore = s;
        best = bpm;
      }
    }
    return { bpm: best, comb: comb(best) };
  };

  let pick = search(minBpm, maxBpm, true);
  // Octave folding: prefer the double tempo when it explains the envelope almost as well.
  if (pick.bpm * 2 <= maxBpm * 1.02) {
    const lo = Math.max(minBpm, pick.bpm * 2 * 0.97);
    const hi = Math.min(maxBpm, pick.bpm * 2 * 1.03);
    if (lo <= hi) {
      const dbl = search(lo, hi, false);
      if (dbl.comb >= OCTAVE_UP_RATIO * pick.comb) pick = dbl;
    }
  }
  if (!(pick.comb > 0)) return null;

  return {
    bpm: pick.bpm,
    score: Math.min(1, pick.comb),
    phaseMs: estimatePhase(y, t0Ms, 60000 / pick.bpm),
  };
}

/** Time (ms) of one beat: fold the envelope modulo the period, recent samples weigh more. */
export function estimatePhase(y: Float32Array, t0Ms: number, periodMs: number): number {
  const n = y.length;
  const bins = Math.max(8, Math.round(periodMs / SLOT_MS));
  const hist = new Float64Array(bins);
  const tEnd = t0Ms + n * SLOT_MS;
  for (let j = 0; j < n; j++) {
    if (y[j] <= 0) continue;
    const t = t0Ms + j * SLOT_MS;
    const age = (tEnd - t) / 1000;
    const w = Math.exp(-age / 6);
    let phase = t % periodMs;
    if (phase < 0) phase += periodMs;
    // split between the two nearest bins (linear) to avoid quantisation bias
    const pos = (phase / periodMs) * bins;
    const b0 = Math.floor(pos) % bins;
    const f = pos - Math.floor(pos);
    hist[b0] += y[j] * w * (1 - f);
    hist[(b0 + 1) % bins] += y[j] * w * f;
  }
  const sm = new Float64Array(bins);
  let best = 0;
  for (let b = 0; b < bins; b++) {
    sm[b] = hist[(b + bins - 1) % bins] + 2 * hist[b] + hist[(b + 1) % bins];
    if (sm[b] > sm[best]) best = b;
  }
  const l = sm[(best + bins - 1) % bins];
  const c = sm[best];
  const r = sm[(best + 1) % bins];
  const denom = l - 2 * c + r;
  const delta = denom !== 0 ? (0.5 * (l - r)) / denom : 0;
  const phase = ((best + Math.max(-0.5, Math.min(0.5, delta))) / bins) * periodMs;
  // a beat near the end of the window
  const k = Math.floor((tEnd - phase) / periodMs);
  return phase + k * periodMs;
}

/** Signed circular distance a−b modulo period, in (−period/2, period/2]. */
export function circularDiff(a: number, b: number, period: number): number {
  let d = (a - b) % period;
  if (d > period / 2) d -= period;
  if (d <= -period / 2) d += period;
  return d;
}

export class TempoEstimator {
  private readonly minBpm: number;
  private readonly maxBpm: number;
  private readonly minSlots: number;
  private readonly intervalMs: number;
  private readonly buf: Float32Array;

  /** time of slot 0 */
  private startMs = NaN;
  /** absolute index of the newest written slot (-1: none) */
  private lastIdx = -1;
  private lastEstimateMs = -Infinity;

  private bpm: number | null = null;
  private phaseMs: number | null = null;
  private confidence = 0;
  private pendingBpm: number | null = null;
  private pendingCount = 0;
  private pendingPhaseCount = 0;
  private octaveCount = 0;
  /** comb-based confidence before the agreement factor */
  private rawConfidence = 0;
  /** last raw result tempos, newest last (≤ AGREE_WINDOW) */
  private recent: number[] = [];
  /** a beat of the half-tempo grid (every other beat of ours: the stronger half, sticky) */
  private halfPhaseMs: number | null = null;
  private halfSwitchCount = 0;

  constructor(options: TempoOptions = {}) {
    this.minBpm = options.minBpm ?? 70;
    this.maxBpm = options.maxBpm ?? 180;
    this.minSlots = Math.round((options.minSec ?? 4) * ENVELOPE_RATE);
    this.intervalMs = options.intervalMs ?? 500;
    this.buf = new Float32Array(Math.round((options.windowSec ?? 12) * ENVELOPE_RATE));
  }

  /**
   * Forget everything (track change). `keepTempo` (seek within the song, long capture gap):
   * the envelope and the phase are dropped but the tempo stays, at half the confidence; the
   * phase comes back after PHASE_ONLY_SEC of audio.
   */
  reset(options: { keepTempo?: boolean } = {}): void {
    const keep = options.keepTempo && this.bpm !== null ? { bpm: this.bpm, conf: this.rawConfidence * 0.5 } : null;
    this.startMs = NaN;
    this.lastIdx = -1;
    this.lastEstimateMs = -Infinity;
    this.bpm = keep ? keep.bpm : null;
    this.phaseMs = null;
    this.rawConfidence = keep ? keep.conf : 0;
    this.confidence = this.rawConfidence;
    this.pendingBpm = null;
    this.pendingCount = 0;
    this.pendingPhaseCount = 0;
    this.octaveCount = 0;
    this.recent = keep ? [keep.bpm] : [];
    this.halfPhaseMs = null;
    this.halfSwitchCount = 0;
    this.buf.fill(0);
  }

  /** Seconds of envelope collected (capped at the window length). */
  get filledSec(): number {
    return Math.min(this.lastIdx + 1, this.buf.length) / ENVELOPE_RATE;
  }

  /** Add an onset-strength sample measured at `timeMs` (monotonic, any frame rate). */
  push(timeMs: number, value: number): void {
    if (!Number.isFinite(timeMs) || !Number.isFinite(value)) return;
    if (Number.isNaN(this.startMs)) this.startMs = timeMs;
    const n = this.buf.length;
    const idx = Math.floor((timeMs - this.startMs) / SLOT_MS);
    if (idx < this.lastIdx) return; // time went backwards
    if (idx - this.lastIdx > 2 * ENVELOPE_RATE) {
      // long gap (window hidden, engine paused): the history is useless for phase
      this.reset({ keepTempo: true });
      this.startMs = timeMs;
      this.buf[0] = value;
      this.lastIdx = 0;
      return;
    }
    if (idx === this.lastIdx) {
      const slot = idx % n;
      if (value > this.buf[slot]) this.buf[slot] = value;
      return;
    }
    const gap = idx - this.lastIdx;
    // Short gaps (one display frame) hold the value; longer ones are silence.
    const hold = gap <= 3;
    for (let i = this.lastIdx + 1; i < idx; i++) this.buf[i % n] = hold ? value : 0;
    this.buf[idx % n] = value;
    this.lastIdx = idx;
  }

  getGrid(): BeatGrid {
    return { bpm: this.bpm, confidence: this.confidence, phaseMs: this.phaseMs };
  }

  /**
   * A beat of the grid at half the tempo: one of our beats, from the half of them that carries
   * more of the envelope (bass notes / chord changes of an arpeggio). Null until a phase exists.
   */
  getHalfPhase(): number | null {
    return this.phaseMs === null ? null : this.halfPhaseMs;
  }

  /** Keep `halfPhaseMs` on one of our beats; move to the other half only when it keeps winning. */
  private updateHalfPhase(y: Float32Array, t0Ms: number): void {
    if (this.bpm === null || this.phaseMs === null) {
      this.halfPhaseMs = null;
      return;
    }
    const period = 60000 / this.bpm;
    // the two candidates: our reference beat and the one before it
    const even = this.phaseMs;
    const odd = this.phaseMs - period;
    // which half the envelope prefers (no vote when the half-tempo fold does not land on a beat)
    const pref = estimatePhase(y, t0Ms, 2 * period);
    const dEven = Math.abs(circularDiff(pref, even, 2 * period));
    const dOdd = Math.abs(circularDiff(pref, odd, 2 * period));
    const vote = Math.min(dEven, dOdd) > 0.25 * period ? null : dEven <= dOdd ? even : odd;
    if (this.halfPhaseMs === null) {
      this.halfPhaseMs = vote ?? even;
      this.halfSwitchCount = 0;
      return;
    }
    const keepEven = Math.abs(circularDiff(even, this.halfPhaseMs, 2 * period)) <= Math.abs(circularDiff(odd, this.halfPhaseMs, 2 * period));
    const keep = keepEven ? even : odd;
    if (vote === null || vote === keep) {
      this.halfSwitchCount = 0;
      this.halfPhaseMs = keep;
    } else if (++this.halfSwitchCount >= HALF_PHASE_SWITCH_COUNT) {
      this.halfSwitchCount = 0;
      this.halfPhaseMs = vote;
    } else {
      this.halfPhaseMs = keep;
    }
  }

  /** Re-estimate if due and return the current grid. `nowMs` on the same timeline as push(). */
  estimate(nowMs: number, force = false): BeatGrid {
    const have = Math.min(this.lastIdx + 1, this.buf.length);
    // tempo known (seek / gap) but no phase yet: the phase alone needs far less audio
    const phaseOnly = this.bpm !== null && this.phaseMs === null && have < this.minSlots;
    if (have < (phaseOnly ? Math.min(this.minSlots, PHASE_ONLY_SEC * ENVELOPE_RATE) : this.minSlots)) return this.getGrid();
    if (!force && nowMs - this.lastEstimateMs < this.intervalMs) return this.getGrid();
    this.lastEstimateMs = nowMs;

    const n = this.buf.length;
    const first = this.lastIdx + 1 - have;
    const x = new Float32Array(have);
    for (let j = 0; j < have; j++) x[j] = this.buf[(first + j) % n];
    const t0 = this.startMs + first * SLOT_MS;
    const y = conditionEnvelope(x);

    if (phaseOnly) {
      let energy = 0;
      for (let j = 0; j < have; j++) energy += y[j] * y[j];
      if (energy > 1e-12) this.phaseMs = estimatePhase(y, t0, 60000 / this.bpm!);
      this.updateHalfPhase(y, t0);
      return this.getGrid();
    }

    const result = analyseTempo(y, t0, this.minBpm, this.maxBpm);

    if (!result) {
      this.rawConfidence *= 0.85; // silence: keep the grid but trust it less
      this.confidence = this.rawConfidence * this.agreement();
      return this.getGrid();
    }

    const fill = Math.min(1, have / (8 * ENVELOPE_RATE));
    const conf = Math.min(1, result.score * 1.5) * (0.5 + 0.5 * fill);
    this.recent.push(result.bpm);
    if (this.recent.length > AGREE_WINDOW) this.recent.shift();

    if (this.bpm === null) {
      this.adopt(result.bpm, result.phaseMs, conf);
    } else {
      const relation = tempoRelation(result.bpm, this.bpm);
      if (relation === 0) {
        // different tempo: must persist (or the current one must be weak) before switching
        this.octaveCount = 0;
        if (this.pendingBpm !== null && Math.abs(result.bpm - this.pendingBpm) / this.pendingBpm < 0.03) {
          this.pendingCount++;
        } else {
          this.pendingBpm = result.bpm;
          this.pendingCount = 1;
        }
        this.rawConfidence *= 0.9;
        if (this.pendingCount >= 3 || this.rawConfidence < 0.15) {
          this.adopt(result.bpm, result.phaseMs, conf);
        }
      } else if (relation !== 1 && ++this.octaveCount >= OCTAVE_SWITCH_COUNT) {
        // the other octave has been the better reading for a long time: move there
        this.adopt(result.bpm, result.phaseMs, conf);
      } else {
        // same tempo (or its octave, folded back): refine
        if (relation === 1) this.octaveCount = 0;
        this.pendingBpm = null;
        this.pendingCount = 0;
        this.bpm += 0.3 * (result.bpm / relation - this.bpm);
        const period = 60000 / this.bpm;
        if (this.phaseMs === null) {
          this.phaseMs = result.phaseMs;
        } else if (relation === 2) {
          // a double-tempo result may sit on our off-beat: keep our beat, moved next to "now"
          // so the reference never grows stale
          this.phaseMs += Math.round((result.phaseMs - this.phaseMs) / period) * period;
        } else {
          // (a half-tempo result's reference beat is one of ours)
          // bring the old reference beat forward to the neighbourhood of the new one
          const old = this.phaseMs + Math.round((result.phaseMs - this.phaseMs) / period) * period;
          const d = circularDiff(result.phaseMs, old, period);
          if (Math.abs(d) < 0.15 * period) {
            this.phaseMs = old + 0.4 * d;
            this.pendingPhaseCount = 0;
          } else if (++this.pendingPhaseCount >= 2) {
            this.phaseMs = result.phaseMs;
            this.pendingPhaseCount = 0;
          } else {
            this.phaseMs = old;
          }
        }
        this.rawConfidence += 0.4 * (conf - this.rawConfidence);
      }
    }
    this.confidence = this.rawConfidence * this.agreement();
    this.updateHalfPhase(y, t0);
    return this.getGrid();
  }

  /** AGREE_FLOOR..1: share of the recent raw estimates that are the tempo in use (or its octave). */
  private agreement(): number {
    if (this.bpm === null || this.recent.length === 0) return 1;
    let ok = 0;
    for (const b of this.recent) if (tempoRelation(b, this.bpm) !== 0) ok++;
    return AGREE_FLOOR + (1 - AGREE_FLOOR) * (ok / this.recent.length);
  }

  private adopt(bpm: number, phaseMs: number, conf: number): void {
    this.bpm = bpm;
    this.phaseMs = phaseMs;
    this.rawConfidence = conf;
    this.pendingBpm = null;
    this.pendingCount = 0;
    this.pendingPhaseCount = 0;
    this.octaveCount = 0;
    this.halfPhaseMs = null; // a new tempo: the half grid starts over
    this.halfSwitchCount = 0;
  }
}
