import { describe, it, expect, vi } from 'vitest';

vi.mock('../core/nowplaying/cache', () => ({ cacheGet: async () => null, cachePut: async () => {} }));
import { detectSections } from './sections';
import { parseLrc } from '../core/lyrics/lrc';
import { buildLines } from '../core/lyrics/LyricsService';
import { songSeed, rng } from './seed';

const L = (texts: string[]) => texts.map((text, i) => ({ text, start: i * 3, end: i * 3 + 3 }));

describe('parseLrc', () => {
  it('parses multi-tags, fractions, offset and strips word tags', () => {
    const lrc = `[ar:Someone]\n[offset:500]\n[00:01.50][00:10.00]Hello <00:02.00>world\n[01:02.123]Next line\n[00:05.00]`;
    const out = parseLrc(lrc);
    expect(out.map((l) => l.text)).toEqual(['Hello world', '', 'Hello world', 'Next line']);
    expect(out[0].time).toBeCloseTo(1.0, 3);
    expect(out[3].time).toBeCloseTo(61.623, 3);
  });
});

describe('detectSections', () => {
  it('marks repeated line groups as chorus', () => {
    const lines = L([
      'Walking down the road', 'Thinking of you',
      'We are burning tonight', 'Burning, burning bright',
      'Another verse line', 'More verse words',
      'We are burning tonight', 'Burning, burning bright',
    ]);
    const { sections, groupIds } = detectSections(lines);
    expect(sections).toEqual(['verse', 'verse', 'chorus', 'chorus', 'verse', 'verse', 'chorus', 'chorus']);
    expect(groupIds[2]).toBe(groupIds[6]);
  });

  it('treats a single hook line repeated 3+ times as chorus', () => {
    const lines = L(['a b c', 'Hook!', 'd e f', 'hook', 'g h i', 'HOOK']);
    expect(detectSections(lines).sections.filter((s) => s === 'chorus').length).toBe(3);
  });

  it('empty lines become instrumental', () => {
    const lines = buildLines('[00:01.00]Hi there\n[00:05.00]\n[00:09.00]Bye now', 20);
    expect(lines[1].section).toBe('instrumental');
    expect(lines[2].end).toBe(20);
  });
});

describe('seed', () => {
  it('is deterministic and case-insensitive', () => {
    expect(songSeed('Artist', 'Song')).toBe(songSeed(' artist', 'SONG '));
    expect(songSeed('A', 'B')).not.toBe(songSeed('A', 'C'));
    const r1 = rng(42), r2 = rng(42);
    expect([r1(), r1()]).toEqual([r2(), r2()]);
  });
});

import { parseLyricsFile } from '../core/lyrics/lyricsfile';

describe('parseLyricsFile', () => {
  it('merges syllable fragments into words and keeps timings', () => {
    const yml = `version: "1.0"
lines:
- text: "long enough "
  start_ms: 1000
  end_ms: 3000
  words:
  - text: "long "
    start_ms: 1000
    end_ms: 1300
  - text: e
    start_ms: 1300
    end_ms: 1450
  - text: "nough "
    start_ms: 1450
    end_ms: 3000
`;
    const out = parseLyricsFile(yml)!;
    expect(out[0].words.map((w) => w.text)).toEqual(['long', 'enough']);
    expect(out[0].words[1].start).toBeCloseTo(1.3);
    expect(out[0].words[1].syllables).toBe(2);
    expect(out[0].words[1].held).toBe(true);
  });
});
