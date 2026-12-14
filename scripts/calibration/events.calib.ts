// Musical events (src/core/audio/musicEvents.ts) on arranged real-instrument loops, through the
// real chain (AudioAnalyzer → TempoEstimator → MusicEventDetector):
//   CALIB_DIR=<dir with wav/> pnpm vitest run --config scripts/calibration/vitest.config.ts events --reporter=verbose
// wav/ holds Apple Loops converted with `afconvert -f WAVE -d LEI16@48000 -c 1`, named
// "<pack>__<loop name>.wav"; a leading pack number ("02 Electro House__Basic Core Beat.wav") is
// accepted. Arrangements whose loops are missing are skipped ("GB__" = GarageBand's own loops).
// Each arrangement is a list of clips on a 128 BPM bar grid plus what is expected to fire.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { MusicEventDetector } from '../../src/core/audio/musicEvents';
import { MoodEstimator, timbreEnergy } from '../../src/plan/mood';
import { analyse } from './run';
import { readWavMono } from './wav';

const DIR = process.env.CALIB_DIR ?? '';
const WAVS = DIR && existsSync(`${DIR}/wav`) ? readdirSync(`${DIR}/wav`) : [];
/** path of a loop's wav, with or without the pack number in front; null when missing */
const wavPath = (loop: string): string | null => {
  const f = WAVS.find((n) => n === `${loop}.wav` || n.replace(/^\d+ /, '') === `${loop}.wav`);
  return f ? `${DIR}/wav/${f}` : null;
};
const SR = 48000;
const BAR = 1.875; // 128 BPM
const BEAT = BAR / 4;
const TR = Number(process.env.EV_TRACE ?? 4) || 4;

interface Clip { loop?: string; riser?: boolean; from: number; to: number; gain?: number; fadeIn?: boolean }
interface Arrangement { name: string; clips: Clip[]; expect: string; gain?: number }

const EH = 'Electro House__';
const b = (bars: number) => bars * BAR;

