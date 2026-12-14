// Audio energy of labelled real-instrument mixes through the real chain
// (AudioAnalyzer → TempoEstimator → MoodEstimator, no genre, no lyrics):
//   CALIB_DIR=<dir with wav/ and tools/mixes.json> pnpm vitest run --config scripts/calibration/vitest.config.ts energy
// mixes.json: { name: { label: 'low' | 'mid' | 'high', stems: ['<pack>/<loop name>', …] } }, the wavs
// are the loops converted with `afconvert -f WAVE -d LEI16@48000 -c 1`.
import { existsSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { MoodEstimator, energyFeatures } from '../../src/plan/mood';
import { analyse } from './run';
import { mixLoops, readWavMono } from './wav';

const DIR = process.env.CALIB_DIR ?? '';
const EXTRA = (process.env.CALIB_EXTRA ?? '').split(';').filter(Boolean);

it.skipIf(!DIR)('energy of labelled mixes', () => {
  const mixes = JSON.parse(readFileSync(`${DIR}/tools/mixes.json`, 'utf8')) as Record<string, { label: string; stems: string[] }>;
  const rows: string[] = [];
  const byLabel: Record<string, number[]> = {};
  const one = (name: string, label: string, pcm: Float32Array, sr: number, gain = 1) => {
    if (gain !== 1) pcm = pcm.map((v) => v * gain);
    const mood = new MoodEstimator();
    mood.setTrack({ genre: null });
    let at10 = NaN;
    let lockAt = NaN;
    const r = analyse(pcm, sr, 2048, 60, (frame, grid, t) => {
      const m = mood.update({ audio: frame, grid, key: null, playing: true });
      if (Number.isNaN(at10) && t >= 10) at10 = mood.audioEnergy ?? NaN;
      if (Number.isNaN(lockAt) && m?.locked) lockAt = t;
    });
    const st = mood.stats;
    const f = energyFeatures(st, r.grid.bpm);
    const e = mood.audioEnergy ?? NaN;
    (byLabel[label] ??= []).push(e);
    rows.push(`${name.padEnd(26)} ${label.padEnd(5)} E ${e.toFixed(2)} (10 s: ${at10.toFixed(2)}) lock ${lockAt.toFixed(0).padStart(3)} | hit ${st.hitRate?.toFixed(1)} bright ${st.brightDb?.toFixed(0)} full ${st.fullness?.toFixed(2)} bass ${st.bassDb?.toFixed(0)} lvStd ${st.levelStdDb?.toFixed(1)} pulse ${st.pulse?.toFixed(2)} bpm ${r.grid.bpm?.toFixed(0)} | ${f ? Object.entries(f).map(([k, v]) => `${k} ${v === null ? '–' : v.toFixed(2)}`).join(' ') : ''}`);
  };
  for (const [name, def] of Object.entries(mixes)) {
    const stems = def.stems.map((s) => readWavMono(`${DIR}/wav/${s.replace(/\//g, '__')}.wav`));
    const pcm = mixLoops(stems.map((s) => s.pcm), stems[0].sampleRate, 26);
    one(name, def.label, pcm, stems[0].sampleRate);
    if (name === 'disco_boogie_full' || name === 'piano_longing') one(`${name} −18 dB`, def.label, pcm, stems[0].sampleRate, 0.125);
  }
  for (const f of EXTRA) {
    if (!existsSync(f)) continue;
    const w = readWavMono(f);
    one(f.split('/').pop()!.replace('.wav', ''), '?', w.pcm.subarray(60 * w.sampleRate, 90 * w.sampleRate), w.sampleRate);
  }
  const range = Object.entries(byLabel).map(([l, v]) => `${l} ${Math.min(...v).toFixed(2)}–${Math.max(...v).toFixed(2)}`).join(' · ');
  console.log('\n' + rows.join('\n') + '\n' + range);
});
