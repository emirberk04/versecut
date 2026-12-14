// Pure parts of the diegetic text materials + kit-driven imperfections (no three / troika).
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../../plan/PlanBuilder';
import { rng } from '../../../plan/seed';
import { STYLE_FAMILIES, type StyleFamily, type StyleKit } from '../../../plan/styleKit';
import { SCENE_IDS } from '../../background/scenes';
import { SONG, makeLyrics } from '../../../plan/testHelpers';
import { hueDelta, srgbToLch, type RGB } from '../../shared/color';
import { listEntrances } from '../entrances';
import { FONTS } from '../fonts';
import { listLayouts } from '../layouts';
import {
  DRIP, IGNITE, SCENE_TEXT_MATERIAL, TEXT_MATERIALS, WEAVE, describeMix, dripFor, gateWeave, igniteFlicker,
  materialFor, materialIndex, materialMix, materialWeight, scratchAt, sceneTextMaterial,
} from './choose';
import {
  CLEAN_KITS, HAND, HUMAN_MS, IMPERFECTIONS, MISREG, PLATE_INK, WOBBLE, handWriteSec, humanOffset, imperfectionProfile,
  letterWobble, misregOffset, onTwos, payoffWords, plateInk, planHandHeroes, shiftProgress,
} from './imperfect';

const kitOf = (primary: StyleFamily): StyleKit => {
  const weights = Object.fromEntries(STYLE_FAMILIES.map((f) => [f, f === primary ? 1 : 0.2])) as Record<StyleFamily, number>;
  return { weights, primary, secondary: primary === 'raw' ? 'editorial' : 'raw' };
};

