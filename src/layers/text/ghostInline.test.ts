// In-line preview (./ghost.ts lineGhost): once a line is on screen, its words not sung yet wait
// as ghosts and resolve on their sung time — on every line, not only after a breath.
import { describe, expect, it } from 'vitest';
import type { BeatGrid, LyricWord, Plan, VocalInfo } from '../../core/types';
import { buildPlan } from '../../plan/PlanBuilder';
import { makeWordSynced, option } from '../../plan/testHelpers';
import { Director } from '../../director/Director';
import { getEntrance, getEntranceMeta, listEntrances, resetPose, type EntranceParams } from './entrances';
import { isReadable, makeTarget, readableAt } from './entrances/readable';
import { getVocalTreatment, listVocalTreatments } from './vocal';
import { makeVocalState } from '../shared/vocalState';
import {
  GHOST_INLINE, GHOST_LOOKS, GHOST_NEON_FALLBACK, GHOST_SETTLE, floorAtGhost, ghostDriftAt, ghostFloor, ghostOpacity, ghostStrengthAt,
  ghostWindow, lineGhost, minShownOpacity, poseGhost, resolveFromGhost, type GhostLook,
} from './ghost';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
const TEXTS = ['Cold light on an empty street tonight', 'I count the hours in the dark again', 'Every window keeps a secret', 'Nobody answers when I call'];

function plan(lineSec: number, wordSec = 0.4): Plan {
  const p = buildPlan({ lyrics: makeWordSynced(TEXTS, {}, wordSec, lineSec, 2), seed: 5, registry });
  for (const pl of p.lines) {
    pl.entrance = { id: 'mask-up', durationBeats: 0.5, direction: 'up' };
    pl.heroEntrance = { id: 'mask-up', durationBeats: 0.5, direction: 'up' };
    pl.cameraMode = 'static';
    delete pl.transitionIn;
  }
  return p;
}

const KIT_LOOKS: [string, GhostLook][] = [...Object.entries(GHOST_LOOKS), ['neon-fallback', GHOST_NEON_FALLBACK]];

describe('lineGhost plan', () => {
  const appear = [1, 1.05, 1.4, 1.8, 2.3, 2.9];

  it('normal line: every word but the line’s first beat waits as a ghost from the line’s appearance', () => {
    const g = lineGhost({ appear, pre: null })!;
    expect(g.pre).toBe(false);
    expect(g.strength).toBe(GHOST_INLINE.strength);
    expect(g.from[0]).toBe(Infinity); // the first word plays its own entrance
    expect(g.from[1]).toBe(Infinity); // appears with it (< minAheadSec later)
    for (let i = 2; i < appear.length; i++) expect(g.from[i]).toBe(1);
    expect(ghostStrengthAt(g, 3, 0.99)).toBe(0);
    expect(ghostStrengthAt(g, 3, 1 + GHOST_INLINE.fadeSec)).toBeCloseTo(GHOST_INLINE.strength, 9);
    // drifting into place ends where the word starts to resolve
    expect(ghostDriftAt(g, 3, appear[3])).toBe(1);
    expect(ghostFloor(g, 3)).toBeCloseTo(GHOST_INLINE.strength, 9);
  });

  it('after a pre-line ghost: every word from its start, full strength', () => {
    const pre = { lineIndex: 0, start: 0.2, full: 1, onset: 1.1, fadeSec: 0.4, appear };
    const g = lineGhost({ appear, pre })!;
    expect(g.pre).toBe(true);
    for (const f of g.from) expect(f).toBe(0.2);
    expect(g.strength).toBe(1);
  });

  it('journey: only the next targets wait as ghosts', () => {
    const g = lineGhost({ appear, pre: null, journey: true })!;
    const k = GHOST_INLINE.journeyAhead;
    for (let i = k; i < appear.length; i++) {
      if (!Number.isFinite(g.from[i])) continue;
      expect(g.from[i]).toBe(Math.max(appear[0], appear[i - k]));
    }
    expect(ghostStrengthAt(g, 5, appear[2])).toBe(0);
  });

  it('modes and exemptions', () => {
    expect(lineGhost({ appear, pre: null, mode: 'off' })).toBeNull();
    expect(lineGhost({ appear, pre: null, mode: 'line' })).toBeNull(); // old behaviour: only after a breath
    const g = lineGhost({ appear, pre: null, exempt: [3] })!;
    expect(g.from[3]).toBe(Infinity); // the hand-lettered hero writes itself on
  });
});

describe('next-line ghost thresholds (short breaths)', () => {
  it('a 1 s breath gets a short preview inside the empty screen; back-to-back lines none', () => {
    const p = plan(4.1); // 7 words × .4 = 2.8 s sung → ~1.3 s gap
    const lines = p.lyrics.lines;
    const win = ghostWindow({ lineIndex: 1, line: lines[1], pl: p.lines[1], hero: p.lines[1].heroWordIndex, beatSec: 0.5, prev: lines[0], prevPlan: p.lines[0] });
    expect(win).not.toBeNull();
    expect(win!.full - win!.start).toBeGreaterThanOrEqual(0.25 - 1e-9);
    const tight = plan(3.0); // ≈ 0.2 s gap: no breath
    const lt = tight.lyrics.lines;
    expect(ghostWindow({ lineIndex: 1, line: lt[1], pl: tight.lines[1], hero: tight.lines[1].heroWordIndex, beatSec: 0.5, prev: lt[0], prevPlan: tight.lines[0] })).toBeNull();
  });
});

