// Looks, look selection (mapping + per-song variation + stability) and per-frame drive.
import { describe, expect, it } from 'vitest';
import type { DirectorFrame, SongMood } from '../../core/types';
import { BARS_MAX, CA_CAP_HERO, CA_CAP_READING, barsFraction, computeFx } from './drive';
import { CROSSFADE_SEC, LOCK_THRESHOLD, LookTimeline } from './lookState';
import { LOOKS, LOOK_IDS, type LookParams } from './looks';
import { lookAffinity, scoreLooks, selectLook } from './selectLook';
import type { StyleKit } from '../../plan/styleKit';

const kitOf = (w: Partial<StyleKit['weights']>): StyleKit => {
  const weights = { cinematic: 0.25, kinetic: 0.25, raw: 0.25, dreamy: 0.25, editorial: 0.25, neon: 0.25, ...w };
  const sorted = (Object.keys(weights) as (keyof typeof weights)[]).sort((a, b) => weights[b] - weights[a]);
  return { weights, primary: sorted[0], secondary: sorted[1] };
};

const mood = (over: Partial<SongMood> = {}): SongMood => ({
  energy: 0.5, valence: 0, tempo: 110, mode: null, genres: [], motifs: [], confidence: 0.9, ...over,
});

function frame(over: Partial<DirectorFrame> = {}): DirectorFrame {
  return {
    time: 20, dt: 1 / 60, playing: true, jumped: false,
    beat: { bpm: 120, beatSec: 0.5, confidence: 1, locked: true, phase: 0, index: 40, pulse: 0 },
    audio: null, section: 'verse', activeLineIndex: 0, lines: [], upcoming: null, breath: false,
    trauma: 0, shake: { x: 0, y: 0, rot: 0 }, flash: 0,
    bigMove: { remaining: 1, owner: null, cooldownUntil: 0 }, camera: [], mood: null, ...over,
  };
}

/** a frame whose line has a hero word that started being sung `age` seconds ago */
function heroFrame(age: number, trauma = 0.8): DirectorFrame {
  const start = 20 - age;
  const word = { text: 'fire', start, end: start + 0.5, syllables: 1, quantizeShiftMs: 0, held: false };
  return frame({
    trauma,
    lines: [{
      lineIndex: 0, heroWordIndex: 0, phase: 'in', exitProgress: 0,
      line: { index: 0, text: 'fire', start, end: start + 2, words: [word], groupId: 0, section: 'chorus' },
      plan: null as never,
      words: [{
        index: 0, text: 'fire', isHero: true, appearTime: start - 0.05, enterProgress: 1, visible: true, sung: true,
        sungProgress: 0.2, held: false, entrance: null as never,
      }],
    }],
  });
}

const filterOn = (p: LookParams) => ({
  bars: p.barsAspect > 0, grain: p.grain > 0, bloom: p.bloom > 0, chromatic: p.ca > 0, glitch: p.glitch > 0, vignette: p.vignette > 0,
  scanlines: p.scanlines > 0, mist: p.mist > 0, leak: p.leak > 0, halftone: p.halftone > 0, paper: p.paper > 0,
  halation: p.halation > 0, threshold: p.threshold > 0, infra: p.infra > 0, corona: p.corona > 0,
});

describe('looks', () => {
  it('each look has ≤ 5 filters and its params match the documented filter list', () => {
    for (const id of [...LOOK_IDS, 'neutral'] as const) {
      const def = LOOKS[id];
      expect(def.filters.length).toBeLessThanOrEqual(5);
      const on = filterOn(def.base);
      for (const [f, v] of Object.entries(on)) expect(v, `${id}.${f}`).toBe(def.filters.includes(f as never));
    }
  });

  it('sinema is the §5 reference: bars + grain always on', () => {
    const p = selectLook(mood(), 1, 'sinema').params;
    expect(p.barsAspect).toBeGreaterThan(0);
    expect(p.grain).toBeGreaterThan(0);
  });
});

/** the table's best fit for a mood and kit; the seed chooses among the looks that fit (below) */
const bestLook = (m: SongMood, kit?: StyleKit): string =>
  (Object.entries(scoreLooks(m)) as [Parameters<typeof lookAffinity>[0], number][])
    .map(([k, v]) => [k, v * lookAffinity(k, kit)] as const).sort((a, b) => b[1] - a[1])[0][0];

