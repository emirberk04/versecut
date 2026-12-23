// Word aligner against hand-timed songs (JamendoLyrics; no lyrics printed).
//   JAM_DIR=<folder with <song>.json + <song>.f32> pnpm vitest run --config scripts/calibration/vitest.config.ts aligneval --reporter=verbose --silent=false
// The record the app would have is simulated: every line start off by a fixed offset plus noise,
// words split by syllables (line-synced) or off by noise each (word-synced).
import { it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import type { LyricLine } from '../../src/core/types';
import { splitLineIntoWords } from '../../src/core/timing/wordTiming';
import { HeardTrack, measureWords, FRAME_SEC } from '../../src/core/align/measure';

const DIR = process.env.JAM_DIR ?? '';
interface Meta { name: string; genre: string; lang: string; overlap: string; dur: number; cols: number[]; words: string[]; ann: [string, string, string][] }
const q = (v: number[], p: number) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : NaN);
const within = (v: number[], x: number) => `${Math.round((v.filter((d) => Math.abs(d) <= x).length / Math.max(1, v.length)) * 100)}%`;

function noise(seed: number) {
  let s = seed;
  const u = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(2 * Math.PI * u());
}

export function load(file: string) {
  const m = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')) as Meta;
  const raw = readFileSync(`${DIR}/${file.replace('.json', '.f32')}`);
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const w = m.cols.length + 2;
  const n = all.length / w;
  const rows = new Float32Array(n * (w - 1));
  for (let t = 0; t < n; t++) for (let c = 0; c < w - 1; c++) rows[t * (w - 1) + c] = all[t * w + c];
  const times = m.ann.map(([a, b, l]) => ({ start: Number(a), end: Number(b), lineEnd: l !== 'nan' && l !== '' }));
  return { m, rows, n, times };
}

export function simulate(m: Meta, times: { start: number; end: number; lineEnd: boolean }[], kind: 'line' | 'word') {
  const g = noise(m.name.length * 7919 + 1);
  const lines: LyricLine[] = [];
  const truth: { start: number; end: number }[][] = [];
  let from = 0;
  times.forEach((t, i) => {
    if (!t.lineEnd && i < times.length - 1) return;
    const off = 0.4 + g() * 0.15;
    const ws = m.words.slice(from, i + 1);
    const ts = times.slice(from, i + 1);
    const start = ts[0].start + off;
    lines.push({
      index: lines.length, text: ws.join(' '), start, end: 0, groupId: -1, section: 'verse',
      words: ws.map((text, k) => ({ text, start: ts[k].start + off + (k ? g() * 0.12 : 0), end: ts[k].end, syllables: 1, quantizeShiftMs: 0, held: false })),
    });
    truth.push(ts);
    from = i + 1;
  });
  lines.forEach((l, i) => { l.end = lines[i + 1]?.start ?? l.start + 6; });
  lines.forEach((l) => {
    if (kind === 'line') l.words = splitLineIntoWords(l);
    else l.words.forEach((w, k) => { w.end = l.words[k + 1]?.start ?? l.end; });
  });
  return { lines, truth };
}

it.skipIf(!DIR)('measures word starts and ends', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
  for (const kind of ['line', 'word'] as const) {
    const groups = new Map<string, { b: number[]; s: number[]; e: number[]; be: number[]; long: number[]; blong: number[]; total: number; got: number; songs: number }>();
    const all = (k: string) => groups.get(k) ?? groups.set(k, { b: [], s: [], e: [], be: [], long: [], blong: [], total: 0, got: 0, songs: 0 }).get(k)!;
    const perSong: string[] = [];
    for (const f of files) {
      const { m, rows, n, times } = load(f);
      if (m.words.length !== times.length) { perSong.push(`${m.name}: ${m.words.length} words, ${times.length} times`); continue; }
      const { lines, truth } = simulate(m, times, kind);
      const track = new HeardTrack(m.dur, m.cols);
      track.put(rows, 0, 0, n);
      const t0 = performance.now();
      const r = measureWords(lines, track, kind === 'word');
      const ms = performance.now() - t0;
      const mine: number[] = [];
      for (const g of [all('ALL'), all(m.genre), all(m.lang)]) {
        g.songs++;
        r.lines.forEach((l, i) => truth[i].forEach((t, k) => {
          const w = lines[i].words[k];
          if (!w) return;
          g.total++;
          g.b.push(w.start - 0.4 - t.start);
          g.be.push(w.end - 0.4 - t.end);
          const x = l?.[k];
          if (!x) return;
          g.got++;
          g.s.push(x.start - t.start);
          g.e.push(x.end - t.end);
          if (g === all('ALL')) mine.push(Math.abs(x.start - t.start));
          if (t.end - t.start > 0.9) { g.long.push(x.end - t.end); g.blong.push(w.end - 0.4 - t.end); }
        }));
      }
      perSong.push(`${m.name.slice(0, 28).padEnd(28)} ${m.lang.slice(0, 2)} ${m.genre.padEnd(10)} heard ${r.share.toFixed(2)} lines ${r.lines.filter(Boolean).length}/${lines.length} shift ${r.shift?.toFixed(2)} start p50 ${q(mine, 0.5)?.toFixed(3)} p90 ${q(mine, 0.9)?.toFixed(2)} ${ms.toFixed(0)}ms`);
    }
    console.log(`\n=== record: ${kind}-synced`);
    for (const [k, g] of groups) {
      const a = g.s.map(Math.abs);
      console.log(`${k.padEnd(10)} ${String(g.songs).padStart(2)} songs | measured ${Math.round((g.got / g.total) * 100)}% | START before p50 ${q(g.b.map(Math.abs), 0.5).toFixed(2)} ≤.1 ${within(g.b, 0.1)} ≤.3 ${within(g.b, 0.3)} → after p50 ${q(a, 0.5).toFixed(3)} bias ${q(g.s, 0.5).toFixed(3)} ≤.1 ${within(g.s, 0.1)} ≤.2 ${within(g.s, 0.2)} ≤.3 ${within(g.s, 0.3)} | END before ≤.2 ${within(g.be, 0.2)} → bias ${q(g.e, 0.5).toFixed(2)} ≤.1 ${within(g.e, 0.1)} ≤.2 ${within(g.e, 0.2)} ≤.3 ${within(g.e, 0.3)} | HELD(${g.long.length}) before ≤.3 ${within(g.blong, 0.3)} → bias ${q(g.long, 0.5).toFixed(2)} ≤.2 ${within(g.long, 0.2)} ≤.3 ${within(g.long, 0.3)}`);
    }
    if (process.env.JAM_SONGS) console.log(perSong.join('\n'));
  }
}, 300_000);

