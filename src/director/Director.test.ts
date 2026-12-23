import { describe, expect, it } from 'vitest';
import { WORD_LEAD_MS } from '../core/timing/wordTiming';
import type { BeatGrid, DirectorFrame } from '../core/types';
import { buildPlan, lineSungEnd } from '../plan/PlanBuilder';
import { CHORUS, VERSE_A, makeLyrics, option } from '../plan/testHelpers';
import { BEAT_UNLOCK_RATIO, Director, heroKick } from './Director';
import {
  BREATH_BEATS, ENTER_SEC, HOLD_BEATS, REVEAL_HOLD_BEATS, entranceSeconds, lineAppearTime, lineHoldBeats, lineTimeline,
} from './timeline';
import { Trauma, noise1, shakeAt } from './trauma';
import { lineReadLeads } from './readLead';

const LEAD = WORD_LEAD_MS / 1000;
const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
// lines 4 s apart from t = 2; two empty lines (8 s pause) between verse and chorus
const lyrics = makeLyrics([...VERSE_A, '', '', ...CHORUS, ...CHORUS]);
const plan = buildPlan({ lyrics, seed: 1234, registry });
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };

function make() {
  const d = new Director();
  d.setPlan(plan);
  return d;
}
const at = (d: Director, songTime: number, g: BeatGrid | null = grid, playing = true) =>
  d.update({ songTime, playing, grid: g, audio: null });

/** frame content that must not depend on how we got to this time */
const snapshot = (f: DirectorFrame) => JSON.stringify({
  time: f.time, section: f.section, active: f.activeLineIndex, breath: f.breath, upcoming: f.upcoming,
  flash: f.flash, trauma: f.trauma, shake: f.shake, beat: f.beat, big: f.bigMove,
  lines: f.lines.map((l) => ({
    i: l.lineIndex, hero: l.heroWordIndex, phase: l.phase, exit: l.exitProgress,
    words: l.words.map((w) => [w.visible, w.enterProgress, w.sung, w.sungProgress, w.isHero, w.entrance.durationSec]),
  })),
});

describe('timeline', () => {
  it('entrance seconds follow the tempo and are clamped', () => {
    expect(entranceSeconds(0.5, 0.5)).toBeCloseTo(0.25);
    expect(entranceSeconds(0.25, 0.1)).toBe(ENTER_SEC[0]);
    expect(entranceSeconds(1, 2)).toBe(ENTER_SEC[1]);
  });

  it('a line never overlaps the next one', () => {
    for (const beat of [0.3, 0.5, 0.9]) {
      const text = lyrics.lines.filter((l) => l.words.length);
      for (let i = 0; i < text.length; i++) {
        const tl = lineTimeline(text[i], text[i + 1] ?? null, beat);
        expect(tl.exitStart).toBeGreaterThanOrEqual(tl.appear);
        expect(tl.exitEnd).toBeGreaterThanOrEqual(tl.exitStart);
        if (text[i + 1]) expect(tl.exitEnd).toBeLessThanOrEqual(lineAppearTime(text[i + 1]) + 1e-9);
      }
    }
  });

  it('marks a breath only when the pause is longer than one beat', () => {
    const l3 = lyrics.lines[3];
    const l6 = lyrics.lines[6];
    const gap = lineAppearTime(l6) - lineSungEnd(l3);
    expect(gap).toBeGreaterThan(4);
    expect(lineTimeline(l3, l6, 0.5).breathAfter).toBe(true);
    expect(lineTimeline(l3, l6, gap / BREATH_BEATS + 0.1).breathAfter).toBe(false);
  });
});