describe('no word invisible after its line appears (Director timing × entrances × looks × vocal styles)', () => {
  const vocals: (VocalInfo | null)[] = [null, ...listVocalTreatments().map(({ id }) => ({ style: id, strength: 1 }) as VocalInfo)];
  for (const lineSec of [3.0, 3.4, 5.5]) {
    it(`lines every ${lineSec} s: every ghosted word ≥ its floor from its ghost's start to its line's exit`, () => {
      const p = plan(lineSec);
      const grid: BeatGrid = { bpm: 117, confidence: 1, phaseMs: 0 };
      const d = new Director();
      d.setPlan(p);
      d.update({ songTime: 0, playing: true, grid, audio: null });
      const ids = listEntrances().map((e) => e.id);
      let checked = 0;
      for (let t = 1.5; t < 2 + 4 * lineSec; t += 1 / 30) {
        const f = d.update({ songTime: t, playing: true, grid, audio: null });
        for (const dl of f.lines) {
          if (dl.phase !== 'in') continue;
          const g = lineGhost({ appear: dl.words.map((w) => w.appearTime), pre: null });
          if (!g) continue;
          dl.words.forEach((dw, i) => {
            if (!Number.isFinite(g.from[i]) || t < g.from[i] + 1 / 60) return;
            const id = ids[(i + dl.lineIndex * 3) % ids.length];
            const meta = getEntranceMeta(id);
            const look = KIT_LOOKS[(i + dl.lineIndex) % KIT_LOOKS.length][1];
            const vocal = vocals[(i * 5 + dl.lineIndex) % vocals.length];
            const target = makeTarget(true, meta?.copies ?? 0);
            if (!dw.visible) {
              poseGhost(target, look, ghostStrengthAt(g, i, t), ghostDriftAt(g, i, t), [0, -1]);
              expect(minShownOpacity(target), `L${dl.lineIndex} w${i} ghost @${t.toFixed(2)}`).toBeGreaterThan(0);
            } else {
              const params: EntranceParams = { durationBeats: 0.5, durationSec: dw.entrance.durationSec, intensity: 0.7, direction: 'up', easing: null, phase: 'in', seed: 3 };
              resetPose(target.pose);
              const e = getEntrance(id)!;
              e.apply(target, GHOST_SETTLE.has(id) ? 1 : dw.enterProgress, params);
              const s = ghostFloor(g, i);
              resolveFromGhost(target, id, dw.enterProgress, readableAt(id, 0.7), look, s);
              if (vocal) {
                const lw: LyricWord = dl.line.words[i];
                const v = makeVocalState(vocal, lw, t);
                if (v) getVocalTreatment(v.style)!.apply(target, v, { time: t, seed: 7, intensity: 0.7, variant: 'track' });
              }
              const floor = ghostOpacity(look, false) * s;
              floorAtGhost(target, floor);
              expect(minShownOpacity(target), `L${dl.lineIndex} w${i} ${id} ${vocal?.style ?? '-'} @${t.toFixed(2)}`).toBeGreaterThanOrEqual(floor - 1e-9);
              expect(floor).toBeGreaterThan(0);
            }
            checked++;
          });
        }
      }
      expect(checked).toBeGreaterThan(100);
    });
  }
});

describe('the sung word clearly dominates its ghost; readability at the onset unchanged', () => {
  it('ghost ≤ 1/k of the full word (k = 2.2 filled, 1.6 outline-only looks)', () => {
    for (const [kit, look] of KIT_LOOKS) {
      for (const hero of [false, true]) {
        const inline = ghostOpacity(look, hero) * GHOST_INLINE.strength;
        const k = look.stroke > 0 ? 1.6 : 2.2;
        expect(inline * k, `${kit} hero ${hero}`).toBeLessThanOrEqual(1);
      }
    }
  });

  for (const { id } of listEntrances()) {
    it(`${id}: an in-line ghost resolves readable at its readable point`, () => {
      const meta = getEntranceMeta(id);
      for (const [, look] of KIT_LOOKS) {
        for (const s of [0.15, GHOST_INLINE.strength]) {
          const r = readableAt(id, 0.7);
          const t = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0);
          resetPose(t.pose);
          const params: EntranceParams = { durationBeats: 1, durationSec: 0.4, intensity: 0.7, direction: meta?.directions?.[0] ?? 'up', easing: null, phase: 'in', seed: 2 };
          getEntrance(id)!.apply(t, GHOST_SETTLE.has(id) ? 1 : r, params);
          resolveFromGhost(t, id, r, r, look, s);
          expect(isReadable(t)).toBe(true);
          // first frame = the ghost (opacity continuity)
          const t0 = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0);
          resetPose(t0.pose);
          getEntrance(id)!.apply(t0, GHOST_SETTLE.has(id) ? 1 : 0, params);
          resolveFromGhost(t0, id, 0, r, look, s);
          expect(t0.pose.opacity).toBeCloseTo(ghostOpacity(look, false) * s, 9);
        }
      }
    });
  }
});

describe('seek-safe', () => {
  it('strength / drift are pure in song time', () => {
    const g = lineGhost({ appear: [1, 1.6, 2.4], pre: null })!;
    const a = ghostStrengthAt(g, 2, 1.13);
    for (let t = 0; t < 1.13; t += 0.01) ghostStrengthAt(g, 2, t);
    expect(ghostStrengthAt(g, 2, 1.13)).toBe(a);
    expect(ghostDriftAt(g, 2, 0.5)).toBe(0);
  });
});
