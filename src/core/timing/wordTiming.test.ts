import { describe, expect, it } from 'vitest';
import type { BeatGrid, LyricLine, LyricWord, NowPlayingInfo } from '../types';
import {
  WORD_LEAD_MS,
  activeLineAndWord,
  countSyllables,
  gridToSongTime,
  onsetsToSongTime,
  perfToSongTime,
  quantizeWords,
  songTimeAt,
  songTimeToPerf,
  splitLineIntoWords,
  tokenizeLine,
} from './wordTiming';

describe('countSyllables', () => {
  const cases: Record<string, number> = {
    love: 1, loved: 1, wanted: 2, the: 1, fire: 1, burning: 2, little: 2, people: 2,
    baby: 2, crazy: 2, tonight: 2, forever: 3, beautiful: 3, every: 2, everything: 3,
    "don't": 1, "can't": 1, "didn't": 2, "couldn't": 2, "isn't": 2, "I'm": 1, "you're": 1,
    "we'll": 1, "runnin'": 2, yeah: 1, ooh: 1, smile: 1, times: 1, kisses: 2, dances: 2,
    lonely: 2, hopeless: 2, crying: 2, playing: 2, going: 2, beyond: 2, heaven: 2,
    remember: 3, world: 1, dream: 1, dreaming: 2, sky: 1, rhythm: 1, quiet: 2, free: 1,
    home: 1, alone: 2, again: 2, away: 2, somebody: 3, maybe: 2, diamond: 3, radio: 3,
    nation: 2, special: 2, table: 2, make: 1, taking: 2, sooooo: 1, a: 1, I: 1,
    understand: 3, yesterday: 3, tomorrow: 3, heart: 1, hearts: 1, electric: 3,
  };
  for (const [word, expected] of Object.entries(cases)) {
    it(`${word} → ${expected}`, () => expect(countSyllables(word)).toBe(expected));
  }
  it('ignores punctuation and case', () => {
    expect(countSyllables('Burning,')).toBe(2);
    expect(countSyllables('(Yeah!)')).toBe(1);
    expect(countSyllables('...')).toBe(0);
    expect(countSyllables('24')).toBe(2);
  });
});

describe('splitLineIntoWords', () => {
  it('drops tokens without letters', () => {
    expect(tokenizeLine('Hello -  world (oh) !')).toEqual(['Hello', 'world', '(oh)']);
    expect(splitLineIntoWords({ text: '  ', start: 0, end: 2 })).toEqual([]);
  });

  it('shares the duration by syllables, contiguous, covering the line', () => {
    const words = splitLineIntoWords({ text: 'I remember everything tonight', start: 10, end: 12.7 });
    expect(words.map((w) => w.syllables)).toEqual([1, 3, 3, 2]);
    expect(words[0].start).toBe(10);
    expect(words.at(-1)!.end).toBeCloseTo(12.7, 6);
    for (let i = 1; i < words.length; i++) expect(words[i].start).toBeCloseTo(words[i - 1].end, 9);
    const unit = 2.7 / 9;
    expect(words[0].end - words[0].start).toBeCloseTo(unit, 6);
    expect(words[1].end - words[1].start).toBeCloseTo(3 * unit, 6);
    expect(words.every((w) => !w.held && w.quantizeShiftMs === 0)).toBe(true);
  });

  it('gives the remaining time to a held last word', () => {
    const words = splitLineIntoWords({ text: 'Set fire to the wheat', start: 0, end: 6 });
    const last = words.at(-1)!;
    // 5 syllables at the 0.55 s cap, then "wheat" holds until the line ends
    expect(words[0].end).toBeCloseTo(0.55, 6);
    expect(last.start).toBeCloseTo(4 * 0.55, 6);
    expect(last.end).toBeCloseTo(6, 6);
    expect(last.held).toBe(true);
    expect(words.slice(0, -1).some((w) => w.held)).toBe(false);
  });

  it('caps a held word before a long instrumental gap', () => {
    const words = splitLineIntoWords({ text: 'Hold on', start: 0, end: 30 });
    const last = words.at(-1)!;
    expect(last.held).toBe(true);
    expect(last.end - last.start).toBeCloseTo(4, 6);
  });

  it('handles zero-length lines', () => {
    const words = splitLineIntoWords({ text: 'a b', start: 5, end: 5 });
    expect(words).toHaveLength(2);
    expect(words.every((w) => w.start === 5 && w.end === 5)).toBe(true);
  });
});

