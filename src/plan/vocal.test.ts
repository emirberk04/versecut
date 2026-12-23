import { describe, expect, it } from 'vitest';
import { splitLineIntoWords } from '../core/timing/wordTiming';
import type { LyricWord } from '../core/types';
import { setLyricLanguage } from '../core/text/language';
import { detectLineVocals, stretchVowel, vocalClock, vocalSpan } from './vocal';

type Frag = [string, number, number];
/** word-synced word (has fragments) */
const W = (text: string, start: number, dur: number, frags?: Frag[], held = false): LyricWord => ({
  text, start, end: start + dur, syllables: frags?.length ?? 1, quantizeShiftMs: 0, held,
  syllableTimes: (frags ?? [[text, start, start + dur]]).map(([t, s, e]) => ({ text: t, start: s, end: e })),
});
/** words one after another, each `dur` long (default 0.3 s), token "text@seconds" overrides */
function line(text: string, dur = 0.3): { words: LyricWord[] } {
  let t = 10;
  return {
    words: text.split(/\s+/).map((tok) => {
      const [word, d] = tok.split('@');
      const w = W(word, t, d ? Number(d) : dur);
      t = w.end + 0.05;
      return w;
    }),
  };
}
const styles = (text: string, beatSec = 0.5) => detectLineVocals(line(text), { beatSec }).map((v) => v?.style ?? null);
const one = (text: string, beatSec = 0.5) => detectLineVocals(line(text), { beatSec })[0];

describe('vocal styles: normal words', () => {
  it('ordinary lines have no special words', () => {
    for (const text of [
      'I count the hours in the dark', 'Cold light on an empty street', 'We are burning through the night',
      "Don't you know I'm still in love", 'Hearts on fire, hold on tight', 'rock-n-roll down the coast',
      'a T-shirt and a well-known half-hearted smile', 'bye-bye baby, bye bye', 'no no I said', 'one-two-three four',
      'at 5 a.m. in the U.S. again', 'I a I', 'well, well', 'I see all of it', 'Mississippi coffee balloon committee',
    ]) {
      expect(styles(text), text).toEqual(styles(text).map(() => null));
    }
  });

  it('a slightly long word is not a hold', () => {
    expect(one('love@0.6')).toBeNull();            // 1.2 beats
    expect(one('love@0.7', 0.5)).toBeNull();       // 1.4 beats
    expect(one('beautiful@1.2')).toBeNull();       // 2.4 beats for 3 syllables
    expect(one('love@0.5', 0.3)).toBeNull();       // 1.67 beats but under 0.6 s
  });
});

