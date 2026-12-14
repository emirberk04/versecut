// Drive the real analysis chain (AudioAnalyzer → TempoEstimator → MoodEstimator statistics) over
// PCM the way AudioEngine does at 60 fps.
import { AudioAnalyzer } from '../../src/core/audio/features';
import { TempoEstimator } from '../../src/core/audio/tempo';
import { fftMagDb } from '../../src/core/audio/testSignal';
import type { AudioFrame, BeatGrid } from '../../src/core/types';

export interface RunResult {
  frames: AudioFrame[];
  grids: { t: number; grid: BeatGrid }[];
  grid: BeatGrid;
  seconds: number;
}

export function analyse(pcm: Float32Array, sampleRate: number, fftSize = 2048, fps = 60, onFrame?: (f: AudioFrame, grid: BeatGrid, tSec: number) => void): RunResult {
  const analyzer = new AudioAnalyzer({ sampleRate, fftSize });
  const tempo = new TempoEstimator();
  const latencyMs = (fftSize / 2 / sampleRate) * 1000;
  const origin = 10_000;
  const frames: AudioFrame[] = [];
  const grids: { t: number; grid: BeatGrid }[] = [];
  let lastGridT = -1;
  for (let f = 0; ; f++) {
    const tSec = fftSize / sampleRate + f / fps;
    const end = Math.round(tSec * sampleRate);
    if (end > pcm.length) break;
    const win = pcm.subarray(end - fftSize, end);
    const now = origin + tSec * 1000;
    const frame = analyzer.process(fftMagDb(win), win, now);
    tempo.push(now - latencyMs, analyzer.flux);
    const grid = tempo.estimate(now - latencyMs);
    frames.push(frame);
    if (tSec - lastGridT >= 1) { lastGridT = tSec; grids.push({ t: tSec, grid: { ...grid } }); }
    onFrame?.(frame, grid, tSec);
  }
  return { frames, grids, grid: tempo.getGrid(), seconds: pcm.length / sampleRate };
}
