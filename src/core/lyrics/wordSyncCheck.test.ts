import { describe, expect, it } from 'vitest';
import { wordSyncAgreesWithLrc } from './lyricsfile';

const lrc = [
  { time: 29.11, text: 'Did you leave the porch light on for me?' },
  { time: 33.98, text: "Do you ever hear the trains that rattle past the yard at night" },
  { time: 37.74, text: 'That shake the plates along the kitchen shelf?' },
  { time: 41.5, text: 'Is there a letter in your coat?' },
];

describe('wordSyncAgreesWithLrc', () => {
  it('rejects a lyricsfile timed against another cut (real-world case: lines ~9 s early)', () => {
    const word = [
      { start: 20.137, text: 'Did you leave the porch light on for me?' },
      { start: 24.132, text: "Do you ever hear those trains that rattle past the yard at night" }, // wording differs: skipped
      { start: 26.44, text: 'That shake the plates along the kitchen shelf?' },
      { start: 29.476, text: 'Is there a letter in your coat?' },
    ];
    // only 3 text pairs → judged; all ~9–12 s off
    expect(wordSyncAgreesWithLrc(word, lrc)).toBe(false);
  });

  it('accepts small per-line differences', () => {
    const word = lrc.map((l, i) => ({ text: l.text, start: l.time + (i % 2 ? 0.25 : -0.2) }));
    expect(wordSyncAgreesWithLrc(word, lrc)).toBe(true);
  });

  it('trusts the word sync when too little can be compared', () => {
    expect(wordSyncAgreesWithLrc([{ text: 'x', start: 0 }], lrc)).toBe(true);
  });
});

describe('pickWordSyncAlternative', () => {
  const lrc = '[00:10.00] one two three\n[00:14.00] four five six\n[00:18.00] seven eight nine\n[00:22.00] ten eleven';
  const lf = (shift: number) => `version: '1.0'\nlines:\n${[['one two three', 10], ['four five six', 14], ['seven eight nine', 18], ['ten eleven', 22]]
    .map(([t, s]) => `- text: ${t}\n  start_ms: ${Math.round(((s as number) + shift) * 1000)}\n  end_ms: ${Math.round(((s as number) + shift + 3) * 1000)}\n  words:\n${(t as string).split(' ').map((w, i) => `  - text: '${w} '\n    start_ms: ${Math.round(((s as number) + shift + i * 0.4) * 1000)}`).join('\n')}`).join('\n')}`;
  const base = { id: 1, trackName: 'x', artistName: 'y', albumName: 'z', duration: 200, instrumental: false, plainLyrics: null, syncedLyrics: lrc, hasWordSync: false, lyricsfile: null };
  it('takes a word-synced record of the same recording', async () => {
    const { pickWordSyncAlternative } = await import('./LyricsService');
    const good = { ...base, id: 2, hasWordSync: true, lyricsfile: lf(0.1) };
    expect(pickWordSyncAlternative(base, [good], 200)?.id).toBe(2);
  });
  it('rejects another cut: other duration or timing that disagrees', async () => {
    const { pickWordSyncAlternative } = await import('./LyricsService');
    const otherDur = { ...base, id: 3, hasWordSync: true, lyricsfile: lf(0), duration: 230 };
    const shifted = { ...base, id: 4, hasWordSync: true, lyricsfile: lf(6) };
    expect(pickWordSyncAlternative(base, [otherDur, shifted], 200)).toBeNull();
  });
});
