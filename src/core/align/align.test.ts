import { describe, expect, it } from 'vitest';
import type { LyricLine } from '../types';
import { applyTimes, compose, measuredShare, mergeTimes, parseSaved, replayShift, textPrint } from './compose';
import { FRAME_SEC, HeardTrack, measureWords } from './measure';
import { createAlignHandler, type AlignReply, type AlignRequest } from './session';
import { columnsFor, SEPARATOR, wordTokens } from './tokens';
import { ALIGNER, WordAligner } from './WordAligner';

const TEXT = ['paper boats are sailing', 'over quiet morning water', 'hold the lantern steady', 'paper boats are sailing', 'nobody counts the bridges'];

/** true word times: 4 words a line, the last one held; line every 4 s */
function truth(at = 2): { start: number; end: number }[][] {
  return TEXT.map((t, i) => t.split(' ').map((_, k) => {
    const start = at + i * 4 + [0, 0.42, 0.9, 1.3][k] + (i % 2) * 0.06 * k;
    return { start, end: k === 3 ? start + 1.6 : start + 0.3 };
  }));
}

function record(times = truth(), move: (i: number, k: number) => number = () => 0): LyricLine[] {
  return TEXT.map((text, i) => ({
    index: i, text, start: times[i][0].start + move(i, 0), end: times[i][0].start + 4, groupId: -1, section: 'verse' as const,
    words: text.split(' ').map((w, k) => ({
      text: w, start: times[i][k].start + move(i, k), end: (times[i][k + 1]?.start ?? times[i][0].start + 3.9) + move(i, k), syllables: 1, quantizeShiftMs: 0, held: false, endImplied: true,
    })),
  }));
}

/** what the model would output for these words sung at these times */
function rowsOf(cols: number[], times: { start: number; end: number }[][], secs: number, text = TEXT): Float32Array {
  const C = cols.length;
  const n = Math.round(secs / FRAME_SEC);
  const out = new Float32Array(n * (C + 1)).fill(-9);
  for (let t = 0; t < n; t++) { out[t * (C + 1)] = -0.05; out[t * (C + 1) + C] = -2; }
  text.forEach((line, i) => line.split(' ').forEach((w, k) => {
    const { start, end } = times[i][k];
    const ids = wordTokens(w);
    const put = (sec: number, id: number) => {
      const t = Math.round(sec / FRAME_SEC);
      const c = cols.indexOf(id);
      if (c >= 0 && t < n) { out[t * (C + 1)] = -4; out[t * (C + 1) + c] = -0.1; }
    };
    ids.forEach((id, j) => put(start + j * 0.04, id));
    put(Math.max(end, start + ids.length * 0.04) + 0.02, SEPARATOR);
    for (let t = Math.round(start / FRAME_SEC); t < Math.round(end / FRAME_SEC) && t < n; t++) out[t * (C + 1) + C] = 6;
  }));
  return out;
}

const wordsOf = (ls: LyricLine[]) => columnsFor(ls.flatMap((l) => l.words.map((w) => w.text)));

