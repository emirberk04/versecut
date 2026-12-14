// Gain-invariant per-frame timbre measures for the song-energy estimate (pure, unit-tested).
//
// Why: the 10-song test (8 Dec 2026) showed that level (AGC-normalised RMS) and the adaptive
// onset count cannot tell a piano ballad from loud rock — both are relative measures, so every
// mastered song lands in the same place. Everything here is a *ratio* inside one spectrum or a
// dB *difference* between two spectra, so Sound Check, the Apple Music volume slider or the
// mastering level do not move it.
//
// The spectrum (AnalyserNode dB bins) is folded into TIMBRE_BANDS log-spaced bands, 40 Hz–12 kHz:
//   rise      mean over the bands of the positive dB change against the spectrum ≥ 12 ms ago
//             (bands more than RISE_RANGE_DB under the loudest band are clamped to that floor:
//             noise coming out of silence is not an event). Summed over time = "dB of upward
//             spectral travel per second": drums + dense arrangements are high, a sustained
//             piano / pad / voice is low.
//   riseHigh  the same over the bands ≥ 2.5 kHz only (hats, snares, cymbals, consonants)
//   riseLow   the same over the bands ≤ 200 Hz only (kick, bass notes)
//   brightDb  power ≥ 4 kHz relative to the total, dB (≤ 0): cymbals / distortion / synths
//             against piano, strings, voice
//   bassDb    power ≤ 150 Hz relative to the total, dB (≤ 0)
//   levelDb   total power, dB (absolute; only its *variation* over time is used)
//   fullness  share of the bands within FULLNESS_RANGE_DB of the loudest: a full arrangement
//             uses the whole spectrum, a solo instrument a part of it
//   hit       a percussive high-band transient: riseHigh ≥ HIT_RISE_DB, at most one per
//             HIT_MIN_INTERVAL_MS. Hits per second is the strongest single energy cue
//             (scripts/calibration: solo piano / strings / pads 0–2 /s, strummed acoustic
//             guitar ≈ 2.7, anything with a drum kit 2.4–6).
import type { FrameTimbre } from '../types';

export const TIMBRE_BANDS = 24;
export const TIMBRE_LO_HZ = 40;
export const TIMBRE_HI_HZ = 12000;
/** bands this far under the loudest band of the frame do not take part in `rise` */
export const RISE_RANGE_DB = 45;
/** a frame whose total level is below this is silence (no timbre) */
export const TIMBRE_SILENCE_DB = -85;
/** `fullness` counts the bands within this many dB of the loudest band */
export const FULLNESS_RANGE_DB = 30;
/** mean dB rise over the bands ≥ 2.5 kHz that counts as a percussive hit */
export const HIT_RISE_DB = 3;
export const HIT_MIN_INTERVAL_MS = 65;
const RISE_MIN_DT_MS = 12;
const HIGH_FROM_HZ = 2500;
const LOW_TO_HZ = 200;
const BRIGHT_FROM_HZ = 4000;
const BASS_TO_HZ = 150;

export class TimbreAnalyzer {
  /** first bin of each band, plus the end bin (length bands + 1) */
  private readonly edges: number[] = [];
  private readonly centerHz: number[] = [];
  private readonly ring: Float32Array[];
  private readonly ringTimes: number[];
  private head = 0;
  private lastHitMs = -Infinity;
  private readonly brightBin: number;
  private readonly bassBin: number;
  private readonly loBin: number;
  private readonly hiBin: number;

