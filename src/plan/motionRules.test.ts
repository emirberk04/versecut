import { describe, expect, it } from 'vitest';
import type { LyricLine, SectionKind } from '../core/types';
import { GATED_ENTRANCES, MotionRules, syllableHero, type RuleLine } from './motionRules';
import { STYLE_FAMILIES, type StyleFamily, type StyleKit } from './styleKit';
import { makeLyrics } from './testHelpers';
import { listEntrances } from '../layers/text/entrances';

const kitOf = (primary: StyleFamily, w = 1): StyleKit => ({
  primary, secondary: primary,
  weights: Object.fromEntries(STYLE_FAMILIES.map((f) => [f, f === primary ? w : 0.1])) as StyleKit['weights'],
});

const line: LyricLine = makeLyrics(['Cold light on an empty street']).lines[0];
const ctx = (over: Partial<RuleLine> = {}): RuleLine => ({
  section: 'verse' as SectionKind, intensity: 0.5, blockIndex: 0, blockFirst: false, chorusEntry: false,
  line, heroWordIndex: 1, heroVocal: null, wordSynced: false, conceptId: null, ...over,
});

describe('motion rules (Paket 11A)', () => {
  it('every gated id is a registered entrance', () => {
    const ids = new Set(listEntrances().map((e) => e.id));
    for (const id of GATED_ENTRANCES) expect(ids.has(id), id).toBe(true);
  });

  it('cut-on is the reduction language: raw / editorial, sparse in cinematic, never in kinetic pop', () => {
    expect(new MotionRules(kitOf('kinetic')).entranceBoost('cut-on', ctx(), 'word')).toBe(0);
    expect(new MotionRules(kitOf('neon')).entranceBoost('cut-on', ctx(), 'word')).toBe(0);
    expect(new MotionRules(kitOf('raw')).entranceBoost('cut-on', ctx(), 'word')).toBeGreaterThan(1);
    const cine = new MotionRules(kitOf('cinematic')).entranceBoost('cut-on', ctx(), 'word');
    expect(cine).toBeGreaterThan(0);
    expect(cine).toBeLessThan(1);
  });

  it('cut-on takes at most half of a block', () => {
    const r = new MotionRules(kitOf('raw'));
    let cuts = 0;
    for (let k = 0; k < 8; k++) {
      const ok = r.entranceBoost('cut-on', ctx(), 'word') > 0;
      if (ok) cuts++;
      r.note(0, ok ? ['cut-on'] : ['blur-in']);
    }
    expect(cuts).toBeLessThanOrEqual(4);
    expect(cuts).toBeGreaterThan(0);
  });

  it('syllable-step needs real sung fragments on the hero', () => {
    const r = new MotionRules(kitOf('editorial'));
    expect(r.entranceBoost('syllable-step', ctx(), 'hero')).toBe(0);
    const hero = { text: 'morning', start: 1, end: 2, syllables: 2, quantizeShiftMs: 0, held: false,
      syllableTimes: [{ text: 'mor', start: 1, end: 1.4 }, { text: 'ning', start: 1.4, end: 2 }] };
    expect(syllableHero(hero, null, true)).toBe(true);
    expect(syllableHero(hero, null, false)).toBe(false);
    expect(syllableHero({ ...hero, end: 1.3 }, null, true)).toBe(false);
    const wl: LyricLine = { ...line, words: [line.words[0], hero] };
    expect(r.entranceBoost('syllable-step', ctx({ line: wl, wordSynced: true }), 'hero')).toBeGreaterThan(1);
    expect(r.entranceBoost('syllable-step', ctx({ line: wl, wordSynced: true }), 'word')).toBe(0);
  });

  it('block openers and quiet sections: bars and iris open a block, no corona in a verse, no quick cuts when calm', () => {
    const cine = new MotionRules(kitOf('cinematic'));
    expect(cine.entranceBoost('bass-bars', ctx({ chorusEntry: true, blockFirst: true }), 'hero'))
      .toBeGreaterThan(cine.entranceBoost('bass-bars', ctx(), 'hero'));
    expect(cine.entranceBoost('iris-in', ctx({ blockFirst: true }), 'hero')).toBeGreaterThan(cine.entranceBoost('iris-in', ctx(), 'hero'));
    const neon = new MotionRules(kitOf('neon'));
    expect(neon.entranceBoost('kirlian-burn', ctx({ section: 'verse' }), 'hero')).toBe(0);
    expect(neon.entranceBoost('kirlian-burn', ctx({ section: 'chorus' }), 'hero')).toBeGreaterThan(0);
    const kin = new MotionRules(kitOf('kinetic'));
    expect(kin.entranceBoost('quick-cut-in', ctx({ intensity: 0.3 }), 'hero')).toBe(0);
    expect(kin.entranceBoost('quick-cut-in', ctx({ intensity: 0.8 }), 'hero')).toBeGreaterThan(0);
  });

  it('corner caption only for quiet, non-chorus lines', () => {
    const r = new MotionRules(kitOf('cinematic'));
    expect(r.layoutBoost('corner-caption', ctx({ section: 'chorus' }))).toBe(0);
    expect(r.layoutBoost('corner-caption', ctx({ section: 'intro', intensity: 0.3 }))).toBeGreaterThan(1);
    expect(r.layoutBoost('corner-caption', ctx({ section: 'bridge', intensity: 0.9 }))).toBe(0);
  });
});