describe('word aligner', () => {
  it('spells words the way the model does', () => {
    expect(wordTokens('Işık')).toHaveLength(4);
    expect(wordTokens("don’t,")).toEqual(wordTokens("don't"));
    expect(wordTokens('İzmir')).toEqual(wordTokens('izmir'));
    expect(wordTokens('—!')).toEqual([]);
  });

  it('finds starts and held ends that the record has wrong', () => {
    const real = truth();
    const lines = record(real, (i, k) => 0.7 + ((i * 7 + k * 5) % 5 - 2) * 0.12);
    const cols = wordsOf(lines);
    const track = new HeardTrack(30, cols);
    track.put(rowsOf(cols, real, 24), 0, 0, 1200);
    const m = measureWords(lines, track, true);
    expect(m.shift).toBeCloseTo(-0.7, 0);
    m.lines.forEach((l, i) => l!.forEach((w, k) => {
      expect(w.start).toBeCloseTo(real[i][k].start, 1);
      expect(Math.abs(w.end - real[i][k].end)).toBeLessThan(0.2);
    }));
  });

  it('works from line times only', () => {
    const real = truth();
    const lines = record(real, (_i, k) => k * 0.5);
    const cols = wordsOf(lines);
    const track = new HeardTrack(30, cols);
    track.put(rowsOf(cols, real, 24), 0, 0, 1200);
    const m = measureWords(lines, track, false);
    m.lines.forEach((l, i) => l!.forEach((w, k) => expect(w.start).toBeCloseTo(real[i][k].start, 1)));
  });

  it('claims nothing for other words, or for silence', () => {
    const real = truth();
    const other = TEXT.map((t) => t.split(' ').map((w) => [...w].reverse().join('') + 'x').join(' '));
    const lines = record(real);
    const cols = wordsOf(lines);
    const track = new HeardTrack(30, cols);
    track.put(rowsOf(cols, real, 24, other), 0, 0, 1200);
    expect(measureWords(lines, track, true).lines.every((l) => l === null)).toBe(true);
    const quiet = new HeardTrack(30, cols);
    quiet.put(rowsOf(cols, real.map((l) => l.map(() => ({ start: 99, end: 99 }))), 24), 0, 0, 1200);
    expect(measureWords(lines, quiet, true).shift).toBeNull();
  });

  it('gives a line not heard yet the rhythm of the same line sung before', () => {
    const real = truth();
    const lines = record(real, (_i, k) => k * 0.25);
    const cols = wordsOf(lines);
    const track = new HeardTrack(30, cols);
    track.put(rowsOf(cols, real, 24), 0, 0, Math.round(13 / FRAME_SEC)); // the first three lines
    const m = measureWords(lines, track, true, 0);
    expect(m.lines[3]).toBeNull();
    const saved = mergeTimes(null, m, textPrint(lines), 0)!;
    const c = compose(lines, saved);
    const rel = (ws: { start: number }[]) => ws.map((w) => w.start - ws[0].start);
    rel(c.words[3]).forEach((x, k) => expect(x).toBeCloseTo(rel(real[0])[k], 1));
    expect(c.words[3][0].measured).toBe(true);
    expect(c.words[4][0].measured).toBeUndefined();
    for (let i = 1; i < c.starts.length; i++) expect(c.starts[i]).toBeGreaterThan(c.starts[i - 1]);
  });

  it('remembers a song, and refuses times of another text', () => {
    const real = truth();
    const lines = record(real);
    const cols = wordsOf(lines);
    const track = new HeardTrack(30, cols);
    track.put(rowsOf(cols, real, 24), 0, 0, 1200);
    const saved = mergeTimes(null, measureWords(lines, track, true), textPrint(lines), 120)!;
    expect(measuredShare(saved)).toBe(1);
    const json = JSON.stringify(saved);
    expect(json.length).toBeLessThan(1000);
    expect(parseSaved(json, lines)).toEqual(saved);
    expect(parseSaved(json, lines.slice(1))).toBeNull();
    expect(parseSaved('{', lines)).toBeNull();
    const late = new HeardTrack(30, cols);
    late.put(rowsOf(cols, real.map((l) => l.map((w) => ({ start: w.start + 0.12, end: w.end + 0.12 }))), 24), 0, 0, 1200);
    expect(replayShift(saved, measureWords(lines, late, true))).toBeCloseTo(0.12, 1);
  });

  it('changes the lines ahead and leaves the one on screen where it is', () => {
    const real = truth();
    const lines = record(real, () => 0.3);
    const base = lines.map((l) => l.words);
    const m = { words: real.map((l, i) => l.map((w, k) => ({ ...lines[i].words[k], ...w, measured: true }))), starts: real.map((l) => l[0].start), ends: real.map((l) => l[0].start + 4), share: 1 };
    const before = lines[1].words.map((w) => w.start);
    // the old clock ran 0.3 s behind: the position moves by −0.3 when it is dropped
    applyTimes(lines, base, m, { by: -0.3, at: real[1][1].start, all: false });
    lines[1].words.forEach((w, k) => { expect(w.start).toBeCloseTo(before[k] - 0.3, 5); expect(w.measured).toBeUndefined(); });
    expect(base[1]).toEqual(lines[1].words);
    lines[3].words.forEach((w, k) => expect(w.start).toBe(real[3][k].start));
    lines.forEach((l, i) => { if (i) { expect(l.start).toBeGreaterThan(lines[i - 1].start); expect(lines[i - 1].end).toBeLessThanOrEqual(l.start); } });
  });

  it('listens in parts while playing, survives a seek, and only checks a known song', async () => {
    const real = truth();
    const lines = record(real, () => 0.3);
    const disk = new Map<string, string>();
    const store = { get: async (k: string) => disk.get(k) ?? null, put: async (k: string, v: string) => { disk.set(k, v); } };
    const listen = async () => {
      const asked: [number, number][] = [];
      const port = { onmessage: null as ((e: { data: AlignReply }) => void) | null, postMessage: (m: AlignRequest) => handle(m) };
      const handle = createAlignHandler((r) => port.onmessage?.({ data: r }));
      const full = (cols: number[]) => rowsOf(cols, real, 60);
      const a = new WordAligner({
        emit: async (epoch, secs, cols) => {
          const from = (epoch - 1e6) / 1000;
          asked.push([from, secs]);
          const w = cols.length + 1;
          return full(cols).slice(Math.round(from / FRAME_SEC) * w, Math.round((from + secs) / FRAME_SEC) * w);
        },
      }, port, store);
      let last = null as ReturnType<typeof compose> | null;
      a.onTimes = (c) => { last = c; };
      a.setSong('x', lines, true, 60, 0);
      await Promise.resolve();
      for (let t = 0; t < 55; t += 0.1) { a.tick(1e6 + t * 1000, t, true); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
      return { asked, last, a };
    };
    const one = await listen();
    expect(one.asked.every(([f, s]) => f >= 0 && s <= ALIGNER.WINDOW_SEC)).toBe(true);
    one.last!.words.forEach((l, i) => l.forEach((w, k) => expect(w.start).toBeCloseTo(real[i][k].start, 1)));
    const two = await listen();
    expect(two.asked).toHaveLength(ALIGNER.CHECK_PARTS);
    expect(two.a.status.state).toBe('known');
    // a seek breaks the stretch: nothing is asked until enough new sound is there
    const s = one.a.status.fails;
    one.a.tick(2e6, 10, true);
    one.a.tick(2e6 + 100, 40, true);
    expect(one.a.status.fails).toBe(s);
  });
});
