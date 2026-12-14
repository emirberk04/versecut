// Focus registry + box maths (Stage 3b).
import { describe, expect, it } from 'vitest';
import {
  FocusRegistry, boxCorners, evenLetters, getFocusRegistry, letterBox, rotateXYZ, wordBoxFromPlacement, type WordFocus,
} from './focus';
import { defaultStretchRange, defaultUnits, makeVocalState, resolveVocal, unitIndexAt } from './vocalState';
import type { DirectorWord, LyricWord } from '../../core/types';

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

function word(over: Partial<WordFocus> = {}): WordFocus {
  return {
    x: 0, y: 0, z: 0, width: 400, height: 120, rotX: 0, rotY: 0, rotZ: 0,
    lineIndex: 0, wordIndex: 0, text: 'LOVE', isHero: true, visible: true,
    letters: [[0, 0.3], [0.3, 0.55], [0.55, 0.78], [0.78, 1]], ...over,
  };
}

describe('focus boxes', () => {
  it('rotateXYZ matches three.js Euler XYZ (z first)', () => {
    const [x, y, z] = rotateXYZ([1, 0, 0], 0, 0, Math.PI / 2);
    close(x, 0); close(y, 1); close(z, 0);
    const [a, , c] = rotateXYZ([1, 0, 0], 0, Math.PI / 2, 0);
    close(a, 0); close(c, -1);
  });

  it('word box from a layout placement: centre of the rest rect, scaled and rotated, in world space', () => {
    // rect centred at (0, 45) in word units, slot scale 2, rotated 90° → centre offset (−90, 0)
    const b = wordBoxFromPlacement({ x: 100, y: 50, z: -200, rotX: 0, rotY: 0, rotZ: Math.PI / 2, scale: 2 }, [-150, -20, 150, 110]);
    close(b.x, 100 - 90); close(b.y, 50); close(b.z, -200);
    expect(b.width).toBe(600);
    expect(b.height).toBe(260);
    expect(b.rotZ).toBe(Math.PI / 2);
    // vocal stretch allowance widens the box, centre unchanged
    const w = wordBoxFromPlacement({ x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 1 }, [-100, 0, 100, 50], 1.5);
    expect(w.width).toBe(300);
    close(w.x, 0);
  });

  it('letter boxes come from the caret fractions, along the (rotated) baseline', () => {
    const w = word({ x: 10, y: 20 });
    const l1 = letterBox(w, 1)!;
    close(l1.x, 10 + (0.425 - 0.5) * 400);
    close(l1.y, 20);
    close(l1.width, 100);
    expect(l1.height).toBe(120);
    const r = letterBox(word({ rotZ: Math.PI / 2 }), 0)!;
    close(r.x, 0);
    close(r.y, (0.15 - 0.5) * 400);
    // out-of-range indices clamp, no letters → null
    expect(letterBox(w, 99)!.x).toBeCloseTo(letterBox(w, 3)!.x, 9);
    expect(letterBox(word({ letters: [] }), 0)).toBeNull();
    expect(evenLetters(4)[2]).toEqual([0.5, 0.75]);
  });

  it('corners span the box', () => {
    const c = boxCorners(word({ x: 5 }));
    expect(Math.min(...c.map((p) => p[0]))).toBeCloseTo(-195, 6);
    expect(Math.max(...c.map((p) => p[1]))).toBeCloseTo(60, 6);
  });

  it('registry keeps only the lines published in the current frame', () => {
    const reg = new FocusRegistry();
    reg.beginFrame();
    reg.publishLine({ lineIndex: 3, time: 1, onScreen: true, words: [word({ lineIndex: 3 })] });
    reg.publishLine({ lineIndex: 4, time: 1, onScreen: false, words: [word({ lineIndex: 4 })] });
    reg.endFrame();
    expect(reg.word(3, 0)?.text).toBe('LOVE');
    expect(reg.letter(4, 0, 2)).not.toBeNull();
    reg.beginFrame();
    reg.publishLine({ lineIndex: 4, time: 2, onScreen: true, words: [word({ lineIndex: 4 })] });
    reg.endFrame();
    expect(reg.line(3)).toBeNull();
    expect(reg.line(4)?.onScreen).toBe(true);
    const key = {};
    expect(getFocusRegistry(key)).toBe(getFocusRegistry(key));
  });
});

describe('vocal state', () => {
  const lw = (over: Partial<LyricWord> = {}): LyricWord => ({
    text: 'LOVE', start: 10, end: 12, syllables: 1, quantizeShiftMs: 0, held: true, ...over,
  });
  const dw = (over: Partial<DirectorWord> = {}): DirectorWord => ({
    index: 0, text: 'LOVE', isHero: false, appearTime: 9.95, enterProgress: 1, visible: true, sung: true, sungProgress: 0.5,
    held: true, entrance: { id: 'mask-up', durationBeats: 0.5, durationSec: 0.25, direction: 'up', intensity: 0.5 }, ...over,
  });

  it('no vocal → null (normal words are untouched)', () => {
    expect(resolveVocal(dw(), lw(), 11)).toBeNull();
    expect(resolveVocal(dw({ vocal: { style: 'normal', strength: 1 } }), lw(), 11)).toBeNull();
  });

  it('fills in units / progress / stretch range from the word', () => {
    const v = resolveVocal(dw({ vocal: { style: 'spelled', strength: 0.8 } }), lw({ text: 'L-O-V-E' }), 11)!;
    expect(v.units.map((u) => u.text)).toEqual(['L', 'O', 'V', 'E']);
    expect(v.progress).toBeCloseTo(0.5, 9);
    expect(v.unitIndex).toBe(2);
    expect(unitIndexAt(v.units, 9)).toBe(-1);
    expect(defaultUnits('stutter', lw({ text: 'I-I-I' })).map((u) => u.text)).toEqual(['I', 'I', 'I']);
    expect(defaultStretchRange('LOVE')).toEqual([1, 2]);
    expect(defaultStretchRange('night')).toEqual([1, 2]);
    expect(defaultStretchRange('rhythm')).toEqual([2, 3]); // y counts as a vowel
    // syllable fragments become the units
    const frags = [{ text: 'lo', start: 10, end: 10.2 }, { text: 'o', start: 10.2, end: 11.5 }, { text: 'ove', start: 11.5, end: 12 }];
    const h = makeVocalState({ style: 'held', strength: 0.9 }, lw({ syllableTimes: frags }), 10.5)!;
    expect(h.units).toHaveLength(3);
    expect(h.unitIndex).toBe(1);
    // the Director's own progress wins
    expect(makeVocalState({ style: 'held', strength: 1 }, lw(), 10.5, { vocalProgress: 0.9, unitIndex: 2 })!.progress).toBe(0.9);
  });
});
