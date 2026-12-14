import { describe, expect, it } from 'vitest';
import { buildPlan } from './PlanBuilder';
import { PAYOFF_PLAN, candidateTime, forcedCandidate, payoffGlow, payoffHold, payoffImpact, planPayoffs } from './payoff';
import { VERSE_A, VERSE_B, VERSE_C, makeLyrics, makeWordSynced, option } from './testHelpers';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
// invented song shaped like a title-hook ballad: the chorus opens with two repeated lines and
// reaches the title on its third line, after a two-word pickup
const TITLE = 'Light the Night Up';
const HOOK_CHORUS = ['All the stories that you told me', 'They were never mine to keep', 'But I light the night up', 'Watch it glow across the deep'];
const TEXTS = [...VERSE_A, ...HOOK_CHORUS, ...VERSE_B, ...HOOK_CHORUS, ...VERSE_C, ...HOOK_CHORUS];
const lyrics = makeWordSynced(TEXTS);
const plan = buildPlan({ lyrics, seed: 77, registry, title: TITLE });
const cands = planPayoffs(plan);

describe('payoff candidates (planner)', () => {
  it('one candidate per chorus, on the first title word of the hook line', () => {
    expect(plan.hook?.reason).toBe('title');
    expect(cands).toHaveLength(3);
    for (const c of cands) {
      const line = lyrics.lines[c.lineIndex];
      expect(line.text).toBe(HOOK_CHORUS[2]);
      expect(line.words[c.wordIndex].text.toLowerCase()).toBe('light');
      expect(c.source).toBe('hook');
      expect(c.trust).toBe(1);
      expect(candidateTime(plan, c)).toBe(line.words[c.wordIndex].start);
      expect(c.keyWords).toContain(c.wordIndex);
      expect(c.until).toBeGreaterThan(candidateTime(plan, c));
    }
  });

  it('verse lines are never candidates', () => {
    for (const c of cands) expect(plan.lines[c.lineIndex].section).toBe('chorus');
    expect(new Set(cands.map((c) => c.blockIndex)).size).toBe(cands.length);
  });

  it('the last chorus is the strongest, the first is still a confident medium', () => {
    expect(cands[0].prior).toBeGreaterThanOrEqual(0.6);
    expect(cands[1].prior).toBeGreaterThan(cands[0].prior);
    expect(cands[2].prior).toBeGreaterThan(cands[1].prior);
    expect(cands[2].stage).toBe('peak');
    expect(cands[2].cap).toBe(1);
    expect(cands[0].cap).toBe(PAYOFF_PLAN.STAGE_CAP.build);
  });

  it('line-synced lyrics lower the trust; a chorus without a title hook still gets its entry', () => {
    const ls = buildPlan({ lyrics: makeLyrics(TEXTS), seed: 77, registry, title: TITLE });
    for (const c of planPayoffs(ls)) expect(c.trust).toBeLessThan(1);
    const noTitle = buildPlan({ lyrics: makeWordSynced(TEXTS), seed: 77, registry });
    const cs = planPayoffs(noTitle);
    expect(cs).toHaveLength(3);
    for (const c of cs) expect(noTitle.lines[c.lineIndex].section).toBe('chorus');
  });

  it('the first line after an instrumental is a weak entry candidate; the song\'s first line is not', () => {
    const p = buildPlan({ lyrics: makeWordSynced([...VERSE_A, '', '', ...VERSE_B, ...VERSE_C]), seed: 5, registry });
    const cs = planPayoffs(p);
    expect(cs.map((c) => c.source)).toEqual(['entry']);
    expect(cs[0].lineIndex).toBe(VERSE_A.length + 2);
    expect(cs[0].prior).toBeLessThan(0.4);
  });

  it('no synced lyrics / no plan: nothing; deterministic and cached', () => {
    expect(planPayoffs(null)).toEqual([]);
    expect(planPayoffs(plan)).toBe(cands);
    const again = planPayoffs(buildPlan({ lyrics: makeWordSynced(TEXTS), seed: 77, registry, title: TITLE }));
    expect(again.map((c) => [c.lineIndex, c.wordIndex, c.prior])).toEqual(cands.map((c) => [c.lineIndex, c.wordIndex, c.prior]));
  });

  it('forced candidate (&payoff=<line>)', () => {
    const f = forcedCandidate(plan, 1)!;
    expect(f.lineIndex).toBe(1);
    expect(f.prior).toBe(1);
    expect(forcedCandidate(plan, 999)).toBeNull();
  });
});

describe('payoff envelopes', () => {
  it('hold only in the anticipation, impact / glow only from the hit on', () => {
    const ant = { phase: 'anticipate' as const, strength: 0.8, at: 10, env: 0.5 };
    expect(payoffHold(ant)).toBeCloseTo(0.4, 6);
    expect(payoffImpact(ant, 9.9)).toBe(0);
    expect(payoffGlow(ant)).toBe(0);
    const hit = { phase: 'hit' as const, strength: 0.8, at: 10, env: 1 };
    expect(payoffHold(hit)).toBe(0);
    expect(payoffImpact(hit, 10)).toBeCloseTo(0.8, 6);
    expect(payoffImpact(hit, 10.5)).toBeLessThan(0.1);
    expect(payoffImpact(hit, 9.99)).toBe(0);
    expect(payoffGlow(hit)).toBeCloseTo(0.8, 6);
    expect(payoffGlow({ ...hit, phase: 'afterglow', env: 0.25 })).toBeCloseTo(0.2, 6);
    expect(payoffHold(null)).toBe(0);
  });
});
