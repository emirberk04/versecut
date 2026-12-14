import { describe, expect, it } from 'vitest';
import type { LyricLine } from '../core/types';
import { packChunks } from './encoder';
import { fadeBlack, tagAlpha, tagArea } from './overlay';
import { CLIP, clampRange, clipBitrate, clipCodec, clipFileName, clipPresets, fitBox, frameCount, linesInRange, outputSize, rangeForLines } from './spec';
import { InputTape, TAPE, type TapeFrame } from './tape';

/** synthetic song: 4-second lines, sung for 3 s, two words each */
function song(n = 24): LyricLine[] {
  return Array.from({ length: n }, (_, i) => {
    const start = 10 + i * 4;
    const chorus = (i >= 8 && i < 12) || (i >= 18 && i < 22);
    return {
      index: i, text: `alpha${i} beta${i}`, start, end: start + 4, groupId: chorus ? 100 + (i % 4) : i,
      section: chorus ? 'chorus' : 'verse',
      words: [{ text: `alpha${i}`, start, end: start + 1.4 }, { text: `beta${i}`, start: start + 1.5, end: start + 3 }],
    } as unknown as LyricLine;
  });
}

describe('clip spec', () => {
  it('sizes every format with even dimensions and the right pixel ratio', () => {
    expect(outputSize('vertical', '1080')).toMatchObject({ width: 1080, height: 1920, pixelRatio: 2 });
    expect(outputSize('horizontal', '1080')).toMatchObject({ width: 1920, height: 1080, pixelRatio: 1 });
    expect(outputSize('square', '1080')).toMatchObject({ width: 1080, height: 1080, pixelRatio: 1 });
    expect(outputSize('vertical', '720')).toMatchObject({ width: 720, height: 1280, pixelRatio: 1 });
    for (const a of ['vertical', 'horizontal', 'square'] as const) for (const q of ['1080', '720'] as const) {
      const s = outputSize(a, q);
      expect(s.width % 2).toBe(0);
      expect(s.height % 2).toBe(0);
    }
  });

  it('bitrate falls with size and frame rate; 1080p60 needs level 4.2', () => {
    const big = outputSize('vertical', '1080');
    const small = outputSize('vertical', '720');
    expect(clipBitrate(big, 60)).toBeGreaterThan(clipBitrate(big, 30));
    expect(clipBitrate(big, 30)).toBeGreaterThan(clipBitrate(small, 30));
    expect(clipBitrate(small, 30)).toBeGreaterThan(3_000_000);
    expect(clipCodec(big, 60)).toBe('avc1.64002A');
    expect(clipCodec(big, 30)).toBe('avc1.640028');
    expect(clipCodec(small, 60)).toBe('avc1.640028');
  });

  it('clamps a range into the song and the length limits', () => {
    expect(clampRange({ start: -3, end: 1 }, 200)).toEqual({ start: 0, end: CLIP.minSec });
    expect(clampRange({ start: 10, end: 500 }, 200)).toEqual({ start: 10, end: 10 + CLIP.maxSec });
    const r = clampRange({ start: 199, end: 230 }, 200);
    expect(r.end).toBe(200);
    expect(r.end - r.start).toBeGreaterThanOrEqual(CLIP.minSec);
  });

  it('a line range shows its lines whole and never cuts a neighbour word', () => {
    const lines = song();
    const r = rangeForLines(lines, 8, 11, 200)!;
    expect(r.start).toBeLessThan(lines[8].words[0].start);
    expect(r.start).toBeGreaterThanOrEqual(lines[7].words[1].end);
    expect(r.end).toBeGreaterThan(lines[11].words[1].end);
    expect(r.end).toBeLessThan(lines[12].words[0].start);
    expect(rangeForLines(lines, 11, 8, 200)).toEqual(r);
    expect(linesInRange(lines, r)).toEqual([8, 11]);
    expect(rangeForLines(lines, 0, 99, 200)).toBeNull();
  });

  it('presets: hook and chorus nearest the playhead, whole-line durations', () => {
    const lines = song();
    const near2 = clipPresets(lines, [8, 18], 80, 200);
    const hook = near2.find((p) => p.id === 'hook')!;
    expect(linesInRange(lines, hook.range)).toEqual([18, 21]);
    // the chorus block equals the hook block here: listed once
    expect(near2.some((p) => p.id === 'chorus')).toBe(false);
    const near1 = clipPresets(lines, null, 30, 200);
    expect(near1.some((p) => p.id === 'hook')).toBe(false);
    expect(linesInRange(lines, near1.find((p) => p.id === 'chorus')!.range)).toEqual([8, 11]);
    const last = near1.find((p) => p.id === 'last30')!;
    expect(last.range).toEqual({ start: 0, end: 30 });
    const s15 = near1.find((p) => p.id === 's15')!;
    const len = s15.range.end - s15.range.start;
    expect(len).toBeGreaterThan(8);
    expect(len).toBeLessThan(18);
    expect(clipPresets([], null, 2, 200)).toEqual([]);
    // no lyrics: lengths that end at the playhead
    const bare = clipPresets([], null, 50, 200);
    expect(bare.map((p) => p.id)).toEqual(['last30', 's15', 's60']);
    expect(bare[1].range).toEqual({ start: 35, end: 50 });
  });

  it('names the file after the song and the range', () => {
    expect(clipFileName('Artist', 'Song', { start: 62, end: 92.4 })).toBe('Artist - Song (1.02-1.32)');
    expect(clipFileName('', '', { start: 0, end: 5 })).toBe('Clip (0.00-0.05)');
    expect(frameCount({ start: 10, end: 18 }, 60)).toBe(480);
  });

  it('fits the preview box inside the free area', () => {
    const b = fitBox({ left: 0, top: 0, width: 1000, height: 800 }, 9 / 16);
    expect(b.height).toBeLessThanOrEqual(800 - 48);
    expect(b.width / b.height).toBeCloseTo(9 / 16, 2);
    expect(Math.abs(b.left + b.width / 2 - 500)).toBeLessThanOrEqual(1);
  });
});

