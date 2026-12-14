// Lag between the lyric timing and the singing heard live: a cross-correlation of two pairs of
// curves over a window of the song, searched over lyric offsets. Pure; unit-tested.
//
// "offset" is in the app's convention (wordTiming.ts): lyric time = player position + offset.
// A positive offset means the lyrics must run earlier than the record says.
import { SYNC_BIN_SEC, type ExpectedCurves } from './expected';

/** Vocal-like level heard at each player position (bins of SYNC_BIN_SEC; NaN = not heard). */
export class ObservedTrack {
  readonly level: Float32Array;
  private readonly count: Uint8Array;

  constructor(durationSec: number) {
    const n = Math.ceil((Math.max(1, durationSec) + 30) / SYNC_BIN_SEC);
    this.level = new Float32Array(n).fill(NaN);
    this.count = new Uint8Array(n);
  }

  /** Add one sample heard at `positionSec` (raw player position, no offsets). */
  add(positionSec: number, v: number): void {
    const k = Math.floor(positionSec / SYNC_BIN_SEC);
    if (k < 0 || k >= this.level.length || !Number.isFinite(v)) return;
    const c = this.count[k];
    if (c === 0) this.level[k] = v;
    else if (c < 255) this.level[k] = (this.level[k] * c + v) / (c + 1);
    if (c < 255) this.count[k] = c + 1;
  }

  /** Forget everything from `positionSec` on (a replayed passage is heard afresh). */
  clear(): void {
    this.level.fill(NaN);
    this.count.fill(0);
  }

  /**
   * The bins of [from, to) on their own (a copy unless `copy` is false): what one estimate reads,
   * small enough to hand to a worker (16 s = 800 values).
   */
  window(from: number, to: number, copy = true): LevelWindow {
    const a = Math.max(0, Math.floor(from / SYNC_BIN_SEC));
    const b = Math.max(a, Math.min(this.level.length, Math.ceil(to / SYNC_BIN_SEC)));
    return { level: copy ? this.level.slice(a, b) : this.level.subarray(a, b), base: a };
  }

  /** Seconds heard inside [from, to). */
  coverage(from: number, to: number): number {
    const a = Math.max(0, Math.floor(from / SYNC_BIN_SEC));
    const b = Math.min(this.level.length, Math.ceil(to / SYNC_BIN_SEC));
    let c = 0;
    for (let k = a; k < b; k++) if (this.count[k]) c++;
    return c * SYNC_BIN_SEC;
  }
}

/** A stretch of an ObservedTrack: level[i] is the track's bin `base + i` (NaN = not heard). */
export interface LevelWindow {
  level: Float32Array;
  base: number;
}

export interface LagOptions {
  /** window of player position, seconds: [from, to) */
  from: number;
  to: number;
  /** offsets searched, seconds: centre ± range */
  centre: number;
  range: number;
  /** weight of the onset correlation against the activity correlation (0..1) */
  onsetWeight: number;
}

export interface LagResult {
  /** best offset, seconds (lyric time = position + offset), parabolic sub-bin estimate */
  offset: number;
  /** combined correlation at the best offset (−1..1) */
  score: number;
  /** best score outside ±EXCLUDE_SEC of the peak */
  second: number;
  /** median of the scores over the searched range (the "floor" the peak stands on) */
  floor: number;
  /** how far the peak stands above the other offsets: (score − mean) / std of the scores outside the peak */
  z: number;
  /** peak width at half prominence, seconds */
  width: number;
  /** seconds of expected singing inside the window (at the best offset) */
  vocalSec: number;
  /** expected onsets inside the window */
  onsets: number;
  /** seconds actually heard inside the window */
  heardSec: number;
  /** score per searched offset (debug / tests) */
  scores: Float32Array;
  /** offset of scores[0], seconds; step is SYNC_BIN_SEC */
  scoresFrom: number;
}

/** a second peak closer than this to the best one is the same peak */
export const LAG_EXCLUDE_SEC = 0.16;