  constructor(sampleRate: number, fftSize: number) {
    const bins = fftSize / 2;
    const hzPerBin = sampleRate / fftSize;
    const hi = Math.min(TIMBRE_HI_HZ, sampleRate / 2 - hzPerBin);
    let prev = Math.max(1, Math.round(TIMBRE_LO_HZ / hzPerBin));
    this.edges.push(prev);
    for (let b = 1; b <= TIMBRE_BANDS; b++) {
      const f = TIMBRE_LO_HZ * Math.pow(hi / TIMBRE_LO_HZ, b / TIMBRE_BANDS);
      const edge = Math.min(bins, Math.max(prev + 1, Math.round(f / hzPerBin)));
      this.edges.push(edge);
      this.centerHz.push(((prev + edge - 1) / 2) * hzPerBin);
      prev = edge;
    }
    this.loBin = this.edges[0];
    this.hiBin = this.edges[TIMBRE_BANDS];
    this.brightBin = Math.min(this.hiBin, Math.max(this.loBin, Math.round(BRIGHT_FROM_HZ / hzPerBin)));
    this.bassBin = Math.min(this.hiBin, Math.max(this.loBin + 1, Math.round(BASS_TO_HZ / hzPerBin) + 1));
    this.ring = Array.from({ length: 6 }, () => new Float32Array(TIMBRE_BANDS));
    this.ringTimes = new Array(6).fill(NaN);
  }

  reset(): void {
    this.ringTimes.fill(NaN);
    this.head = 0;
    this.lastHitMs = -Infinity;
  }

  /**
   * @param power linear power per FFT bin (magnitude², fftSize/2 bins)
   * @param now ms, monotonic
   * @returns null for silence
   */
  process(power: ArrayLike<number>, now: number): FrameTimbre | null {
    let total = 0;
    let bright = 0;
    let bass = 0;
    for (let i = this.loBin; i < this.hiBin; i++) {
      const p = power[i];
      total += p;
      if (i >= this.brightBin) bright += p;
      if (i < this.bassBin) bass += p;
    }
    const levelDb = total > 0 ? 10 * Math.log10(total) : -Infinity;
    if (!(levelDb > TIMBRE_SILENCE_DB)) {
      this.ringTimes.fill(NaN); // the first frame after silence has nothing to rise from
      return null;
    }

    const cur = this.ring[this.head];
    let maxDb = -Infinity;
    for (let b = 0; b < TIMBRE_BANDS; b++) {
      let s = 0;
      for (let i = this.edges[b]; i < this.edges[b + 1]; i++) s += power[i];
      const db = s > 0 ? 10 * Math.log10(s) : -200;
      cur[b] = db;
      if (db > maxDb) maxDb = db;
    }
    const ringLen = this.ring.length;
    let ref: Float32Array | null = null;
    for (let k = 1; k < ringLen; k++) {
      const idx = (this.head + ringLen - k) % ringLen;
      const t = this.ringTimes[idx];
      if (Number.isNaN(t)) break;
      ref = this.ring[idx];
      if (now - t >= RISE_MIN_DT_MS) break;
    }
    let full = 0;
    for (let b = 0; b < TIMBRE_BANDS; b++) if (cur[b] >= maxDb - FULLNESS_RANGE_DB) full++;
    let rise = 0;
    let riseHigh = 0;
    let riseLow = 0;
    let nHigh = 0;
    let nLow = 0;
    const floor = maxDb - RISE_RANGE_DB;
    for (let b = 0; b < TIMBRE_BANDS; b++) {
      const isHigh = this.centerHz[b] >= HIGH_FROM_HZ;
      const isLow = this.centerHz[b] <= LOW_TO_HZ;
      if (isHigh) nHigh++;
      if (isLow) nLow++;
      if (!ref) continue;
      const d = Math.max(cur[b], floor) - Math.max(ref[b], floor);
      if (d <= 0) continue;
      rise += d;
      if (isHigh) riseHigh += d;
      if (isLow) riseLow += d;
    }
    this.ringTimes[this.head] = now;
    this.head = (this.head + 1) % ringLen;

    const high = nHigh > 0 ? riseHigh / nHigh : 0;
    const hit = high >= HIT_RISE_DB && now - this.lastHitMs >= HIT_MIN_INTERVAL_MS;
    if (hit) this.lastHitMs = now;
    return {
      levelDb,
      rise: rise / TIMBRE_BANDS,
      riseHigh: high,
      hit,
      riseLow: nLow > 0 ? riseLow / nLow : 0,
      brightDb: bright > 0 ? Math.max(-80, 10 * Math.log10(bright / total)) : -80,
      bassDb: bass > 0 ? Math.max(-80, 10 * Math.log10(bass / total)) : -80,
      fullness: full / TIMBRE_BANDS,
    };
  }
}