describe('selectLook', () => {
  it('maps genres to looks', () => {
    expect(bestLook(mood({ genres: ['hip-hop/rap'], energy: 0.7 }))).toBe('ham');
    expect(bestLook(mood({ genres: ['rock'] }))).toBe('ham');
    expect(bestLook(mood({ genres: ['electronic'], energy: 0.6 }))).toBe('neon-gece');
    expect(bestLook(mood({ genres: ['r&b/soul'] }))).not.toBe('ham');
    expect(bestLook(mood({ genres: ['singer/songwriter'], energy: 0.3 }))).toBe('sinema');
  });

  it('falls back to energy / valence without genres', () => {
    expect(selectLook(mood({ energy: 0.15, valence: -0.5, mode: 'minor', tempo: 70 }), 6).id).toBe('sinema');
    expect(selectLook(mood({ energy: 0.95, valence: -0.6, tempo: 150 }), 7).id).toBe('ham');
    expect(selectLook(mood({ energy: 0.65, valence: 0.4, tempo: 120, motifs: ['night', 'city'] }), 8).id).toBe('neon-gece');
    expect(selectLook(null, 9).id).toBe('neutral');
  });

  it('is deterministic per seed, and two songs with the same look differ', () => {
    const m = mood({ genres: ['ballad'], energy: 0.2 });
    expect(selectLook(m, 123)).toEqual(selectLook(m, 123));
    const a = selectLook(m, 123).params;
    const b = selectLook(m, 456).params;
    expect(selectLook(m, 456).id).toBe(selectLook(m, 123).id);
    expect(a).not.toEqual(b);
  });

  it('scores are finite for odd moods', () => {
    const s = scoreLooks(mood({ energy: 2, valence: -9, tempo: null, genres: ['POP'] }));
    for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('LookTimeline', () => {
  it('stays neutral until confident, then crossfades ~1 s and never switches again', () => {
    const tl = new LookTimeline();
    tl.reset(77);
    expect(tl.update(1, null).id).toBe('neutral');
    expect(tl.update(2, mood({ confidence: LOCK_THRESHOLD - 0.1, genres: ['rock'] })).locked).toBe(false);
    const lock = tl.update(3, mood({ confidence: LOCK_THRESHOLD, genres: ['rock'], energy: 0.8 }));
    expect(lock.id).toBe('ham');
    expect(lock.fade).toBe(0);
    expect(tl.update(3 + CROSSFADE_SEC / 2, mood({ genres: ['rock'] })).fade).toBeCloseTo(0.5);
    // mood changes completely later: the look stays
    const later = tl.update(60, mood({ genres: ['ballad'], energy: 0.1 }));
    expect(later.id).toBe('ham');
    expect(later.fade).toBe(1);
    expect(later.params.saturation).toBeCloseTo(selectLook(mood({ genres: ['rock'], energy: 0.8 }), 77).params.saturation);
    // seeking back before the lock keeps it (no flip back to neutral)
    expect(tl.update(1, null).id).toBe('ham');
    expect(tl.update(1, null).fade).toBe(1);
    // a new track forgets it
    tl.reset(78);
    expect(tl.update(1, null).id).toBe('neutral');
  });

  it('song position alone never locks the look: only a settled mood does (same rule as the scene)', () => {
    const tl = new LookTimeline();
    tl.reset(1);
    expect(tl.update(10, mood({ confidence: 0.35 })).locked).toBe(false);
    expect(tl.update(31, mood({ confidence: 0.35 })).locked).toBe(false);
    expect(tl.update(32, mood({ confidence: 0.35, locked: true })).locked).toBe(true);
  });

  it('honours a ?look= override immediately', () => {
    const tl = new LookTimeline('neon-gece');
    tl.reset(5);
    const f = tl.update(0, null);
    expect(f.id).toBe('neon-gece');
    expect(f.fade).toBe(1);
  });
});

describe('computeFx', () => {
  const ham = selectLook(mood(), 1, 'ham').params;
  const neon = selectLook(mood(), 1, 'neon-gece').params;

  it('RGB split = base + trauma², low while reading, higher only in the hero window', () => {
    const t0 = computeFx(frame({ trauma: 0 }), neon, null, 1.78).rgbShift;
    const tHalf = computeFx(frame({ trauma: 0.5 }), neon, null, 1.78).rgbShift;
    expect(t0).toBeCloseTo(neon.ca);
    expect(tHalf - t0).toBeCloseTo(neon.caTrauma * 0.25, 9);
    expect(computeFx(frame({ trauma: 1 }), neon, null, 1.78).rgbShift).toBeLessThanOrEqual(CA_CAP_READING);
    const hit = computeFx(heroFrame(0.02, 1), neon, null, 1.78).rgbShift;
    expect(hit).toBeGreaterThan(CA_CAP_READING);
    expect(hit).toBeLessThanOrEqual(CA_CAP_HERO);
    expect(computeFx(heroFrame(0.2, 1), neon, null, 1.78).rgbShift).toBeLessThanOrEqual(CA_CAP_READING);
  });

  it('glitches only in looks that have it, only on strong hero hits / crash zooms, briefly', () => {
    expect(computeFx(heroFrame(0.05, 0.9), ham, null, 1.78).glitch).toBeGreaterThan(0);
    expect(computeFx(heroFrame(0.05, 0.2), ham, null, 1.78).glitch).toBe(0);
    expect(computeFx(heroFrame(0.3, 0.9), ham, null, 1.78).glitch).toBe(0);
    expect(computeFx(heroFrame(0.05, 0.9), neon, null, 1.78).glitch).toBe(0);
    const crash = { blurX: 0, blurY: 0, blurZoom: 0.7, zoom: 0.1, cues: ['crash-zoom'] };
    expect(computeFx(frame(), ham, crash, 1.78).glitch).toBeGreaterThan(0);
  });

  it('bloom swells with the bass, flash and smear pass through capped', () => {
    const calm = computeFx(frame(), neon, null, 1.78).bloomIntensity;
    const kick = computeFx(frame({ audio: { time: 0, rms: 1, bass: 1, mid: 0, treble: 0, onset: false, onsetStrength: 0 } }), neon, null, 1.78).bloomIntensity;
    expect(kick).toBeGreaterThan(calm);
    expect(computeFx(frame({ beat: { ...frame().beat, pulse: 1 } }), ham, null, 1.78).bloomIntensity).toBe(0);
    expect(computeFx(frame({ flash: 1 }), ham, null, 1.78).flash).toBeLessThanOrEqual(0.6);
    expect(computeFx(frame(), neon, { blurX: -0.8, blurY: 0, blurZoom: 0, zoom: 0, cues: [] }, 1.78).smearX).toBe(-0.8);
  });

  it('cinema bars stay inside the text safe margin', () => {
    expect(barsFraction(2.35, 16 / 9)).toBeLessThanOrEqual(BARS_MAX);
    expect(barsFraction(2.1, 16 / 9)).toBeGreaterThan(0.02);
    expect(barsFraction(2.1, 2.5)).toBe(0);
    expect(barsFraction(0, 1.5)).toBe(0);
  });
});

describe('Stage 6 looks (VHS, Rüya, Kâğıt, Temiz)', () => {
  it('there are thirteen looks, each tagged with a family', () => {
    expect(LOOK_IDS).toEqual([
      'sinema', 'neon-gece', 'ham', 'vhs', 'ruya', 'kagit', 'temiz',
      'gumus', 'xerox', 'bleach', 'aerochrome', 'kirlian', 'capraz',
    ]);
    for (const id of LOOK_IDS) expect(LOOKS[id].families.length, id).toBeGreaterThan(0);
  });

  it('per-song variation keeps every parameter in a readable range', () => {
    for (const id of LOOK_IDS) {
      for (let seed = 1; seed <= 40; seed++) {
        for (const m of [mood({ energy: 0.1, valence: -0.9 }), mood({ energy: 0.95, valence: 0.9 })]) {
          const p = selectLook(m, seed, id).params;
          for (const [k, v] of Object.entries(p)) {
            for (const x of Array.isArray(v) ? v : [v]) expect(Number.isFinite(x), `${id}.${k}`).toBe(true);
          }
          expect(p.scanlines).toBeLessThanOrEqual(0.24);
          expect(p.mist).toBeLessThanOrEqual(0.5);
          expect(p.leak).toBeLessThanOrEqual(0.45);
          expect(p.halftone).toBeLessThanOrEqual(0.7);
          expect(p.paper).toBeLessThanOrEqual(0.65);
          expect(p.ca).toBeLessThanOrEqual(CA_CAP_READING);
          expect(p.saturation).toBeGreaterThanOrEqual(0);
          // the filter set never changes with the variation (only intensities)
          expect(filterOn(p), `${id} seed ${seed}`).toEqual(filterOn(LOOKS[id].base));
        }
      }
    }
  });

  it('&look= works for every new look', () => {
    for (const id of LOOK_IDS) {
      const tl = new LookTimeline(id);
      tl.reset(3);
      expect(tl.update(0, null).id).toBe(id);
    }
  });

  it('the style kit leans the choice: same mood, different family → different look', () => {
    const quietIndie = mood({ genres: ['indie'], energy: 0.35, valence: 0.2 });
    expect(bestLook(quietIndie, kitOf({ editorial: 1, dreamy: 0.4 }))).toBe('kagit');
    expect(bestLook(quietIndie, kitOf({ cinematic: 1, dreamy: 0.3 }))).toBe('sinema');
    const floaty = mood({ energy: 0.3, valence: 0.2 });
    expect(bestLook(floaty, kitOf({ dreamy: 1, cinematic: 0.3 }))).toBe('ruya');
    const brightPop = mood({ genres: ['pop'], energy: 0.62, valence: 0.6, mode: 'major', tempo: 104 });
    expect(bestLook(brightPop, kitOf({ kinetic: 1, neon: 0.3 }))).toBe('temiz');
    expect(bestLook(brightPop, kitOf({ neon: 1, kinetic: 0.3 }))).toBe('neon-gece');
    const lofi = mood({ genres: ['hip-hop'], energy: 0.45, valence: -0.1, tempo: 84 });
    expect(bestLook(lofi, kitOf({ neon: 1, raw: 0.6 }))).toBe('vhs');
    // without a kit every affinity is 1 (old mapping unchanged)
    expect(lookAffinity('kagit', null)).toBe(1);
  });

  it('is deterministic with a kit and the timeline uses the plan kit at lock time', () => {
    const k = kitOf({ dreamy: 1 });
    const m = mood({ energy: 0.3, valence: 0.2, confidence: 1, locked: true });
    expect(selectLook(m, 5, undefined, k)).toEqual(selectLook(m, 5, undefined, k));
    const tl = new LookTimeline();
    tl.reset(5);
    tl.setKit(k);
    expect(tl.update(1, m).id).toBe(selectLook(m, 5, undefined, k).id);
    tl.reset(6); // a new track forgets the kit until its plan arrives
    expect(tl.update(1, m).id).toBe(selectLook(m, 6).id);
  });

  it('drive: rack focus passes through, the leak breathes with the bass, filters stay fixed', () => {
    const ruya = selectLook(mood(), 1, 'ruya').params;
    const kagit = selectLook(mood(), 1, 'kagit').params;
    const motion = { blurX: 0, blurY: 0, blurZoom: 0, zoom: 0, cues: [], defocus: 0.6 };
    expect(computeFx(frame(), kagit, motion, 1.78).defocus).toBeCloseTo(0.6);
    expect(computeFx(frame(), kagit, null, 1.78).defocus).toBe(0);
    const quiet = computeFx(frame(), ruya, null, 1.78).leak;
    const bass = computeFx(frame({ audio: { bass: 1 } as never }), ruya, null, 1.78).leak;
    expect(bass).toBeGreaterThan(quiet);
    expect(bass).toBeLessThanOrEqual(1);
    const k = computeFx(frame({ beat: { ...frame().beat, pulse: 1 } }), kagit, null, 1.78);
    expect(k.halftone).toBe(kagit.halftone);
    expect(k.paper).toBe(kagit.paper);
    expect(k.mist).toBe(0);
  });
});

describe('package 11D looks', () => {
  const cases: [string, Partial<SongMood>, Partial<StyleKit['weights']>][] = [
    ['gumus', { genres: ['post-punk'], energy: 0.35, valence: -0.6, mode: 'minor' }, { cinematic: 1 }],
    ['xerox', { genres: ['punk'], energy: 0.75 }, { raw: 1, editorial: 0.7 }],
    ['bleach', { genres: ['metal'], energy: 0.8, valence: -0.7, mode: 'minor' }, { raw: 1, cinematic: 0.7 }],
    ['aerochrome', { genres: ['shoegaze'], energy: 0.5, valence: 0.1 }, { dreamy: 1 }],
    ['kirlian', { genres: ['techno'], energy: 0.9, tempo: 134 }, { neon: 1 }],
    ['capraz', { genres: ['britpop'], energy: 0.58, valence: 0.4 }, { kinetic: 1, raw: 0.6 }],
  ];

  it('each new look is the best fit in its own corner', () => {
    for (const [id, m, k] of cases) {
      expect(bestLook(mood(m), kitOf(k)), id).toBe(id);
    }
  });

  it('a broad tag alone keeps the established look (rap and rock → Ham)', () => {
    expect(bestLook(mood({ genres: ['hip-hop/rap'], energy: 0.7 }))).toBe('ham');
    expect(bestLook(mood({ genres: ['rock'], energy: 0.7 }))).toBe('ham');
  });

  it('emitted light never lands on paper', () => {
    const rave = mood({ genres: ['techno'], energy: 0.9, tempo: 134 });
    for (let seed = 1; seed < 12; seed++) {
      expect(['kirlian', 'neon-gece']).not.toContain(selectLook(rave, seed, undefined, kitOf({ neon: 1 }), 'light').id);
    }
  });
});
