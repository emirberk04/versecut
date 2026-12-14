// Vocal activity from the live (mono) spectrum — the audio half of the automatic lyric sync
// (src/core/sync). Pure; unit-tested on synthetic voices / drums / pads.
//
// No model, no stem separation: a cheap two-way median split of a short spectrogram history, in
// the spirit of FitzGerald's median-filter harmonic / percussive separation, tuned to what a sung
// syllable looks like in 23 Hz bins at 50 frames per second:
//
//   1. sustained    — what a bin held for the last ~0.7 s (median over time): pads, bass, held
//                     guitar chords, organ. Subtracted. A voice survives: its partials move
//                     (vibrato, glides, a new vowel every syllable), so no bin holds them for long.
//   2. percussive   — what a frame has in common across neighbouring bins (median over ±190 Hz):
//                     drums, consonant noise, clicks. Subtracted. A voice survives: its energy
//                     sits in narrow harmonic peaks.
//   3. what is left, 250 Hz – 4 kHz, summed — narrow spectral peaks that changed within the last
//      half second — is the "vocal-like" level V.
//
// It is NOT a voice detector: a guitar solo, a piano melody, a synth lead or a horn line pass the
// same two tests. The aligner (sync/lag.ts) therefore never trusts V by itself; it only asks at
// which shift V lines up with the lyric timing, and how much better than at every other shift.
// Measured behaviour is in CLAUDE.md (package 8).

export const VOCAL = {
  /** analysed band, Hz */
  LO_HZ: 250,
  HI_HZ: 4000,
  /** output rate: one sample per this many ms */
  HOP_MS: 20,
  /** history for the "sustained" median, slots (× HOP_MS) */
  SUSTAIN_SLOTS: 35,
  /** half width of the "percussive" median across frequency, Hz */
  PERC_HALF_HZ: 190,
  /** magnitudes are compressed with this exponent before the medians (|X|^γ) */
  GAMMA: 0.5,
  /** dB floor of the input (AnalyserNode minDecibels) */
  FLOOR_DB: -110,
  /** bins below this get half weight (guitar / bass fundamentals crowd the low end) */
  LOW_WEIGHT_HZ: 600,
} as const;

export interface VocalSample {
  /** centre of the slot, on the time base passed to push(), ms */
  t: number;
  /** vocal-like level (arbitrary linear scale, ≥ 0; compare only within a song) */
  v: number;
  /** total compressed level of the band (the same scale): what V is a share of */
  total: number;
}

function medianOf(values: Float32Array, n: number): number {
  // insertion sort in place: n ≤ 40
  for (let i = 1; i < n; i++) {
    const x = values[i];
    let j = i - 1;
    while (j >= 0 && values[j] > x) {
      values[j + 1] = values[j];
      j--;
    }
    values[j + 1] = x;
  }
  return n & 1 ? values[n >> 1] : 0.5 * (values[(n >> 1) - 1] + values[n >> 1]);
}

export class VocalActivity {
  readonly lo: number;
  readonly n: number;
  private readonly binHz: number;
  private readonly percHalf: number;
  private readonly weights: Float32Array;
  /** ring of the last SUSTAIN_SLOTS compressed spectra (slot rows) */
  private readonly ring: Float32Array[];
  private head = 0;
  private filled = 0;
  /** accumulator of the frames falling into the current slot */
  private readonly acc: Float32Array;
  private accCount = 0;
  private slot = NaN;
  private readonly residual: Float32Array;
  private readonly scratch = new Float32Array(64);

  constructor(sampleRate: number, fftSize: number) {
    this.binHz = sampleRate / fftSize;
    this.lo = Math.max(1, Math.round(VOCAL.LO_HZ / this.binHz));
    const hi = Math.min(fftSize / 2 - 1, Math.round(VOCAL.HI_HZ / this.binHz));
    this.n = Math.max(1, hi - this.lo + 1);
    this.percHalf = Math.max(2, Math.min(24, Math.round(VOCAL.PERC_HALF_HZ / this.binHz)));
    this.weights = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) this.weights[i] = (this.lo + i) * this.binHz < VOCAL.LOW_WEIGHT_HZ ? 0.5 : 1;
    this.ring = Array.from({ length: VOCAL.SUSTAIN_SLOTS }, () => new Float32Array(this.n));
    this.acc = new Float32Array(this.n);
    this.residual = new Float32Array(this.n);
  }

  reset(): void {
    this.head = 0;
    this.filled = 0;
    this.accCount = 0;
    this.acc.fill(0);
    this.slot = NaN;
  }

  /**
   * Feed one analysed spectrum.
   * @param db AnalyserNode-style dB per bin (smoothing 0)
   * @param tMs time of that audio on any steady clock, ms
   * @returns the samples completed by this frame (usually 0 or 1; none while the clock stands still)
   */
  push(db: Float32Array, tMs: number, out: VocalSample[] = []): VocalSample[] {
    const slot = Math.floor(tMs / VOCAL.HOP_MS);
    if (Number.isNaN(this.slot)) this.slot = slot;
    if (slot < this.slot || slot - this.slot > 25) {
      // the clock jumped (seek, a stall of half a second): the history no longer lines up
      this.reset();
      this.slot = slot;
    }
    while (slot > this.slot) {
      const s = this.finishSlot();
      if (s) out.push(s);
      this.slot++;
    }
    const g = VOCAL.GAMMA / 20;
    for (let i = 0; i < this.n; i++) {
      const d = db[this.lo + i];
      this.acc[i] += d > VOCAL.FLOOR_DB ? Math.pow(10, (d - VOCAL.FLOOR_DB) * g) - 1 : 0;
    }
    this.accCount++;
    return out;
  }

  /** Close the current slot: push its spectrum into the history and measure it. */
  private finishSlot(): VocalSample | null {
    const row = this.ring[this.head];
    if (this.accCount === 0) {
      // no frame fell into this slot (display slower than the hop): repeat the last spectrum
      if (this.filled === 0) return null;
      row.set(this.ring[(this.head + this.ring.length - 1) % this.ring.length]);
    } else {
      const k = 1 / this.accCount;
      for (let i = 0; i < this.n; i++) row[i] = this.acc[i] * k;
      this.acc.fill(0);
      this.accCount = 0;
    }
    this.head = (this.head + 1) % this.ring.length;
    if (this.filled < this.ring.length) this.filled++;
    const t = (this.slot + 0.5) * VOCAL.HOP_MS;
    // the sustained median needs some history to mean anything
    if (this.filled < 12) return { t, v: 0, total: 0 };

    const n = this.n;
    const scratch = this.scratch;
    const res = this.residual;
    let total = 0;
    // 1. minus what each bin held over the history
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < this.filled; k++) scratch[k] = this.ring[k][i];
      const sustained = medianOf(scratch, this.filled);
      const d = row[i] - sustained;
      res[i] = d > 0 ? d : 0;
      total += row[i] * this.weights[i];
    }
    // 2. minus what neighbouring bins share
    let v = 0;
    const h = this.percHalf;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - h);
      const b = Math.min(n - 1, i + h);
      let m = 0;
      for (let k = a; k <= b; k++) scratch[m++] = res[k];
      const d = res[i] - medianOf(scratch, m);
      if (d > 0) v += d * this.weights[i];
    }
    return { t, v, total };
  }
}
