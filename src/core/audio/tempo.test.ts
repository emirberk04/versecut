import { describe, expect, it } from 'vitest';
import { TempoEstimator, circularDiff } from './tempo';
import { AdaptiveGain, AttackRelease, AudioAnalyzer } from './features';

/** Deterministic PRNG so the tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ClickOptions {
  bpm: number;
  seconds: number;
  fps?: number;
  /** time of the first click, ms */
  offsetMs?: number;
  /** flux noise floor relative to a click */
  noise?: number;
  /** add weaker off-beat (eighth note) hits */
  offbeat?: number;
  seed?: number;
}

/**
 * Feed a synthetic click track the way AudioEngine does: one flux value per display frame
 * (jittered frame times), a click contributes to the frame in which it happens.
 */
function runClicks(est: TempoEstimator, o: ClickOptions): number {
  const rand = mulberry32(o.seed ?? 1);
  const fps = o.fps ?? 60;
  const period = 60000 / o.bpm;
  const start = 5000; // arbitrary performance.now() origin
  const first = start + (o.offsetMs ?? 137);
  let prev = start;
  let t = start;
  const end = start + o.seconds * 1000;
  while (t < end) {
    t += 1000 / fps + (rand() - 0.5) * 2; // ±1 ms frame jitter
    let flux = (o.noise ?? 0) * rand();
    // clicks inside (prev, t]
    const k0 = Math.ceil((prev - first) / period);
    for (let k = Math.max(0, k0); first + k * period <= t; k++) {
      if (first + k * period > prev) flux += 1 + 0.2 * rand();
    }
    if (o.offbeat) {
      const half = first + period / 2;
      const h0 = Math.ceil((prev - half) / period);
      for (let k = Math.max(0, h0); half + k * period <= t; k++) {
        if (half + k * period > prev) flux += o.offbeat;
      }
    }
    est.push(t, flux);
    est.estimate(t);
    prev = t;
  }
  return first;
}

describe('TempoEstimator on synthetic click tracks', () => {
  for (const bpm of [72, 85, 96, 110, 120, 128, 140, 150, 174]) {
    it(`finds ${bpm} BPM and the beat phase within 10 s`, () => {
      const est = new TempoEstimator();
      const first = runClicks(est, { bpm, seconds: 10, noise: 0.05, seed: bpm });
      const grid = est.getGrid();
      expect(grid.bpm).not.toBeNull();
      expect(Math.abs(grid.bpm! - bpm)).toBeLessThan(1);
      expect(grid.confidence).toBeGreaterThan(0.5);
      const period = 60000 / bpm;
      // the reference beat lines up with the clicks (frame quantisation ≈ ±17 ms)
      expect(Math.abs(circularDiff(grid.phaseMs!, first, period))).toBeLessThan(25);
    });
  }

  it('has a usable estimate after ~5 s', () => {
    const est = new TempoEstimator();
    runClicks(est, { bpm: 124, seconds: 5.2, noise: 0.05 });
    const grid = est.getGrid();
    expect(grid.bpm).not.toBeNull();
    expect(Math.abs(grid.bpm! - 124)).toBeLessThan(2.5);
  });

  it('gives nothing before 4 s and nothing on silence', () => {
    const est = new TempoEstimator();
    runClicks(est, { bpm: 120, seconds: 3 });
    expect(est.getGrid().bpm).toBeNull();
    const silent = new TempoEstimator();
    for (let t = 0; t < 8000; t += 16.7) {
      silent.push(t, 0);
      silent.estimate(t);
    }
    expect(silent.getGrid().bpm).toBeNull();
  });

  it('does not halve a fast tempo or double a slow one (octave folding)', () => {
    const fast = new TempoEstimator();
    runClicks(fast, { bpm: 168, seconds: 10, noise: 0.05 });
    expect(Math.abs(fast.getGrid().bpm! - 168)).toBeLessThan(1);
    // 80 BPM with weaker eighth-note hits must stay 80, not 160
    const slow = new TempoEstimator();
    runClicks(slow, { bpm: 80, seconds: 10, noise: 0.05, offbeat: 0.2 });
    expect(Math.abs(slow.getGrid().bpm! - 80)).toBeLessThan(1);
  });

  it('works at 120 Hz frame rate and with noise', () => {
    const est = new TempoEstimator();
    runClicks(est, { bpm: 100, seconds: 10, fps: 120, noise: 0.3, seed: 7 });
    expect(Math.abs(est.getGrid().bpm! - 100)).toBeLessThan(1);
  });

  it('follows a tempo change and reset() clears the grid', () => {
    const est = new TempoEstimator();
    runClicks(est, { bpm: 90, seconds: 10 });
    expect(Math.abs(est.getGrid().bpm! - 90)).toBeLessThan(1);
    est.reset();
    expect(est.getGrid()).toEqual({ bpm: null, confidence: 0, phaseMs: null });
    runClicks(est, { bpm: 132, seconds: 10 });
    expect(Math.abs(est.getGrid().bpm! - 132)).toBeLessThan(1);
  });
});

