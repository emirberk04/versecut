// Per-frame audio features from AnalyserNode data (pure, no Web Audio objects; unit-tested).
import type { AudioFrame } from '../types';
import { TimbreAnalyzer } from './timbre';

export const BASS_HZ: readonly [number, number] = [20, 150];
export const MID_HZ: readonly [number, number] = [150, 2000];
export const TREBLE_HZ: readonly [number, number] = [2000, 12000];

/** Tracks a slowly decaying peak and maps values to 0..1 against it (automatic gain). */
export class AdaptiveGain {
  private peak = 0;
  private readonly halfLifeSec: number;
  private readonly floor: number;

  constructor(halfLifeSec = 10, floor = 1e-4) {
    this.halfLifeSec = halfLifeSec;
    this.floor = floor;
  }

  reset(): void {
    this.peak = 0;
  }

  next(value: number, dtSec: number): number {
    this.peak *= Math.pow(0.5, dtSec / this.halfLifeSec);
    if (value > this.peak) this.peak = value;
    // Below the floor it is silence / noise: do not amplify it to full scale.
    const ref = Math.max(this.peak, this.floor);
    const out = value / ref;
    return out > 1 ? 1 : out > 0 ? out : 0;
  }
}

/** One-pole smoother with separate attack and release time constants (frame-rate independent). */
export class AttackRelease {
  private y = 0;
  private readonly attackSec: number;
  private readonly releaseSec: number;

  constructor(attackSec = 0.01, releaseSec = 0.2) {
    this.attackSec = attackSec;
    this.releaseSec = releaseSec;
  }

  reset(): void {
    this.y = 0;
  }

  next(x: number, dtSec: number): number {
    const tau = x > this.y ? this.attackSec : this.releaseSec;
    this.y += (x - this.y) * (1 - Math.exp(-dtSec / tau));
    return this.y;
  }
}

export interface AnalyzerOptions {
  sampleRate: number;
  fftSize: number;
  /** minimum time between two onsets, ms (default 100) */
  minOnsetIntervalMs?: number;
  /** threshold = mean + max(sensitivity × std, 0.5 × mean) of the last 1.5 s of flux (default 2) */
  onsetSensitivity?: number;
}

interface Band {
  lo: number;
  hi: number;
  gain: AdaptiveGain;
  smooth: AttackRelease;
}

const FLUX_HISTORY_MS = 1500;
/** compare against a spectrum at least this old, so 60 Hz and 120 Hz displays behave alike */
const FLUX_MIN_DT_MS = 12;
const SILENCE_RMS = 1e-4;

export class AudioAnalyzer {
  readonly sampleRate: number;
  readonly fftSize: number;
  private readonly minOnsetIntervalMs: number;
  private readonly sensitivity: number;

  private readonly bands: Band[];
  private readonly rmsGain = new AdaptiveGain();
  private readonly rmsSmooth = new AttackRelease();

  private readonly fluxLo: number;
  private readonly fluxHi: number;
  private readonly fluxBands: { lo: number; hi: number; weight: number }[];
  private readonly mags: Float32Array;
  private readonly power: Float32Array;
  private readonly timbre: TimbreAnalyzer;
  /** ring of compressed spectra for the flux reference */
  private readonly specRing: Float32Array[];
  private readonly specTimes: number[];
  private specHead = 0;

  private fluxTimes: number[] = [];
  private fluxValues: number[] = [];
  private prevFlux = 0;
  private lastOnsetMs = -Infinity;
  private lastTime = NaN;
  private frame: AudioFrame;
  /** raw (un-normalised) flux of the last frame — the tempo envelope */
  flux = 0;

  constructor(options: AnalyzerOptions) {
    this.sampleRate = options.sampleRate;
    this.fftSize = options.fftSize;
    this.minOnsetIntervalMs = options.minOnsetIntervalMs ?? 100;
    this.sensitivity = options.onsetSensitivity ?? 2;
    const bins = this.fftSize / 2;
    this.mags = new Float32Array(bins);
    this.power = new Float32Array(bins);
    this.timbre = new TimbreAnalyzer(this.sampleRate, this.fftSize);
    this.bands = [BASS_HZ, MID_HZ, TREBLE_HZ].map(([lo, hi]) => {
      const [a, b] = this.binRange(lo, hi);
      return { lo: a, hi: b, gain: new AdaptiveGain(), smooth: new AttackRelease() };
    });
    [this.fluxLo, this.fluxHi] = this.binRange(30, 10000);
    const mk = (lo: number, hi: number, weight: number) => {
      const [a, b] = this.binRange(lo, hi);
      return { lo: Math.max(a, this.fluxLo), hi: Math.min(b, this.fluxHi), weight };
    };
    this.fluxBands = [mk(30, 200, 0.5), mk(200, 2500, 0.25), mk(2500, 10000, 0.25)].filter((b) => b.hi > b.lo);
    this.specRing = Array.from({ length: 6 }, () => new Float32Array(bins));
    this.specTimes = new Array(6).fill(NaN);
    this.frame = emptyFrame(0);
  }

  /** [first, last) bin indices covering lo..hi Hz, at least one bin, never DC. */
  private binRange(loHz: number, hiHz: number): [number, number] {
    const bins = this.fftSize / 2;
    const hzPerBin = this.sampleRate / this.fftSize;
    const lo = Math.min(bins - 1, Math.max(1, Math.round(loHz / hzPerBin)));
    const hi = Math.min(bins, Math.max(lo + 1, Math.round(hiHz / hzPerBin) + 1));
    return [lo, hi];
  }