describe('text material choice', () => {
  it('every scene has a material; the mapping follows the brief', () => {
    expect(Object.keys(SCENE_TEXT_MATERIAL).length).toBe(SCENE_IDS.length);
    for (const m of Object.values(SCENE_TEXT_MATERIAL)) expect(TEXT_MATERIALS).toContain(m);
    expect(sceneTextMaterial('rain-glass')).toBe('glass');
    expect(sceneTextMaterial('glow-lines')).toBe('neon');
    expect(sceneTextMaterial('film-grit')).toBe('film');
    expect(sceneTextMaterial('nebula')).toBe('light');
    expect(sceneTextMaterial('starfield')).toBe('light');
    expect(sceneTextMaterial('dither')).toBe('dither');
    for (const id of ['halftone', 'riso', 'cut-paper', 'type-wall']) expect(['ink', 'screen', 'riso', 'cutpaper']).toContain(sceneTextMaterial(id));
    expect(sceneTextMaterial('gradient')).toBe('plain');
    expect(sceneTextMaterial('nope')).toBe('plain');
    expect(sceneTextMaterial(null)).toBe('plain');
    expect(new Set(TEXT_MATERIALS.map(materialIndex)).size).toBe(TEXT_MATERIALS.length);
  });

  it('light paper prints; a neon kit lights plain scenes', () => {
    for (const id of ['rain-glass', 'glow-lines', 'nebula', 'gradient']) expect(materialFor(id, { paper: 1 })).toBe('ink');
    expect(materialFor('riso', { paper: 1 })).toBe('riso');
    expect(materialFor('gradient', { paper: 0, kit: 'neon' })).toBe('neon');
    expect(materialFor('starfield', { paper: 0, kit: 'neon' })).toBe('neon');
    expect(materialFor('film-grit', { paper: 0, kit: 'neon' })).toBe('film');
    expect(materialFor('gradient', { paper: 0, kit: 'cinematic' })).toBe('plain');
  });

  it('crossfades with the scene, one material per scene', () => {
    const ctx = { paper: 0 };
    const mid = materialMix({ neutralId: 'gradient', id: 'rain-glass', fade: 0.4 }, ctx);
    expect(mid).toEqual({ a: 'plain', b: 'glass', t: 0.4 });
    expect(materialWeight(mid, 'glass') + materialWeight(mid, 'plain')).toBeCloseTo(1);
    expect(describeMix(mid)).toBe('plain → glass 40%');
    expect(materialMix({ neutralId: 'gradient', id: 'rain-glass', fade: 1 }, ctx)).toEqual({ a: 'glass', b: 'glass', t: 0 });
    expect(materialMix({ neutralId: 'gradient', id: null, fade: 0 }, ctx)).toEqual({ a: 'plain', b: 'plain', t: 0 });
    // same material both sides → no fade
    expect(materialMix({ neutralId: 'gradient', id: 'op-art', fade: 0.3 }, ctx).t).toBe(0);
  });

  it('forced: off / material id / scene id, no fade', () => {
    const s = { neutralId: 'gradient', id: 'rain-glass', fade: 0.5 };
    expect(materialMix(s, { paper: 0 }, 'off')).toEqual({ a: 'plain', b: 'plain', t: 0 });
    expect(materialMix(s, { paper: 0 }, 'neon').a).toBe('neon');
    expect(materialMix(s, { paper: 0 }, 'film-grit').a).toBe('film');
    expect(materialMix(s, { paper: 1 }, 'glow-lines').a).toBe('ink');
  });

  it('ignition flicker: ≤ 150 ms, never below the floor, deterministic', () => {
    expect(igniteFlicker(-0.01, 3)).toBe(0);
    expect(igniteFlicker(IGNITE.sec, 3)).toBe(1);
    for (let seed = 0; seed < 20; seed++) {
      for (let t = 0; t < IGNITE.sec; t += 0.005) {
        const v = igniteFlicker(t, seed);
        expect(v).toBeGreaterThanOrEqual(IGNITE.floor);
        expect(v).toBeLessThanOrEqual(1);
        expect(igniteFlicker(t, seed)).toBe(v);
      }
    }
  });

  it('film scratch is rare and brief; gate weave is bounded', () => {
    let hits = 0;
    const N = 12 * 600;
    for (let f = 0; f < N; f++) {
      const s = scratchAt(f / 12, 7);
      if (s) {
        hits++;
        expect(s.x).toBeGreaterThanOrEqual(0.1);
        expect(s.x).toBeLessThanOrEqual(0.9);
      }
    }
    expect(hits / N).toBeGreaterThan(0.005);
    expect(hits / N).toBeLessThan(0.12);
    for (let t = 0; t < 30; t += 0.037) {
      const w = gateWeave(t, 5);
      expect(Math.hypot(w.x, w.y)).toBeLessThanOrEqual(WEAVE.amp * Math.SQRT2 + 1e-9);
      // 12 fps steps: the same within one frame
      const f0 = Math.floor(t * WEAVE.fps) / WEAVE.fps;
      expect(gateWeave(f0 + 0.001, 5)).toEqual(gateWeave(f0 + 0.08, 5));
    }
  });

  it('drips are rare and never closer than minLines', () => {
    for (let seed = 0; seed < 30; seed++) {
      const lines: number[] = [];
      for (let i = 0; i < 80; i++) {
        const d = dripFor(seed, i);
        if (!d) continue;
        expect(d.delay).toBeGreaterThanOrEqual(DRIP.delaySec[0]);
        expect(d.delay).toBeLessThanOrEqual(DRIP.delaySec[1]);
        expect(dripFor(seed, i)).toEqual(d);
        lines.push(i);
      }
      for (let k = 1; k < lines.length; k++) expect(lines[k] - lines[k - 1]).toBeGreaterThanOrEqual(DRIP.minLines);
      expect(lines.length).toBeLessThan(80 * DRIP.chance + 1);
    }
  });
});

