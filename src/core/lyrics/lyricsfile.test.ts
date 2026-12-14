import { describe, expect, it } from 'vitest';
import { parseLyricsFile } from './lyricsfile';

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
- text: "oh "
  start_ms: 4000
  end_ms: 6000
  words:
  - text: o
    start_ms: 4000
    end_ms: 4500
  - text: o
    start_ms: 4500
    end_ms: 5000
  - text: "oh "
    start_ms: 5000
    end_ms: 6000
`;

describe('parseLyricsFile: syllable fragments', () => {
  it('still merges fragments into words and keeps them as syllableTimes', () => {
    const out = parseLyricsFile(yml)!;
    expect(out[0].words.map((w) => w.text)).toEqual(['long', 'enough']);
    expect(out[0].words[0].syllableTimes).toEqual([{ text: 'long', start: 1, end: 1.3 }]);
    expect(out[0].words[1].syllableTimes).toEqual([
      { text: 'e', start: 1.3, end: 1.45 },
      { text: 'nough', start: 1.45, end: 3 },
    ]);
    // the fragments tile the word
    for (const l of out) {
      for (const w of l.words) {
        expect(w.syllableTimes!.length).toBe(w.syllables);
        expect(w.syllableTimes![0].start).toBe(w.start);
        expect(w.syllableTimes![w.syllableTimes!.length - 1].end).toBe(w.end);
        expect(w.syllableTimes!.map((f) => f.text).join('')).toBe(w.text);
      }
    }
    expect(out[1].words[0]).toMatchObject({ text: 'oooh', syllables: 3 });
    expect(out[1].words[0].syllableTimes).toHaveLength(3);
  });
});

// Many LRCLIB lyricsfiles give only start_ms per word (seen on several pop records).
const startOnly = `
version: '1.0'
lines:
- text: We're riding it, slowly
  start_ms: 76400
  end_ms: 82750
  words:
  - text: "We're "
    start_ms: 76400
  - text: "rid"
    start_ms: 79220
  - text: "ing "
    start_ms: 79500
  - text: "it, "
    start_ms: 79800
  - text: slowly
    start_ms: 85000
`;

describe('parseLyricsFile: start-only word timings', () => {
  it('fills word ends from the next start, the line end, and caps long gaps', () => {
    const out = parseLyricsFile(startOnly)!;
    const w = out[0].words;
    expect(w.map((x) => x.text)).toEqual(["We're", 'riding', 'it,', 'slowly']);
    for (const x of w) {
      expect(Number.isFinite(x.end)).toBe(true);
      expect(x.end).toBeGreaterThan(x.start);
      expect(x.endImplied).toBe(true);
    }
    expect(w[0].end).toBeCloseTo(79.22);
    expect(w[1].syllableTimes).toEqual([{ text: 'rid', start: 79.22, end: 79.5 }, { text: 'ing', start: 79.5, end: 79.8 }]);
    expect(w[2].end).toBeCloseTo(79.8 + 4); // 5.2 s gap → capped
    // last word starts after the line end → short default, never negative
    expect(w[3].end).toBeCloseTo(85.4);
  });
  it('keeps real ends and does not flag them', () => {
    const out = parseLyricsFile(yml)!;
    expect(out[0].words.every((x) => !x.endImplied)).toBe(true);
  });
});
