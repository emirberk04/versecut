import { describe, expect, it } from 'vitest';
import { ADLIB_MAX_WORDS, adlibIndices, adlibText, adlibWords } from './adlib';
import { buildPlan } from './PlanBuilder';
import { makeLyrics, option } from './testHelpers';
import { songSeed } from './seed';

const split = (t: string) => t.split(' ');

describe('ad-lib detection (Paket 11A, C3)', () => {
  it('finds one parenthesised run at the end or the start of a line', () => {
    expect(adlibIndices(split('we keep on running (keep on running)'))).toEqual([4, 5, 6]);
    expect(adlibIndices(split('(oh) here we go again'))).toEqual([0]);
    expect(adlibIndices(split('lights go down (yeah!)'))).toEqual([3]);
    expect(adlibIndices(split('"(hey)" the lights go down'))).toEqual([0]);
  });

  it('is conservative: middle, nested, unbalanced, whole-line or long runs are not ad-libs', () => {
    expect(adlibIndices(split('we keep (on) running'))).toEqual([]);
    expect(adlibIndices(split('(the whole line is here)'))).toEqual([]);
    expect(adlibIndices(split('we go (yeah (yeah))'))).toEqual([]);
    expect(adlibIndices(split('we go (yeah'))).toEqual([]);
    expect(adlibIndices(split('(a) we go (b)'))).toEqual([]);
    const long = Array.from({ length: ADLIB_MAX_WORDS + 1 }, () => 'la');
    expect(adlibIndices(['we', 'sing', `(${long[0]}`, ...long.slice(1, -1), `${long[0]})`])).toEqual([]);
    expect(adlibIndices(['hello'])).toEqual([]);
    expect(adlibIndices(split('we go ( )'))).toEqual([]);
  });

  it('drops only the outer parenthesis from the shown text', () => {
    expect(adlibText('(keep')).toBe('keep');
    expect(adlibText('running)')).toBe('running');
    expect(adlibText('(yeah!)')).toBe('yeah!');
    expect(adlibText('(yeah),')).toBe('yeah,');
    expect(adlibText('plain')).toBe('plain');
  });

  it('an ad-lib is never the hero nor the concept word', () => {
    const texts = ['Cold light on the street (burning burning)', 'We wait for the morning (fire)', 'Burning through the night'];
    const lyrics = makeLyrics(texts);
    const plan = buildPlan({ lyrics, seed: songSeed('A', 'B'), registry: { entrances: [option('e1')], layouts: [option('l1')] } });
    lyrics.lines.forEach((l, i) => {
      const ad = adlibWords(l);
      if (i < 2) expect(ad.size).toBeGreaterThan(0);
      expect(ad.has(plan.lines[i].heroWordIndex)).toBe(false);
      const c = plan.lines[i].conceptWordIndex;
      if (c != null && c >= 0) expect(ad.has(c)).toBe(false);
    });
    // cached per line object
    expect(adlibWords(lyrics.lines[0])).toBe(adlibWords(lyrics.lines[0]));
  });
});
