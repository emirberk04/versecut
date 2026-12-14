import { describe, expect, it } from 'vitest';
import type { LyricLine } from '../core/types';
import { createConceptLookup, noConcepts } from './concepts';
import { countWords, isOnBeat, pickHero, rescoreHeroWithBeat, scoreLineWords } from './hero';
import { BIG_MOVE_BUDGET, ENTRANCE_BEATS, buildPlan, type PlanRegistry } from './PlanBuilder';
import { songSeed } from './seed';
import { isStopword, normalizeWord } from './stopwords';
import { CHORUS, SONG, VERSE_A, makeLyrics, option } from './testHelpers';

const registry: PlanRegistry = {
  entrances: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map((id) => option(id)),
  layouts: ['l1', 'l2', 'l3', 'l4'].map((id) => option(id)),
};
const seed = songSeed('Demo Artist', 'Demo Song');

describe('stopwords', () => {
  it('normalises and recognises contractions', () => {
    expect(normalizeWord("Don't,")).toBe('dont');
    expect(isStopword(normalizeWord("Don't"))).toBe(true);
    expect(isStopword(normalizeWord('burning'))).toBe(false);
  });
});

describe('hero scoring', () => {
  const line = (text: string): LyricLine => makeLyrics([text]).lines[0];
  const ctx = (lines: LyricLine[], concepts = noConcepts) => ({ wordCounts: countWords(lines), concepts });

  it('gives +1 non-stopword, +1 long, +1 line end', () => {
    const l = line('and the beautiful sky');
    const s = scoreLineWords(l, ctx([l]));
    expect(s.map((x) => x.total)).toEqual([0, 0, 2, 2]); // beautiful: non-stop + long; sky: non-stop + end
    expect(s[2].parts).toMatchObject({ nonStopword: 1, long: 1, lineEnd: 0 });
    expect(s[3].parts).toMatchObject({ nonStopword: 1, long: 0, lineEnd: 1 });
    // tie → the longer word
    expect(pickHero(s.map((x) => x.total), l.words)).toBe(2);
  });

  it('gives +2 for a concept word and reports the concept id', () => {
    const concepts = createConceptLookup([{ id: 'fire', words: ['burning'] }]);
    const l = line('we are burning through the evening');
    const s = scoreLineWords(l, ctx([l], concepts));
    expect(s[2].parts.concept).toBe(2);
    expect(s[2].conceptId).toBe('fire');
    expect(pickHero(s.map((x) => x.total), l.words)).toBe(2); // burning 4 vs evening 3
  });

  it('gives +1 to non-stopwords repeated in the song (hook), never to stopwords', () => {
    const lyr = makeLyrics(['hold the fire', 'the fire again', 'the fire is here', 'nothing']);
    const s = scoreLineWords(lyr.lines[0], ctx(lyr.lines));
    expect(s[2].parts.repeats).toBe(1); // fire ×3
    expect(s[1].parts.repeats).toBe(0); // the ×3 but a stopword
    expect(s[0].parts.repeats).toBe(0);
  });

  it('adds the optional plan-time beat scorer', () => {
    const l = line('silver golden');
    const s = scoreLineWords(l, { ...ctx([l]), beatScorer: (w) => (w.text === 'silver' ? 1 : 0) });
    expect(s[0].parts.onBeat).toBe(1);
    expect(s[0].total).toBe(3);
  });

  it('picks the last word when everything is a stopword, −1 for an empty line', () => {
    const l = line('and if you do');
    expect(pickHero(scoreLineWords(l, ctx([l])).map((x) => x.total), l.words)).toBe(3);
    expect(pickHero([], [])).toBe(-1);
  });

  it('live on-beat bonus can change the hero', () => {
    const l = line('silver golden');
    const stat = scoreLineWords(l, ctx([l])).map((x) => x.total); // silver 2, golden 3
    expect(pickHero(stat, l.words)).toBe(1);
    // a slow grid with a beat exactly on "silver" and far away from "golden"
    const grid = { bpm: 20, confidence: 1, phaseMs: l.words[0].start * 1000 };
    expect(isOnBeat(l.words[0].start, grid)).toBe(true);
    expect(isOnBeat(l.words[1].start, grid)).toBe(false);
    // 3 vs 3 → tie → same length → the later word stays; so boost needs a strict win:
    expect(rescoreHeroWithBeat([3, 3], l.words, grid)).toBe(0);
    expect(rescoreHeroWithBeat(stat, l.words, null)).toBe(1);
    expect(isOnBeat(1, { bpm: 120, confidence: 0.1, phaseMs: 1000 })).toBe(false); // unconfident grid
  });
});

