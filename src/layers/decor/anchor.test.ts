import { describe, expect, it } from 'vitest';
import type { WordFocus } from '../shared/focus';
import { markBoxes } from './doodleItem';
import { MIN_ANCHOR_CAP, MIN_BESIDE, anchorIndex, besideSize, capOf } from './items';

const word = (i: number, cap: number, isHero = false) => ({ wordIndex: i, capHeight: cap, height: cap * 1.2, width: cap * 3, isHero, text: 'w' }) as unknown as WordFocus;
type Arg = Parameters<typeof anchorIndex>[0];
const ctx = (words: WordFocus[], wordIndex: number, over: { mode?: string; doodle?: string; pinned?: boolean; vocal?: unknown } = {}): Arg => ({
  cue: { wordIndex, doodle: over.doodle, pinned: over.pinned },
  dl: { heroWordIndex: words.findIndex((w) => w.isHero), words: words.map((_, i) => (i === 2 && over.vocal ? { vocal: over.vocal } : {})), plan: { cameraMode: over.mode ?? 'static' }, cameraMode: over.mode ?? 'static' },
  line: { words },
}) as unknown as Arg;

describe('Paket 12D: marks never shrink to specks', () => {
  const words = [word(0, 40), word(1, 30), word(2, 110, true)];
  it('a mark round a small word moves to the big one on a static line', () => {
    expect(anchorIndex(ctx(words, 0))).toBe(2);
    expect(capOf(words[anchorIndex(ctx(words, 0))])).toBeGreaterThanOrEqual(MIN_ANCHOR_CAP);
    // the hero itself set small (its layout makes another word big): the biggest word
    expect(anchorIndex(ctx([word(0, 40, true), word(1, 140)], -1))).toBe(1);
  });
  it('stays on a big enough word, a pinned pair, a word-bound mark, a vocal word, a camera-led line', () => {
    expect(anchorIndex(ctx([word(0, 96), word(1, 30), word(2, 110, true)], 0))).toBe(0);
    expect(anchorIndex(ctx(words, 0, { pinned: true }))).toBe(0);
    expect(anchorIndex(ctx(words, 0, { doodle: 'strike' }))).toBe(0);
    expect(anchorIndex(ctx(words, 0, { vocal: { style: 'spelled', strength: 1 } }))).toBe(0);
    expect(anchorIndex(ctx(words, 0, { mode: 'track' }))).toBe(0);
  });
  it('a mark round a small word is offered bigger boxes first, the word itself last', () => {
    const w = { width: 200, height: 80 };
    const b = markBoxes(w, 'crop-marks', true);
    expect(b[0].height).toBeGreaterThan(1.5 * w.height);
    expect(b[b.length - 1]).toBe(w);
    for (let i = 1; i < b.length; i++) expect(b[i].height).toBeLessThan(b[i - 1].height);
    expect(b[0].width - w.width).toBeCloseTo(b[0].height - w.height);
    expect(markBoxes({ width: 400, height: 170 }, 'crop-marks', true)).toHaveLength(1);
    expect(markBoxes(w, 'strike', true)).toEqual([w]);
    expect(markBoxes(w, 'crop-marks', false)).toEqual([w]);
  });
  it('things beside a word keep a minimum size', () => {
    expect(besideSize(ctx(words, 0), 20)).toBe(MIN_BESIDE);
    expect(besideSize(ctx(words, 0), 300)).toBe(300);
  });
});
