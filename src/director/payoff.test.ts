import { describe, expect, it } from 'vitest';
import type { AudioFrame, BeatGrid, DirectorFrame, SongMood } from '../core/types';
import { applyMusic } from '../layers/background/drive';
import { buildPlan } from '../plan/PlanBuilder';
import { candidateTime, planPayoffs } from '../plan/payoff';
import { VERSE_A, VERSE_B, VERSE_C, makeWordSynced, option } from '../plan/testHelpers';
import { Director, FLASH_SEC } from './Director';
import { scriptedMusicAt, type SongMusicEvents } from './musicState';
import { PAYOFF, learnFactor, liftScore } from './payoff';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
// invented title-hook song (see src/plan/payoff.test.ts)
const CH = ['All the stories that you told me', 'They were never mine to keep', 'But I light the night up', 'Watch it glow across the deep'];
const lyrics = makeWordSynced([...VERSE_A, ...CH, ...VERSE_B, ...CH, ...VERSE_C, ...CH]);
const plan = buildPlan({ lyrics, seed: 77, registry, title: 'Light the Night Up' });
const cands = planPayoffs(plan);
const T = cands.map((c) => candidateTime(plan, c));
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };
const FPS = 60;

interface Level { level: number; full: number; bass: number; bright: number; hits: number }
const QUIET: Level = { level: -30, full: 0.55, bass: -14, bright: -22, hits: 1 };
const LOUD: Level = { level: -24, full: 0.8, bass: -9, bright: -18, hits: 4 };

function audioAt(l: Level, frame: number): AudioFrame {
  const every = Math.max(1, Math.round(FPS / l.hits));
  return {
    time: frame * (1000 / FPS), rms: 0.5, bass: 0.3, mid: 0.3, treble: 0.3, onset: false, onsetStrength: 0,
    timbre: { levelDb: l.level, rise: 0, riseHigh: 0, hit: frame % every === 0, riseLow: 0, brightDb: l.bright, bassDb: l.bass, fullness: l.full },
  };
}

interface PlayOpts { level?: (t: number) => Level | null; music?: (t: number) => SongMusicEvents | null; mood?: SongMood | null; trusted?: boolean }

function play(d: Director, from: number, to: number, o: PlayOpts = {}): DirectorFrame[] {
  const out: DirectorFrame[] = [];
  const n0 = Math.round(from * FPS);
  for (let n = n0; n / FPS <= to + 1e-9; n++) {
    const t = n / FPS;
    const l = o.level ? o.level(t) : null;
    out.push(d.update({ songTime: t, playing: true, grid, audio: l ? audioAt(l, n) : null, music: o.music?.(t) ?? null, mood: o.mood ?? null, lyricsTrusted: o.trusted }));
  }
  return out;
}
const make = () => { const d = new Director(); d.setPlan(plan); return d; };
/** verse quiet, lifted from every hook time for 12 s — except the choruses listed in `flat` */
const lifting = (flat: number[] = [], fall: number[] = []) => (t: number): Level => {
  for (let i = 0; i < T.length; i++) {
    if (t < T[i] || t >= T[i] + 12) continue;
    if (fall.includes(i)) return { ...QUIET, level: QUIET.level - 14, full: 0.3 };
    if (!flat.includes(i)) return LOUD;
  }
  return QUIET;
};
const payoffOf = (f: DirectorFrame) => f.music?.payoff ?? null;

describe('lift scoring', () => {
  it('a clear lift scores high, nothing changing scores 0, getting quieter is not a lift', () => {
    expect(liftScore({ dLevel: 6, dBass: 9, dFull: 0.25, dBright: 4, hitRatio: 3, drop: null })).toBeGreaterThan(0.9);
    expect(liftScore({ dLevel: 0, dBass: 0, dFull: 0, dBright: 0, hitRatio: 1, drop: null })).toBe(0);
    // a vocal / harmonic lift without drums: level + fullness + brightness
    expect(liftScore({ dLevel: 3, dBass: 0, dFull: 0.12, dBright: 3, hitRatio: null, drop: null })).toBeGreaterThanOrEqual(PAYOFF.LIFT_GOOD);
    expect(liftScore({ dLevel: -5, dBass: -3, dFull: 0.3, dBright: 6, hitRatio: 3, drop: null })).toBe(0);
    expect(liftScore({ dLevel: null, dBass: null, dFull: null, dBright: null, hitRatio: null, drop: 0.8 })).toBeGreaterThan(0.9);
  });
  it('learning: unknown < proven, no lift lowest', () => {
    expect(learnFactor([])).toBe(PAYOFF.LEARN.unknown);
    expect(learnFactor([0.8])).toBe(PAYOFF.LEARN.hi);
    expect(learnFactor([0])).toBe(PAYOFF.LEARN.lo);
  });
});