describe('buildPlan', () => {
  const lyrics = makeLyrics(SONG);

  it('finds the chorus in the test song (helper sanity)', () => {
    expect(lyrics.lines.slice(4, 8).every((l) => l.section === 'chorus')).toBe(true);
    expect(lyrics.lines.slice(0, 4).every((l) => l.section !== 'chorus')).toBe(true);
  });

  it('is deterministic: same song → identical plan', () => {
    const a = buildPlan({ lyrics, seed, registry });
    const b = buildPlan({ lyrics: makeLyrics(SONG), seed, registry });
    expect(JSON.stringify(a.lines)).toBe(JSON.stringify(b.lines));
    expect(a.lines).toHaveLength(lyrics.lines.length);
  });

  it('differs for another seed', () => {
    const a = buildPlan({ lyrics, seed, registry });
    const b = buildPlan({ lyrics, seed: songSeed('Other', 'Song'), registry });
    const key = (p: typeof a) => p.lines.map((l) => `${l.layoutId}/${l.entrance.id}/${l.heroEntrance.id}`).join(' ');
    expect(key(a)).not.toBe(key(b));
  });

  it('gives every line with words exactly one hero inside the line', () => {
    const plan = buildPlan({ lyrics, seed, registry });
    plan.lines.forEach((pl, i) => {
      const n = lyrics.lines[i].words.length;
      expect(pl.heroWordIndex).toBeGreaterThanOrEqual(0);
      expect(pl.heroWordIndex).toBeLessThan(n);
      expect(pl.heroScores).toHaveLength(n);
    });
    // "We are burning through the night": burning (concept fire, long, hook) is the hero
    const first = plan.lines[4];
    expect(lyrics.lines[4].words[first.heroWordIndex].text).toBe('burning');
    expect(first.conceptId).toBe('fire');
  });

  it('keeps layout, entrances and palette for every occurrence of a chorus line, varies the variant seed', () => {
    const plan = buildPlan({ lyrics, seed, registry });
    for (let k = 0; k < CHORUS.length; k++) {
      const occ = [4 + k, 12 + k, 20 + k].map((i) => plan.lines[i]);
      expect(new Set(occ.map((o) => o.layoutId)).size).toBe(1);
      expect(new Set(occ.map((o) => o.entrance.id)).size).toBe(1);
      expect(new Set(occ.map((o) => o.heroEntrance.id)).size).toBe(1);
      expect(new Set(occ.map((o) => o.paletteKey)).size).toBe(1);
      expect(new Set(occ.map((o) => o.layoutSeed)).size).toBe(1);
      expect(new Set(occ.map((o) => o.heroWordIndex)).size).toBe(1);
      expect(new Set(occ.map((o) => o.variantSeed)).size).toBe(3);
      expect(occ.map((o) => o.chorusOccurrence)).toEqual([0, 1, 2]);
    }
  });

  it('makes the last chorus the most intense, with the shortest entrances', () => {
    const plan = buildPlan({ lyrics, seed, registry });
    const last = plan.lines.slice(20, 24);
    expect(last.every((l) => l.flags.isLastChorus && l.intensity === 1)).toBe(true);
    expect(plan.lines.slice(0, 20).every((l) => !l.flags.isLastChorus && l.intensity < 1)).toBe(true);
    expect(last.every((l) => l.entrance.durationBeats === ENTRANCE_BEATS.chorus[0])).toBe(true);
    // chorus more intense than verse
    expect(plan.lines[4].intensity).toBeGreaterThan(plan.lines[3].intensity);
  });

  it('keeps entrance lengths inside the section ranges', () => {
    const plan = buildPlan({ lyrics, seed, registry });
    for (const pl of plan.lines) {
      const [lo, hi] = ENTRANCE_BEATS[pl.section];
      for (const c of [pl.entrance, pl.heroEntrance]) {
        expect(c.durationBeats).toBeGreaterThanOrEqual(lo);
        expect(c.durationBeats).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('repetition penalty: immediate repeats are much rarer than chance', () => {
    // 60 unique verse lines so no chorus memo interferes
    const texts = Array.from({ length: 60 }, (_, i) => `unique words number ${i} alpha${i} beta${i}`);
    const lyr = makeLyrics(texts);
    const two: PlanRegistry = { entrances: [option('a'), option('b')], layouts: [option('x'), option('y')] };
    const count = (penalty: number) => {
      let sameE = 0;
      let sameL = 0;
      for (let s = 1; s <= 20; s++) {
        const plan = buildPlan({ lyrics: lyr, seed: s * 7919, registry: two, options: { repeatPenalty: penalty } });
        for (let i = 1; i < plan.lines.length; i++) {
          if (plan.lines[i].entrance.id === plan.lines[i - 1].entrance.id) sameE++;
          if (plan.lines[i].layoutId === plan.lines[i - 1].layoutId) sameL++;
        }
      }
      return { sameE, sameL };
    };
    const off = count(1); // no penalty → about half of 1180 transitions repeat
    const on = count(0.25);
    expect(off.sameE).toBeGreaterThan(450);
    expect(on.sameE).toBeLessThan(off.sameE * 0.75);
    expect(on.sameL).toBeLessThan(off.sameL * 0.75);
  });

  it('repetition penalty weights: an option used in the window loses against a fresh one', () => {
    const texts = Array.from({ length: 40 }, (_, i) => `line ${i} gamma${i}`);
    const many: PlanRegistry = { entrances: registry.entrances, layouts: registry.layouts };
    const plan = buildPlan({ lyrics: makeLyrics(texts), seed, registry: many, options: { repeatPenalty: 0 } });
    // penalty 0 = forbidden: no entrance repeats within 4 lines (6 options), no layout within 3 (4 options)
    for (let i = 0; i < plan.lines.length; i++) {
      for (let k = 1; k <= 4 && i - k >= 0; k++) expect(plan.lines[i].entrance.id).not.toBe(plan.lines[i - k].entrance.id);
      for (let k = 1; k <= 3 && i - k >= 0; k++) expect(plan.lines[i].layoutId).not.toBe(plan.lines[i - k].layoutId);
    }
  });

  it('big hero entrances respect the per-block budget and never follow each other', () => {
    const big: PlanRegistry = {
      entrances: [option('small', { role: 'word' }), option('big', { isBig: true, role: 'hero', weight: 50 }), option('calm', { role: 'hero', weight: 0.01 })],
      layouts: registry.layouts,
    };
    const plan = buildPlan({ lyrics, seed, registry: big, options: { lockChorusEntrance: false } });
    const perBlock = new Map<number, number>();
    plan.lines.forEach((pl, i) => {
      expect(pl.entrance.id).toBe('small');
      if (pl.heroEntrance.id !== 'big') return;
      perBlock.set(pl.blockIndex, (perBlock.get(pl.blockIndex) ?? 0) + 1);
      expect(perBlock.get(pl.blockIndex)).toBeLessThanOrEqual(BIG_MOVE_BUDGET[pl.section]);
      if (i > 0) expect(plan.lines[i - 1].heroEntrance.id).not.toBe('big');
    });
    expect([...perBlock.values()].some((n) => n > 0)).toBe(true);
  });

  it('flags a breath before lines that follow a pause', () => {
    const lyr = makeLyrics([...VERSE_A, '', '', ...CHORUS]);
    const plan = buildPlan({ lyrics: lyr, seed, registry });
    expect(plan.lines[0].flags.breathBefore).toBe(true); // song starts after 2 s
    expect(plan.lines[6].flags.breathBefore).toBe(true); // after two empty lines
    expect(plan.lines[4].flags.breathBefore).toBe(false); // the empty line itself
  });

  it('returns an empty plan for unsynced lyrics and copes with an empty registry', () => {
    expect(buildPlan({ lyrics: { ...lyrics, synced: false }, seed, registry }).lines).toEqual([]);
    const plan = buildPlan({ lyrics, seed, registry: { entrances: [], layouts: [] } });
    expect(plan.lines[0].layoutId).toBe('none');
    expect(plan.lines[0].entrance.id).toBe('none');
  });
});