function mkWords(starts: number[], end: number): LyricWord[] {
  return starts.map((s, i) => ({
    text: `w${i}`,
    start: s,
    end: i < starts.length - 1 ? starts[i + 1] : end,
    syllables: 1,
    quantizeShiftMs: 0,
    held: false,
  }));
}

describe('quantizeWords', () => {
  // 120 BPM, beats at 0, 0.5, 1.0 … (song time)
  const grid: BeatGrid = { bpm: 120, confidence: 0.9, phaseMs: 0 };

  it('snaps to beats / eighth notes within the bound and leaves the rest', () => {
    const words = mkWords([0.06, 0.46, 0.87, 1.3, 1.62], 2.2);
    const q = quantizeWords(words, grid, [], 120);
    expect(q.map((w) => +w.start.toFixed(3))).toEqual([0, 0.5, 0.75, 1.25, 1.5]);
    expect(q[0].quantizeShiftMs).toBeCloseTo(-60, 6);
    expect(q[2].quantizeShiftMs).toBeCloseTo(-120, 6);
    // contiguity is preserved
    for (let i = 0; i < q.length - 1; i++) expect(q[i].end).toBeCloseTo(q[i + 1].start, 9);
    expect(q.at(-1)!.end).toBe(2.2);
  });

  it('never shifts more than maxShiftMs', () => {
    const words = mkWords([0.13, 0.63, 1.37], 2);
    for (const max of [40, 120]) {
      const q = quantizeWords(words, { ...grid, bpm: 60 }, [0.3, 1.2], max, { subdivisions: 1 });
      for (const w of q) expect(Math.abs(w.quantizeShiftMs)).toBeLessThanOrEqual(max + 1e-6);
    }
    const q = quantizeWords(words, { ...grid, bpm: 60 }, [], 120, { subdivisions: 1 });
    expect(q[0].start).toBe(0.13); // 130 ms from the beat: untouched
    expect(q[0].quantizeShiftMs).toBe(0);
  });

  it('prefers a closer onset over the grid', () => {
    const q = quantizeWords(mkWords([0.4], 1), grid, [0.1, 0.43, 0.9], 120);
    expect(q[0].start).toBeCloseTo(0.43, 9);
    expect(q[0].quantizeShiftMs).toBeCloseTo(30, 6);
  });

  it('uses onsets alone when there is no (confident) grid', () => {
    const noGrid: BeatGrid = { bpm: null, confidence: 0, phaseMs: null };
    const weak: BeatGrid = { bpm: 120, confidence: 0.05, phaseMs: 0 };
    for (const g of [noGrid, weak, null]) {
      const q = quantizeWords(mkWords([0.45, 0.8], 1.2), g, [0.52], 120);
      expect(q[0].start).toBeCloseTo(0.52, 9);
      expect(q[1].start).toBe(0.8);
    }
  });

  it('keeps order and a minimum spacing when words collapse onto one point', () => {
    const words = mkWords([0.42, 0.47, 0.53, 0.58], 1);
    const q = quantizeWords(words, grid, [], 120, { subdivisions: 1 });
    for (let i = 1; i < q.length; i++) {
      expect(q[i].start - q[i - 1].start).toBeGreaterThanOrEqual(0.06 - 1e-9);
      expect(q[i - 1].end).toBeLessThanOrEqual(q[i].start + 1e-9);
      expect(q[i].end).toBeGreaterThanOrEqual(q[i].start);
    }
    for (const w of q) expect(Math.abs(w.quantizeShiftMs)).toBeLessThanOrEqual(120 + 1e-6);
  });

  it('is idempotent and re-quantizes from the original start', () => {
    const words = mkWords([0.06, 0.46, 0.87], 1.5);
    const once = quantizeWords(words, grid, [], 120);
    const twice = quantizeWords(once, grid, [], 120);
    expect(twice).toEqual(once);
    // a different grid later: shifts are relative to the unquantized times again
    const other = quantizeWords(once, { bpm: 120, confidence: 0.9, phaseMs: 100 }, [], 120, { subdivisions: 1 });
    expect(other[0].start).toBeCloseTo(0.1, 9);
    expect(other[0].quantizeShiftMs).toBeCloseTo(40, 6);
  });

  it('works on real word-synced words with gaps (small maxShift)', () => {
    const words: LyricWord[] = [
      { text: 'e-nough', start: 1.03, end: 1.4, syllables: 2, quantizeShiftMs: 0, held: false },
      { text: 'now', start: 1.72, end: 2.6, syllables: 1, quantizeShiftMs: 0, held: true },
    ];
    const q = quantizeWords(words, grid, [], 40);
    expect(q[0].start).toBeCloseTo(1.0, 9);
    expect(q[0].end).toBe(1.4); // gap kept
    expect(q[1].start).toBeCloseTo(1.75, 9);
    expect(q[1].end).toBe(2.6);
    expect(q[1].held).toBe(true);
  });
});