describe('vocal styles: held', () => {
  it('by duration against the beat and the syllable count', () => {
    const v = one('love@2')!;
    expect(v.style).toBe('held');
    expect(v.strength).toBe(1); // 4 beats
    expect(v.stretchRange).toEqual([1, 2]); // the o
    const short = one('love@0.8')!; // 1.6 beats
    expect(short.style).toBe('held');
    expect(short.strength).toBeGreaterThan(0.3);
    expect(short.strength).toBeLessThan(0.5);
    expect(one('beautiful@1.5')!.style).toBe('held'); // 3 beats ≥ 0.9 × 3
    // the same word is a hold at a fast tempo and none at a slow one
    expect(one('love@0.8', 0.4)!.style).toBe('held');
    expect(one('love@0.8', 0.7)).toBeNull();
    // longer = stronger
    expect(one('you@1.5')!.strength).toBeGreaterThan(one('you@1')!.strength);
  });

  it('by text: repeated letters and stretch tails', () => {
    expect(one('sooo')).toMatchObject({ style: 'held', stretchRange: [1, 4] });
    expect(one('yeahhh')).toMatchObject({ style: 'held', stretchRange: [3, 6] });
    expect(one('looove,')).toMatchObject({ style: 'held', stretchRange: [1, 4] });
    expect(one('ohhh')!.strength).toBeGreaterThanOrEqual(0.5);
    expect(one('looooooove')!.strength).toBeGreaterThan(one('looove')!.strength);
    expect(one('stay-@0.5')!.style).toBe('held');
    expect(one('stay~@0.5')!.style).toBe('held');
    expect(one('stay-@0.2')).toBeNull(); // a cut-off word, not a stretch
    // text and duration together are stronger than either
    expect(one('sooo@1')!.strength).toBeGreaterThan(one('sooo')!.strength);
  });

  it('the held flag counts; estimated timings stay below camera strength', () => {
    const real = detectLineVocals({ words: [W('go', 1, 0.3), W('home', 1.3, 2, undefined, true)] }, { beatSec: 0.5 });
    expect(real[1]).toMatchObject({ style: 'held', strength: 1 });
    // line-synced lyrics: the splitter gives the last word the rest of the line
    const est = splitLineIntoWords({ text: 'I count the hours in the dark', start: 0, end: 6 });
    expect(est[est.length - 1].held).toBe(true);
    const v = detectLineVocals({ words: est })[est.length - 1]!;
    expect(v.style).toBe('held');
    expect(v.strength).toBeLessThanOrEqual(0.3);
    expect(detectLineVocals({ words: est }).slice(0, -1).every((x) => x === null)).toBe(true);
  });

  it('stretches the vowel a singer would hold', () => {
    const range = (w: string) => { const r = stretchVowel(w)!; return w.slice(r[0], r[1]); };
    expect(range('love')).toBe('o');
    expect(range('tonight')).toBe('i');
    expect(range('away')).toBe('ay');
    expect(range('you')).toBe('ou');
    expect(range('fire')).toBe('i');
    expect(range('loved')).toBe('o');
    expect(range('baby')).toBe('y');
    expect(range('"night!"')).toBe('i');
    expect(stretchVowel('mm')).toBeUndefined();
    setLyricLanguage(['gece kadın bir gün için değil sevgilim', 've ben sana geldim çok güzel']);
    expect(['gece', 'kadın', 'gün', 'ayı', 'gözüm'].map(range)).toEqual(['e', 'ı', 'ü', 'ı', 'ü']);
    expect(stretchVowel('gece')).toEqual([3, 4]);
    setLyricLanguage([]);
  });
});

describe('vocal styles: melisma', () => {
  it('many fragments over a long, short word', () => {
    const w = W('oh', 2, 1.6, [['o', 2, 2.4], ['o', 2.4, 2.8], ['o', 2.8, 3.2], ['oh', 3.2, 3.6]]);
    const v = detectLineVocals({ words: [W('and', 1.6, 0.3), w] })[1]!;
    expect(v.style).toBe('melisma');
    expect(v.units!.map((u) => u.start)).toEqual([2, 2.4, 2.8, 3.2]);
    expect(v.stretchRange).toEqual([0, 1]);
  });

  it('a word sung on its own syllables is not a melisma', () => {
    // "enough" in two fragments, long → held, not melisma
    const held = W('enough', 2, 1.6, [['e', 2, 2.2], ['nough', 2.2, 3.6]]);
    expect(detectLineVocals({ words: [held] })[0]!.style).toBe('held');
    // four fragments for a four-syllable word
    const normal = W('everybody', 2, 1.0, [['e', 2, 2.25], ['very', 2.25, 2.5], ['bo', 2.5, 2.75], ['dy', 2.75, 3]]);
    expect(detectLineVocals({ words: [normal] })[0]).toBeNull();
    // many fragments but quick
    const quick = W('oh', 2, 0.5, [['o', 2, 2.15], ['o', 2.15, 2.3], ['o', 2.3, 2.4], ['oh', 2.4, 2.5]]);
    expect(detectLineVocals({ words: [quick] })[0]).toBeNull();
  });
});

