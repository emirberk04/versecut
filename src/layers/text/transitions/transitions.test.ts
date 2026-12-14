// Stage 6D: line-to-line transitions — the contract of every registered transition, the
// Director's windows (overlap only inside them, seek-safe) and the PlanBuilder's choice.
import { noConcepts } from '../../../plan/concepts';
import { describe, expect, it } from 'vitest';
import type { BeatGrid, DirectorFrame, MotionOption, Plan } from '../../../core/types';
import { Director } from '../../../director/Director';
import { transitionSpan } from '../../../director/timeline';
import { buildPlan, chooseTransition } from '../../../plan/PlanBuilder';
import { rng } from '../../../plan/seed';
import { CHORUS, SONG, VERSE_A, makeLyrics, option } from '../../../plan/testHelpers';
import { restPose, type WordTarget } from '../entrances/types';
import {
  getTransition, getTransitionMeta, isRestTransform, listTransitions, restLineTransform,
  type TransitionFrame, type TransitionLine, type TransitionParams, type TransitionWord,
} from './index';

const VIEW = { width: 1778, height: 1000 };

function word(i: number, n: number, x: number, y: number, glyphs: boolean, text = 'word'): TransitionWord {
  const target = {
    pose: restPose(), bounds: [0, -20, 200, 80], width: 200, height: 100, em: 100, text, isHero: i === 1, index: i, count: n,
    glyphs: null,
  } as unknown as WordTarget;
  const letters = [...text].map((_, k) => [x - 40 + k * 25, y] as [number, number]);
  return {
    target, x, y, scale: 0.8, rotation: i === 2 ? 0.2 : 0, halfW: 80, halfH: 40, visible: true, isHero: i === 1,
    letters, glyphs: glyphs ? letters.map(([gx, gy]) => ({ pose: restPose(), x: gx, y: gy })) : null,
  };
}

function line(dy: number, glyphs: boolean): TransitionLine {
  const words = [word(0, 3, -250, dy, glyphs, 'cold'), word(1, 3, 0, dy, glyphs, 'boulevard'), word(2, 3, 250, dy, glyphs, 'storm')];
  return { words, bounds: [-330, dy - 40, 330, dy + 40], hero: 1, group: restLineTransform() };
}

function frame(glyphs: boolean, withOut = true): TransitionFrame {
  return { out: withOut ? line(0, glyphs) : null, in: line(-30, glyphs), shape: null };
}

const params = (progress: number, direction: TransitionParams['direction']): TransitionParams => ({
  progress, direction, intensity: 0.8, seed: 1234, viewport: VIEW, overlap: true,
});

const restJson = JSON.stringify(restPose());
const atRest = (l: TransitionLine) =>
  isRestTransform(l.group) && l.words.every((w) => JSON.stringify(w.target.pose) === restJson && (w.glyphs ?? []).every((g) => JSON.stringify(g.pose) === restJson));
/** effective opacity of every piece of the line */
const gone = (l: TransitionLine) =>
  l.group.opacity <= 1e-6 || l.words.every((w) => w.target.pose.opacity <= 1e-6 || (w.glyphs !== null && w.glyphs.every((g) => g.pose.opacity * w.target.pose.opacity <= 1e-6)));

describe('transitions — contract', () => {
  const ids = listTransitions().map((o) => o.id);

  it('every transition is registered with complete metadata', () => {
    expect(ids.length).toBe(19);
    for (const id of ids) {
      const m = getTransitionMeta(id)!;
      expect(m.label.length, id).toBeGreaterThan(0);
      expect(m.families?.length, id).toBeGreaterThan(0);
      expect(m.cameraModes?.length, id).toBeGreaterThan(0);
      expect(m.durationBeats, id).toBeGreaterThan(0);
      expect(m.transition.lead, id).toBeGreaterThan(0);
      expect(m.transition.lead, id).toBeLessThan(1);
    }
  });

  for (const id of listTransitions().map((o) => o.id)) {
    const meta = getTransitionMeta(id)!;
    const t = getTransition(id)!;
    const dirs = meta.directions?.length ? meta.directions : (['up'] as const);
    for (const glyphs of [false, true]) {
      it(`${id}${glyphs ? ' (glyphs)' : ''}: progress 0 leaves the out-line at its pose, 1 lands the in-line and removes the out-line`, () => {
        for (const d of dirs) {
          const f0 = frame(glyphs);
          t.apply(f0, params(0, d));
          expect(atRest(f0.out!), `${id} ${d} out @0`).toBe(true);
          const f1 = frame(glyphs);
          t.apply(f1, params(1, d));
          expect(atRest(f1.in), `${id} ${d} in @1`).toBe(true);
          expect(gone(f1.out!), `${id} ${d} out @1`).toBe(true);
          expect(f1.shape === null || f1.shape.opacity <= 1e-6, `${id} ${d} shape @1`).toBe(true);
          // across a breath (no out-line) the in-line still lands
          const fb = frame(glyphs, false);
          t.apply(fb, params(1, d));
          expect(atRest(fb.in), `${id} ${d} in @1 (breath)`).toBe(true);
        }
      });
    }

    it(`${id}: pure — the same progress gives the same frame (seek-safe), values stay finite`, () => {
      for (const p of [0.1, 0.37, 0.5, 0.82]) {
        const a = frame(!!meta.transition.perGlyph);
        const b = frame(!!meta.transition.perGlyph);
        t.apply(a, params(0.9, dirs[0]));
        // b never saw 0.9: a fresh frame at p must equal a fresh frame at p
        const a2 = frame(!!meta.transition.perGlyph);
        t.apply(a2, params(p, dirs[0]));
        t.apply(b, params(p, dirs[0]));
        expect(JSON.stringify(a2)).toBe(JSON.stringify(b));
        const bad: string[] = [];
        const walk = (v: unknown, path: string) => {
          if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(path); return; }
          if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
        };
        walk(b, 'frame');
        expect(bad, `${id} @${p}`).toEqual([]);
      }
    });
  }
});

