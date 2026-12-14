import { describe, expect, it } from 'vitest';
import { isFastLine, phraseChunks } from './phrases';

const words = (starts: number[], texts?: string[]) => starts.map((start, i) => ({ text: texts?.[i] ?? `w${i}`, start }));

describe('phraseChunks', () => {
  it('a slowly sung line keeps one chunk per word', () => {
    const c = phraseChunks(words([0, 0.6, 1.2, 1.9]), 0.5);
    expect(c).toEqual([{ from: 0, to: 0 }, { from: 1, to: 1 }, { from: 2, to: 2 }, { from: 3, to: 3 }]);
    expect(isFastLine(c, 4)).toBe(false);
  });
  it('a rapid run is framed by phrases, switching no faster than the minimum gap', () => {
    const starts = Array.from({ length: 16 }, (_, i) => i * 0.15); // 16th notes at 100 BPM
    const c = phraseChunks(words(starts), 0.6);
    expect(c.length).toBeGreaterThan(1);
    expect(c.length).toBeLessThan(6);
    for (let i = 1; i < c.length; i++) expect(starts[c[i].from] - starts[c[i - 1].from]).toBeGreaterThanOrEqual(0.45);
    expect(c[0].from).toBe(0);
    expect(c[c.length - 1].to).toBe(15);
    expect(isFastLine(c, 16)).toBe(true);
  });
  it('breaks at a real gap and after a clause end', () => {
    const c = phraseChunks(words([0, 0.15, 0.3, 1.0, 1.15, 1.3, 1.6, 1.75], ['a', 'b', 'c,', 'd', 'e,', 'f', 'g', 'h']), 0.4);
    expect(c[0]).toEqual({ from: 0, to: 2 });
    expect(c[1].from).toBe(3);
  });
  it('a lone fast last word joins the phrase before it', () => {
    const c = phraseChunks(words([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3]), 0.5);
    const last = c[c.length - 1];
    expect(last.to - last.from).toBeGreaterThan(0);
  });
});
