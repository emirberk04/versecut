import { describe, expect, it } from 'vitest';
import { makeVocalState } from '../../shared/vocalState';
import { REF_FONT_SIZE, restPose, type GlyphTarget, type Pose, type WordTarget } from '../entrances';
import { held } from './held';
import {
  HELD_LONG, HELD_SHORT, HELD_VARIANTS, multiplyCount, multiplyIndex, pickHeldVariant, writtenRunEnd, type HeldVariant,
} from './heldVariants';

const GW = 60;
function target(text: string, dupes = 7): WordTarget {
  const n = [...text].length;
  const left = -(n * GW) / 2;
  const glyphs: GlyphTarget[] = [...text].map((char, index) => ({
    index, char, pose: restPose(), text: null as never, bounds: [left + index * GW, -25, left + (index + 1) * GW, 110],
  }));
  return {
    pose: restPose(), bounds: [left, -25, -left, 110], width: n * GW, height: 135, em: REF_FONT_SIZE,
    text, isHero: true, index: 0, count: 1, glyphs, echoes: null,
    dupes: Array.from({ length: dupes }, (_, index) => ({ index, source: multiplyIndex(text, [4, 5]), pose: { ...restPose(), opacity: 0 } })),
    mesh: null as never, object: null as never,
  };
}
const run = (variant: HeldVariant, time: number, text = 'hello') => {
  const t = target(text);
  const v = makeVocalState({ style: 'held', strength: 0.9, stretchRange: [4, 5] }, { text, start: 10, end: 12, syllables: 2, quantizeShiftMs: 0, held: true }, time)!;
  held.apply(t, v, { time, seed: 1, intensity: 0.8, variant });
  return t;
};
const isRest = (p: Pose) => (Object.keys(restPose()) as (keyof Pose)[]).every((k) => p[k] === restPose()[k]);

describe('held variants', () => {
  it('multiply picks the letter to repeat: written run, double letter, else the held vowel', () => {
    expect(writtenRunEnd('helllo')).toBe(4);
    expect(multiplyIndex('helllo', [5, 6])).toBe(4);
    expect(multiplyIndex('hello', [4, 5])).toBe(3);
    expect(multiplyIndex('love', [1, 2])).toBe(1);
    expect(multiplyCount(2, 1)).toBeGreaterThan(multiplyCount(0.8, 0.4));
  });

  it('"hello" held → "helllllo": copies of the l slide out over the hold and fold back at the end', () => {
    const mid = run('multiply', 11.2);
    const vis = mid.dupes!.filter((d) => d.pose.opacity > 0);
    expect(vis.length).toBeGreaterThanOrEqual(3);
    // copies sit after the l, in order; the o moved right, the h left (centred)
    const xs = vis.map((d) => d.pose.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
    expect(mid.glyphs![4].pose.x).toBeGreaterThan(0);
    expect(mid.glyphs![0].pose.x).toBeLessThan(0);
    const early = run('multiply', 10.1);
    expect(early.dupes!.filter((d) => d.pose.opacity > 0).length).toBeLessThan(vis.length);
    expect(run('multiply', 11.99).dupes!.every((d) => d.pose.opacity < 0.2)).toBe(true);
  });

  it('every variant: letterforms never stretched (uniform scale only), at rest when the hold is over', () => {
    for (const variant of HELD_VARIANTS) {
      for (const time of [10.3, 11, 11.7]) {
        const t = run(variant, time);
        for (const g of t.glyphs!) expect(g.pose.scaleX, variant).toBeCloseTo(g.pose.scaleY, 9);
        expect(t.pose.scaleX, variant).toBeCloseTo(t.pose.scaleY, 9);
      }
      const done = run(variant, 12.5);
      expect(isRest(done.pose), variant).toBe(true);
      for (const g of done.glyphs!) expect(isRest(g.pose), variant).toBe(true);
      expect(done.dupes!.every((d) => d.pose.opacity === 0), variant).toBe(true);
      // something visible in the middle, and distinct variants look distinct
      expect(isRest(run(variant, 11).glyphs![2].pose) && isRest(run(variant, 11).pose), variant).toBe(false);
    }
    // it ends where it rests: nothing jumps on the last frame
    for (const variant of HELD_VARIANTS) {
      const last = run(variant, 11.998);
      for (const g of last.glyphs!) {
        expect(Math.abs(g.pose.x) + Math.abs(g.pose.y), variant).toBeLessThan(0.5);
        expect(Math.abs(g.pose.rotZ) + Math.abs(Math.sin(g.pose.rotY)) + Math.abs(g.pose.scaleX - 1) + g.pose.stroke, variant).toBeLessThan(0.02);
        expect(g.pose.opacity, variant).toBeGreaterThan(0.98);
      }
    }
    const sig = (v: HeldVariant) => JSON.stringify(run(v, 11.1).glyphs!.map((g) => [g.pose.x, g.pose.y, g.pose.scaleX, g.pose.rotZ, g.pose.rotY, g.pose.stroke, g.pose.whiten].map((n) => n.toFixed(2))));
    expect(new Set(HELD_VARIANTS.map(sig)).size).toBe(HELD_VARIANTS.length);
  });

  it('picker: written stretches multiply; weak holds stay calm; deterministic; varies by seed and context', () => {
    const base = { text: 'night', strength: 0.8, durSec: 1.8, energy: 0.5, isLastWord: true, seed: 1 };
    expect(pickHeldVariant({ ...base, text: 'sooo' })).toBe('multiply');
    expect(pickHeldVariant(base)).toBe(pickHeldVariant(base));
    const weak = new Set(Array.from({ length: 40 }, (_, i) => pickHeldVariant({ ...base, strength: 0.25, seed: i })));
    expect([...weak]).toEqual(['track']);
    expect(pickHeldVariant({ ...base, strength: 0.25, durSec: 0.6 })).toBe('gleam');
    // short and long holds draw from their own pools; every variant is reachable
    const seen = new Set<HeldVariant>();
    for (let i = 0; i < 400; i++) {
      const energy = (i % 5) / 4;
      const short = pickHeldVariant({ ...base, durSec: 0.7, energy, seed: i });
      const long = pickHeldVariant({ ...base, durSec: 2, energy, seed: i });
      expect(HELD_SHORT).toContain(short);
      expect(HELD_LONG).toContain(long);
      seen.add(short).add(long);
      // found while it is sung: the word was already lit, so it cannot start as an outline
      expect(pickHeldVariant({ ...base, durSec: 2, energy, seed: i, early: false })).not.toBe('pour');
    }
    expect(seen.size).toBe(HELD_VARIANTS.length);
    const all = new Set(Array.from({ length: 200 }, (_, i) => pickHeldVariant({ ...base, text: 'hello', durSec: 2, seed: i })));
    expect(all.size).toBeGreaterThanOrEqual(4);
    // the previous variant is penalised
    const counts = (prev: HeldVariant | null) => Array.from({ length: 300 }, (_, i) => pickHeldVariant({ ...base, seed: i, prev })).filter((v) => v === 'wave').length;
    expect(counts('wave')).toBeLessThan(counts(null));
  });
});