// ---- Director windows ---------------------------------------------------------------------

const transitionOptions = (): MotionOption[] => listTransitions().map((o) => ({ id: o.id, meta: o.meta }));
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };

function planWith(force: string, texts = SONG): Plan {
  return buildPlan({
    lyrics: makeLyrics(texts), seed: 77,
    registry: { entrances: [option('mask-up')], layouts: [option('center-hero')], transitions: transitionOptions() },
    options: { forceTransition: force },
  });
}

const snap = (f: DirectorFrame) => JSON.stringify({
  lines: f.lines.map((l) => ({ i: l.lineIndex, ph: l.phase, ex: l.exitProgress, tr: l.transition ?? null, roll: l.worldRoll ?? 0,
    w: l.words.map((w) => [w.visible, w.enterProgress]) })),
  roll: f.worldRoll ?? 0, turn: f.worldTurn ?? null,
});

describe('transitions — Director', () => {
  for (const id of ['push', 'shatter', 'world-turn']) {
    it(`${id}: two lines are on screen only inside a transition window, and both carry it`, () => {
      const plan = planWith(id);
      const withTr = plan.lines.filter((l) => l.transitionIn);
      expect(withTr.length).toBeGreaterThan(0);
      const d = new Director();
      d.setPlan(plan);
      let pairs = 0;
      for (let t = 0; t < 100; t += 0.05) {
        const f = d.update({ songTime: t, playing: true, grid, audio: null });
        if (f.lines.length === 2) {
          pairs++;
          const [o, n] = f.lines;
          expect(o.transition?.role).toBe('out');
          expect(n.transition?.role).toBe('in');
          expect(o.transition!.partner).toBe(n.lineIndex);
          expect(n.lineIndex).toBeGreaterThan(o.lineIndex);
          expect(t).toBeGreaterThanOrEqual(n.transition!.start - 1e-9);
          expect(t).toBeLessThan(n.transition!.end + 1e-9);
          expect(o.phase).toBe('exit');
        } else {
          expect(f.lines.length).toBeLessThanOrEqual(1);
        }
      }
      expect(pairs).toBeGreaterThan(10);
    });

    it(`${id}: seeking into the middle of a window gives the same frame as playing into it`, () => {
      const plan = planWith(id);
      const play = new Director();
      play.setPlan(plan);
      const times: number[] = [];
      for (let t = 0; t < 60; t += 1 / 60) {
        const f = play.update({ songTime: t, playing: true, grid, audio: null });
        if (f.lines.some((l) => l.transition) && times.length < 6 && (times.length === 0 || t - times[times.length - 1] > 1.2)) times.push(t);
      }
      expect(times.length).toBeGreaterThan(2);
      for (const t of times) {
        const a = new Director();
        a.setPlan(plan);
        for (let s = 0; s <= t + 1e-9; s += 1 / 60) a.update({ songTime: Math.min(s, t), playing: true, grid, audio: null });
        const fa = a.update({ songTime: t, playing: true, grid, audio: null });
        const b = new Director();
        b.setPlan(plan);
        b.update({ songTime: 0, playing: true, grid, audio: null });
        const fb = b.update({ songTime: t, playing: true, grid, audio: null });
        expect(snap(fb)).toBe(snap(fa));
      }
    });
  }

  it('windows never overlap each other and never cross a breath (except world turns)', () => {
    const plan = planWith('push', [...VERSE_A, '', '', ...CHORUS]);
    const lines = plan.lyrics.lines;
    const text = lines.map((_, i) => i).filter((i) => lines[i].words.length > 0);
    let prevEnd = -Infinity;
    for (let k = 1; k < text.length; k++) {
      const i = text[k];
      const tr = plan.lines[i].transitionIn;
      if (!tr) continue;
      const span = transitionSpan(lines[text[k - 1]], plan.lines[text[k - 1]], lines[i], k + 1 < text.length ? lines[text[k + 1]] : null, tr, 0.5);
      // the chorus' first line comes after an 8 s pause: push may not run across it
      if (i === text[VERSE_A.length]) { expect(span).toBeNull(); continue; }
      expect(span).not.toBeNull();
      expect(span!.start).toBeGreaterThanOrEqual(prevEnd);
      expect(span!.end).toBeGreaterThan(span!.start);
      prevEnd = span!.end;
    }
  });

  it('a world turn rolls the world by a quarter turn and keeps it turned afterwards', () => {
    const plan = planWith('world-turn');
    const d = new Director();
    d.setPlan(plan);
    let maxRoll = 0;
    for (let t = 0; t < 30; t += 0.05) {
      const f = d.update({ songTime: t, playing: true, grid, audio: null });
      const r = f.worldRoll ?? 0;
      maxRoll = Math.max(maxRoll, Math.abs(r));
      // between turns the world rests on a quarter turn (left / right turns accumulate)
      if (f.worldTurn === undefined) expect(Math.abs(r / (Math.PI / 2) - Math.round(r / (Math.PI / 2)))).toBeLessThan(1e-9);
      // outside a turn every on-screen line sits in the camera's world
      if (f.worldTurn === undefined) for (const l of f.lines) expect(Math.abs((l.worldRoll ?? 0) - (f.worldRoll ?? 0))).toBeLessThan(1e-9);
    }
    expect(maxRoll).toBeGreaterThan(Math.PI / 2 - 1e-6);
  });
});