describe('Director', () => {
  it('shows nothing before the first line and announces it as upcoming', () => {
    const f = at(make(), 0.5);
    expect(f.lines).toHaveLength(0);
    expect(f.breath).toBe(true);
    expect(f.activeLineIndex).toBe(-1);
    expect(f.upcoming?.lineIndex).toBe(0);
    expect(f.section).toBe(lyrics.lines[0].section);
  });

  it('makes a word visible from start − lead, not before (readability lead ≥ WORD_LEAD_MS)', () => {
    const d = make();
    const w0 = lyrics.lines[0].words[0];
    const w2 = lyrics.lines[0].words[2];
    const hero = at(d, w0.start).lines[0].heroWordIndex;
    const rl = lineReadLeads(lyrics.lines[0], plan.lines[0], hero, 0.5, null);
    for (const l of rl.lead) expect(l).toBeGreaterThanOrEqual(LEAD - 1e-9);
    const d2 = make();
    expect(at(d2, w0.start - rl.lead[0] - 0.01).lines).toHaveLength(0);
    let f = at(d2, w0.start - rl.lead[0] + 0.001);
    expect(f.lines[0].lineIndex).toBe(0);
    expect(f.lines[0].words[0].visible).toBe(true);
    expect(f.lines[0].words[0].enterProgress).toBeGreaterThan(0);
    expect(f.lines[0].words[0].enterProgress).toBeLessThan(0.1);
    expect(f.lines[0].words[0].sung).toBe(false); // lead: visible before it is sung
    expect(f.lines[0].words[1].visible).toBe(false);
    expect(f.activeLineIndex).toBe(0);
    expect(f.breath).toBe(false);

    f = at(d2, w2.start - rl.lead[2] - 0.005);
    expect(f.lines[0].words[2].visible).toBe(false);
    f = at(d2, w2.start - rl.lead[2] + 0.005);
    expect(f.lines[0].words[2].visible).toBe(true);
    expect(f.lines[0].words[2].appearTime).toBeCloseTo(w2.start - rl.lead[2], 6);
    f = at(d2, w2.start + 0.001);
    expect(f.lines[0].words[0].enterProgress).toBe(1);
    expect(f.lines[0].words[0].sung).toBe(true);
  });

  it('entrance duration comes from the BPM, with a fallback when it is unknown', () => {
    const d = make();
    const pl = plan.lines[0];
    const t = lyrics.lines[0].words[0].start;
    const beats = pl.heroWordIndex === 0 ? pl.heroEntrance.durationBeats : pl.entrance.durationBeats;
    expect(at(d, t, { bpm: 120, confidence: 1, phaseMs: 0 }).lines[0].words[0].entrance.durationSec).toBeCloseTo(beats * 0.5);
    expect(at(d, t, { bpm: 100, confidence: 1, phaseMs: 0 }).lines[0].words[0].entrance.durationSec).toBeCloseTo(beats * 0.6);
    const none = at(d, t, null);
    expect(none.beat.locked).toBe(false);
    expect(none.beat.beatSec).toBe(0.5);
    expect(none.lines[0].words[0].entrance.durationSec).toBeCloseTo(beats * 0.5);
    // an unconfident grid is ignored too
    expect(at(d, t, { bpm: 60, confidence: 0.05, phaseMs: 0 }).beat.locked).toBe(false);
  });

  it('exits the line with rising exitProgress and is gone before the next line appears', () => {
    const d = make();
    at(d, 0);
    // the lines appear with their readability lead (director/readLead.ts)
    const leads = { line: d.lineLead(0, 0.5), next: d.lineLead(1, 0.5) };
    const tl = lineTimeline(lyrics.lines[0], lyrics.lines[1], 0.5, HOLD_BEATS, leads);
    let f = at(d, tl.exitStart - 0.01);
    expect(f.lines[0].phase).toBe('in');
    expect(f.lines[0].exitProgress).toBe(0);
    f = at(d, (tl.exitStart + tl.exitEnd) / 2);
    expect(f.lines[0].phase).toBe('exit');
    expect(f.lines[0].exitProgress).toBeCloseTo(0.5, 5);
    expect(f.activeLineIndex).toBe(-1);
    f = at(d, lineAppearTime(lyrics.lines[1], leads.next) + 0.001);
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0].lineIndex).toBe(1);
    expect(f.lines[0].phase).toBe('in');
  });

  it('clears the screen in a breath (pause > 1 beat) and brings the next line afterwards', () => {
    const d = make();
    // package 22: a plain verse line, no reveal to hold for; a camera-led line holds longer (Stage 3b)
    expect(plan.lines[3].cameraMode).toBe('static');
    expect(lineHoldBeats({ ...plan.lines[3], cameraMode: 'track' }, lyrics.lines[3])).toBe(REVEAL_HOLD_BEATS);
    expect(lineHoldBeats(plan.lines[2], lyrics.lines[2])).toBe(HOLD_BEATS);
    const tl = lineTimeline(lyrics.lines[3], lyrics.lines[6], 0.5, HOLD_BEATS);
    expect(tl.exitStart).toBeCloseTo(tl.sungEnd + HOLD_BEATS * 0.5, 9);
    expect(tl.breathAfter).toBe(true);
    let f = at(d, tl.sungEnd + 0.01);
    expect(f.lines).toHaveLength(1); // still holding
    f = at(d, tl.exitEnd + 0.05);
    expect(f.lines).toHaveLength(0);
    expect(f.breath).toBe(true);
    expect(f.upcoming?.lineIndex).toBe(6); // empty lines are skipped
    expect(f.section).toBe('chorus'); // already the coming section
    f = at(d, lineAppearTime(lyrics.lines[6]) - 0.02);
    expect(f.breath).toBe(true);
    f = at(d, lineAppearTime(lyrics.lines[6]) + 0.02);
    expect(f.breath).toBe(false);
    expect(f.lines[0].lineIndex).toBe(6);
  });

  it('ends with an empty screen after the last line', () => {
    const f = at(make(), 500);
    expect(f.lines).toHaveLength(0);
    expect(f.breath).toBe(true);
    expect(f.upcoming).toBeNull();
  });

  it('is derived from song time: seeking backwards gives the same frames as playing through', () => {
    const times: number[] = [];
    for (let t = 0; t < 62; t += 0.173) times.push(t);
    // reference: fresh director jumped straight to each time
    const reference = times.map((t) => snapshot(at(make(), t)));
    // played forwards in order
    const fwd = make();
    expect(times.map((t) => snapshot(at(fwd, t)))).toEqual(reference);
    // same director scrubbed backwards, then to random places
    const back = times.map((_, i) => times.length - 1 - i).map((i) => [i, snapshot(at(fwd, times[i]))] as const);
    for (const [i, s] of back) expect(s).toBe(reference[i]);
    for (const i of [300, 12, 250, 13, 100, 99, 0, 340]) expect(snapshot(at(fwd, times[i]))).toBe(reference[i]);
  });

  it('reports dt / jumped and freezes while paused', () => {
    const d = make();
    expect(at(d, 10).jumped).toBe(true); // first frame
    let f = at(d, 10.016);
    expect(f.jumped).toBe(false);
    expect(f.dt).toBeCloseTo(0.016);
    f = at(d, 4); // seek back
    expect(f.jumped).toBe(true);
    expect(f.dt).toBe(0);
    const a = snapshot(at(d, 4, grid, false));
    const b = at(d, 4, grid, false);
    expect(b.dt).toBe(0);
    expect(b.playing).toBe(false);
    expect(snapshot(b)).toBe(a);
  });

  it('hero hit: trauma kick + flash derived from the time since the hero appeared, then decays', () => {
    const d = make();
    const idx = 7; // second chorus line (the first carries the chorus's payoff hit, which owns the flash there — package 3)
    const pl = plan.lines[idx];
    const hero = lyrics.lines[idx].words[pl.heroWordIndex];
    const t0 = hero.start - LEAD;
    const before = at(d, t0 - 0.005);
    expect(before.flash).toBe(0);
    const hit = at(d, t0 + 0.001);
    expect(hit.lines[0].words[pl.heroWordIndex].isHero).toBe(true);
    expect(hit.trauma).toBeCloseTo(heroKick(pl.intensity), 2);
    expect(hit.flash).toBeGreaterThan(0.3);
    expect(Math.abs(hit.shake.x)).toBeLessThanOrEqual(hit.trauma ** 2 + 1e-9);
    const later = at(d, t0 + 0.1);
    expect(later.trauma).toBeLessThan(hit.trauma);
    expect(at(d, t0 + 0.13).flash).toBe(0);
    expect(at(d, t0 + 1).trauma).toBe(0);
  });

  it('live trauma adds on top, decays with song time, freezes on pause and is dropped by a seek', () => {
    const d = make();
    at(d, 0.2);
    d.addTrauma(0.8);
    expect(at(d, 0.3).trauma).toBeCloseTo(0.8 - 1.6 * 0.1, 5);
    expect(at(d, 0.3, grid, false).trauma).toBeCloseTo(0.64, 5); // paused: no decay
    expect(at(d, 0.1).trauma).toBe(0); // seek clears it
  });

  it('beat phase / index come from the song-time grid', () => {
    const d = make();
    const f = at(d, 10.125, { bpm: 120, confidence: 0.9, phaseMs: 0 });
    expect(f.beat.locked).toBe(true);
    expect(f.beat.index).toBe(20);
    expect(f.beat.phase).toBeCloseTo(0.25);
    expect(f.beat.pulse).toBeLessThan(1);
  });

  it('big-move budget: counts planned big hero entrances and grants runtime claims within the budget', () => {
    const bigRegistry = { entrances: [option('small', { role: 'word' }), option('big', { role: 'hero', isBig: true, weight: 50 }), option('calm', { role: 'hero', weight: 0.01 })], layouts: [option('center-hero')] };
    const p = buildPlan({ lyrics, seed: 99, registry: bigRegistry });
    const d = new Director({ isBigEntrance: (id) => id === 'big' });
    d.setPlan(p);
    // start of the first chorus block: nothing used yet
    const first = lyrics.lines[6];
    const start = at(d, lineAppearTime(first) + 0.001);
    expect(start.section).toBe('chorus');
    expect(start.bigMove.remaining).toBeLessThanOrEqual(3);
    // end of that block: the planned big entrances have been counted
    const plannedBig = p.lines.slice(6, 10).filter((l) => l.heroEntrance.id === 'big').length;
    expect(plannedBig).toBeGreaterThan(0);
    const end = at(d, lyrics.lines[9].words.at(-1)!.start + 0.3);
    expect(end.bigMove.remaining).toBe(3 - plannedBig);
    expect(end.bigMove.cooldownUntil).toBeGreaterThan(0);
    // no plan → no claims
    const empty = new Director();
    at(empty, 1);
    expect(empty.requestBigMove('camera', 1)).toBe(false);
  });

  it('runtime claim is granted once, blocks others while active, and a seek back forgets it', () => {
    const d = make(); // registry without big entrances → budget untouched by the plan
    // payoffs off (package 3): a payoff hit on the chorus's first word would hold the slot itself
    const at = (dd: Director, songTime: number) => dd.update({ songTime, playing: true, grid, audio: null, lyricsTrusted: false });
    const t = lineAppearTime(lyrics.lines[6]) + 0.2;
    expect(at(d, t).bigMove.remaining).toBe(3);
    expect(d.requestBigMove('camera', 1)).toBe(true);
    const f = at(d, t + 0.1);
    expect(f.bigMove.owner).toBe('camera');
    expect(f.bigMove.remaining).toBe(2);
    expect(d.requestBigMove('decor', 1)).toBe(false); // one big thing at a time
    expect(at(d, t - 1).bigMove.remaining).toBeGreaterThanOrEqual(0);
    expect(at(d, t + 0.1).bigMove.remaining).toBe(3); // claim was dropped by the backwards seek
  });

  it('no plan → empty frame', () => {
    const d = new Director();
    const f = at(d, 12);
    expect(f.lines).toEqual([]);
    expect(f.section).toBeNull();
    expect(f.upcoming).toBeNull();
  });
});