/** Observed curves of a window, ready for correlation. */
interface Prepared {
  from: number; // first bin
  n: number;
  onset: Float32Array; // NaN where not heard
  activity: Float32Array;
  heard: number;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

/**
 * Level-independent observed curves: the level is divided by its own median over the window and
 * log-compressed (a loud chorus must not outvote a quiet verse), then
 *   activity = that, smoothed over 0.2 s;  onset = its rise over 40 ms, half-wave rectified.
 */
function prepare(win: LevelWindow): Prepared {
  const a = win.base;
  const raw = win.level;
  const n = raw.length;
  const present: number[] = [];
  for (let k = 0; k < n; k++) if (!Number.isNaN(raw[k]) && raw[k] > 0) present.push(raw[k]);
  const scale = median(present) || 1;
  const comp = new Float32Array(n);
  let heard = 0;
  for (let k = 0; k < n; k++) {
    if (Number.isNaN(raw[k])) comp[k] = NaN;
    else { comp[k] = Math.log1p(raw[k] / scale); heard++; }
  }
  const activity = new Float32Array(n);
  const onset = new Float32Array(n);
  const smooth = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let s = 0;
    let c = 0;
    for (let d = -5; d <= 5; d++) {
      const v = comp[k + d];
      if (k + d >= 0 && k + d < n && !Number.isNaN(v)) { s += v; c++; }
    }
    activity[k] = Number.isNaN(comp[k]) || c === 0 ? NaN : s / c;
    let s3 = 0;
    let c3 = 0;
    for (let d = -1; d <= 1; d++) {
      const v = comp[k + d];
      if (k + d >= 0 && k + d < n && !Number.isNaN(v)) { s3 += v; c3++; }
    }
    smooth[k] = c3 ? s3 / c3 : NaN;
  }
  for (let k = 0; k < n; k++) {
    const prev = k >= 2 ? smooth[k - 2] : NaN;
    const d = smooth[k] - prev;
    onset[k] = Number.isNaN(d) ? NaN : d > 0 ? d : 0;
  }
  return { from: a, n, onset, activity, heard };
}