describe('overlay envelopes', () => {
  it('the title tag appears, holds and leaves; the picture fades only at the end', () => {
    expect(tagAlpha(0)).toBe(0);
    expect(tagAlpha(1.5)).toBe(1);
    expect(tagAlpha(CLIP.tagHoldSec + CLIP.tagFadeSec + 0.01)).toBe(0);
    expect(fadeBlack(5, 10, true)).toBe(0);
    expect(fadeBlack(10, 10, true)).toBe(1);
    expect(fadeBlack(10, 10, false)).toBe(0);
    const a = tagArea(9 / 16);
    expect(a[0]).toBeGreaterThan(-9 / 32);
    expect(a[3]).toBeLessThan(0.5);
    expect(a[1]).toBeGreaterThan(0.25);
  });
});

describe('chunk packing', () => {
  it('writes [pts][key][len][bytes] records and splits at the size limit', () => {
    const chunks = [0, 1, 2].map((i) => ({ ptsUs: i * 16667, key: i === 0, data: new Uint8Array(40).fill(i + 1) }));
    const bodies = packChunks(chunks, 110);
    expect(bodies.length).toBe(2);
    const v = new DataView(bodies[0].buffer);
    expect(Number(v.getBigInt64(0, true))).toBe(0);
    expect(v.getUint8(8)).toBe(1);
    expect(v.getUint32(9, true)).toBe(40);
    expect(Number(v.getBigInt64(53, true))).toBe(16667);
    expect(bodies[0].length).toBe(106);
    expect(bodies[1][13]).toBe(3);
    // a chunk larger than the limit still goes out, alone
    expect(packChunks([{ ptsUs: 0, key: true, data: new Uint8Array(500) }], 100).length).toBe(1);
  });
});

