// Tempo evaluation on loops of known tempo (loop length ⇒ BPM): what the live estimator reports
// second by second, and how the errors are related to the true tempo (2:3, 3:2, 4:3 …).
//   CALIB_DIR=<dir with wav/ and tools/tempo-mixes.json> pnpm vitest run --config scripts/calibration/vitest.config.ts tempo
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { analyse } from './run';
import { mixLoops, readWavMono } from './wav';

const DIR = process.env.CALIB_DIR ?? '';
const RATIOS: [string, number][] = [['ok', 1], ['ok', 2], ['ok', 0.5], ['2:3', 2 / 3], ['3:2', 1.5], ['4:3', 4 / 3], ['3:4', 0.75], ['1:3', 1 / 3], ['3:1', 3]];
const classify = (est: number | null, truth: number) => {
  if (est === null) return '–';
  for (const [name, r] of RATIOS) if (Math.abs(est / (truth * r) - 1) < 0.025) return name;
  return `x${(est / truth).toFixed(2)}`;
};

it.skipIf(!DIR)('tempo on known loops', () => {
  const mixes = JSON.parse(readFileSync(`${DIR}/tools/tempo-mixes.json`, 'utf8')) as Record<string, { bpm: number; stems: string[] }>;
  let okSec = 0;
  let allSec = 0;
  let lockedBy10 = 0;
  const rows: string[] = [];
  for (const [name, def] of Object.entries(mixes)) {
    const stems = def.stems.map((s) => readWavMono(`${DIR}/wav/${s.replace(/\//g, '__')}.wav`));
    const r = analyse(mixLoops(stems.map((s) => s.pcm), stems[0].sampleRate, 30), stems[0].sampleRate);
    const cls = r.grids.map((g) => classify(g.grid.bpm, def.bpm));
    const after = r.grids.filter((g) => g.t >= 5);
    okSec += after.filter((g) => classify(g.grid.bpm, def.bpm) === 'ok' && g.grid.confidence >= 0.3).length;
    allSec += after.length;
    const at10 = r.grids.find((g) => g.t >= 10)!;
    if (classify(at10.grid.bpm, def.bpm) === 'ok' && at10.grid.confidence >= 0.3) lockedBy10++;
    rows.push(`${name.padEnd(18)} true ${String(def.bpm).padStart(3)} | ${r.grids.map((g, i) => (i % 2 === 0 ? `${g.grid.bpm?.toFixed(0) ?? '–'}${cls[i] === 'ok' ? '' : `(${cls[i]})`}@${g.grid.confidence.toFixed(2)}` : '')).filter(Boolean).join(' ')}`);
  }
  console.log('\n' + rows.join('\n') + `\ncorrect+confident seconds after 5 s: ${okSec}/${allSec} · correct at 10 s: ${lockedBy10}/${Object.keys(mixes).length}`);
});