describe('song clock', () => {
  const info: NowPlayingInfo = {
    title: 't', artist: 'a', album: 'b', duration: 200, elapsed: 30, timestamp: 1000,
    playing: true, playbackRate: 1, artworkDataUrl: null,
  };

  it('maps performance time to lyric time and back', () => {
    expect(songTimeAt(info, 3000)).toBeCloseTo(32, 9);
    expect(songTimeAt(info, 3000, 250)).toBeCloseTo(32.25, 9);
    expect(songTimeAt(null, 3000)).toBe(0);
    expect(songTimeToPerf(info, 32.25, 250)).toBeCloseTo(3000, 6);
    expect(perfToSongTime(info, songTimeToPerf(info, 77.7, -120), -120)).toBeCloseTo(77.7, 9);
  });

  it('converts the live grid and onsets to song time', () => {
    const g = gridToSongTime({ bpm: 100, confidence: 0.8, phaseMs: 2500 }, info, 100);
    expect(g.bpm).toBe(100);
    expect(g.phaseMs).toBeCloseTo(31600, 6);
    expect(onsetsToSongTime([1000, 1500], info)).toEqual([30, 30.5]);
    const empty = { bpm: null, confidence: 0, phaseMs: null };
    expect(gridToSongTime(empty, info)).toBe(empty);
  });
});

describe('activeLineAndWord', () => {
  const mkLine = (index: number, start: number, end: number, text: string): LyricLine => ({
    index, text, start, end, groupId: index, section: 'verse',
    words: splitLineIntoWords({ text, start, end }),
  });
  const lines = [mkLine(0, 10, 12, 'one two three four'), mkLine(1, 12, 14, 'five six'), mkLine(2, 20, 22, 'seven')];

  it('finds line and word, switching WORD_LEAD_MS early', () => {
    expect(WORD_LEAD_MS).toBeGreaterThanOrEqual(30);
    expect(WORD_LEAD_MS).toBeLessThanOrEqual(60);
    expect(activeLineAndWord(lines, 5).lineIndex).toBe(-1);
    const a = activeLineAndWord(lines, 10.6, 0);
    expect([a.lineIndex, a.wordIndex, a.word?.text]).toEqual([0, 1, 'two']);
    expect(a.lineProgress).toBeCloseTo(0.3, 6);
    expect(a.wordProgress).toBeCloseTo(0.2, 6);
    // 20 ms before line 1 starts: already active thanks to the lead
    const lead = activeLineAndWord(lines, 11.98);
    expect([lead.lineIndex, lead.wordIndex]).toEqual([1, 0]);
    expect(activeLineAndWord(lines, 11.98, 0).lineIndex).toBe(0);
  });

  it('returns nothing in gaps and after the end', () => {
    expect(activeLineAndWord([], 3).lineIndex).toBe(-1);
    expect(activeLineAndWord(lines, 16, 0).lineIndex).toBe(-1);
    expect(activeLineAndWord(lines, 21, 0).lineIndex).toBe(2);
    expect(activeLineAndWord(lines, 25, 0).lineIndex).toBe(-1);
  });
});

