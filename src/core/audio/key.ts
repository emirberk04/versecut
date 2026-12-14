// Live key / mode estimation (pure, no Web Audio objects; unit-tested on synthetic chords).
//
//   spectrum (dB, long FFT) → spectral peaks → 12-bin chroma (pitch classes), normalised per
//   frame → accumulated over the song → Pearson correlation with the 24 rotated
//   Krumhansl–Kessler key profiles (Krumhansl–Schmuckler) → tonic + major/minor + confidence.
//
// The accumulation is over *audio heard*, not song position, so seeking needs no special
// handling (a key is a property of the whole song); only a track change resets it.
import type { KeyEstimate } from '../types';

/** Krumhansl–Kessler probe-tone profiles, index 0 = tonic. */
export const MAJOR_PROFILE: readonly number[] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const MINOR_PROFILE: readonly number[] = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export const PITCH_CLASS_NAMES: readonly string[] = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** FFT size the AudioEngine uses for the key analyser (≈2.9 Hz bins at 48 kHz). */
export const KEY_FFT_SIZE = 16384;

const MAX_HZ = 1600;
const MIN_HZ = 80;
/** a semitone must span at least ~2 bins: f ≥ 34 × bin width */
const MIN_BINS_PER_SEMITONE_FACTOR = 34;
/** peaks more than this far below the strongest peak of the frame are ignored (dB) */
const PEAK_RANGE_DB = 40;
const SILENCE_DB = -90;

/**
 * Chroma (12 pitch classes, C = 0) of one spectrum. Only local spectral peaks count (so a
 * note does not leak into its neighbours), each placed by parabolic interpolation and
 * weighted by how close it is to an equal-tempered pitch (A4 = 440 Hz). Returns the frame
 * normalised to sum 1, or null for silence.
 *
 * @param freqDb AnalyserNode.getFloatFrequencyData output (dB, fftSize/2 bins, smoothing 0)
 */
export function chromaFromSpectrum(freqDb: Float32Array, sampleRate: number, fftSize: number, out = new Float64Array(12)): Float64Array | null {
  const binHz = sampleRate / fftSize;
  const lo = Math.max(2, Math.ceil(Math.max(MIN_HZ, MIN_BINS_PER_SEMITONE_FACTOR * binHz) / binHz));
  const hi = Math.min(freqDb.length - 2, Math.floor(MAX_HZ / binHz));
  out.fill(0);
  if (hi <= lo) return null;

  let maxDb = -Infinity;
  for (let i = lo; i <= hi; i++) if (freqDb[i] > maxDb) maxDb = freqDb[i];
  if (!(maxDb > SILENCE_DB)) return null;
  const floorDb = maxDb - PEAK_RANGE_DB;

  let total = 0;
  for (let i = lo; i <= hi; i++) {
    const b = freqDb[i];
    if (b < floorDb) continue;
    const a = freqDb[i - 1];
    const c = freqDb[i + 1];
    if (!(b > a && b >= c)) continue;
    // parabolic interpolation on the dB values: sub-bin peak position and height
    const denom = a - 2 * b + c;
    const delta = denom < 0 && Number.isFinite(a) && Number.isFinite(c) ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
    const peakDb = b - 0.25 * (a - c) * delta;
    const pitch = 69 + 12 * Math.log2(((i + delta) * binHz) / 440);
    const nearest = Math.round(pitch);
    const dev = pitch - nearest;
    const tune = Math.cos(Math.PI * dev) ** 2;
    // amplitude, square-root compressed so one loud bass note does not own the frame
    const w = Math.sqrt(Math.pow(10, (Number.isFinite(peakDb) ? peakDb : b) / 20)) * tune;
    out[((nearest % 12) + 12) % 12] += w;
    total += w;
  }
  if (!(total > 0)) return null;
  for (let k = 0; k < 12; k++) out[k] /= total;
  return out;
}

