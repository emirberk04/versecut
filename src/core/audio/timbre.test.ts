// Timbre features and the energy they give: TimbreAnalyzer on hand-made spectra, and the whole
// chain (PCM → FFT → AudioAnalyzer → TempoEstimator → MoodEstimator) on a sparse piano-like
// and a dense drum-like signal — the two ends the 10-song test could not tell apart.
import { describe, expect, it } from 'vitest';
import { MoodEstimator } from '../../plan/mood';
import { AudioAnalyzer } from './features';
import { TempoEstimator } from './tempo';
import { fftMagDb } from './testSignal';
import { HIT_MIN_INTERVAL_MS, TIMBRE_HI_HZ, TimbreAnalyzer } from './timbre';

const SR = 48000;
const FFT = 2048;
const HZ = SR / FFT;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
}

/** power spectrum from a level-per-frequency function (dB) */
function power(levelDb: (hz: number) => number): Float32Array {
  const out = new Float32Array(FFT / 2);
  for (let i = 0; i < out.length; i++) out[i] = Math.pow(10, levelDb(i * HZ) / 10);
  return out;
}

describe('TimbreAnalyzer', () => {
  it('silence has no timbre; the first frame after it has nothing to rise from', () => {
    const an = new TimbreAnalyzer(SR, FFT);
    expect(an.process(power(() => -160), 0)).toBeNull();
    const first = an.process(power(() => -40), 16)!;
    expect(first.rise).toBe(0);
    expect(first.hit).toBe(false);
    expect(first.fullness).toBe(1);
  });

  it('a high-band jump is a hit, at most one per HIT_MIN_INTERVAL_MS; a bass jump is not', () => {
    const an = new TimbreAnalyzer(SR, FFT);
    const bed = power(() => -50);
    const hat = power((f) => (f >= 3000 ? -30 : -50));
    const kick = power((f) => (f <= 150 ? -20 : -50));
    an.process(bed, 0);
    an.process(bed, 16);
    const h = an.process(hat, 32)!;
    expect(h.hit).toBe(true);
    expect(h.riseHigh).toBeGreaterThan(15);
    expect(h.riseLow).toBe(0);
    an.process(bed, 48);
    expect(an.process(hat, 64)!.hit).toBe(false); // 32 ms after the last hit
    an.process(bed, 80);
    expect(an.process(hat, 32 + HIT_MIN_INTERVAL_MS + 16)!.hit).toBe(true);
    an.process(bed, 200);
    an.process(bed, 216);
    const k = an.process(kick, 232)!;
    expect(k.hit).toBe(false);
    expect(k.riseLow).toBeGreaterThan(15);
    // steady input never rises
    an.process(bed, 300);
    expect(an.process(bed, 316)!.rise).toBeCloseTo(0, 6);
  });

  it('brightness, bass share and fullness are ratios: gain does not move them', () => {
    const shape = (f: number) => (f < 150 ? -20 : f < 4000 ? -35 : -50);
    const a = new TimbreAnalyzer(SR, FFT).process(power(shape), 0)!;
    const b = new TimbreAnalyzer(SR, FFT).process(power((f) => shape(f) - 30), 0)!;
    expect(b.brightDb).toBeCloseTo(a.brightDb, 3);
    expect(b.bassDb).toBeCloseTo(a.bassDb, 3);
    expect(b.fullness).toBe(a.fullness);
    expect(b.levelDb).toBeCloseTo(a.levelDb - 30, 3);
    expect(a.bassDb).toBeGreaterThan(-6); // bass heavy
    expect(a.brightDb).toBeLessThan(-12);
    // a narrow-band sound uses little of the spectrum
    const narrow = new TimbreAnalyzer(SR, FFT).process(power((f) => (f > 300 && f < 600 ? -20 : -90)), 0)!;
    expect(narrow.fullness).toBeLessThan(0.25);
    expect(TIMBRE_HI_HZ).toBeLessThan(SR / 2);
  });
});

// ---------------------------------------------------------------------------------------