describe('payoff: live confirmation', () => {
  it('lift → anticipate, hit on the hook word, afterglow; verdict fired', () => {
    const d = make();
    const frames = play(d, T[0] - 6, T[0] + 6, { level: lifting() });
    const phases = frames.map((f) => payoffOf(f)?.phase ?? '-');
    const firstAnt = phases.indexOf('anticipate');
    const firstHit = phases.indexOf('hit');
    const firstGlow = phases.indexOf('afterglow');
    expect(firstAnt).toBeGreaterThan(0);
    expect(firstHit).toBeGreaterThan(firstAnt);
    expect(firstGlow).toBeGreaterThan(firstHit);
    const hit = frames[firstHit];
    expect(hit.time).toBeGreaterThanOrEqual(T[0] - 1e-6);
    expect(hit.time - T[0]).toBeLessThan(2 / FPS);
    const p = payoffOf(hit)!;
    expect(p.lineIndex).toBe(cands[0].lineIndex);
    expect(p.wordIndex).toBe(cands[0].wordIndex);
    expect(p.strength).toBeGreaterThanOrEqual(PAYOFF.FIRE_MIN);
    // the hit: one flash, a kick, the payoff owns the big-move slot, anticipation pulled back before
    expect(hit.flash).toBeGreaterThan(0.3);
    expect(hit.trauma).toBeGreaterThan(0.3);
    expect(hit.bigMove.owner).toBe('payoff');
    expect(frames[firstHit - 1].camera.some((c) => c.id === 'pull-back' && c.reason === 'payoff')).toBe(true);
    expect(frames[firstHit - 1].flash).toBe(0);
    const later = frames.find((f) => f.time > T[0] + FLASH_SEC + 0.05)!;
    expect(later.flash).toBe(0);
    const dec = d.getPayoffs().decision(cands[0].id)!;
    expect(dec.verdict).toBe('fired');
    expect(dec.lift).toBeGreaterThan(PAYOFF.LIFT_GOOD);
    expect(dec.strength).toBeGreaterThanOrEqual(dec.s0);
    // background: dims in the anticipation, lifts on the hit
    const base = { warm: 0.4, level: 0.6 };
    expect(applyMusic(base, frames[firstHit - 1].music, frames[firstHit - 1].time).level).toBeLessThan(0.6);
    expect(applyMusic(base, hit.music, hit.time).level).toBeGreaterThan(0.7);
    const recs = d.getPayoffs().takeRecords();
    expect(recs.map((r) => r.ev)).toEqual(['commit', 'lift']);
    expect(recs[1].verdict).toBe('fired');
  });

  it('no lift on the first chorus → modest, and the afterglow shrinks', () => {
    const d = make();
    const frames = play(d, T[0] - 6, T[0] + 6, { level: lifting([0]) });
    const dec = d.getPayoffs().decision(cands[0].id)!;
    expect(dec.verdict).toBe('modest');
    expect(dec.strength).toBeLessThan(dec.s0);
    const end = payoffOf(frames[frames.length - 1])!;
    expect(end.phase).toBe('afterglow');
    expect(end.strength).toBeCloseTo(dec.strength, 6);
  });

  it('the audio contradicts (the band drops out) → aborted within ~0.2 s, no afterglow', () => {
    const d = make();
    const frames = play(d, T[0] - 6, T[0] + 4, { level: lifting([], [0]) });
    const dec = d.getPayoffs().decision(cands[0].id)!;
    expect(dec.verdict).toBe('aborted');
    expect(dec.verdictAt! - T[0]).toBeLessThan(0.25);
    for (const f of frames) if (f.time > T[0] + 0.45) expect(payoffOf(f)).toBeNull();
  });

  it('learning: a chorus that lifted lets the next one commit fully; one that did not keeps it modest', () => {
    const run = (flat: number[]) => {
      const d = make();
      play(d, T[0] - 6, T[1] + 0.2, { level: lifting(flat) });
      return d.getPayoffs().decision(cands[1].id)!;
    };
    const proven = run([]);
    const unproven = run([0]);
    expect(proven.s0).toBeGreaterThan(unproven.s0 + 0.1);
    expect(proven.s0).toBeCloseTo(Math.min(cands[1].cap, cands[1].prior), 6);
    // the first chorus itself was committed as "unproven"
    const d = make();
    play(d, T[0] - 1, T[0] + 0.1, { level: lifting() });
    expect(d.getPayoffs().decision(cands[0].id)!.s0).toBeCloseTo(cands[0].prior * PAYOFF.LEARN.unknown, 6);
  });

  it('without audio the prior alone gives a medium payoff (verdict prior)', () => {
    const d = make();
    play(d, T[0] - 6, T[0] + 4);
    const dec = d.getPayoffs().decision(cands[0].id)!;
    expect(dec.verdict).toBe('prior');
    expect(dec.strength).toBeGreaterThan(0.45);
    expect(dec.strength).toBeLessThan(0.7);
  });
});