/** Pearson correlation of obs[k] with exp[from + k + shift] over the heard bins. */
function correlate(obs: Float32Array, exp: Float32Array, from: number, shift: number): number {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  const len = obs.length;
  for (let k = 0; k < len; k++) {
    const x = obs[k];
    if (Number.isNaN(x)) continue;
    const j = from + k + shift;
    const y = j >= 0 && j < exp.length ? exp[j] : 0;
    n++;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  if (n < 50) return 0;
  const cov = sxy - (sx * sy) / n;
  const vx = sxx - (sx * sx) / n;
  const vy = syy - (sy * sy) / n;
  return vx > 1e-9 && vy > 1e-9 ? cov / Math.sqrt(vx * vy) : 0;
}

/**
 * Search the lyric offset that best explains what was heard in the window. null = nothing to
 * compare. `track`: the whole track, or the window [o.from, o.to) cut from it (ObservedTrack.window).
 */
export function estimateLag(track: ObservedTrack | LevelWindow, expected: ExpectedCurves, o: LagOptions): LagResult | null {
  const p = prepare(track instanceof ObservedTrack ? track.window(o.from, o.to, false) : track);
  if (p.heard < 100) return null;
  const lo = Math.round((o.centre - o.range) / SYNC_BIN_SEC);
  const hi = Math.round((o.centre + o.range) / SYNC_BIN_SEC);
  const scores = new Float32Array(hi - lo + 1);
  let best = 0;
  for (let s = lo; s <= hi; s++) {
    const on = correlate(p.onset, expected.onset, p.from, s);
    const act = correlate(p.activity, expected.activity, p.from, s);
    const v = o.onsetWeight * on + (1 - o.onsetWeight) * act;
    scores[s - lo] = v;
    if (v > scores[best]) best = s - lo;
  }
  const score = scores[best];
  const exclude = Math.round(LAG_EXCLUDE_SEC / SYNC_BIN_SEC);
  let second = -1;
  for (let i = 0; i < scores.length; i++) if (Math.abs(i - best) > exclude && scores[i] > second) second = scores[i];
  const floor = median(Array.from(scores));
  let m = 0;
  let m2 = 0;
  let cnt = 0;
  for (let i = 0; i < scores.length; i++) {
    if (Math.abs(i - best) <= exclude) continue;
    m += scores[i];
    m2 += scores[i] * scores[i];
    cnt++;
  }
  const mean = cnt ? m / cnt : 0;
  const std = cnt ? Math.sqrt(Math.max(1e-9, m2 / cnt - mean * mean)) : 1;
  const z = (score - mean) / std;
  // parabolic refinement between bins
  let frac = 0;
  if (best > 0 && best < scores.length - 1) {
    const a = scores[best - 1];
    const b = scores[best];
    const c = scores[best + 1];
    const den = a - 2 * b + c;
    if (den < -1e-9) frac = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
  }
  const half = floor + 0.5 * (score - floor);
  let l = best;
  let r = best;
  while (l > 0 && scores[l - 1] >= half) l--;
  while (r < scores.length - 1 && scores[r + 1] >= half) r++;
  // what the lyrics expect inside the window at the best offset
  const shift = lo + best;
  let vocalBins = 0;
  for (let k = 0; k < p.n; k++) {
    const j = p.from + k + shift;
    if (j >= 0 && j < expected.activity.length && expected.activity[j] > 0) vocalBins++;
  }
  const t0 = o.from + shift * SYNC_BIN_SEC;
  const t1 = o.to + shift * SYNC_BIN_SEC;
  let onsets = 0;
  for (const t of expected.onsetTimes) if (t >= t0 && t < t1) onsets++;
  return {
    offset: (shift + frac) * SYNC_BIN_SEC, score, second, floor, z, width: (r - l + 1) * SYNC_BIN_SEC,
    vocalSec: vocalBins * SYNC_BIN_SEC, onsets, heardSec: p.heard * SYNC_BIN_SEC, scores, scoresFrom: lo * SYNC_BIN_SEC,
  };
}

/**
 * Everything one AutoSync estimate computes, as one unit of work that needs nothing but the
 * window and the expected curves — so it can run on the main thread or in a worker
 * (lagWorker.ts) with the same result.
 */
export interface LagJob extends LagOptions {
  /** also search around this centre (the record's own timing, when the search is centred far from it); null = no */
  nearCentre: number | null;
  /** also look wide around `centre` — only when the normal search heard at least `minHeardSec`; null = no */
  wide: { centre: number; range: number; minHeardSec: number } | null;
}

export interface LagJobResult {
  r: LagResult | null;
  /** null when not asked for (or nothing to compare) */
  near: LagResult | null;
  /** the wide look was made (its result may still be null) */
  wideRan: boolean;
  wide: LagResult | null;
  /** time the computation took, ms (0 when no clock was given) */
  ms: number;
}

export function runLagJob(win: LevelWindow, expected: ExpectedCurves, job: LagJob, clock?: () => number): LagJobResult {
  const t0 = clock ? clock() : 0;
  const base: LagOptions = { from: job.from, to: job.to, centre: job.centre, range: job.range, onsetWeight: job.onsetWeight };
  const r = estimateLag(win, expected, base);
  const near = job.nearCentre !== null && r ? estimateLag(win, expected, { ...base, centre: job.nearCentre }) : null;
  const wideRan = !!job.wide && !!r && r.heardSec >= job.wide.minHeardSec;
  const wide = wideRan ? estimateLag(win, expected, { ...base, centre: job.wide!.centre, range: job.wide!.range }) : null;
  return { r, near, wideRan, wide, ms: clock ? clock() - t0 : 0 };
}
