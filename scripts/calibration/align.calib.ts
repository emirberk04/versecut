// Word aligner on real model output (no lyrics printed).
//   ALIGN_DIR=<folder with <name>.em: rows of 921 log probabilities + voicing, 50 per second> \
//   ALIGN_CASES="name:cacheRegex:clipStartSec,…" LYRICS_CACHE_DIR=… \
//   pnpm vitest run --config scripts/calibration/vitest.config.ts align --reporter=verbose --silent=false
import { it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { recordToLyrics, type LrclibRecord } from '../../src/core/lyrics/LyricsService';
import { splitLineIntoWords } from '../../src/core/timing/wordTiming';
import { HeardTrack, measureWords, FRAME_SEC } from '../../src/core/align/measure';
import { columnsFor, VOCAB_SIZE } from '../../src/core/align/tokens';

const DIR = process.env.ALIGN_DIR ?? '';
const CACHE = process.env.LYRICS_CACHE_DIR ?? '';
const cases = (process.env.ALIGN_CASES ?? '').split(',').filter(Boolean).map((c) => c.split(':'));

function lyrics(re: string) {
  const f = readdirSync(CACHE).find((x) => new RegExp(re, 'i').test(x))!;
  const e = JSON.parse(JSON.parse(readFileSync(`${CACHE}/${f}`, 'utf8')).value);
  const r = (e.record ?? e) as LrclibRecord;
  const res = recordToLyrics(r, r.duration, 'cache');
  if (!res.wordSynced) for (const l of res.lines) l.words = splitLineIntoWords(l);
  return { res, dur: r.duration };
}

it.skipIf(!DIR || !cases.length)('aligns real songs', () => {
  for (const [audio, re, at] of cases) {
    for (const [other, otherRe] of cases) {
      if (!existsSync(`${DIR}/${audio}.em`)) continue;
      const { res, dur } = lyrics(otherRe);
      const raw = readFileSync(`${DIR}/${audio}.em`);
      const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      const cols = columnsFor(res.lines.flatMap((l) => l.words.map((w) => w.text)));
      const n = all.length / (VOCAB_SIZE + 1);
      const rows = new Float32Array(n * (cols.length + 1));
      for (let t = 0; t < n; t++) {
        cols.forEach((c, i) => { rows[t * (cols.length + 1) + i] = all[t * (VOCAB_SIZE + 1) + c]; });
        rows[t * (cols.length + 1) + cols.length] = all[t * (VOCAB_SIZE + 1) + VOCAB_SIZE];
      }
      const track = new HeardTrack(Math.max(dur, 300), cols);
      track.put(rows, Number(at), 0, n);
      const t0 = performance.now();
      // the clips are short: the offset is given (0) for the second look
      const m = measureWords(res.lines, track, res.wordSynced);
      const m0 = measureWords(res.lines, track, res.wordSynced, 0);
      const ms = performance.now() - t0;
      const words = m0.lines.flatMap((l) => l ?? []);
      const d = m0.lines.flatMap((l, i) => (l ?? []).filter((w) => w.heard).map((w) => w.start - res.lines[i].words[l!.indexOf(w)].start)).sort((a, b) => a - b);
      console.log(`${audio} + lyrics of ${other}${re === otherRe ? '' : ' (WRONG)'}: ${(n * FRAME_SEC).toFixed(1)} s, shift ${m.shift?.toFixed(2) ?? 'undecided'} | shift 0: share ${m0.share.toFixed(2)} of ${m0.aligned}, lines ${m0.lines.filter(Boolean).length}, words ${words.length} heard ${words.filter((w) => w.heard).length}, vs record p10/50/90 ${[0.1, 0.5, 0.9].map((q) => d[Math.floor(d.length * q)]?.toFixed(2)).join('/')} | ${ms.toFixed(0)} ms`);
      if (re === otherRe) console.log('   word lengths', words.map((w) => (w.end - w.start).toFixed(2) + (w.heard ? '' : '?')).join(' '));
    }
  }
}, 60_000);