describe('payoff: wrong-spot guards', () => {
  it('only planned candidates ever get a payoff; one hit per chorus', () => {
    const d = make();
    const frames = play(d, 0, lyrics.lines[lyrics.lines.length - 1].end, { level: lifting() });
    const hits = new Set<number>();
    for (const f of frames) {
      const p = payoffOf(f);
      if (!p) continue;
      expect(cands.some((c) => c.lineIndex === p.lineIndex && c.wordIndex === p.wordIndex)).toBe(true);
      if (p.phase === 'hit') hits.add(p.at);
    }
    expect(hits.size).toBe(cands.length);
    // the last chorus is the biggest
    const s = cands.map((c) => d.getPayoffs().decision(c.id)!.strength);
    expect(s[2]).toBeGreaterThan(s[0]);
  });

  it('untrusted lyric timing → nothing', () => {
    const d = make();
    for (const f of play(d, T[0] - 6, T[0] + 4, { level: lifting(), trusted: false })) expect(payoffOf(f)).toBeNull();
  });

  it('a sudden silence on the planned word waits for the drop and hits there; no drop → nothing', () => {
    const dropAt = T[0] + 0.3;
    const music = (withDrop: boolean) => (t: number): SongMusicEvents => ({
      build: 0, buildSince: null, silence: t >= T[0] - 0.3 && t < dropAt ? 1 : 0, silenceAt: t >= T[0] - 0.3 && t < dropAt ? T[0] - 0.3 : null,
      dropAt: withDrop && t >= dropAt ? dropAt : null, dropStrength: withDrop && t >= dropAt ? 0.9 : 0, scripted: true,
    });
    const d = make();
    const frames = play(d, T[0] - 6, T[0] + 3, { music: music(true) });
    for (const f of frames) if (f.time >= T[0] && f.time < dropAt - 1e-6) expect(payoffOf(f)?.phase ?? null).not.toBe('hit');
    const hit = frames.find((f) => payoffOf(f)?.phase === 'hit')!;
    expect(hit.time).toBeCloseTo(dropAt, 1);
    expect(payoffOf(hit)!.at).toBeCloseTo(dropAt, 6);
    // the drop belongs to the payoff: no second flash / camera answer
    expect(hit.music!.dropReaction).toBe('none');
    const d2 = make();
    const f2 = play(d2, T[0] - 6, T[0] + 3, { music: music(false) });
    expect(f2.some((f) => payoffOf(f)?.phase === 'hit')).toBe(false);
    expect(d2.getPayoffs().decision(cands[0].id)!.verdict).toBe('aborted');
  });

  it('the ballad style never gets a crash zoom and is capped', () => {
    const ballad: SongMood = { energy: 0.2, valence: 0, tempo: 120, mode: 'minor', genres: [], motifs: [], confidence: 1, locked: true };
    const d = make();
    const frames = play(d, T[2] - 6, T[2] + 2, { level: lifting(), mood: ballad });
    for (const f of frames) {
      expect(f.camera.some((c) => c.id === 'crash-zoom' && c.reason === 'payoff')).toBe(false);
      const p = payoffOf(f);
      if (p) expect(p.strength).toBeLessThanOrEqual(PAYOFF.BALLAD_CAP + 1e-9);
    }
    expect(frames.some((f) => payoffOf(f)?.phase === 'hit')).toBe(true);
  });
});