describe('line-synced split at the live tempo (10-song test: disco track)', () => {
  it('a 4 s line sung in ~1.5 s does not run its words late', async () => {
    const { splitLineIntoWords, syllableSecForTempo } = await import('./wordTiming');
    const line = { text: "We've walked too long", start: 49.91, end: 53.86 };
    const words = splitLineIntoWords(line, { maxSyllableSec: syllableSecForTempo(116) });
    // "long" starts within ~1 s of the line start (was 1.65 s with the old 0.55 s cap)
    expect(words[3].start - line.start).toBeLessThan(1);
    // the rest of the span is the held last word
    expect(words[3].end).toBeCloseTo(line.end, 3);
    expect(syllableSecForTempo(null)).toBeCloseTo(0.3);
    expect(syllableSecForTempo(60)).toBeCloseTo(0.42);
  });
});

describe('slow songs (very slow ballad, line-synced)', () => {
  const LRC: [number, string][] = [
    [47.06, "Don't make any loud plans now"], [58.11, "They're never gonna land"], [65.96, ''],
    [74.88, 'You fold yourself small'], [80.42, 'And wait in the hall'], [85.83, "But there'll be someone leaving"],
    [93.43, ''], [99.95, 'Now that you hold it'], [106.52, "It's cold"], [111.11, 'Now that you see it'],
    [117.77, "You won't"], [122.13, "You've run out of road"], [127.18, ''],
    [135.97, "So don't make any loud plans now"], [147.25, "They're never gonna land"], [154.97, ''],
    [163.97, "You'll wake up late"], [169.48, 'For all your restless mind'], [177.76, 'Is weighing'], [188.81, ''],
  ];
  const lines = LRC.map(([start, text], i) => ({ start, text, end: LRC[i + 1]?.[0] ?? start + 6 }));

  it('reads as a very slow song and spreads the words over the sung part of the line', async () => {
    const { lyricSyllableRate, syllableSecForTempo, splitLineIntoWords, SLOW_SYLLABLE_RATE } = await import('./wordTiming');
    const rate = lyricSyllableRate(lines)!;
    expect(rate).toBeLessThan(SLOW_SYLLABLE_RATE);
    // the live tempo wandered 64 / 85 / 128 BPM: the split no longer depends on it
    const a = syllableSecForTempo(128, rate), b = syllableSecForTempo(64, rate);
    expect(a).toBeCloseTo(b, 5);
    expect(a).toBeGreaterThan(0.6);
    const w = splitLineIntoWords(lines[0], { maxSyllableSec: a });
    // "now" starts several seconds in, not 1.4 s
    expect(w[w.length - 1].start - lines[0].start).toBeGreaterThan(3.5);
  });

  it('leaves ordinary songs alone', async () => {
    const { syllableSecForTempo } = await import('./wordTiming');
    for (const rate of [1.2, 1.9, 2.5, 4.5]) expect(syllableSecForTempo(116, rate)).toBeCloseTo(syllableSecForTempo(116), 5);
  });
});
