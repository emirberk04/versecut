import { it } from 'vitest';
import { AudioAnalyzer } from '../../src/core/audio/features';
import { autocorrelate, conditionEnvelope } from '../../src/core/audio/tempo';
import { fftMagDb } from '../../src/core/audio/testSignal';
import { mixLoops, readWavMono } from './wav';

const DIR = process.env.CALIB_DIR ?? '';
const NAME = process.env.ACF_STEMS ?? '';
it.skipIf(!DIR || !NAME)('acf dump', () => {
  const stems = NAME.split(';').map((s) => readWavMono(`${DIR}/wav/${s.replace(/\//g, '__')}.wav`));
  const sr = stems[0].sampleRate;
  const pcm = mixLoops(stems.map((s) => s.pcm), sr, 16);
  const an = new AudioAnalyzer({ sampleRate: sr, fftSize: 2048 });
  const env = new Float32Array(1200);
  for (let i = 0; i < 1200; i++) {
    const end = Math.round((2048 / sr + i / 100) * sr);
    const win = pcm.subarray(end - 2048, end);
    an.process(fftMagDb(win), win, 1000 + i * 10);
    env[i] = an.flux;
  }
  const y = conditionEnvelope(env);
  const acf = autocorrelate(y, 400);
  const peaks: string[] = [];
  for (let l = 15; l < 399; l++) if (acf[l] > acf[l - 1] && acf[l] >= acf[l + 1] && acf[l] > 0.08) peaks.push(`${(l / 100).toFixed(2)}s:${acf[l].toFixed(2)}`);
  console.log('\nACF peaks ' + peaks.join(' '));
});
