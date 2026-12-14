import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { analyse } from './run';
import { mixLoops, readWavMono } from './wav';

const DIR = process.env.CALIB_DIR ?? '';
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const std = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

it.skipIf(!DIR)('feature exploration', () => {
  const mixes = JSON.parse(readFileSync(`${DIR}/tools/mixes.json`, 'utf8')) as Record<string, { label: string; stems: string[] }>;
  const rows: string[] = [];
  const data: Record<string, unknown>[] = [];
  const doOne = (name: string, label: string, pcm: Float32Array, sr: number) => {
    const r = analyse(pcm, sr);
    const tm = r.frames.map((f) => f.timbre).filter((t) => !!t);
    const sec = r.frames.length / 60;
    const rise = tm.reduce((s, t) => s + t!.rise, 0) / sec;
    const riseH = tm.reduce((s, t) => s + t!.riseHigh, 0) / sec;
    const riseL = tm.reduce((s, t) => s + t!.riseLow, 0) / sec;
    const bright = mean(tm.map((t) => t!.brightDb));
    const bass = mean(tm.map((t) => t!.bassDb));
    const lv = tm.map((t) => t!.levelDb);
    const full = mean(tm.map((t) => t!.fullness));
    const hits = (thr: number) => { let n = 0; let last = -9; r.frames.forEach((f, i) => { if (f.timbre && f.timbre.riseHigh >= thr && i - last >= 4) { n++; last = i; } }); return n / sec; };
    const hitStrength = tm.reduce((s, t) => s + Math.max(0, t!.riseHigh - 3), 0) / sec;
    const onsets = r.frames.filter((f) => f.onset).length / sec;
    const rms = mean(r.frames.map((f) => f.rms));
    const late = r.grids.filter((g) => g.t > 6);
    data.push({ name, label, riseH, bright, bass, lvStd: std(lv), full, hit3: hits(3), hit4: hits(4.5), hit6: hits(6), hit10: hits(10), hs: hitStrength, onsets, rms,
      bpm: r.grid.bpm, conf: mean(late.map((g) => g.grid.confidence)), bpms: late.map((g) => Math.round(g.grid.bpm ?? 0)) });
    rows.push([name.padEnd(26), label.padEnd(5), `hi ${riseH.toFixed(1).padStart(5)}`, `lo ${riseL.toFixed(1).padStart(5)}`,
      `bright ${bright.toFixed(1).padStart(6)}`, `bass ${bass.toFixed(1).padStart(6)}`, `lvStd ${std(lv).toFixed(1).padStart(4)}`, `full ${full.toFixed(2)}`, `hit3 ${hits(3).toFixed(1)}`, `hit6 ${hits(6).toFixed(1)}`, `hit10 ${hits(10).toFixed(1)}`, `hs ${hitStrength.toFixed(0).padStart(3)}`,
      `ons ${onsets.toFixed(2)}`, `bpm ${late.map((g) => g.grid.bpm?.toFixed(0)).filter((v, i, a) => a.indexOf(v) === i).join('/')}`,
      `conf ${mean(late.map((g) => g.grid.confidence)).toFixed(2)}`, `first ${r.grids.find((g) => g.grid.bpm !== null)?.t.toFixed(0)}`].join(' | '));
  };
  for (const [name, def] of Object.entries(mixes)) {
    const stems = def.stems.map((s) => readWavMono(`${DIR}/wav/${s.replace(/\//g, '__')}.wav`));
    doOne(name, def.label, mixLoops(stems.map((s) => s.pcm), stems[0].sampleRate, 24), stems[0].sampleRate);
  }
  for (const f of ['penumbra', 'unraveling', 'katabasis-i', 'memories-of-stone', 'shadows-and-dust']) {
    const p = `${DIR}/wav/fener__${f}.wav`;
    if (!existsSync(p)) continue;
    const w = readWavMono(p);
    doOne(`fener_${f}`, '?', w.pcm.subarray(60 * w.sampleRate, 90 * w.sampleRate), w.sampleRate);
  }
  console.log('\n' + rows.join('\n'));
  writeFileSync(`${DIR}/features.json`, JSON.stringify(data, null, 1));
});
