import { describe, expect, it } from 'vitest';
import { listEntrances } from '../layers/text/entrances';
import { listLayouts } from '../layers/text/layouts';
import { getSignatureLayout, listSignatureLayouts } from '../layers/text/signatures';
import { buildPlan } from './PlanBuilder';
import {
  SIGNATURES, findHook, keyWordsOf, pickSignature, titleTier, titleTokens,
} from './signature';
import { rng } from './seed';
import { STYLE_FAMILIES, type StyleFamily, type StyleKit } from './styleKit';
import { CHORUS, SONG, VERSE_A, VERSE_B, VERSE_C, makeLyrics } from './testHelpers';

const registry = { entrances: listEntrances(), layouts: listLayouts() };
const kitOf = (f: StyleFamily): StyleKit => {
  const weights = Object.fromEntries(STYLE_FAMILIES.map((x) => [x, x === f ? 1 : 0.2])) as Record<StyleFamily, number>;
  return { weights, primary: f, secondary: STYLE_FAMILIES.find((x) => x !== f)! };
};

describe('title tokens', () => {
  it('drops versions, features and punctuation', () => {
    expect(titleTokens('Do I Wanna Know? (Remastered 2013)')).toEqual(['do', 'i', 'wanna', 'know']);
    expect(titleTokens('Get Lucky - Radio Edit')).toEqual(['get', 'lucky']);
    expect(titleTokens('Señorita [feat. Someone]')).toEqual(['señorita']);
    expect(titleTokens('Stay feat. Justin Bieber')).toEqual(['stay']);
    expect(titleTokens('')).toEqual([]);
  });

  it('tiers: full title in order > every content word > one word', () => {
    expect(titleTier(['we', 'are', 'burning', 'through', 'the', 'night'], ['burning', 'through', 'the', 'night'])).toBe(3);
    expect(titleTier(['the', 'night', 'is', 'burning'], ['burning', 'night'])).toBe(2);
    expect(titleTier(['hearts', 'on', 'fire'], ['burning', 'fire'])).toBe(1);
    expect(titleTier(['hearts', 'on', 'fire'], ['the', 'a'])).toBe(0);
  });
});

describe('findHook', () => {
  it('picks the repeated line that carries the title', () => {
    const { lines } = makeLyrics(SONG);
    const hook = findHook(lines, 'Hearts on Fire')!;
    expect(hook.reason).toBe('title');
    expect(hook.tier).toBe(3);
    expect(lines[hook.lineIndices[0]].text).toBe('Hearts on fire, hold on tight');
    expect(hook.lineIndices).toHaveLength(3);
    for (const i of hook.lineIndices) expect(lines[i].groupId).toBe(hook.groupId);
  });

  it('a title word in only one, unrepeated line does not make the hook; falls back to the chorus', () => {
    const { lines } = makeLyrics(SONG);
    // "rooftops" is sung once (verse): the hook is the most repeated chorus line, the earliest one
    const hook = findHook(lines, 'Rooftops')!;
    expect(hook.reason).toBe('chorus');
    expect(lines[hook.lineIndices[0]].text).toBe(CHORUS[0]);
  });

  it('a single title word counts only inside the chorus', () => {
    const { lines } = makeLyrics(SONG);
    expect(findHook(lines, 'Thunder Road')!.reason).toBe('title'); // "thunder" is in a chorus line
    expect(lines[findHook(lines, 'Thunder Road')!.lineIndices[0]].text).toBe('Let the thunder shake the sky');
  });

  it('songs without a chorus: a line repeated ≥ 3 times, else no hook', () => {
    const noChorus = makeLyrics([...VERSE_A, ...VERSE_B, ...VERSE_C]);
    expect(findHook(noChorus.lines, 'Whatever')).toBeNull();
    const refrain = makeLyrics([VERSE_A[0], 'Go on and on', VERSE_A[1], 'Go on and on', VERSE_B[0], 'Go on and on', VERSE_B[1]]);
    const hook = findHook(refrain.lines, null)!;
    expect(hook).not.toBeNull();
    expect(refrain.lines[hook.lineIndices[0]].text).toBe('Go on and on');
  });

  it('is deterministic', () => {
    const { lines } = makeLyrics(SONG);
    expect(findHook(lines, 'Burning')).toEqual(findHook(lines, 'Burning'));
  });
});

describe('key words', () => {
  const { lines } = makeLyrics(['We are burning through the night', 'We are burning through the night']);
  it('the title as sung, contiguous', () => {
    expect(keyWordsOf(lines[0], titleTokens('Burning Through the Night'), 2)).toEqual([2, 3, 4, 5]);
    expect(keyWordsOf(lines[0], titleTokens('Burning'), 5)).toEqual([2]);
    // content words spread over the line → their span (≤ 4 words)
    expect(keyWordsOf(lines[0], titleTokens('Night Burning'), 5)).toEqual([2, 3, 4, 5]);
  });
  it('no title in the line → the hero', () => {
    expect(keyWordsOf(lines[0], titleTokens('Elsewhere'), 2)).toEqual([2]);
    expect(keyWordsOf(lines[0], [], 5)).toEqual([5]);
  });
});

