import { describe, expect, it } from 'vitest';
import { splitLineIntoWords } from '../core/timing/wordTiming';
import { isFastLine, phraseChunks } from '../plan/phrases';
import { fastLineAppear, wordAppearTime } from './timeline';

describe('fast-sung lines appear by phrase (fast rap case)', () => {
  it('a rap line reveals its phrase at once instead of word by word', () => {
    const words = splitLineIntoWords({ text: 'Stay steady, lock down, I remember paper airplanes and bright avenues', start: 20, end: 23 });
    const chunks = phraseChunks(words, 0.6);
    const appear = fastLineAppear(words, chunks, isFastLine(chunks, words.length));
    expect(appear).not.toBeNull();
    // inside one chunk every word appears with the chunk's first word, never later than its own time
    for (const c of chunks) for (let i = c.from; i <= c.to; i++) {
      expect(appear![i]).toBeCloseTo(wordAppearTime(words[c.from]), 6);
      expect(appear![i]).toBeLessThanOrEqual(wordAppearTime(words[i]) + 1e-9);
    }
    expect(new Set(appear).size).toBeLessThan(words.length);
  });

  it('a slow line keeps word-by-word entrances', () => {
    const words = splitLineIntoWords({ text: 'Quiet now the river turns beneath the hill', start: 10, end: 16 });
    const chunks = phraseChunks(words, 0.67);
    expect(fastLineAppear(words, chunks, isFastLine(chunks, words.length))).toBeNull();
  });
});
