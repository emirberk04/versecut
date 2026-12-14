// End-to-end check of the analysis chain on synthesized audio: PCM → (AnalyserNode-like
// Blackman FFT in dB) → AudioAnalyzer → TempoEstimator, driven at 60 fps like AudioEngine.
import { describe, expect, it } from 'vitest';
import { AudioAnalyzer } from './features';
import { TempoEstimator, circularDiff } from './tempo';

const SR = 48000;
const FFT = 2048;

function fftMagDb(frame: Float32Array): Float32Array {
  const n = frame.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const w = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a); // Blackman, as AnalyserNode
    re[i] = frame[i] * w;
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const t = re[i];
      re[i] = re[j];
      re[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  const out = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) out[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / n);
  return out;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
}

/** Kick on every beat, snare on 2 & 4, hats on eighths, a sustained bass note and a noise bed. */
function synth(bpm: number, seconds: number, firstBeatSec: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  const rnd = lcg(42);
  const beat = 60 / bpm;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    out[i] = 0.01 * rnd() + 0.08 * Math.sin(2 * Math.PI * 55 * t) + 0.03 * Math.sin(2 * Math.PI * 440 * t);
  }
  const add = (at: number, dur: number, fn: (t: number) => number) => {
    const start = Math.round(at * SR);
    const len = Math.round(dur * SR);
    for (let i = 0; i < len && start + i < out.length; i++) if (start + i >= 0) out[start + i] += fn(i / SR);
  };
  for (let k = 0; firstBeatSec + k * beat < seconds; k++) {
    const at = firstBeatSec + k * beat;
    add(at, 0.18, (t) => 0.8 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-t * 40)) * t));
    if (k % 2 === 1) add(at, 0.12, (t) => 0.35 * Math.exp(-t * 35) * rnd());
    add(at + beat / 2, 0.04, (t) => 0.12 * Math.exp(-t * 90) * rnd());
  }
  return out;
}

function run(bpm: number, seconds: number) {
  const firstBeatSec = 0.3;
  const pcm = synth(bpm, seconds, firstBeatSec);
  const analyzer = new AudioAnalyzer({ sampleRate: SR, fftSize: FFT });
  const tempo = new TempoEstimator();
  const latencyMs = (FFT / 2 / SR) * 1000; // window centre
  const origin = 10_000; // performance.now() at sample 0
  const onsets: number[] = [];
  let bassPeak = 0;
  for (let f = 0; ; f++) {
    const tSec = FFT / SR + f / 60;
    const endSample = Math.round(tSec * SR);
    if (endSample > pcm.length) break;
    const frame = pcm.subarray(endSample - FFT, endSample);
    const now = origin + tSec * 1000;
    const res = analyzer.process(fftMagDb(frame), frame, now);
    tempo.push(now - latencyMs, analyzer.flux);
    tempo.estimate(now - latencyMs);
    if (res.onset) onsets.push(now - latencyMs);
    bassPeak = Math.max(bassPeak, res.bass);
  }
  return { grid: tempo.getGrid(), onsets, firstBeatMs: origin + firstBeatSec * 1000, bassPeak };
}

describe('audio pipeline on synthesized drums', () => {
  for (const bpm of [92, 120, 145]) {
    it(`${bpm} BPM: tempo, phase and onsets`, () => {
      const { grid, onsets, firstBeatMs, bassPeak } = run(bpm, 10);
      const period = 60000 / bpm;
      expect(grid.bpm).not.toBeNull();
      expect(Math.abs(grid.bpm! - bpm)).toBeLessThan(1.5);
      expect(grid.confidence).toBeGreaterThan(0.25);
      // beat phase within ±40 ms of the kicks (FFT window smear + frame quantisation)
      expect(Math.abs(circularDiff(grid.phaseMs!, firstBeatMs, period))).toBeLessThan(40);
      // most kicks produce an onset close to the beat
      const beats = Math.floor((10 - 0.3) / (60 / bpm));
      const nearBeat = onsets.filter((t) => Math.abs(circularDiff(t, firstBeatMs, period)) < 45).length;
      expect(nearBeat).toBeGreaterThan(beats * 0.8);
      expect(bassPeak).toBeGreaterThan(0.6);
    });
  }
});