/** One soft-attack, slowly decaying note with a few harmonics every `everySec` (no percussion). */
function pianoLike(seconds: number, everySec = 0.9): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const notes = [220, 261.6, 329.6, 196, 293.7];
  for (let k = 0; k * everySec < seconds; k++) {
    const f0 = notes[k % notes.length];
    const start = Math.round(k * everySec * SR);
    const len = Math.round(2.5 * SR);
    for (let i = 0; i < len && start + i < out.length; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 0.02) * Math.exp(-t * 1.6);
      out[start + i] += env * (0.3 * Math.sin(2 * Math.PI * f0 * t) + 0.12 * Math.sin(2 * Math.PI * 2 * f0 * t) + 0.05 * Math.sin(2 * Math.PI * 3 * f0 * t));
    }
  }
  return out;
}

/** Kick on the beat, snare on 2 & 4, sixteenth-note hats, sustained bass, bright noise bed. */
function drumLike(seconds: number, bpm = 124): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const rnd = lcg(7);
  const beat = 60 / bpm;
  let lp = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const n = rnd();
    lp += 0.2 * (n - lp);
    out[i] = 0.02 * (n - lp) + 0.1 * Math.sin(2 * Math.PI * 55 * t) + 0.04 * Math.sin(2 * Math.PI * 440 * t);
  }
  const add = (at: number, dur: number, fn: (t: number) => number) => {
    const start = Math.round(at * SR);
    const len = Math.round(dur * SR);
    for (let i = 0; i < len && start + i < out.length; i++) out[start + i] += fn(i / SR);
  };
  for (let k = 0; 0.2 + k * beat < seconds; k++) {
    const at = 0.2 + k * beat;
    add(at, 0.18, (t) => 0.8 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-t * 40)) * t));
    if (k % 2 === 1) add(at, 0.12, (t) => 0.4 * Math.exp(-t * 35) * rnd());
    for (let h = 0; h < 4; h++) add(at + (h * beat) / 4, 0.04, (t) => 0.2 * Math.exp(-t * 90) * rnd());
  }
  return out;
}

function chain(pcm: Float32Array) {
  const analyzer = new AudioAnalyzer({ sampleRate: SR, fftSize: FFT });
  const tempo = new TempoEstimator();
  const mood = new MoodEstimator();
  mood.setTrack({ genre: null });
  const latencyMs = (FFT / 2 / SR) * 1000;
  for (let f = 0; ; f++) {
    const tSec = FFT / SR + f / 60;
    const end = Math.round(tSec * SR);
    if (end > pcm.length) break;
    const win = pcm.subarray(end - FFT, end);
    const now = 10_000 + tSec * 1000;
    const frame = analyzer.process(fftMagDb(win), win, now);
    tempo.push(now - latencyMs, analyzer.flux);
    mood.update({ audio: frame, grid: tempo.estimate(now - latencyMs), key: null, playing: true, now });
  }
  return { stats: mood.stats, energy: mood.audioEnergy!, grid: tempo.getGrid() };
}

describe('energy of synthetic signals through the whole chain', () => {
  const piano = chain(pianoLike(14));
  const drums = chain(drumLike(14));

  it('sparse piano-like notes: few hits, dark, low energy', () => {
    expect(piano.stats.hitRate!).toBeLessThan(1.5);
    expect(piano.stats.brightDb!).toBeLessThan(-40);
    expect(piano.energy).toBeLessThan(0.3);
  });

  it('dense drum-like pattern: many hits, bright, full, high energy, tempo found', () => {
    expect(drums.stats.hitRate!).toBeGreaterThan(4);
    expect(drums.stats.brightDb!).toBeGreaterThan(piano.stats.brightDb! + 10);
    expect(drums.stats.fullness!).toBeGreaterThan(piano.stats.fullness!);
    expect(drums.energy).toBeGreaterThan(0.65);
    expect(drums.energy - piano.energy).toBeGreaterThan(0.4);
    expect(Math.abs(drums.grid.bpm! - 124)).toBeLessThan(1.5);
  });

  it('is gain invariant: −18 dB changes nothing (the old level-based energy could not do this)', () => {
    const quietDrums = chain(drumLike(14).map((v) => v * 0.125));
    const quietPiano = chain(pianoLike(14).map((v) => v * 0.125));
    expect(quietDrums.energy).toBeCloseTo(drums.energy, 1);
    expect(Math.abs(quietDrums.energy - drums.energy)).toBeLessThan(0.04);
    expect(Math.abs(quietPiano.energy - piano.energy)).toBeLessThan(0.04);
    expect(quietDrums.stats.hitRate!).toBeCloseTo(drums.stats.hitRate!, 0);
  });
});