describe('signature compositions', () => {
  it('plan specs and layout registry match; entrances exist and are never big', () => {
    expect(listSignatureLayouts().map((l) => l.id).sort()).toEqual(SIGNATURES.map((s) => s.id).sort());
    const ents = new Map(listEntrances().map((e) => [e.id, e.meta]));
    for (const s of SIGNATURES) {
      expect(getSignatureLayout(s.id)).toBeTruthy();
      for (const id of [s.entrance, s.heroEntrance]) {
        expect(ents.has(id), id).toBe(true);
        expect(ents.get(id)!.isBig, id).toBe(false);
      }
      if (ents.get(s.entrance)!.role === 'hero') throw new Error(`${s.id}: word entrance is hero-only`);
      expect(s.families.length).toBeGreaterThan(0);
    }
    // every family has a composition that leans to it
    for (const f of STYLE_FAMILIES) {
      if (f === 'neon' || f === 'dreamy') continue; // shared with cinematic-tagged ones
      expect(SIGNATURES.some((s) => s.families.includes(f)), f).toBe(true);
    }
  });

  it('the pick is seeded and leans to the kit', () => {
    const count = (f: StyleFamily) => {
      const n = new Map<string, number>();
      for (let s = 0; s < 400; s++) { const id = pickSignature(kitOf(f), rng(s))!.id; n.set(id, (n.get(id) ?? 0) + 1); }
      return n;
    };
    expect(pickSignature(kitOf('raw'), rng(3))!.id).toBe(pickSignature(kitOf('raw'), rng(3))!.id);
    const dreamy = count('dreamy');
    expect(dreamy.get('sig-cascade')! > (dreamy.get('sig-lockup') ?? 0)).toBe(true);
    const neon = count('neon');
    expect(neon.get('sig-marquee')! > (neon.get('sig-tucked') ?? 0)).toBe(true);
    expect(pickSignature(kitOf('raw'), rng(1), 'tucked')!.id).toBe('sig-tucked');
  });
});

describe('buildPlan with a hook', () => {
  const lyrics = makeLyrics(SONG);
  const plan = buildPlan({ lyrics, seed: 42, registry, title: 'Hearts on Fire' });

  it('every occurrence of the hook gets the same signature, layout, entrances and key words', () => {
    expect(plan.hook?.reason).toBe('title');
    const occ = plan.hook!.lineIndices.map((i) => plan.lines[i]);
    expect(occ.length).toBe(3);
    // package 12A: the first occurrence is the title drop, set like the title card (choreography.test.ts)
    expect(occ[0].titleDrop?.keyWords).toEqual(occ[0].signature!.keyWords);
    const sig = occ[0].signature!;
    expect(sig.id).toBe(plan.hook!.signatureId);
    expect(sig.keyWords).toEqual([0, 1, 2]); // "Hearts on fire,"
    for (const pl of occ.slice(1)) {
      expect(pl.signature).toEqual(sig);
      expect(pl.layoutId).toBe(sig.id);
      expect(pl.entrance.id).toBe(occ[1].entrance.id);
      expect(pl.heroEntrance.id).toBe(occ[1].heroEntrance.id);
      expect(sig.keyWords).toContain(pl.heroWordIndex);
      // the hero is pinned: no live on-beat bonus (+1) can move it
      const others = pl.heroScores.filter((_, k) => k !== pl.heroWordIndex);
      expect(pl.heroScores[pl.heroWordIndex] - Math.max(...others)).toBeGreaterThan(1);
      expect(pl.cameraMode).not.toBe('journey');
    }
    expect(occ[0].cameraMode).toBe('static'); // the logo is introduced whole
    // "familiar but different": variation seeds and intensity still change per occurrence; the last is the most intense
    expect(new Set(occ.map((p) => p.variantSeed)).size).toBe(3);
    expect(occ[2].intensity).toBeGreaterThanOrEqual(occ[0].intensity);
    // other lines keep their normal layouts
    plan.lines.forEach((pl, i) => { if (!plan.hook!.lineIndices.includes(i)) expect(pl.signature).toBeUndefined(); });
  });

  it('deterministic; &hooksig= forces / switches off', () => {
    expect(buildPlan({ lyrics, seed: 42, registry, title: 'Hearts on Fire' })).toEqual(plan);
    const forced = buildPlan({ lyrics, seed: 42, registry, title: 'Hearts on Fire', options: { forceSignature: 'sig-marquee' } });
    expect(forced.hook!.signatureId).toBe('sig-marquee');
    const off = buildPlan({ lyrics, seed: 42, registry, title: 'Hearts on Fire', options: { forceSignature: 'off' } });
    expect(off.hook!.signatureId).toBeNull();
    expect(off.lines.some((l) => l.signature)).toBe(false);
  });

  it('&plankit= leans the whole plan to one family', () => {
    const p = buildPlan({ lyrics, seed: 42, registry, options: { forceKit: 'editorial' } });
    expect(p.styleKit!.primary).toBe('editorial');
  });

  it('no repeated line → no hook, no signature', () => {
    const p = buildPlan({ lyrics: makeLyrics([...VERSE_A, ...VERSE_B]), seed: 1, registry, title: 'Cold Light' });
    expect(p.hook).toBeUndefined();
    expect(p.lines.some((l) => l.signature)).toBe(false);
  });
});