describe('imperfection profile', () => {
  it('clean kits stay clean', () => {
    for (const p of CLEAN_KITS) {
      for (const scene of ['riso', 'halftone', 'cut-paper', 'gradient']) {
        const prof = imperfectionProfile({ kit: kitOf(p), sceneId: scene, paper: 1 });
        expect(IMPERFECTIONS.every((k) => !prof[k])).toBe(true);
      }
    }
  });

  it('wobble only for raw / editorial; misreg follows print scenes', () => {
    for (const f of STYLE_FAMILIES) {
      const prof = imperfectionProfile({ kit: kitOf(f), sceneId: 'gradient' });
      expect(prof.wobble).toBe(f === 'raw' || f === 'editorial');
    }
    expect(imperfectionProfile({ kit: kitOf('dreamy'), sceneId: 'riso' }).misreg).toBe(true);
    expect(imperfectionProfile({ kit: kitOf('dreamy'), sceneId: 'cut-paper' }).misreg).toBe(false);
    expect(imperfectionProfile({ kit: kitOf('raw'), sceneId: 'cut-paper' }).misreg).toBe(true);
    expect(imperfectionProfile({ kit: kitOf('editorial'), sceneId: 'gradient', paper: 1 }).misreg).toBe(true);
    expect(imperfectionProfile({ kit: kitOf('editorial'), sceneId: 'gradient', paper: 0 }).misreg).toBe(false);
    expect(imperfectionProfile({ kit: null, sceneId: 'riso' }).misreg).toBe(false);
  });

  it('forced modes', () => {
    const k = kitOf('cinematic');
    expect(IMPERFECTIONS.every((x) => imperfectionProfile({ kit: k, forced: 'all' })[x])).toBe(true);
    expect(IMPERFECTIONS.every((x) => !imperfectionProfile({ kit: kitOf('raw'), forced: 'off' })[x])).toBe(true);
    const only = imperfectionProfile({ kit: k, forced: 'misreg' });
    expect(IMPERFECTIONS.filter((x) => only[x])).toEqual(['misreg']);
  });
});