// ---- PlanBuilder --------------------------------------------------------------------------

describe('transitions — PlanBuilder', () => {
  const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')], transitions: transitionOptions() };

  it('is deterministic and only uses transitions that fit the line', () => {
    const a = buildPlan({ lyrics: makeLyrics(SONG), seed: 5, registry });
    const b = buildPlan({ lyrics: makeLyrics(SONG), seed: 5, registry });
    expect(JSON.stringify(a.lines.map((l) => l.transitionIn ?? null))).toBe(JSON.stringify(b.lines.map((l) => l.transitionIn ?? null)));
    for (const l of a.lines) {
      const tr = l.transitionIn;
      if (!tr) continue;
      const m = getTransitionMeta(tr.id)!;
      expect(m.cameraModes).toContain(l.cameraMode ?? 'static');
    }
  });

  it('adding the transition registry does not change the rest of the plan (separate random stream)', () => {
    const base = buildPlan({ lyrics: makeLyrics(SONG), seed: 9, registry: { entrances: registry.entrances, layouts: registry.layouts } });
    // (package 12A: transitions that are half composition set the layouts of their two lines on purpose)
    const COMPOSED = new Set(['flap-swap', 'scale-cut', 'stack-to-poster']);
    const withT = buildPlan({ lyrics: makeLyrics(SONG), seed: 9, registry: { ...registry, transitions: registry.transitions.filter((t) => !COMPOSED.has(t.id)) } });
    const strip = (p: Plan) => JSON.stringify(p.lines.map((l) => ({ ...l, transitionIn: undefined })));
    expect(strip(withT)).toBe(strip(base));
  });

  it('uses transitions sparingly: most lines just cut, big ones never on consecutive lines', () => {
    let lines = 0, used = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const p = buildPlan({ lyrics: makeLyrics(SONG), seed, registry });
      let prevBig = -10;
      p.lines.forEach((l, i) => {
        lines++;
        if (!l.transitionIn) return;
        used++;
        if (l.transitionIn.big) { expect(i - prevBig).toBeGreaterThan(1); prevBig = i; }
      });
    }
    expect(used / lines).toBeGreaterThan(0.05);
    expect(used / lines).toBeLessThan(0.45);
  });

  it('forcing a transition still respects its camera modes', () => {
    const pool = transitionOptions();
    const base = {
      pool, section: 'verse' as const, blockChange: true, isLastChorus: false, breath: false, intensity: 0.5,
      prev: makeLyrics(['Who are you?']).lines[0], line: makeLyrics(['I am the night']).lines[0], concepts: noConcepts,
      allowBig: true, history: [], random: rng(1),
    };
    const ctx = base as unknown as Parameters<typeof chooseTransition>[0];
    expect(chooseTransition({ ...ctx, force: 'fly-through', cameraMode: 'track' } as typeof ctx)).toBeUndefined();
    expect(chooseTransition({ ...ctx, force: 'fly-through', cameraMode: 'static' } as typeof ctx)?.id).toBe('fly-through');
  });
});
