// Spectrum history for the scenes that draw the music itself (pulsar-ridges, package 11D).
//
//   spectrumBands   one analyser spectrum (dB per FFT bin) → BANDS log-spaced bands, 40 Hz–12 kHz,
//                   each 0..1. Gain invariant: the bands are measured against a slow running peak
//                   (the song's own loudest recent band), so a quiet master and a loud one draw
//                   the same picture; a +3 dB / octave tilt keeps the treble visible next to the
//                   bass (music falls roughly that fast).
//   BandRing        ROWS rows of BANDS bytes, newest row at `head`: the last ROWS / rate seconds.
//                   push() is rate-limited on SONG time (paused → frozen), a jump clears it.
//   liveSpectrum    the one place main.ts publishes the analyser spectrum; scenes read it.
// Pure except for the tiny `liveSpectrum` store. No allocation per frame.

export const BANDS = 64;
export const BAND_LO_HZ = 40;
export const BAND_HI_HZ = 12000;
/** dB range under the running peak that maps to 0..1 */
export const BAND_RANGE_DB = 48;
/** the running peak falls this fast (dB / s) and rises at once */
export const PEAK_FALL_DB = 6;
/** treble tilt, dB per octave above BAND_LO_HZ */
export const TILT_DB_PER_OCT = 3;

/** centre frequency of band i */
export const bandHz = (i: number) => BAND_LO_HZ * (BAND_HI_HZ / BAND_LO_HZ) ** ((i + 0.5) / BANDS);

export class BandScaler {
  private peak = -Infinity;

  reset(): void {
    this.peak = -Infinity;
  }

  /**
   * `db`: dB per FFT bin (bin k = k × binHz). Writes BANDS values 0..1 into `out` and returns it.
   * `dt` = seconds since the previous call (the running peak's fall).
   */
  bands(db: ArrayLike<number>, binHz: number, dt: number, out: Float32Array): Float32Array {
    if (!(binHz > 0) || db.length < 8) { out.fill(0); return out; }
    const ratio = (BAND_HI_HZ / BAND_LO_HZ) ** (1 / BANDS);
    let lo = BAND_LO_HZ;
    let frameMax = -Infinity;
    for (let i = 0; i < BANDS; i++) {
      const hi = lo * ratio;
      // the loudest bin of the band (a narrow low band may hold less than one bin: nearest bin)
      let k0 = Math.round(lo / binHz);
      let k1 = Math.max(k0, Math.round(hi / binHz) - 1);
      k0 = Math.min(db.length - 1, Math.max(1, k0));
      k1 = Math.min(db.length - 1, Math.max(k0, k1));
      let m = -Infinity;
      for (let k = k0; k <= k1; k++) { const v = db[k]; if (v > m) m = v; }
      const tilted = (Number.isFinite(m) ? m : -160) + TILT_DB_PER_OCT * Math.log2(Math.sqrt(lo * hi) / BAND_LO_HZ);
      out[i] = tilted;
      if (tilted > frameMax) frameMax = tilted;
      lo = hi;
    }
    // digital silence: nothing to draw, and it must not drag the peak down to the noise floor
    if (!(frameMax > -110)) { out.fill(0); return out; }
    this.peak = Math.max(frameMax, this.peak - PEAK_FALL_DB * Math.max(0, dt));
    const floor = this.peak - BAND_RANGE_DB;
    for (let i = 0; i < BANDS; i++) {
      const v = (out[i] - floor) / BAND_RANGE_DB;
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
    return out;
  }
}

export class BandRing {
  readonly rows: number;
  readonly data: Uint8Array;
  /** row index of the newest row */
  head = 0;
  /** rows written since the last clear (≤ rows) */
  filled = 0;
  /** bumps on every change of `data` (texture upload) */
  version = 0;
  private readonly rate: number;
  private lastTime = NaN;
  private readonly acc = new Float32Array(BANDS);
  private accN = 0;

  /** `rate` rows per second of song time */
  constructor(rows: number, rate: number) {
    this.rows = rows;
    this.rate = rate;
    this.data = new Uint8Array(rows * BANDS);
  }

  clear(): void {
    this.data.fill(0);
    this.head = 0;
    this.filled = 0;
    this.lastTime = NaN;
    this.accN = 0;
    this.acc.fill(0);
    this.version++;
  }