const ARRANGEMENTS: Arrangement[] = [
  {
    name: 'edm build → 1-beat gap → drop', expect: 'build 15–22.3 s, silence 22.0, drop 22.5',
    clips: [
      { loop: `${EH}Basic Core Beat`, from: 0, to: b(8) }, { loop: `${EH}Bedrock Bass`, from: 0, to: b(8), gain: 0.8 },
      { loop: `${EH}Big Snare Roll Topper`, from: b(8), to: b(12) - BEAT }, { riser: true, from: b(8), to: b(12) - BEAT, gain: 0.5 },
      { loop: `${EH}Heavy Kicker Beat`, from: b(12), to: b(20) }, { loop: `${EH}Bedrock Bass`, from: b(12), to: b(20) },
      { loop: `${EH}Big Anthem Synth`, from: b(12), to: b(20), gain: 0.8 },
    ],
  },
  {
    name: 'edm build → drop (no gap)', expect: 'build 15–22.5 s, drop 22.5',
    clips: [
      { loop: `${EH}Basic Core Beat`, from: 0, to: b(8) }, { loop: `${EH}Bedrock Bass`, from: 0, to: b(8), gain: 0.8 },
      { loop: `${EH}Military Roll Topper`, from: b(8), to: b(12) }, { riser: true, from: b(8), to: b(12), gain: 0.5 },
      { loop: `${EH}Heavy Kicker Beat`, from: b(12), to: b(20) }, { loop: `${EH}Bedrock Bass`, from: b(12), to: b(20) },
      { loop: `${EH}Big Anthem Synth`, from: b(12), to: b(20), gain: 0.8 },
    ],
  },
  {
    name: 'riser only over the beat → drop', expect: 'build 15–22.5 s, drop (modest) 22.5',
    clips: [
      { loop: `${EH}Basic Core Beat`, from: 0, to: b(12), gain: 0.7 }, { riser: true, from: b(8), to: b(12), gain: 0.6 },
      { loop: `${EH}Heavy Kicker Beat`, from: b(12), to: b(20) }, { loop: `${EH}Bedrock Bass`, from: b(12), to: b(20) },
      { loop: `${EH}Big Anthem Synth`, from: b(12), to: b(20), gain: 0.8 },
    ],
  },
  {
    name: 'full mix, 1-beat stop, back in', expect: 'silence 14.5, drop 15.0 (re-entry)',
    clips: [
      { loop: `${EH}Heavy Kicker Beat`, from: 0, to: b(8) - BEAT }, { loop: `${EH}Bedrock Bass`, from: 0, to: b(8) - BEAT },
      { loop: `${EH}Big Anthem Synth`, from: 0, to: b(8) - BEAT, gain: 0.8 },
      { loop: `${EH}Heavy Kicker Beat`, from: b(8), to: b(16) }, { loop: `${EH}Bedrock Bass`, from: b(8), to: b(16) },
      { loop: `${EH}Big Anthem Synth`, from: b(8), to: b(16), gain: 0.8 },
    ],
  },
  {
    name: 'steady full mix 60 s', expect: 'nothing',
    clips: [
      { loop: `${EH}Heavy Kicker Beat`, from: 0, to: b(32) }, { loop: `${EH}Bedrock Bass`, from: 0, to: b(32) },
      { loop: `${EH}Big Anthem Synth`, from: 0, to: b(32), gain: 0.8 },
    ],
  },
  {
    name: 'steady dubstep 45 s', expect: 'nothing',
    clips: [{ loop: 'Dubstep__Anvil Smash Beat 01', from: 0, to: b(24) }, { loop: 'Dubstep__Classic Wobble Bass', from: 0, to: b(24) }],
  },
  {
    name: 'steady hip hop 45 s', expect: 'nothing',
    clips: [{ loop: 'Hip Hop__Afloat Beat', from: 0, to: b(24) }, { loop: 'Hip Hop__Afloat Pad', from: 0, to: b(24), gain: 0.7 }],
  },
  {
    name: 'electric piano alone 45 s', expect: 'nothing',
    clips: [{ loop: 'GB__Deep Electric Piano 01', from: 0, to: b(24) }],
  },
  {
    name: 'piano verse → band enters (pop chorus)', expect: 'maybe a modest entry at 15.0',
    clips: [
      { loop: 'GB__Upbeat Electric Piano 01', from: 0, to: b(20), gain: 0.5 },
      { loop: 'Disco Funk__Boogie Right Beat 01', from: b(8), to: b(20) }, { loop: `${EH}Bedrock Bass`, from: b(8), to: b(20), gain: 0.8 },
    ],
  },
  {
    name: 'beat → beat + bass (verse → chorus, small)', expect: 'nothing or a weak entry at 15.0',
    clips: [
      { loop: `${EH}Basic Core Beat`, from: 0, to: b(20) }, { loop: `${EH}Bedrock Bass`, from: b(8), to: b(20), gain: 0.6 },
    ],
  },
  {
    name: 'slow fade-in pad + beat (intro crescendo)', expect: 'a build (crescendo) is fine, no drop',
    clips: [{ loop: 'Hip Hop__Afloat Pad', from: 0, to: b(16), fadeIn: true }, { loop: 'Hip Hop__Afloat Beat', from: b(8), to: b(16), gain: 0.5 }],
  },
];

function render(a: Arrangement): Float32Array {
  let end = 0;
  for (const c of a.clips) end = Math.max(end, c.to);
  const out = new Float32Array(Math.round(end * SR));
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296 - 0.5; };
  for (const c of a.clips) {
    const i0 = Math.round(c.from * SR);
    const i1 = Math.min(out.length, Math.round(c.to * SR));
    const g = c.gain ?? 1;
    if (c.riser) {
      // noise riser: white noise through a one-pole high-pass whose cutoff sweeps 300 Hz → 9 kHz, gain rising
      let lp = 0;
      for (let i = i0; i < i1; i++) {
        const p = (i - i0) / (i1 - i0);
        const fc = 300 * Math.pow(30, p);
        const k = 1 - Math.exp((-2 * Math.PI * fc) / SR);
        const x = rnd();
        lp += (x - lp) * k;
        out[i] += g * (0.25 + 0.75 * p) * (x - lp) * 0.8;
      }
      continue;
    }
    const pcm = readWavMono(wavPath(c.loop)!).pcm;
    const fade = Math.round(0.004 * SR);
    for (let i = i0; i < i1; i++) {
      const k = i - i0;
      let env = Math.min(1, k / fade, (i1 - i) / fade);
      if (c.fadeIn) env *= ((i - i0) / (i1 - i0)) ** 2;
      out[i] += g * env * pcm[k % pcm.length];
    }
  }
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  const k = ((a.gain ?? 1) * 0.9) / (max || 1);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

