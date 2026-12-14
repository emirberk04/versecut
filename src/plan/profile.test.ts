// Package 6A: the user's style profile narrows the plan's pools, motion scales the big-move
// budget, calm mode takes the violent moves out. Synthetic lyrics only (testHelpers).
import { describe, expect, it } from 'vitest';
import type { Plan } from '../core/types';
import { listEntrances } from '../layers/text/entrances';
import { listLayouts } from '../layers/text/layouts';
import { listTransitions } from '../layers/text/transitions';
import { AUTO_PROFILE, resolveProfile, type StyleProfile } from '../style/profile';
import { buildPlan } from './PlanBuilder';
import {
  AUTO_STYLE, CALM_EXCLUDED_ENTRANCES, CALM_TRANSITIONS, budgetFor, engineStyleKey, motionScale, narrowPool, planStyle,
  type EngineStyle,
} from './profile';
import { songSeed } from './seed';
import { SONG, makeLyrics } from './testHelpers';

const registry = { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() };
const style = (p: Partial<StyleProfile> = {}, calm = false): EngineStyle => ({ profile: resolveProfile(p), calm });
const plan = (s: EngineStyle, seed = songSeed('Test Artist', 'Test Song')) =>
  buildPlan({ lyrics: makeLyrics([...SONG, ...SONG]), seed, registry, title: 'Burning', options: { style: s } });

/** plan content that matters for the picture (no object identity) */
const content = (p: Plan) => JSON.stringify({ kit: p.styleKit, lines: p.lines });
const bigCount = (p: Plan) => p.lines.reduce((n, l) =>
  n + (l.entrance && registry.entrances.find((e) => e.id === l.heroEntrance.id)?.meta.isBig ? 1 : 0) + (l.transitionIn?.big ? 1 : 0), 0);

describe('style profile → plan', () => {
  it('auto is exactly the plan without a profile (same RNG streams)', () => {
    const lyrics = makeLyrics(SONG);
    const seed = songSeed('A', 'B');
    const without = buildPlan({ lyrics, seed, registry });
    const auto = buildPlan({ lyrics, seed, registry, options: { style: AUTO_STYLE } });
    expect(content(auto)).toBe(content(without));
  });

  it('is deterministic for the same profile', () => {
    const s = style({ kit: 'raw', motion: 'bold' });
    expect(content(plan(s))).toBe(content(plan(s)));
  });

  it('kit: forces the plan style kit', () => {
    for (const k of ['raw', 'dreamy', 'neon'] as const) expect(plan(style({ kit: k })).styleKit?.primary).toBe(k);
  });

  it('the plan carries its style (planStyle) and the key separates calm', () => {
    const s = style({ scenes: ['riso'] });
    expect(planStyle(plan(s)).profile.scenes).toEqual(['riso']);
    expect(planStyle(null)).toBe(AUTO_STYLE);
    expect(engineStyleKey(s)).not.toBe(engineStyleKey({ ...s, calm: true }));
    expect(engineStyleKey(AUTO_STYLE)).toBe(engineStyleKey(style()));
  });

  it('motion: subtle has fewer big moves than auto, bold more', () => {
    const seeds = [1, 2, 3, 4, 5, 6].map((i) => songSeed(`S${i}`, 'T'));
    const sum = (s: EngineStyle) => seeds.reduce((n, seed) => n + bigCount(plan(s, seed)), 0);
    const subtle = sum(style({ motion: 'subtle' }));
    const normal = sum(style());
    const bold = sum(style({ motion: 'bold' }));
    expect(subtle).toBeLessThan(normal);
    expect(bold).toBeGreaterThan(normal);
  });

  it('budgetFor keeps the base at scale 1 and stays within the §4 shape', () => {
    for (const b of [0, 1, 2, 3, 4]) expect(budgetFor(b, 1)).toBe(b);
    expect(budgetFor(1, 0.5)).toBe(0);
    expect(budgetFor(3, 0.5)).toBe(1);
    expect(budgetFor(3, 1.5)).toBe(4);
    expect(budgetFor(3, 0)).toBe(0);
    expect(motionScale(style({ motion: 'bold' }, true)).budget).toBe(0); // calm wins
  });

  it('calm: no big entrances / transitions, only morph, no journey, no glitchy entrances', () => {
    for (const seed of [11, 22, 33]) {
      const p = plan(style({ motion: 'bold' }, true), seed);
      expect(bigCount(p)).toBe(0);
      for (const l of p.lines) {
        if (l.transitionIn) expect(CALM_TRANSITIONS.has(l.transitionIn.id)).toBe(true);
        expect(l.cameraMode).not.toBe('journey');
        expect(CALM_EXCLUDED_ENTRANCES.has(l.entrance.id)).toBe(false);
        expect(CALM_EXCLUDED_ENTRANCES.has(l.heroEntrance.id)).toBe(false);
      }
    }
  });

  it('narrowPool: auto / unknown / empty fall back to null (all)', () => {
    const all = ['a', 'b', 'c'] as const;
    expect(narrowPool('auto', all)).toBeNull();
    expect(narrowPool(['b', 'zz'], all)).toEqual(['b']);
    expect(narrowPool(['zz'], all)).toBeNull();
    expect(narrowPool([], all)).toBeNull();
    expect(AUTO_PROFILE.scenes).toBe('auto');
  });
});