describe('vocal styles: spelled', () => {
  it('"L-O-V-E": one unit per letter, the word duration split evenly', () => {
    const v = detectLineVocals({ words: [W('my', 1.6, 0.3), W('L-O-V-E', 2, 1.6)] })[1]!;
    expect(v.style).toBe('spelled');
    expect(v.units!.map((u) => u.text)).toEqual(['L', 'O', 'V', 'E']);
    expect(v.units!.map((u) => u.charIndex)).toEqual([0, 2, 4, 6]);
    expect(v.units!.map((u) => u.start)).toEqual([2, 2.4, 2.8, 3.2].map((x) => expect.closeTo(x, 9)));
    expect(v.units![3].end).toBeCloseTo(3.6, 9);
  });

  it('"R.E.S.P.E.C.T," and fragments as letter times', () => {
    const v = one('"R.E.S.P.E.C.T,"@2.1')!;
    expect(v.style).toBe('spelled');
    expect(v.units!.map((u) => u.text).join('')).toBe('RESPECT');
    expect(v.units![0].charIndex).toBe(1);
    const frags: Frag[] = [['L-', 2, 2.2], ['O-', 2.5, 2.7], ['V-', 3, 3.2], ['E', 3.5, 4]];
    const f = detectLineVocals({ words: [W('L-O-V-E', 2, 2, frags)] })[0]!;
    expect(f.units!.map((u) => [u.text, u.start])).toEqual([['L', 2], ['O', 2.5], ['V', 3], ['E', 3.5]]);
  });

  it('"l o v e" written as words: every word carries the same figure', () => {
    const v = detectLineVocals(line('give me l o v e now'));
    expect(v.map((x) => x?.style ?? null)).toEqual([null, null, 'spelled', 'spelled', 'spelled', 'spelled', null]);
    expect(v[2]!.units).toBe(v[5]!.units);
    expect(v[2]!.units!.map((u) => u.wordIndex)).toEqual([2, 3, 4, 5]);
    expect(v[2]!.units!.map((u) => u.text).join('')).toBe('love');
  });

  it('abbreviations, compounds and two letters are not spelled', () => {
    for (const w of ['a.m.', 'U.S.', 'T-shirt', 'rock-n-roll', 'X-ray', 'uh-oh', 'A-B']) expect(one(w), w).toBeNull();
    expect(styles('I a o')).toEqual([null, null, null]);
    expect(styles('you and I a')).toEqual([null, null, null, null]);
  });
});

describe('vocal styles: stutter', () => {
  it('"I-I-I", "go-go-go", "b-b-baby" inside one word', () => {
    expect(one('I-I-I@0.9')).toMatchObject({ style: 'stutter' });
    expect(one('I-I-I@0.9')!.units!.map((u) => u.charIndex)).toEqual([0, 2, 4]);
    expect(one('go-go-go,@0.9')!.units!.map((u) => u.text)).toEqual(['go', 'go', 'go']);
    const b = one('b-b-baby@1')!;
    expect(b.style).toBe('stutter');
    expect(b.units!.map((u) => u.text)).toEqual(['b', 'b', 'baby']);
    expect(b.units!.map((u) => u.charIndex)).toEqual([0, 2, 4]);
    // the full word gets more of the time than the chopped starts
    expect(b.units![2].end - b.units![2].start).toBeGreaterThan(b.units![0].end - b.units![0].start);
    expect(b.units![2].end).toBeCloseTo(11, 9);
  });

  it('the same short word three times in a row is one figure', () => {
    const v = detectLineVocals(line('we go go go right now'));
    expect(v.map((x) => x?.style ?? null)).toEqual([null, 'stutter', 'stutter', 'stutter', null, null]);
    expect(v[1]!.units!.map((u) => u.wordIndex)).toEqual([1, 2, 3]);
    expect(v[1]!.units).toBe(v[3]!.units);
    expect(styles('I I I want you')).toEqual(['stutter', 'stutter', 'stutter', null, null]);
    expect(detectLineVocals(line('no no no no no'))[0]!.strength).toBeGreaterThan(v[1]!.strength);
  });

  it('twice is not a stutter, long words are not, slow repeats are not', () => {
    expect(styles('go go now')).toEqual([null, null, null]);
    expect(styles('tomorrow tomorrow tomorrow')).toEqual([null, null, null]);
    expect(styles('bye-bye')).toEqual([null]);
    // real timings: three "no" a second apart are three separate words
    const slow = { words: [W('no', 1, 0.3), W('no', 2, 0.3), W('no', 3, 0.3)] };
    expect(detectLineVocals(slow, { beatSec: 0.5 }).every((x) => x === null)).toBe(true);
  });
});