describe('input tape', () => {
  const frame = (epochMs: number, songTime: number, extra: Partial<TapeFrame> = {}): TapeFrame => ({ epochMs, songTime, grid: null, audio: null, mood: null, music: null, lyricsTrusted: true, ...extra });
  const play = (tape: InputTape, epoch0: number, song0: number, secs: number, fps = 60) => {
    for (let i = 0; i <= secs * fps; i++) tape.push(frame(epoch0 + (i * 1000) / fps, song0 + i / fps));
  };

  it('finds a range heard in one piece and maps song time to the wall clock', () => {
    const tape = new InputTape();
    play(tape, 1_000_000, 20, 30);
    const seg = tape.find({ start: 25, end: 40 })!;
    expect(seg).not.toBeNull();
    expect(tape.epochAt(seg, 25)).toBeCloseTo(1_005_000, 0);
    expect(tape.epochAt(seg, 33.3337)).toBeCloseTo(1_013_333.7, 0);
    expect(tape.find({ start: 15, end: 30 })).toBeNull();
    expect(tape.find({ start: 40, end: 55 })).toBeNull();
    expect(tape.coverage({ start: 40, end: 60 })).toBeCloseTo(0.5, 2);
    expect(tape.coverage({ start: 15, end: 30 })).toBe(0);
  });

  it('a seek, a pause or a gap ends the stretch; the latest take wins', () => {
    const tape = new InputTape();
    play(tape, 1_000_000, 20, 10);
    play(tape, 1_010_100, 60, 10); // seek forward
    expect(tape.segments().length).toBe(2);
    expect(tape.find({ start: 28, end: 62 })).toBeNull();
    tape.cut(); // pause
    play(tape, 1_030_000, 70, 5);
    expect(tape.segments().length).toBe(3);
    expect(tape.find({ start: 65, end: 73 })).toBeNull();
    // the same part played again later
    play(tape, 1_040_000, 20, 10);
    const seg = tape.find({ start: 22, end: 28 })!;
    expect(tape.epochAt(seg, 22)).toBeCloseTo(1_042_000, 0);
    // a frozen page (2 s without frames) is a break even when the song went on
    const t2 = new InputTape();
    play(t2, 0, 0, 3);
    play(t2, 5_000, 5, 3);
    expect(t2.segments().length).toBe(2);
  });

  it('follows a lyric clock that glides against the player (automatic sync)', () => {
    const tape = new InputTape();
    for (let i = 0; i <= 600; i++) tape.push(frame(i * 16.667, 10 + (i / 60) * 1.1));
    expect(tape.segments().length).toBe(1);
  });

  it('an onset between two output frames is not lost at a lower frame rate', () => {
    const tape = new InputTape();
    const audio = (onset: boolean, strength: number) => ({ onset, onsetStrength: strength, rms: 0.2 } as unknown as TapeFrame['audio']);
    for (let i = 0; i <= 120; i++) tape.push(frame(i * 16.667, i / 60, { audio: audio(i === 31, i === 31 ? 0.8 : 0) }));
    const seg = tape.find({ start: 0.1, end: 1.9 })!;
    // 30 fps output: frame at 32/60 follows 30/60 — the onset of live frame 31 falls between
    const f = tape.inputAt(seg, 30 / 60, 32 / 60 + 0.001);
    expect(f.audio!.onset).toBe(true);
    expect(f.audio!.onsetStrength).toBeCloseTo(0.8);
    expect(tape.inputAt(seg, 32 / 60 + 0.001, 34 / 60 + 0.001).audio!.onset).toBe(false);
  });

  it('forgets what is older than it keeps and stays consistent', () => {
    const tape = new InputTape();
    play(tape, 0, 0, 100, 10);
    tape.cut();
    play(tape, 200_000, 0, TAPE.keepSec + 50, 10);
    const segs = tape.segments();
    expect(segs.length).toBe(1);
    expect(segs[0].end - segs[0].start).toBeLessThanOrEqual(TAPE.keepSec + 61);
    expect(segs[0].end - segs[0].start).toBeGreaterThan(TAPE.keepSec - 1);
    const r = { start: segs[0].end - 20, end: segs[0].end - 5 };
    expect(tape.epochAt(tape.find(r)!, r.start)).toBeCloseTo(200_000 + r.start * 1000, -1);
  });
});