export function runEvents(pcm: Float32Array, withEnergy = true): string {
  const det = new MusicEventDetector();
  const mood = new MoodEstimator();
  mood.setTrack({ genre: null });
  const ev: string[] = [];
  const trace: string[] = [];
  let lastSeq = 0;
  let wasSilent = false;
  let buildOn = false;
  let buildPeak = 0;
  let buildStart = 0;
  analyse(pcm, SR, 2048, 60, (frame, grid, t) => {
    mood.update({ audio: frame, grid, key: null, playing: true });
    if (withEnergy) det.setContext({ energy: mood.timbreSeconds >= 4 ? timbreEnergy(mood.stats) : null });
    const g = grid.bpm && grid.phaseMs !== null && grid.confidence >= 0.35 ? { beatSec: 60 / grid.bpm, phaseSec: (grid.phaseMs - 10_000) / 1000 } : null;
    const s = det.push({ t, timbre: frame.timbre ?? null }, g);
    if (process.env.EV_TRACE && Math.floor(t * TR) !== Math.floor((t - 1 / 60) * TR)) {
      const tb = frame.timbre;
      trace.push(`${t.toFixed(2)} lv ${tb ? (tb.levelDb - det.bodyLevelDb).toFixed(1) : '  –'} br ${tb?.brightDb.toFixed(1)} bs ${tb?.bassDb.toFixed(1)} fu ${tb?.fullness.toFixed(2)} | build ${s.build.toFixed(2)} r ${det.buildTerms.riser.toFixed(2)} ro ${det.buildTerms.roll.toFixed(2)} c ${det.buildTerms.cresc.toFixed(2)} bo ${det.buildTerms.bassOut.toFixed(2)} rb ${det.buildTerms.rollBed.toFixed(2)} sil ${s.silence.toFixed(1)}`);
    }
    if (s.build > 0.15 && !buildOn) { buildOn = true; buildPeak = 0; buildStart = t; }
    if (buildOn) buildPeak = Math.max(buildPeak, s.build);
    if (buildOn && s.build < 0.08) { buildOn = false; ev.push(`build ${buildStart.toFixed(1)}–${t.toFixed(1)} peak ${buildPeak.toFixed(2)}`); }
    if (s.silence > 0.5 && !wasSilent) { wasSilent = true; ev.push(`silence @${s.silenceAt!.toFixed(2)}`); }
    if (s.silence === 0) wasSilent = false;
    if (s.dropSeq !== lastSeq) { lastSeq = s.dropSeq; ev.push(`DROP @${s.dropAt!.toFixed(2)} ${s.dropKind} ${s.dropStrength.toFixed(2)} (seen ${t.toFixed(2)})`); }
  });
  if (trace.length) console.log(trace.join('\n'));
  return `${ev.join(' · ') || '–'}   [E ${timbreEnergy(mood.stats)?.toFixed(2)}]`;
}

it.skipIf(!DIR)('musical events on arranged loops', () => {
  const rows: string[] = [];
  for (const a of ARRANGEMENTS) {
    if (process.env.EV_ONLY && !a.name.includes(process.env.EV_ONLY)) continue;
    const missing = a.clips.find((c) => c.loop && !wavPath(c.loop));
    if (missing) { rows.push(`${a.name}: missing ${missing.loop}`); continue; }
    const pcm = render(a);
    rows.push(`${a.name}\n    expect: ${a.expect}\n    got:    ${runEvents(pcm)}`);
    if (a.name.startsWith('edm build → 1-beat')) rows.push(`    −18 dB: ${runEvents(pcm.map((v) => v * 0.125))}`);
  }
  console.log('\n' + rows.join('\n'));
});