function pearson(chroma: ArrayLike<number>, profile: readonly number[], tonic: number): number {
  let mx = 0;
  let my = 0;
  for (let k = 0; k < 12; k++) { mx += chroma[k]; my += profile[k]; }
  mx /= 12;
  my /= 12;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let k = 0; k < 12; k++) {
    const x = chroma[(k + tonic) % 12] - mx;
    const y = profile[k] - my;
    sxy += x * y;
    sxx += x * x;
    syy += y * y;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

export interface KeyCorrelation {
  tonic: number;
  mode: 'major' | 'minor';
  r: number;
  /** best correlation among the keys of the other mode */
  otherModeR: number;
}

/** Krumhansl–Schmuckler: best of the 24 keys for a chroma vector (null for an empty / flat one). */
export function correlateKey(chroma: ArrayLike<number>): KeyCorrelation | null {
  let best: KeyCorrelation | null = null;
  let bestMajor = -Infinity;
  let bestMinor = -Infinity;
  for (let tonic = 0; tonic < 12; tonic++) {
    const rMaj = pearson(chroma, MAJOR_PROFILE, tonic);
    const rMin = pearson(chroma, MINOR_PROFILE, tonic);
    if (rMaj > bestMajor) bestMajor = rMaj;
    if (rMin > bestMinor) bestMinor = rMin;
    if (!best || rMaj > best.r) best = { tonic, mode: 'major', r: rMaj, otherModeR: 0 };
    if (rMin > best.r) best = { tonic, mode: 'minor', r: rMin, otherModeR: 0 };
  }
  if (!best || !(best.r > 0)) return null;
  best.otherModeR = best.mode === 'major' ? bestMinor : bestMajor;
  return best;
}

export const EMPTY_KEY: KeyEstimate = { tonic: null, mode: null, name: null, confidence: 0, seconds: 0 };

export interface KeyEstimatorOptions {
  /** seconds of audio until the "amount heard" part of the confidence is full. Default 8. */
  warmupSec?: number;
  /**
   * Half-life of the accumulation in seconds of audio (older chroma counts less, so a late
   * key change can still win). 0 = plain sum over the whole song. Default 120.
   */
  halfLifeSec?: number;
}

/** Accumulates chroma frames and answers "which key is this song in". */
export class KeyEstimator {
  private readonly acc = new Float64Array(12);
  private readonly scratch = new Float64Array(12);
  private seconds = 0;
  private cached: KeyEstimate | null = EMPTY_KEY;
  private readonly warmupSec: number;
  private readonly halfLifeSec: number;

  constructor(options: KeyEstimatorOptions = {}) {
    this.warmupSec = options.warmupSec ?? 8;
    this.halfLifeSec = options.halfLifeSec ?? 120;
  }

  /** Forget everything (track change). */
  reset(): void {
    this.acc.fill(0);
    this.seconds = 0;
    this.cached = EMPTY_KEY;
  }

  /** Add an already computed, normalised chroma frame covering `dtSec` seconds of audio. */
  pushChroma(chroma: ArrayLike<number>, dtSec: number): void {
    if (!(dtSec > 0)) return;
    const keep = this.halfLifeSec > 0 ? Math.pow(0.5, dtSec / this.halfLifeSec) : 1;
    for (let k = 0; k < 12; k++) this.acc[k] = this.acc[k] * keep + chroma[k] * dtSec;
    this.seconds += dtSec;
    this.cached = null;
  }

  /** Add a spectrum (see chromaFromSpectrum) covering `dtSec` seconds. Silent frames are skipped. */
  pushSpectrum(freqDb: Float32Array, sampleRate: number, fftSize: number, dtSec: number): void {
    const chroma = chromaFromSpectrum(freqDb, sampleRate, fftSize, this.scratch);
    if (chroma) this.pushChroma(chroma, dtSec);
  }

  /** Accumulated chroma (sum 1), for the debug panel. */
  getChroma(): number[] {
    let total = 0;
    for (let k = 0; k < 12; k++) total += this.acc[k];
    return Array.from(this.acc, (v) => (total > 0 ? v / total : 0));
  }

  estimate(): KeyEstimate {
    if (this.cached) return this.cached;
    const c = correlateKey(this.acc);
    if (!c) {
      this.cached = { ...EMPTY_KEY, seconds: this.seconds };
      return this.cached;
    }
    const fit = Math.min(1, Math.max(0, (c.r - 0.35) / 0.45));
    const margin = Math.min(1, Math.max(0, (c.r - c.otherModeR) / 0.08));
    const heard = Math.min(1, this.seconds / this.warmupSec);
    this.cached = {
      tonic: c.tonic,
      mode: c.mode,
      name: `${PITCH_CLASS_NAMES[c.tonic]} ${c.mode}`,
      confidence: fit * margin * heard,
      seconds: this.seconds,
    };
    return this.cached;
  }
}