describe('feature helpers', () => {
  it('AdaptiveGain normalises to the recent peak and ignores silence', () => {
    const g = new AdaptiveGain(10, 1e-4);
    expect(g.next(0.00001, 0.016)).toBeLessThan(0.11);
    expect(g.next(0.5, 0.016)).toBe(1);
    expect(g.next(0.25, 0.016)).toBeCloseTo(0.5, 2);
    // after a long quiet stretch the gain has adapted upwards
    let v = 0;
    for (let i = 0; i < 60 * 60; i++) v = g.next(0.05, 1 / 60);
    expect(v).toBeGreaterThan(0.9);
  });

  it('AttackRelease rises fast and falls slowly', () => {
    const s = new AttackRelease(0.01, 0.2);
    const up = s.next(1, 1 / 60);
    expect(up).toBeGreaterThan(0.8);
    const down = s.next(0, 1 / 60);
    expect(down).toBeGreaterThan(up * 0.9);
  });
});

describe('AudioAnalyzer', () => {
  const sampleRate = 48000;
  const fftSize = 2048;
  const bins = fftSize / 2;
  const hz = sampleRate / fftSize;

  function spectrum(levelDb: (freq: number) => number): Float32Array {
    const out = new Float32Array(bins);
    for (let i = 0; i < bins; i++) out[i] = levelDb(i * hz);
    return out;
  }

  it('separates bass / mid / treble and outputs 0..1', () => {
    const an = new AudioAnalyzer({ sampleRate, fftSize });
    const td = new Float32Array(fftSize).fill(0.1);
    const bassOnly = spectrum((f) => (f >= 40 && f <= 120 ? -20 : -140));
    let frame = an.process(bassOnly, td, 0);
    for (let i = 1; i < 30; i++) frame = an.process(bassOnly, td, i * 16.7);
    expect(frame.bass).toBeGreaterThan(0.8);
    expect(frame.mid).toBeLessThan(0.05);
    expect(frame.treble).toBeLessThan(0.05);
    expect(frame.rms).toBeGreaterThan(0.8);
    for (const v of [frame.rms, frame.bass, frame.mid, frame.treble, frame.onsetStrength]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('detects onsets on spectral jumps, respects the minimum interval, stays quiet on steady input', () => {
    const an = new AudioAnalyzer({ sampleRate, fftSize, minOnsetIntervalMs: 100 });
    const rand = mulberry32(3);
    const td = new Float32Array(fftSize).fill(0.05);
    const onsets: number[] = [];
    // steady noise bed with a broadband hit every 500 ms lasting 3 frames
    for (let i = 0; i < 600; i++) {
      const t = i * (1000 / 60);
      const sinceHit = t % 500;
      const hit = t > 1000 && sinceHit < 50;
      const spec = spectrum(() => (hit ? -25 : -70) + rand() * 2);
      const frame = an.process(spec, td, t);
      if (frame.onset) onsets.push(t);
    }
    // one onset per hit (t = 1500, 2000 … < 10000) and no extras
    expect(onsets.length).toBeGreaterThanOrEqual(16);
    expect(onsets.length).toBeLessThanOrEqual(18);
    for (let i = 1; i < onsets.length; i++) expect(onsets[i] - onsets[i - 1]).toBeGreaterThan(400);
    for (const t of onsets) expect(t % 500).toBeLessThan(40);
  });

  it('reports no onsets in silence', () => {
    const an = new AudioAnalyzer({ sampleRate, fftSize });
    const td = new Float32Array(fftSize);
    const silent = new Float32Array(bins).fill(-Infinity);
    for (let i = 0; i < 200; i++) {
      const f = an.process(silent, td, i * 16.7);
      expect(f.onset).toBe(false);
      expect(f.bass).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------------------
// 10-song test of 8 Dec 2026: 2:3 errors on syncopated beats, flip-flopping grids, seeks

/** flux per display frame from a list of [time ms, strength] hits */
function runHits(est: TempoEstimator, hits: [number, number][], fromMs: number, toMs: number, noise = 0.05, seed = 3): void {
  const rand = mulberry32(seed);
  let prev = fromMs;
  let i = 0;
  while (i < hits.length && hits[i][0] <= fromMs) i++;
  for (let t = fromMs + 1000 / 60; t < toMs; t += 1000 / 60 + (rand() - 0.5) * 2) {
    let flux = noise * rand();
    for (; i < hits.length && hits[i][0] <= t; i++) if (hits[i][0] > prev) flux += hits[i][1];
    est.push(t, flux);
    est.estimate(t);
    prev = t;
  }
}

describe('TempoEstimator: syncopation, stability, seeks', () => {
  it('a beat with dotted (3-3-2) accents keeps its tempo instead of locking to 2/3 of it', () => {
    for (const bpm of [112, 150, 171]) {
      const beat = 60000 / bpm;
      const hits: [number, number][] = [];
      for (let bar = 0; bar * 4 * beat < 12000; bar++) {
        const t0 = 5200 + bar * 4 * beat;
        for (let b = 0; b < 4; b++) hits.push([t0 + b * beat, 0.7]); // the pulse
        for (const at of [0, 1.5, 3]) hits.push([t0 + at * beat + 1, 1.1]); // tresillo accents, louder
      }
      hits.sort((a, b) => a[0] - b[0]);
      const est = new TempoEstimator();
      runHits(est, hits, 5000, 17000);
      const got = est.getGrid().bpm!;
      expect(Math.abs(got - bpm), `${bpm} → ${got}`).toBeLessThan(2);
    }
  });

  it('hits without a pulse do not give a confident grid', () => {
    const rand = mulberry32(11);
    const hits: [number, number][] = [];
    for (let t = 5000; t < 25000; t += 180 + rand() * 900) hits.push([t, 0.6 + rand()]);
    const est = new TempoEstimator();
    let maxLate = 0;
    for (let t = 5000; t < 25000; t += 1000) {
      runHits(est, hits, t, t + 1000, 0.05, t);
      if (t >= 14000) maxLate = Math.max(maxLate, est.getGrid().confidence);
    }
    // under the Director's lock threshold (0.35): the estimates do not agree with each other
    expect(maxLate).toBeLessThan(0.35);
  });

  it('reset({ keepTempo }) keeps the tempo and finds the phase again from ~2 s of audio', () => {
    const est = new TempoEstimator();
    const first = runClicks(est, { bpm: 126, seconds: 10, noise: 0.05 });
    expect(Math.abs(est.getGrid().bpm! - 126)).toBeLessThan(1);
    est.reset({ keepTempo: true });
    const kept = est.getGrid();
    expect(Math.abs(kept.bpm! - 126)).toBeLessThan(1);
    expect(kept.phaseMs).toBeNull(); // not usable as a grid until the phase is back
    // the song continues somewhere else: same tempo, another phase
    const period = 60000 / 126;
    const hits: [number, number][] = [];
    const start = first + 40 * period + 190;
    for (let k = 0; k < 12; k++) hits.push([start + k * period, 1]);
    const from = start - 100;
    runHits(est, hits, from, from + 3000);
    const g = est.getGrid();
    expect(Math.abs(g.bpm! - 126)).toBeLessThan(1.5);
    expect(g.phaseMs).not.toBeNull();
    expect(Math.abs(circularDiff(g.phaseMs!, start, period))).toBeLessThan(30);
    // a plain reset forgets everything
    est.reset();
    expect(est.getGrid()).toEqual({ bpm: null, confidence: 0, phaseMs: null });
  });

  it('does not flip between a tempo and its double from one estimate to the next', () => {
    // equal on-beat and off-beat hits: 90 and 180 are both defensible; whichever comes first stays
    const est = new TempoEstimator();
    const seen = new Set<number>();
    const period = 60000 / 90;
    const hits: [number, number][] = [];
    for (let k = 0; k * period < 20000; k++) {
      hits.push([5100 + k * period, 1]);
      hits.push([5100 + (k + 0.5) * period, k % 3 === 0 ? 1.05 : 0.9]);
    }
    for (let t = 5000; t < 25000; t += 500) {
      runHits(est, hits, t, t + 500, 0.05, t);
      const b = est.getGrid().bpm;
      if (b !== null && t > 11000) seen.add(Math.round(b / 90));
    }
    expect(seen.size).toBe(1);
  });
});