  /** 0..1: how far song time is into the row being collected (the scroll between two rows) */
  phase(time: number): number {
    if (!Number.isFinite(this.lastTime)) return 0;
    const f = (time - this.lastTime) * this.rate;
    return f < 0 ? 0 : f > 1 ? 1 : f;
  }

  /**
   * Feed one frame's bands at song time `time`. Frames between two rows are averaged with a peak
   * bias (a transient shorter than a row still shows). Returns the number of rows written (0 / 1+).
   * A backwards step or a gap of more than a few rows must be handled by the caller (clear()).
   */
  push(bands: ArrayLike<number>, time: number): number {
    if (!Number.isFinite(this.lastTime)) this.lastTime = time;
    for (let i = 0; i < BANDS; i++) this.acc[i] = Math.max(this.acc[i] * 0.92, bands[i]);
    this.accN++;
    let wrote = 0;
    while (time - this.lastTime >= 1 / this.rate && wrote < this.rows) {
      this.lastTime += 1 / this.rate;
      this.head = (this.head + 1) % this.rows;
      const o = this.head * BANDS;
      for (let i = 0; i < BANDS; i++) this.data[o + i] = Math.round(Math.min(1, Math.max(0, this.acc[i])) * 255);
      this.filled = Math.min(this.rows, this.filled + 1);
      wrote++;
    }
    if (wrote) { this.acc.fill(0); this.accN = 0; this.version++; }
    return wrote;
  }

  /** value 0..1 of band `i`, `age` rows back from the newest (tests / debugging) */
  at(age: number, i: number): number {
    const r = ((this.head - age) % this.rows + this.rows) % this.rows;
    return this.data[r * BANDS + i] / 255;
  }
}

/**
 * A stand-in spectrum when no audio reaches the app (demo, silent tap): a pure function of song
 * time and the beat clock, so the picture is still a plot of *something happening in time* — a
 * kick hump on the beat, a snare band on 2 and 4, a slow moving mid formant, hats — and seek-safe.
 * Never used while a real spectrum is being published.
 */
export function syntheticBands(time: number, beat: number, level: number, out: Float32Array): Float32Array {
  const ph = beat - Math.floor(beat);
  const idx = Math.floor(beat);
  const kick = Math.exp(-ph * 7);
  const snare = idx % 2 === 1 ? Math.exp(-ph * 9) : 0;
  const hat = Math.exp(-((beat * 2) % 1) * 12);
  const formant = 26 + 9 * Math.sin(time * 0.37) + 5 * Math.sin(time * 0.83 + 1.3);
  for (let i = 0; i < BANDS; i++) {
    const g = (c: number, w: number) => Math.exp(-(((i - c) / w) ** 2));
    // deterministic per-band, per-eighth roughness (so rows are not smooth bells)
    const h = Math.sin((i + 1) * 12.9898 + Math.floor(time * 8) * 78.233) * 43758.5453;
    const rough = 0.75 + 0.25 * (h - Math.floor(h));
    const v = (0.85 * kick * g(5, 5) + 0.6 * snare * g(34, 9) + 0.35 * hat * g(56, 6) + (0.28 + 0.3 * level) * g(formant, 7)) * rough;
    out[i] = v > 1 ? 1 : v;
  }
  return out;
}

/** The analyser spectrum of the current frame, published by main.ts (null-safe for scenes). */
export const liveSpectrum = {
  bands: new Float32Array(BANDS),
  /** performance.now() of the last publish (0 = never) */
  at: 0,
  /** performance.now() of the last frame that carried any sound (0 = never) */
  heardAt: 0,
  scaler: new BandScaler(),
  publish(db: ArrayLike<number> | null, binHz: number, now: number): void {
    if (!db) return;
    const dt = this.at ? Math.min(1, (now - this.at) / 1000) : 0;
    this.scaler.bands(db, binHz, dt, this.bands);
    this.at = now;
    for (let i = 0; i < BANDS; i++) if (this.bands[i] > 0) { this.heardAt = now; break; }
  },
  /**
   * true while a spectrum was published within the last 0.5 s and it carried sound within the
   * last 12 s: an analyser fed digital silence (no tap yet, demo) is not a live spectrum, a
   * short musical silence is (flat lines)
   */
  fresh(now: number): boolean {
    return this.at > 0 && now - this.at < 500 && this.heardAt > 0 && now - this.heardAt < 12000;
  },
};