describe('trauma', () => {
  it('decays linearly and clamps to 0..1', () => {
    const t = new Trauma(2);
    t.add(5);
    expect(t.value).toBe(1);
    expect(t.update(0.25)).toBeCloseTo(0.5);
    expect(t.update(10)).toBe(0);
  });

  it('shake amplitude is trauma², bounded, continuous, zero without trauma', () => {
    expect(shakeAt(0, 3)).toEqual({ x: 0, y: 0, rot: 0 });
    let maxStep = 0;
    let prev = noise1(0, 5);
    for (let x = 0.01; x < 50; x += 0.01) {
      const v = noise1(x, 5);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
      maxStep = Math.max(maxStep, Math.abs(v - prev));
      prev = v;
    }
    expect(maxStep).toBeLessThan(0.2);
    for (let t = 0; t < 5; t += 0.05) {
      const s = shakeAt(0.5, t);
      for (const v of [s.x, s.y, s.rot]) expect(Math.abs(v)).toBeLessThanOrEqual(0.25 + 1e-9);
    }
  });
});

describe('beat lock hysteresis (10-song test)', () => {
  const g = (confidence: number): BeatGrid => ({ bpm: 120, confidence, phaseMs: 0 });

  it('locks at the threshold, holds through a dip, lets go under BEAT_UNLOCK_RATIO of it', () => {
    const d = new Director({ minBeatConfidence: 0.35 });
    d.setPlan(plan);
    expect(at(d, 2.0, g(0.3)).beat.locked).toBe(false); // a beat-less ballad hovers here: no grid
    expect(at(d, 2.1, g(0.36)).beat.locked).toBe(true);
    expect(at(d, 2.2, g(0.25)).beat.locked).toBe(true); // a dip does not drop the grid
    expect(at(d, 2.3, g(0.35 * BEAT_UNLOCK_RATIO - 0.01)).beat.locked).toBe(false);
    expect(at(d, 2.4, g(0.3)).beat.locked).toBe(false); // and it needs the full threshold again
    // a grid whose phase is still being found again after a seek is not usable
    expect(at(d, 2.5, { bpm: 120, confidence: 0.9, phaseMs: null }).beat.locked).toBe(false);
  });

  it('the default threshold keeps the unstable grids of the test (confidence 0.25–0.33) out', () => {
    const d = make();
    expect(at(d, 2.0, g(0.33)).beat.locked).toBe(false);
    expect(at(d, 2.1, g(0.5)).beat.locked).toBe(true);
  });
});