  reset(): void {
    for (const b of this.bands) {
      b.gain.reset();
      b.smooth.reset();
    }
    this.rmsGain.reset();
    this.rmsSmooth.reset();
    this.timbre.reset();
    this.specTimes.fill(NaN);
    this.fluxTimes = [];
    this.fluxValues = [];
    this.prevFlux = 0;
    this.flux = 0;
    this.lastOnsetMs = -Infinity;
    this.lastTime = NaN;
    this.frame = emptyFrame(0);
  }

  get lastFrame(): AudioFrame {
    return this.frame;
  }

  /**
   * @param freqDb AnalyserNode.getFloatFrequencyData output (dB, fftSize/2 bins, smoothing 0)
   * @param timeDomain AnalyserNode.getFloatTimeDomainData output
   * @param now performance.now() ms
   */
  process(freqDb: Float32Array, timeDomain: Float32Array, now: number): AudioFrame {
    if (!Number.isNaN(this.lastTime) && now - this.lastTime < 1) return this.frame;
    const dt = Number.isNaN(this.lastTime) ? 1 / 60 : Math.min(0.25, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // RMS over the newest ~20 ms
    const tdLen = Math.min(timeDomain.length, Math.max(256, Math.round(this.sampleRate * 0.02)));
    let sq = 0;
    for (let i = timeDomain.length - tdLen; i < timeDomain.length; i++) sq += timeDomain[i] * timeDomain[i];
    const rmsRaw = Math.sqrt(sq / tdLen);

    const bins = this.mags.length;
    const mags = this.mags;
    for (let i = 0; i < bins; i++) {
      const db = freqDb[i];
      mags[i] = db > -160 ? Math.pow(10, db / 20) : 0;
      this.power[i] = mags[i] * mags[i];
    }

    const levels: number[] = [];
    for (const band of this.bands) {
      let s = 0;
      for (let i = band.lo; i < band.hi; i++) s += mags[i] * mags[i];
      const raw = Math.sqrt(s / (band.hi - band.lo));
      levels.push(band.smooth.next(band.gain.next(raw, dt), dt));
    }
    const rms = this.rmsSmooth.next(this.rmsGain.next(rmsRaw, dt), dt);

    // Spectral flux on log-compressed magnitudes against a spectrum ≥ FLUX_MIN_DT_MS old.
    const ringLen = this.specRing.length;
    const cur = this.specRing[this.specHead];
    for (let i = this.fluxLo; i < this.fluxHi; i++) cur[i] = Math.log1p(1000 * mags[i]);
    let ref: Float32Array | null = null;
    for (let k = 1; k < ringLen; k++) {
      const idx = (this.specHead + ringLen - k) % ringLen;
      const t = this.specTimes[idx];
      if (Number.isNaN(t)) break;
      ref = this.specRing[idx];
      if (now - t >= FLUX_MIN_DT_MS) break;
    }
    // Per-band flux, each normalised by its width: a kick moves a handful of low bins, a
    // hi-hat hundreds of high ones — unweighted, the hats would drown the beat.
    let flux = 0;
    if (ref) {
      for (const fb of this.fluxBands) {
        let s = 0;
        for (let i = fb.lo; i < fb.hi; i++) {
          const d = cur[i] - ref[i];
          if (d > 0) s += d;
        }
        flux += (fb.weight * s) / (fb.hi - fb.lo);
      }
    }
    this.specTimes[this.specHead] = now;
    this.specHead = (this.specHead + 1) % ringLen;
    this.flux = flux;

    // Adaptive threshold from the recent past (excluding this frame).
    while (this.fluxTimes.length > 0 && now - this.fluxTimes[0] > FLUX_HISTORY_MS) {
      this.fluxTimes.shift();
      this.fluxValues.shift();
    }
    const count = this.fluxValues.length;
    let mean = 0;
    for (const v of this.fluxValues) mean += v;
    mean = count > 0 ? mean / count : 0;
    let varSum = 0;
    for (const v of this.fluxValues) varSum += (v - mean) * (v - mean);
    const std = count > 1 ? Math.sqrt(varSum / count) : 0;
    // std alone is too permissive for steady noise (small std ⇒ chance crossings), hence the
    // additional relative margin.
    const threshold = mean + Math.max(this.sensitivity * std, 0.5 * mean) + 0.002;

    const audible = rmsRaw > SILENCE_RMS;
    const onset =
      audible &&
      count >= 8 &&
      flux > threshold &&
      flux >= this.prevFlux &&
      now - this.lastOnsetMs >= this.minOnsetIntervalMs;
    if (onset) this.lastOnsetMs = now;
    const strength = audible ? Math.min(1, Math.max(0, (flux - mean) / (4 * std + 0.004))) : 0;

    this.fluxTimes.push(now);
    this.fluxValues.push(flux);
    this.prevFlux = flux;

    this.frame = {
      time: now,
      rms,
      bass: levels[0],
      mid: levels[1],
      treble: levels[2],
      onset,
      onsetStrength: strength,
      timbre: audible ? this.timbre.process(this.power, now) : null,
    };
    return this.frame;
  }
}

export function emptyFrame(time: number): AudioFrame {
  return { time, rms: 0, bass: 0, mid: 0, treble: 0, onset: false, onsetStrength: 0 };
}