describe('imperfections', () => {
  it('on twos: 12 fps steps, ends exact, monotone', () => {
    expect(onTwos(0, 0.5)).toBe(0);
    expect(onTwos(1, 0.5)).toBe(1);
    expect(onTwos(1.2, 0.5)).toBe(1);
    const dur = 0.5; // 6 steps
    const seen = new Set<number>();
    let prev = 0;
    for (let p = 0; p <= 1; p += 0.001) {
      const q = onTwos(p, dur);
      expect(q).toBeGreaterThanOrEqual(prev);
      expect(q).toBeGreaterThanOrEqual(p - 1e-9);
      seen.add(Math.round(q * 1000));
      prev = q;
    }
    expect(seen.size).toBeLessThanOrEqual(7);
    // very short entrances still move in at least one step
    expect(onTwos(0.3, 0.02)).toBe(1);
  });

  it('misregistration: 1–3 px, deterministic, jitters only on a locked grid, calm reduces it', () => {
    for (let seed = 0; seed < 50; seed++) {
      for (let b = 0; b < 16; b++) {
        for (const calm of [0, 0.5, 1]) {
          const o = misregOffset(seed, { index: b, locked: true }, calm);
          const len = Math.hypot(o.x, o.y);
          expect(len).toBeGreaterThanOrEqual(MISREG.minPx - 1e-9);
          expect(len).toBeLessThanOrEqual(MISREG.maxPx + 1e-9);
        }
      }
      const u0 = misregOffset(seed, { index: 1, locked: false });
      const u1 = misregOffset(seed, { index: 9, locked: false });
      expect(u1).toEqual(u0);
      expect(misregOffset(seed, { index: 3, locked: true })).toEqual(misregOffset(seed, { index: 3, locked: true }));
    }
    let moved = 0;
    let movedCalm = 0;
    for (let seed = 0; seed < 40; seed++) {
      const a = misregOffset(seed, { index: 0, locked: true });
      const b = misregOffset(seed, { index: 1, locked: true });
      const ac = misregOffset(seed, { index: 0, locked: true }, 1);
      const bc = misregOffset(seed, { index: 1, locked: true }, 1);
      moved += Math.hypot(a.x - b.x, a.y - b.y);
      movedCalm += Math.hypot(ac.x - bc.x, ac.y - bc.y);
    }
    expect(moved).toBeGreaterThan(0);
    expect(movedCalm).toBeLessThan(moved);
  });

  it('plate ink stays far in hue from the hero', () => {
    const cases: RGB[][] = [
      [[1, 0.55, 0.3], [1, 0.6, 0.35], [1, 0.7, 0.4], [0.4, 0.2, 0.15]], // all orange
      [[0.9, 0.2, 0.3], [0.2, 0.6, 0.9], [0.9, 0.9, 0.3], [0.1, 0.1, 0.2]],
      [[0.8, 0.8, 0.8], [0.6, 0.6, 0.6], [0.9, 0.9, 0.9], [0.2, 0.2, 0.2]], // grey
    ];
    for (const [hero, accent, glow, mid] of cases) {
      const ink = plateInk({ hero, accent, glow, mid });
      for (const c of ink) expect(c).toBeGreaterThanOrEqual(0), expect(c).toBeLessThanOrEqual(1);
      const h = srgbToLch(hero);
      const p = srgbToLch(ink);
      expect(p[1]).toBeGreaterThan(0.08);
      if (h[1] > 0.04) expect(Math.abs(hueDelta(h[2], p[2]))).toBeGreaterThanOrEqual(PLATE_INK.minHueDeg - 1);
    }
  });

  it('wobble ≤ 0.6° and ≤ 0.01 em, fixed per letter', () => {
    for (let s = 0; s < 40; s++) {
      for (let l = 0; l < 12; l++) {
        const w = letterWobble(s, l);
        expect(Math.abs(w.deg)).toBeLessThanOrEqual(WOBBLE.maxDeg);
        expect(Math.abs(w.em)).toBeLessThanOrEqual(WOBBLE.maxEm);
        expect(letterWobble(s, l)).toEqual(w);
      }
    }
  });

  it('human timing: ±15–25 ms, never on payoff words; shiftProgress', () => {
    for (let s = 0; s < 30; s++) {
      for (let w = 0; w < 6; w++) {
        const o = humanOffset(s, 3, w, false);
        expect(Math.abs(o) * 1000).toBeGreaterThanOrEqual(HUMAN_MS.min - 1e-6);
        expect(Math.abs(o) * 1000).toBeLessThanOrEqual(HUMAN_MS.max + 1e-6);
        expect(humanOffset(s, 3, w, true)).toBe(0);
      }
    }
    expect(shiftProgress(0.5, 0, 0.4)).toBe(0.5);
    expect(shiftProgress(0.5, 0.02, 0.4)).toBeCloseTo(0.45);
    expect(shiftProgress(0.5, -0.02, 0.4)).toBeCloseTo(0.55);
    expect(shiftProgress(0, 0.02, 0.4)).toBe(0);
    expect(shiftProgress(1, -0.02, 0.4)).toBe(1);
  });

  it('hand-lettered heroes: rare, spaced, deterministic, respect the cmap lock and signatures', () => {
    const lyrics = makeLyrics(SONG);
    const plan = buildPlan({ lyrics, seed: 11, registry: { entrances: listEntrances(), layouts: listLayouts() } });
    const base = { plan, kit: kitOf('editorial'), enabled: true, fonts: FONTS, available: () => true };
    const a = planHandHeroes({ ...base, random: rng(5) });
    const b = planHandHeroes({ ...base, random: rng(5) });
    expect([...a.lines]).toEqual([...b.lines]);
    expect(a.font?.id).toBe('caveat');
    expect(a.lines.size).toBeGreaterThan(0);
    expect(a.lines.size).toBeLessThanOrEqual(Math.min(HAND.max, 1 + Math.floor(plan.lines.length / HAND.linesPer)));
    const ls = [...a.lines].sort((x, y) => x - y);
    for (let i = 1; i < ls.length; i++) expect(ls[i] - ls[i - 1]).toBeGreaterThanOrEqual(HAND.minGapLines);
    for (const l of a.lines) expect(plan.lines[l].signature).toBeFalsy();
    expect(planHandHeroes({ ...base, kit: kitOf('kinetic'), random: rng(5) }).font?.id).toBe('mr-dafoe');
    // cmap lock: no face available → no hand lettering
    expect(planHandHeroes({ ...base, available: () => false, random: rng(5) }).lines.size).toBe(0);
    // locked caveat → the other face
    expect(planHandHeroes({ ...base, available: (f) => f.id !== 'caveat', random: rng(5) }).font?.id).toBe('mr-dafoe');
    expect(planHandHeroes({ ...base, enabled: false, random: rng(5) }).lines.size).toBe(0);
    expect(handWriteSec(0.1)).toBe(HAND.writeSec[0]);
    expect(handWriteSec(5)).toBe(HAND.writeSec[1]);
    expect(payoffWords(plan).size).toBeGreaterThanOrEqual(0);
  });
});
