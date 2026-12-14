// Stage 3b vocal treatments: rest when the vocal is over (progress 1), visible effect while it
// lasts, the specific behaviours (stretch, fill, letter-by-letter, repeats, slam).
import { describe, expect, it } from 'vitest';
import { makeVocalState, type VocalState } from '../../shared/vocalState';
import { REF_FONT_SIZE, restPose, type GlyphTarget, type Pose, type WordTarget } from '../entrances';
import { HELD_DIM, heldEnvelope } from './held';
import { SPELLED_GHOST, spelledUnitMap } from './spelled';
import { getVocalMeta, getVocalTreatment, listVocalTreatments } from '.';
import type { LyricWord, VocalStyle } from '../../../core/types';

const GW = 60;
function target(text = 'LOVE', echoes = 3): WordTarget {
  const n = [...text].length;
  const left = -(n * GW) / 2;
  const glyphs: GlyphTarget[] = [...text].map((char, index) => ({
    index, char, pose: restPose(), text: null as never,
    bounds: [left + index * GW, -25, left + (index + 1) * GW, 110],
  }));
  return {
    pose: restPose(), bounds: [left, -25, -left, 110], width: n * GW, height: 135, em: REF_FONT_SIZE,
    text, isHero: true, index: 0, count: 1, glyphs,
    echoes: Array.from({ length: echoes }, (_, index) => ({ index, pose: { ...restPose(), opacity: 0 } })),
    mesh: null as never, object: null as never,
  };
}
const reset = (t: WordTarget) => {
  Object.assign(t.pose, restPose());
  for (const g of t.glyphs ?? []) Object.assign(g.pose, restPose());
  for (const e of t.echoes ?? []) Object.assign(e.pose, restPose(), { opacity: 0 });
};
const word = (text: string, syllableTimes?: LyricWord['syllableTimes']): LyricWord => ({
  text, start: 10, end: 12, syllables: 1, quantizeShiftMs: 0, held: true, syllableTimes,
});
const state = (style: Exclude<VocalStyle, 'normal'>, text: string, time: number): VocalState =>
  makeVocalState({ style, strength: 0.9 }, word(text), time)!;
const apply = (style: Exclude<VocalStyle, 'normal'>, time: number, text = 'LOVE', t = target(text)) => {
  reset(t);
  getVocalTreatment(style)!.apply(t, state(style, text, time), { time, seed: 3, intensity: 0.8 });
  return t;
};
const isRest = (p: Pose) => {
  const r = restPose();
  return (Object.keys(r) as (keyof Pose)[]).every((k) => p[k] === r[k]);
};