describe('vocal styles: shout', () => {
  it('short words with "!" or in capitals', () => {
    expect(styles('we said hey! to them')).toEqual([null, null, 'shout', null, null]);
    expect(styles('and then STOP right there')).toEqual([null, null, 'shout', null, null]);
    expect(styles('we said HEY! out loud')[2]).toBe('shout');
    expect(detectLineVocals(line('we said HEY! out loud'))[2]!.strength).toBeGreaterThan(one('hey!')!.strength);
    expect(styles('made in the USA with my DJ on TV')).toEqual(new Array(9).fill(null));
    expect(one('hey!!')!.strength).toBeGreaterThan(one('hey!')!.strength);
  });

  it('not for all-caps lyrics, long words, "I", or long holds', () => {
    expect(styles('WE ARE BURNING THROUGH THE NIGHT')).toEqual([null, null, null, null, null, null]);
    expect(styles('I want it')).toEqual([null, null, null]);
    expect(styles('this is unbelievable! really')).toEqual([null, null, null, null]);
    expect(one('hey!@1.5')!.style).toBe('held');
  });
});

describe('vocalClock', () => {
  it('progress through the figure and the unit being sung', () => {
    const w = W('L-O-V-E', 2, 1.6);
    const v = detectLineVocals({ words: [w] })[0]!;
    expect(vocalSpan(v, w)).toEqual([2, expect.closeTo(3.6, 9)]);
    expect(vocalClock(v, w, 1.9)).toEqual({ progress: 0, unitIndex: -1 });
    expect(vocalClock(v, w, 2.0).unitIndex).toBe(0);
    expect(vocalClock(v, w, 2.5).unitIndex).toBe(1);
    expect(vocalClock(v, w, 2.8).progress).toBeCloseTo(0.5, 9);
    expect(vocalClock(v, w, 9)).toEqual({ progress: 1, unitIndex: 3 });
    const held = W('love', 2, 2);
    const h = detectLineVocals({ words: [held] })[0]!;
    expect(vocalClock(h, held, 3)).toEqual({ progress: 0.5, unitIndex: undefined });
  });
});

describe('vocal styles: implied word ends (start-only lyricsfile)', () => {
  const I = (text: string, start: number, dur: number): LyricWord => ({ ...W(text, start, dur), endImplied: true, syllableTimes: [{ text, start, end: start + dur }] });
  const opts = { beatSec: 0.5, wordSynced: true };
  it('a gap of 1.6 b is not a hold (it may be a rest)', () => {
    const v = detectLineVocals({ words: [I('we', 0, 0.8), I('go', 0.8, 0.3), I('home', 1.1, 0.3)] }, opts);
    expect(v[0]).toBeNull();
  });
  it('a long unpunctuated mid-line gap is a camera-strength hold', () => {
    const v = detectLineVocals({ words: [I("I'm", 0, 2.8), I('holding', 2.8, 0.3), I('on', 3.1, 0.3)] }, opts);
    expect(v[0]?.style).toBe('held');
    expect(v[0]!.strength).toBeGreaterThanOrEqual(0.4);
  });
  it('a long gap after a clause end or at the line end stays below camera strength', () => {
    const v = detectLineVocals({ words: [I('sorry,', 0, 2.8), I('I', 2.8, 0.3), I('know', 3.1, 2.5)] }, opts);
    expect(v[0]?.style).toBe('held');
    expect(v[0]!.strength).toBeLessThan(0.4);
    expect(v[2]!.strength).toBeLessThan(0.4);
  });
});

describe('vocal styles: line-synced lyrics (real songs, 10-song test)', () => {
  it('a slow line-synced line does not turn every word into a hold (Get Lucky / Adele case)', () => {
    // a four-word line over 4 s: the syllable split gives each word ~1 s
    const words = splitLineIntoWords({ text: "We've walked too long", start: 10, end: 14 });
    const v = detectLineVocals({ words }, { beatSec: 0.52, wordSynced: false });
    const held = v.map((x) => x?.style === 'held');
    expect(held.slice(0, -1).every((h) => !h)).toBe(true);
  });
});