// ---------------------------------------------------------------------------------------
// Coarse replay of the song logs (TEST_LOGS_DIR, see replay.calib.ts). The logs only hold one
// sample every 2 s: the instantaneous AGC'd `rms` and 30-s-window means (hit, bright, full,
// bass). The means are un-windowed (x = (m₂T₂ − m₁T₁k) / (W(1 − k)), k = e^(−Δ/W), W = 30 s) and
// every sample is held for its 2 s as a 20 fps feature stream. This cannot show a 120 ms gap or
// place a drop; it is a FALSE-ALARM sanity check only: how often slow trends / 2-s level steps
// of real songs would trip the detector (and it is pessimistic: the un-windowed values carry
// the rounding of the log amplified ≈ 15×).
const LOGS = process.env.TEST_LOGS_DIR ?? '';

it.skipIf(!LOGS)('musical events: coarse replay of the song logs (false alarms)', () => {
  const W = 30;
  const rows: string[] = [];
  const dirs = [LOGS, `${LOGS}/tur2`].filter((d) => existsSync(d));
  for (const dir of dirs) for (const file of readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort()) {
    const recs = readFileSync(`${dir}/${file}`, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && r.t === 's' && r.hit != null && r.bright != null && r.heard != null) as Record<string, number>[];
    if (recs.length < 20) continue;
    const det = new MusicEventDetector();
    let drops = 0; let silences = 0; let builds = 0; let buildSec = 0; let buildOn = false; let silent = false; let seq = 0;
    const dropInfo: string[] = [];
    let clock = 0;
    let prev: Record<string, number> | null = null;
    let energy = 0;
    for (const r of recs) {
      if (prev && r.time > prev.time && r.time - prev.time < 4 && r.heard > prev.heard) {
        const dh = r.heard - prev.heard;
        const k = Math.exp(-dh / W);
        const T1 = W * (1 - Math.exp(-prev.heard / W));
        const T2 = W * (1 - Math.exp(-r.heard / W));
        const un = (key: string) => (r[key] * T2 - prev![key] * T1 * k) / (W * (1 - k));
        const bright = Math.max(-80, Math.min(0, un('bright')));
        const bass = Math.max(-80, Math.min(0, un('bass')));
        const full = Math.max(0, Math.min(1, un('full')));
        const hitRate = Math.max(0, un('hit'));
        const levelDb = 20 * Math.log10(Math.max(1e-3, r.rms ?? 0.3));
        energy = r.eAudio ?? energy;
        det.setContext({ energy: r.heard >= 4 ? energy : null });
        const n = Math.round((r.time - prev.time) * 20);
        let acc = 0;
        for (let i = 0; i < n; i++) {
          clock += 0.05;
          acc += hitRate * 0.05;
          const hit = acc >= 1;
          if (hit) acc -= 1;
          const s = det.push({ t: clock, timbre: { levelDb, rise: 0, riseHigh: 0, riseLow: 0, hit, brightDb: bright, bassDb: bass, fullness: full } }, r.bpm ? { beatSec: 60 / r.bpm, phaseSec: 0 } : null);
          if (s.dropSeq !== seq) { seq = s.dropSeq; drops++; dropInfo.push(`${r.time.toFixed(0)}s ${s.dropKind} ${s.dropStrength.toFixed(2)}`); }
          if (s.silence > 0.5 && !silent) { silent = true; silences++; }
          if (s.silence === 0) silent = false;
          if (s.build > 0.15 && !buildOn) { buildOn = true; builds++; }
          if (s.build < 0.08) buildOn = false;
          if (s.build > 0.15) buildSec += 0.05;
        }
      } else if (prev) { det.reset({ keepLevel: true }); }
      prev = r;
    }
    const dur = clock; // seconds actually replayed (logs contain seeks)
    rows.push(`${(dir === LOGS ? '' : 'tur2/') + file.replace(/^\d{4}-\d\d-\d\d_/, '').replace('.jsonl', '').slice(0, 44).padEnd(46)} ${dur.toFixed(0).padStart(4)} s  E ${energy.toFixed(2)}  drops ${drops}  silences ${silences}  builds ${builds} (${buildSec.toFixed(0)} s)${dropInfo.length ? '  [' + dropInfo.join(', ') + ']' : ''}`);
  }
  console.log('\n' + rows.join('\n'));
});