describe('vocal treatments', () => {
  it('held: never dims a word that was already shown lit (no bright → dim → fill flash)', () => {
    // known before the word: dim from the pre-roll on, so it never appears fully lit first
    const pre = target();
    getVocalTreatment('held')!.apply(pre, state('held', 'LOVE', 9.9), { time: 9.9, seed: 3, intensity: 0.8 });
    expect(pre.pose.opacity).toBeCloseTo(HELD_DIM, 6);
    // found live part-way (knownAt 11.0, progress 0.5): no letter is dimmed, and the light /
    // tracking start from that moment instead of jumping in
    const late = (time: number) => {
      const t = target();
      const v = makeVocalState({ style: 'held', strength: 0.45, knownAt: 11 }, word('LOVE'), time)!;
      getVocalTreatment('held')!.apply(t, v, { time, seed: 3, intensity: 0.8 });
      return t;
    };
    for (const time of [11.0, 11.05, 11.3, 11.7]) {
      const t = late(time);
      expect(t.pose.opacity).toBe(1);
      expect(t.glyphs!.every((g) => g.pose.opacity === 1)).toBe(true);
    }
    expect(Math.abs(late(11.0).glyphs![0].pose.x)).toBeLessThan(1e-9);
    expect(Math.abs(late(11.3).glyphs![0].pose.x)).toBeGreaterThan(0);
  });

  it('registers the five styles; perGlyph / echo needs match the effects', () => {
    expect(listVocalTreatments().map((v) => v.id)).toEqual(['held', 'melisma', 'spelled', 'stutter', 'shout']);
    expect(getVocalMeta('held')!.perGlyph).toBe(true);
    expect(getVocalMeta('held')!.echoes).toBe(0);
    expect(getVocalMeta('stutter')!.echoes).toBeGreaterThan(0);
    expect(getVocalMeta('held')!.maxWidth(1)).toBeGreaterThan(1);
  });

  it('every treatment is at rest once the vocal is over (progress 1) and changes the word while it lasts', () => {
    for (const { id } of listVocalTreatments()) {
      const style = id as Exclude<VocalStyle, 'normal'>;
      const done = apply(style, 12.5);
      expect(isRest(done.pose), `${id} word`).toBe(true);
      for (const g of done.glyphs!) expect(isRest(g.pose), `${id} glyph`).toBe(true);
      for (const e of done.echoes!) expect(e.pose.opacity, `${id} echo`).toBe(0);
      // and something visible happens in the middle
      const changed = [0.005, 0.3, 0.55, 0.8].some((p) => {
        const t = apply(style, 10 + 2 * p + 0.01);
        return !isRest(t.pose) || t.glyphs!.some((g) => !isRest(g.pose)) || t.echoes!.some((e) => e.pose.opacity > 0);
      });
      expect(changed, id).toBe(true);
      // pure
      expect(apply(style, 11.1)).toEqual(apply(style, 11.1));
    }
  });

  it('held: letters track out evenly (never distorted), a fill sweeps left → right, lit letters lift', () => {
    const t = apply('held', 11.2); // progress 0.6
    for (const g of t.glyphs!) { expect(g.pose.scaleX).toBe(1); expect(g.pose.scaleY).toBe(1); }
    // centred, evenly spaced tracking
    const xs = t.glyphs!.map((g) => g.pose.x);
    expect(xs[0]).toBeLessThan(0);
    expect(xs[3]).toBeCloseTo(-xs[0], 6);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[3] - xs[2], 6);
    // the hold keeps opening the spacing
    const later = apply('held', 11.6);
    expect(later.glyphs![3].pose.x).toBeGreaterThan(xs[3]);
    // lit letters lift; the held vowel lifts / glows the most
    const o = t.glyphs!.find((g) => g.char === 'O')!;
    expect(o.pose.y).toBeGreaterThan(t.glyphs![3].pose.y - 1e-9);
    expect(o.pose.whiten).toBeGreaterThan(0);
    // fill: early on the end of the word is still dim, near the end everything is lit
    const early = apply('held', 10.4);
    expect(early.glyphs![3].pose.opacity).toBeCloseTo(HELD_DIM, 6);
    expect(early.glyphs![0].pose.opacity).toBeGreaterThan(HELD_DIM);
    expect(apply('held', 11.9).glyphs!.every((g) => g.pose.opacity === 1)).toBe(true);
    expect(t.echoes!.every((x) => x.pose.opacity === 0)).toBe(true);
    // envelope: sustained in the middle, eased back to 0 by the end (no overshoot)
    expect(heldEnvelope(0.5, 2)).toBe(1);
    const tail = Array.from({ length: 50 }, (_, i) => heldEnvelope(0.85 + (0.15 * i) / 50, 2));
    expect(Math.min(...tail)).toBeGreaterThanOrEqual(0);
    expect(heldEnvelope(0.999, 2)).toBeLessThan(0.01);
  });

  it('spelled: letters appear one by one on their unit times, the word assembles at the end', () => {
    // L-O-V-E: 4 letter units over 10..12 (0.5 s each); separators follow their letter
    expect(spelledUnitMap('L-O-V-E', 4)).toEqual([0, 0, 1, 1, 2, 2, 3]);
    const t = apply('spelled', 10.52, 'L-O-V-E'); // unit 1 (O) just started
    const op = t.glyphs!.map((g) => g.pose.opacity);
    expect(op[0]).toBe(1);
    expect(op[2]).toBe(1);
    expect(op[4]).toBe(SPELLED_GHOST);
    expect(op[6]).toBe(SPELLED_GHOST);
    expect(t.glyphs![2].pose.scaleX).toBeGreaterThan(1.3); // the fresh letter pops
    const end = apply('spelled', 11.97, 'L-O-V-E');
    expect(end.glyphs!.every((g) => g.pose.opacity > 0.9)).toBe(true);
  });

  it('stutter: earlier repeats stay as offset ghosts, the last repeat lands and collapses them', () => {
    const mid = apply('stutter', 11.1, 'I-I-I'); // unit 1 of 3
    const vis = mid.echoes!.filter((e) => e.pose.opacity > 0);
    expect(vis).toHaveLength(1);
    expect(vis[0].pose.x).toBeLessThan(0);
    const landed = apply('stutter', 11.85, 'I-I-I');
    expect(landed.echoes!.every((e) => e.pose.opacity === 0)).toBe(true);
    expect(landed.pose.opacity).toBe(1);
  });

  it('shout: slams down from big and flashes white at the hit', () => {
    const hit = apply('shout', 10.005, 'STOP!');
    expect(hit.pose.scaleX).toBeGreaterThan(1.2);
    expect(hit.pose.whiten).toBeGreaterThan(0.7);
    const later = apply('shout', 10.7, 'STOP!');
    expect(later.pose.scaleX).toBeCloseTo(1, 6);
    expect(later.pose.whiten).toBe(0);
  });

  it('works without glyphs (whole-word fallback before the letters are typeset)', () => {
    for (const { id } of listVocalTreatments()) {
      const t = target();
      t.glyphs = null;
      getVocalTreatment(id)!.apply(t, state(id as never, 'LOVE', 12.5), { time: 12.5, seed: 1, intensity: 0.5 });
      expect(isRest(t.pose), id).toBe(true);
      reset(t);
      getVocalTreatment(id)!.apply(t, state(id as never, 'LOVE', 11), { time: 11, seed: 1, intensity: 0.5 });
      for (const v of [t.pose.x, t.pose.y, t.pose.scaleX, t.pose.scaleY, t.pose.opacity]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