describe('payoff: seek safety', () => {
  it('seeking into the afterglow gives the prior-only decision, the same every time', () => {
    const a = make();
    const fa = a.update({ songTime: T[1] + 3, playing: true, grid, audio: null });
    const b = make();
    b.update({ songTime: 1, playing: true, grid, audio: null });
    const fb = b.update({ songTime: T[1] + 3, playing: true, grid, audio: null });
    expect(payoffOf(fa)).toEqual(payoffOf(fb));
    expect(payoffOf(fa)!.phase).toBe('afterglow');
    expect(payoffOf(fa)!.verdict).toBe('prior');
  });

  it('seeking back replays the anticipation and the hit; a measured verdict is kept', () => {
    const d = make();
    play(d, T[0] - 6, T[0] + 5, { level: lifting() });
    const strength = d.getPayoffs().decision(cands[0].id)!.strength;
    const back = d.update({ songTime: T[0] - 0.5, playing: true, grid, audio: null });
    expect(payoffOf(back)).toBeNull(); // decided already: no second anticipation ramp for a known hit
    const again = play(d, T[0] - 0.4, T[0] + 0.2);
    const hit = again.find((f) => payoffOf(f)?.phase === 'hit')!;
    expect(payoffOf(hit)!.strength).toBeCloseTo(strength, 6);
    expect(hit.flash).toBeGreaterThan(0);
  });

  it('a seek past a candidate does not spoil it: played later, it is measured live', () => {
    const d = make();
    d.update({ songTime: 1, playing: true, grid, audio: null });
    d.update({ songTime: T[2] + 20, playing: true, grid, audio: null });
    d.update({ songTime: T[0] - 6.1, playing: true, grid, audio: null });
    play(d, T[0] - 6, T[0] + 5, { level: lifting() });
    expect(d.getPayoffs().decision(cands[0].id)!.verdict).toBe('fired');
  });
});

describe('payoff: one big thing', () => {
  it('during the hit the payoff holds the big-move slot: runtime requests wait, then pass', () => {
    const d = make();
    play(d, T[0] - 1, T[0] + 0.2, { level: lifting() });
    expect(d.requestBigMove('decor', 1)).toBe(false);
  });
});

describe('payoff: build → gap → drop into a chorus (the demo\'s second chorus)', () => {
  it('commits big on the word (build + gap heard before), the drop confirms it, no double hit', () => {
    const script = [{ buildStart: T[1] - 8, silenceStart: T[1] - 0.5, dropAt: T[1], strength: 0.9 }];
    const d = make();
    const frames = play(d, T[1] - 10, T[1] + 4, { music: (t) => scriptedMusicAt(script, t) });
    const dec = d.getPayoffs().decision(cands[1].id)!;
    expect(dec.verdict).toBe('fired');
    expect(dec.s0).toBeGreaterThan(cands[1].prior * PAYOFF.LEARN.unknown + 0.15);
    expect(dec.strength).toBeGreaterThanOrEqual(0.8);
    const hit = frames.find((f) => payoffOf(f)?.phase === 'hit')!;
    expect(hit.time - T[1]).toBeLessThan(2 / FPS);
    expect(hit.music!.dropReaction).toBe('none');
    // one flash only: nothing flashes again after the first FLASH_SEC
    for (const f of frames) if (f.time > T[1] + FLASH_SEC + 0.02 && f.time < T[1] + 1) expect(f.flash).toBe(0);
  });
});