// What a listener gets: the aligner runs live over the song; a word counts with the time it had
// when it was sung (first listen), then once more with the remembered times (second listen).
it.skipIf(!DIR)('live, first and second listen', async () => {
  const { WordAligner } = await import('../../src/core/align/WordAligner');
  const { createAlignHandler } = await import('../../src/core/align/session');
  const { applyTimes } = await import('../../src/core/align/compose');
  type Reply = import('../../src/core/align/session').AlignReply;
  for (const kind of ['line', 'word'] as const) {
    const none: number[] = [], offset: number[] = [];
    const err: number[][] = [[], []], late: number[] = [], ends: number[][] = [[], []];
    for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
      const { m, rows, n, times } = load(f);
      if (m.words.length !== times.length) continue;
      const { lines: rec, truth } = simulate(m, times, kind);
      const w = m.cols.length + 1;
      const disk = new Map<string, string>();
      for (const pass of [0, 1]) {
        const lines = rec.map((l) => ({ ...l, words: l.words.map((x) => ({ ...x })) }));
        const base = lines.map((l) => l.words);
        const port = { onmessage: null as ((e: { data: Reply }) => void) | null, postMessage: (r: Parameters<ReturnType<typeof createAlignHandler>>[0]) => handle(r) };
        const handle = createAlignHandler((r) => port.onmessage?.({ data: r }));
        const a = new WordAligner({
          emit: async (epoch, secs, cols) => {
            const from = Math.max(0, Math.round((epoch - 1e6) / 1000 / FRAME_SEC));
            const len = Math.max(0, Math.min(n - from, Math.round(secs / FRAME_SEC)));
            const out = new Float32Array(len * (cols.length + 1));
            const at = cols.map((c) => m.cols.indexOf(c));
            for (let t = 0; t < len; t++) {
              at.forEach((c, i) => { out[t * (cols.length + 1) + i] = c < 0 ? -20 : rows[(from + t) * w + c]; });
              out[t * (cols.length + 1) + cols.length] = rows[(from + t) * w + w - 1];
            }
            return out;
          },
        }, port, { get: async (k) => disk.get(k) ?? null, put: async (k, v) => { disk.set(k, v); } });
        let pos = 0;
        a.onTimes = (c, i) => applyTimes(lines, base, c, { by: 0, at: pos, all: i.fromMemory });
        a.setSong(m.name, rec, kind === 'word', m.dur, 0);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        const all = truth.flatMap((l, i) => l.map((t, k) => ({ ...t, i, k }))).sort((x, y) => x.start - y.start);
        let next = 0;
        for (; pos < m.dur; pos += 0.1) {
          a.tick(1e6 + pos * 1000, pos, true);
          for (let i = 0; i < 6; i++) await Promise.resolve();
          for (; next < all.length && all[next].start <= pos; next++) {
            const t = all[next], word = lines[t.i].words[t.k];
            if (!word) continue;
            const e = word.start - t.start;
            err[pass].push(e);
            ends[pass].push(word.end - t.end);
            if (!pass) { none.push(rec[t.i].words[t.k].start - t.start); offset.push(rec[t.i].words[t.k].start - 0.4 - t.start); if (pos > 40) late.push(e); }
          }
        }
      }
    }
    const row = (l: string, v: number[]) => console.log(`${kind}-synced ${l.padEnd(34)} ≤.1 ${within(v, 0.1)} ≤.2 ${within(v, 0.2)} ≤.3 ${within(v, 0.3)}`);
    row('as delivered', none); row('offset corrected by hand', offset); row('first listen', err[0]); row('first listen, after 0:40', late); row('second listen', err[1]); row('first listen, word ends', ends[0]); row('second listen, word ends', ends[1]);
  }
}, 300_000);
