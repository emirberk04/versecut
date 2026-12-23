import { describe, expect, it } from 'vitest';
import type { BeatGrid, CameraCueState, DirectorFrame, Plan, SongMood } from '../core/types';
import { BIG_MOVE_BUDGET, buildPlan } from '../plan/PlanBuilder';
import { CHORUS, SONG, makeLyrics, option } from '../plan/testHelpers';
import { BIG_MOVE_COOLDOWN_BEATS } from './bigMoves';
import {
  BIG_CAMERA_MOVES, CRASH_IMPACT_AT, beatPunch, buildCameraSchedule, cameraCuesAt, cameraStyleById, cameraStyleFor,
  cameraStyleIdFor, crashKick, moveLean, type BeatClock, type CameraSchedule, type CameraStyleId,
} from './cameraCues';
import { NEUTRAL_KIT, type StyleKit } from '../plan/styleKit';
import { Director } from './Director';
import { entranceSeconds, wordAppearTime } from './timeline';

const STYLE_IDS: CameraStyleId[] = ['ballad', 'groove', 'bounce', 'hype', 'heavy'];
const isBig = (id: string) => id === 'big';
const registry = {
  entrances: [option('a'), option('b'), option('c'), option('big', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero')],
};
const plainRegistry = { entrances: [option('a')], layouts: [option('center-hero')] };
// lines 4 s apart from t = 2; a two-line pause before the last chorus
const lyrics = makeLyrics([...SONG.slice(0, 20), '', '', ...CHORUS]);
// The Stage 3 tests in this file look at static lines; camera-led lines (Stage 3b) are tested in cameraFollow.test.ts.
const planFor = (seed: number, reg = registry) => buildPlan({ lyrics, seed, registry: reg, options: { forceCameraMode: 'static' } });
const textLinesOf = (plan: Plan) => plan.lyrics.lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);

function schedule(plan: Plan, style: CameraStyleId, beatSec = 0.5, beatLocked = true, kit?: StyleKit | null): CameraSchedule {
  return buildCameraSchedule({
    plan, textLines: textLinesOf(plan), beatSec, beatLocked, style: cameraStyleById(style),
    heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: isBig, kit,
  });
}

const kitOf = (w: Partial<StyleKit['weights']>): StyleKit => {
  const weights = { cinematic: 0.25, kinetic: 0.25, raw: 0.25, dreamy: 0.25, editorial: 0.25, neon: 0.25, ...w };
  const sorted = (Object.keys(weights) as (keyof typeof weights)[]).sort((a, b) => weights[b] - weights[a]);
  return { weights, primary: sorted[0], secondary: sorted[1] };
};

const mood = (over: Partial<SongMood>): SongMood => ({
  energy: 0.5, valence: 0, tempo: 120, mode: null, genres: [], motifs: [], confidence: 0.9, locked: true, ...over,
});
const MOODS = {
  slowMinorBallad: mood({ energy: 0.22, valence: -0.5, tempo: 68, mode: 'minor', genres: ['singer-songwriter'] }),
  highEnergyRap: mood({ energy: 0.8, valence: 0, tempo: 140, mode: 'minor', genres: ['hiphop'] }),
  electronic: mood({ energy: 0.72, valence: 0.1, tempo: 128, mode: 'minor', genres: ['electronic', 'dance'] }),
  happyPop: mood({ energy: 0.58, valence: 0.5, tempo: 118, mode: 'major', genres: ['pop'] }),
  metal: mood({ energy: 0.9, valence: -0.4, tempo: 160, mode: 'minor', genres: ['metal', 'rock'] }),
  darkRock: mood({ energy: 0.7, valence: -0.3, tempo: 130, mode: 'minor', genres: ['rock', 'alternative'] }),
  midIndie: mood({ energy: 0.5, valence: -0.1, tempo: 110, mode: 'minor', genres: ['indie'] }),
};

describe('camera style thresholds (10-song test)', () => {
  it('a quiet song is a ballad whatever its genre tag says; a ballad has no crash zoom', () => {
    for (const genres of [['pop'], ['alternative'], ['hiphop'], ['rock'], []]) {
      expect(cameraStyleIdFor(mood({ energy: 0.3, valence: 0.3, mode: 'major', genres })), genres.join()).toBe('ballad');
    }
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = schedule(planFor(seed), 'ballad');
      expect(s.cues.some((c) => c.id === 'crash-zoom'), `seed ${seed}`).toBe(false);
    }
  });

  it('rock gets heavy from a lower energy than the vague "alternative" tag; rap and dance get hype', () => {
    expect(cameraStyleIdFor(mood({ energy: 0.6, genres: ['rock'] }))).toBe('heavy');
    expect(cameraStyleIdFor(mood({ energy: 0.52, genres: ['metal', 'rock'] }))).toBe('heavy');
    expect(cameraStyleIdFor(mood({ energy: 0.6, genres: ['alternative'] }))).toBe('groove');
    expect(cameraStyleIdFor(mood({ energy: 0.75, genres: ['alternative'] }))).toBe('heavy');
    expect(cameraStyleIdFor(mood({ energy: 0.58, genres: ['hiphop'] }))).toBe('hype');
    expect(cameraStyleIdFor(mood({ energy: 0.7, genres: ['dance'] }))).toBe('hype');
    expect(cameraStyleIdFor(mood({ energy: 0.7, valence: 0.3, genres: ['pop'] }))).toBe('bounce');
    expect(cameraStyleIdFor(mood({ energy: 0.7, valence: -0.2, genres: ['pop'] }))).toBe('groove');
  });
});

describe('camera style from mood', () => {
  it('maps moods to camera languages', () => {
    expect(cameraStyleIdFor(null)).toBe('groove');
    expect(cameraStyleIdFor(MOODS.slowMinorBallad)).toBe('ballad');
    expect(cameraStyleIdFor(MOODS.highEnergyRap)).toBe('hype');
    expect(cameraStyleIdFor(MOODS.electronic)).toBe('hype');
    expect(cameraStyleIdFor(MOODS.happyPop)).toBe('bounce');
    expect(cameraStyleIdFor(MOODS.metal)).toBe('heavy');
    expect(cameraStyleIdFor(MOODS.darkRock)).toBe('heavy');
    expect(cameraStyleIdFor(MOODS.midIndie)).toBe('groove');
    // a quiet song is a ballad whatever its genre; anything very energetic is at least hype
    expect(cameraStyleIdFor(mood({ energy: 0.3, genres: ['hiphop'] }))).toBe('ballad');
    expect(cameraStyleIdFor(mood({ energy: 0.85, genres: ['country'] }))).toBe('hype');
    expect(cameraStyleIdFor(mood({ energy: 0.5, valence: 0.4, mode: 'major', genres: ['country'] }))).toBe('bounce');
  });

  it('handheld is always there and grows with energy', () => {
    const calm = cameraStyleFor(MOODS.slowMinorBallad);
    const wild = cameraStyleFor(MOODS.highEnergyRap);
    expect(calm.handheld).toBeGreaterThan(0);
    expect(wild.handheld).toBeGreaterThan(calm.handheld * 2);
    expect(cameraStyleFor(mood({ energy: 0.95, genres: ['hiphop'] })).handheld).toBeGreaterThan(wild.handheld);
  });
});

describe('camera schedule', () => {
  it('is deterministic and differs per song seed', () => {
    for (const id of STYLE_IDS) {
      expect(schedule(planFor(5), id)).toEqual(schedule(planFor(5), id));
    }
    const a = JSON.stringify(schedule(planFor(5), 'hype').cues);
    const b = JSON.stringify(schedule(planFor(6), 'hype').cues);
    expect(a).not.toBe(b);
  });

  it('big cues respect the block budget (shared with big text entrances) and the cooldown', () => {
    let bigTotal = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planFor(seed);
      for (const id of STYLE_IDS) {
        for (const beatSec of [0.4, 0.5, 0.75]) {
          const s = schedule(plan, id, beatSec);
          const big = s.cues.filter((c) => c.big);
          bigTotal += big.length;
          for (const c of big) expect(BIG_CAMERA_MOVES).toContain(c.id);
          for (const c of s.cues) if (BIG_CAMERA_MOVES.includes(c.id)) expect(c.big).toBe(true);
          // budget per block
          const perBlock = new Map<number, number>();
          for (const pl of plan.lines) if (isBig(pl.heroEntrance.id)) perBlock.set(pl.blockIndex, (perBlock.get(pl.blockIndex) ?? 0) + 1);
          for (const c of big) perBlock.set(c.blockIndex, (perBlock.get(c.blockIndex) ?? 0) + 1);
          for (const [block, count] of perBlock) {
            const section = plan.lines.find((l) => l.blockIndex === block)!.section;
            expect(count, `seed ${seed} ${id} block ${block}`).toBeLessThanOrEqual(BIG_MOVE_BUDGET[section]);
          }
          // cooldown between big camera cues (also across blocks)
          for (let i = 1; i < big.length; i++) {
            expect(big[i].start - (big[i - 1].start + big[i - 1].duration)).toBeGreaterThanOrEqual(BIG_MOVE_COOLDOWN_BEATS * beatSec - 1e-9);
          }
        }
      }
    }
    expect(bigTotal).toBeGreaterThan(200); // the rules above are not satisfied by scheduling nothing
  });

  it('no big camera cue runs during (or within the cooldown of) a big text entrance', () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planFor(seed);
      const beatSec = 0.5;
      const windows = plan.lines.filter((pl) => isBig(pl.heroEntrance.id)).map((pl) => {
        const hero = plan.lyrics.lines[pl.lineIndex].words[pl.heroWordIndex];
        const start = wordAppearTime(hero);
        return { start, end: start + entranceSeconds(pl.heroEntrance.durationBeats, beatSec), line: pl.lineIndex };
      });
      for (const id of STYLE_IDS) {
        for (const c of schedule(plan, id, beatSec).cues.filter((x) => x.big)) {
          for (const w of windows) {
            checked++;
            const overlap = c.start < w.end + BIG_MOVE_COOLDOWN_BEATS * beatSec && c.start + c.duration > w.start - BIG_MOVE_COOLDOWN_BEATS * beatSec;
            expect(overlap, `seed ${seed} ${id} ${c.id}@${c.start} vs text line ${w.line}`).toBe(false);
          }
          // and never a crash zoom on a line whose own hero entrance is big
          expect(isBig(plan.lines[c.lineIndex].heroEntrance.id) && c.id === 'crash-zoom').toBe(false);
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('every crash zoom has an anticipation pull-back right before it and a trauma kick', () => {
    let crashes = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = schedule(planFor(seed), 'hype');
      for (const crash of s.cues.filter((c) => c.id === 'crash-zoom')) {
        crashes++;
        const ant = s.cues.filter((c) => c.reason === 'anticipation' && Math.abs(c.start + c.duration - crash.start) < 1e-9);
        expect(ant).toHaveLength(1);
        expect(ant[0]).toMatchObject({ id: 'pull-back', big: false, lineIndex: crash.lineIndex });
        expect(ant[0].duration).toBeLessThanOrEqual(0.4);
        expect(ant[0].intensity).toBeLessThan(crash.intensity / 2);
        // nothing else small overlaps the anticipation or the crash on that line
        for (const c of s.cues) {
          if (c === crash || c === ant[0] || c.id === 'pull-back' && c.start + c.duration <= ant[0].start + 1e-9) continue;
          const overlaps = c.start < crash.start + crash.duration && c.start + c.duration > ant[0].start;
          if (overlaps) expect(c.lineIndex).not.toBe(crash.lineIndex);
        }
        const impact = crash.start + CRASH_IMPACT_AT * crash.duration;
        expect(s.kicks.some((k) => Math.abs(k.time - impact) < 1e-9 && k.amount === crashKick(crash.intensity))).toBe(true);
      }
      // crash zooms sit on a chorus hero word
      for (const crash of s.cues.filter((c) => c.id === 'crash-zoom')) {
        const pl = s.lines.find((l) => l.lineIndex === crash.lineIndex)!.plan;
        expect(pl.section).toBe('chorus');
        expect(crash.start).toBeCloseTo(wordAppearTime(lyrics.lines[pl.lineIndex].words[pl.heroWordIndex]), 9);
      }
    }
    expect(crashes).toBeGreaterThan(10);
  });

  it('push-ins cover lines, pull-backs start where a line leaves; breaths always get one', () => {
    const s = schedule(planFor(3, plainRegistry), 'ballad');
    const byLine = new Map(s.lines.map((l) => [l.lineIndex, l]));
    for (const c of s.cues) {
      const l = byLine.get(c.lineIndex)!;
      expect(c.duration).toBeGreaterThan(0);
      if (c.id === 'push-in') {
        expect(c.start).toBeGreaterThanOrEqual(l.tl.appear - 1e-9);
        expect(c.start + c.duration).toBeLessThanOrEqual(l.tl.exitStart + 1e-9);
      }
      if (c.id === 'pull-back' && c.reason !== 'anticipation') expect(c.start).toBeCloseTo(l.tl.exitStart, 9);
    }
    // package 11C: the single-light block and the title-drop line are locked off (no cue at all) …
    const locked = (x: CameraSchedule['lines'][number]) => x.plan.blockIndex === s.moments.light?.blockIndex || x.lineIndex === s.moments.titleDrop?.lineIndex;
    for (const l of s.lines.filter((x) => x.tl.breathAfter && locked(x))) expect(s.cues.some((c) => c.lineIndex === l.lineIndex)).toBe(false);
    for (const l of s.lines.filter((x) => x.tl.breathAfter && !locked(x))) {
      // … and a wide reveal at a block's end is that breath's pull-out
      expect(s.cues.some((c) => c.lineIndex === l.lineIndex
        && ((c.id === 'pull-back' && c.reason === 'breath') || c.id === 'wide-reveal' || c.id === 'ascension'))).toBe(true);
    }
    expect(s.lines.some((l) => l.tl.breathAfter)).toBe(true);
  });

  it('the mood changes the cue mix', () => {
    const clock: BeatClock = { phaseSec: 0, beatSec: 0.5, bpm: 120 };
    const totals = Object.fromEntries(STYLE_IDS.map((id) => [id, { punch: 0, versePunch: 0, push: 0, whip: 0, roll: 0, crash: 0, big: 0, slow: 0 }]));
    for (let seed = 1; seed <= 30; seed++) {
      const plan = planFor(seed, plainRegistry);
      for (const id of STYLE_IDS) {
        const s = schedule(plan, id);
        const t = totals[id];
        for (const c of s.cues) {
          if (c.id === 'push-in') t.push++;
          if (c.id === 'whip-pan') t.whip++;
          if (c.id === 'roll') t.roll++;
          if (c.id === 'crash-zoom') t.crash++;
          if (c.big) t.big++;
          // package 11C: the carousel / wide reveal are big (budget) but slow: a ballad's own big moves
          if (c.id === 'carousel' || c.id === 'wide-reveal') t.slow++;
        }
        for (let k = 0; k < 220; k++) {
          const p = beatPunch(s, clock, k);
          if (!p) continue;
          t.punch++;
          if (plan.lines[p.lineIndex].section === 'verse') t.versePunch++;
        }
      }
    }
    const { ballad, groove, bounce, hype, heavy } = totals;
    // slow minor ballad: push-in / pull-back, (almost) no punches, no whips, rare rolls, few big moves
    expect(ballad.whip).toBe(0);
    expect(ballad.versePunch).toBe(0);
    expect(ballad.punch).toBeLessThan(groove.punch / 2);
    expect(ballad.push).toBeGreaterThan(groove.push);
    expect(ballad.push).toBeGreaterThan(hype.push * 2);
    expect(ballad.roll).toBeLessThan(groove.roll);
    expect(ballad.big - ballad.slow).toBeLessThan((hype.big - hype.slow) / 2);
    expect(ballad.big).toBeLessThan(hype.big * 0.6);
    // high-energy rap / electronic: frequent punches (also in verses), whips, crash zooms
    expect(hype.punch).toBeGreaterThan(groove.punch * 1.5);
    expect(hype.versePunch).toBeGreaterThan(0);
    expect(groove.versePunch).toBe(0);
    expect(hype.whip).toBeGreaterThan(groove.whip * 2);
    expect(hype.crash).toBeGreaterThan(groove.crash);
    expect(hype.crash).toBeGreaterThan(ballad.crash * 2);
    // happy pop: punches on every chorus beat, more rolls than a neutral song
    expect(bounce.punch).toBeGreaterThan(groove.punch);
    expect(bounce.roll).toBeGreaterThan(groove.roll);
    // heavy: rolls rather than whips, compared with hype
    expect(heavy.roll).toBeGreaterThan(hype.roll);
    expect(heavy.whip).toBeLessThan(hype.whip);
  });
});

describe('beat punches', () => {
  const plan = planFor(9, plainRegistry);
  const clock: BeatClock = { phaseSec: 0.1, beatSec: 0.5, bpm: 120 };
  const sectionAt = (s: CameraSchedule, t: number) => s.lines.find((l) => l.tl.appear <= t && t < l.tl.exitEnd)?.plan.section ?? null;

  it('follow the rule of the section and never fall into a breath or a big cue', () => {
    for (const id of STYLE_IDS) {
      const s = schedule(plan, id);
      const style = cameraStyleById(id);
      for (let k = -4; k < 240; k++) {
        const tb = clock.phaseSec + k * clock.beatSec;
        const p = beatPunch(s, clock, k);
        const section = sectionAt(s, tb);
        if (!p) continue;
        expect(p.start).toBeCloseTo(tb, 9);
        expect(p.duration).toBeLessThanOrEqual(0.3);
        expect(p.id).toBe('zoom-punch');
        expect(section).not.toBeNull(); // not in a breath
        const rule = section === 'chorus' ? style.punchChorus : style.punchVerse;
        const lastChorus = s.lines.find((l) => l.tl.appear <= tb && tb < l.tl.exitEnd)!.plan.flags.isLastChorus;
        const every = (lastChorus && style.punchLastChorus ? style.punchLastChorus : rule).every;
        expect(every).toBeGreaterThan(0);
        expect(((k % every) + every) % every).toBe(0);
        for (const q of s.quiet) expect(tb < q.end && tb + p.duration > q.start).toBe(false);
      }
    }
  });

  it('chorus punches are stronger in high-energy styles; bounce alternates in / out', () => {
    const chorusBeats = (id: CameraStyleId) => {
      const s = schedule(plan, id);
      const out = [];
      for (let k = 0; k < 240; k++) {
        const p = beatPunch(s, clock, k);
        if (p && plan.lines[p.lineIndex].section === 'chorus' && !plan.lines[p.lineIndex].flags.isLastChorus) out.push({ k, p });
      }
      return out;
    };
    const hype = chorusBeats('hype');
    const groove = chorusBeats('groove');
    const bounce = chorusBeats('bounce');
    // package 22: punches are the snare's: every one on a back-beat, whichever parity it has
    expect(hype.length).toBeGreaterThan(groove.length * 0.7);
    expect(hype.every((x) => x.k % 2 === 0)).toBe(true);
    const odd = schedule(plan, 'hype');
    for (let k = 0; k < 240; k++) if (k % 2 === 0) expect(beatPunch(odd, { ...clock, backbeat: 1 }, k)).toBeNull();
    expect(Math.min(...hype.map((x) => x.p.intensity))).toBeGreaterThan(Math.max(...groove.map((x) => x.p.intensity)));
    expect(groove.every((x) => x.k % 2 === 0)).toBe(true);
    expect(groove.every((x) => x.p.sign === 1)).toBe(true);
    for (const { k, p } of bounce) expect(p.sign).toBe(k % 4 === 0 ? 1 : -1);
    expect(bounce.some((x) => x.p.sign === -1)).toBe(true);
  });

  it('fast songs punch half as often', () => {
    const s = schedule(plan, 'hype', 0.375);
    const count = (bpm: number) => {
      let n = 0;
      for (let k = 0; k < 300; k++) if (beatPunch(s, { phaseSec: 0, beatSec: 0.375, bpm }, k)) n++;
      return n;
    };
    expect(count(160)).toBeLessThan(count(149) * 0.6);
    expect(count(160)).toBeGreaterThan(0);
  });

  it('without a beat grid punches fall back to line starts / hero hits', () => {
    const locked = schedule(plan, 'hype', 0.5, true);
    const free = schedule(plan, 'hype', 0.5, false);
    expect(locked.cues.some((c) => c.id === 'zoom-punch')).toBe(false);
    const punches = free.cues.filter((c) => c.id === 'zoom-punch');
    expect(punches.length).toBeGreaterThan(10);
    for (const p of punches) {
      expect(['line', 'hero']).toContain(p.reason);
      const l = free.lines.find((x) => x.lineIndex === p.lineIndex)!;
      const hero = lyrics.lines[p.lineIndex].words[l.plan.heroWordIndex];
      expect([l.tl.appear, wordAppearTime(hero)].some((t) => Math.abs(t - p.start) < 1e-9)).toBe(true);
      for (const q of free.quiet) expect(p.start < q.end && p.start + p.duration > q.start).toBe(false);
    }
    // a ballad has nothing to fall back to outside its last chorus
    expect(schedule(plan, 'ballad', 0.5, false).cues.filter((c) => c.id === 'zoom-punch').every((c) => plan.lines[c.lineIndex].flags.isLastChorus)).toBe(true);
    // everything else is the same schedule (step zooms count beats: only with a locked grid)
    expect(free.cues.filter((c) => c.id !== 'zoom-punch')).toEqual(locked.cues.filter((c) => c.id !== 'step-zoom'));
    expect(free.cues.some((c) => c.id === 'step-zoom')).toBe(false);
  });

  it('cameraCuesAt: handheld first, progress from the song time, nothing accumulated', () => {
    const s = schedule(plan, 'hype');
    const crash = s.cues.find((c) => c.id === 'crash-zoom')!;
    const mid = crash.start + crash.duration / 2;
    const at = cameraCuesAt(s, mid, clock);
    expect(at.cues[0]).toMatchObject({ id: 'handheld', big: false, progress: 0 });
    const c = at.cues.find((x) => x.id === 'crash-zoom')!;
    expect(c.progress).toBeCloseTo(0.5, 9);
    expect(c.big).toBe(true);
    expect(at.cues.filter((x) => x.big)).toHaveLength(1);
    expect(at.cues.some((x) => x.id === 'zoom-punch')).toBe(false);
    expect(at.claims[at.claims.length - 1]).toMatchObject({ owner: 'camera', start: crash.start, end: crash.start + crash.duration });
    expect(at.trauma).toBeGreaterThan(0.2);
    // before the impact there is no kick yet; long after it has decayed
    expect(cameraCuesAt(s, crash.start + 0.01, clock).trauma).toBe(0);
    expect(cameraCuesAt(s, crash.start + 3, clock).trauma).toBe(0);
    // same answer whatever was asked before
    expect(cameraCuesAt(s, mid, clock)).toEqual(at);
    for (const cue of cameraCuesAt(s, 30.3, clock).cues) {
      expect(cue.progress).toBeGreaterThanOrEqual(0);
      expect(cue.progress).toBeLessThanOrEqual(1);
      expect(cue.intensity).toBeGreaterThan(0);
      expect(cue.intensity).toBeLessThanOrEqual(1);
    }
  });
});

describe('Director: frame.camera / frame.mood', () => {
  const plan = planFor(21);
  const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 100 };
  const make = (m: SongMood | null = MOODS.highEnergyRap, p: Plan = plan) => {
    const d = new Director({ isBigEntrance: isBig });
    d.setPlan(p);
    return { d, at: (songTime: number, g: BeatGrid | null = grid, mm: SongMood | null = m) => d.update({ songTime, playing: true, grid: g, audio: null, mood: mm }) };
  };
  const cam = (f: DirectorFrame) => JSON.stringify({ camera: f.camera, trauma: f.trauma, big: f.bigMove });
  const ids = (cs: CameraCueState[]) => cs.map((c) => c.id);

  it('passes the mood through and always has the handheld cue', () => {
    const { at } = make();
    const f = at(1);
    expect(f.mood).toBe(MOODS.highEnergyRap);
    expect(f.camera[0].id).toBe('handheld');
    const none = new Director();
    const g = none.update({ songTime: 3, playing: true, grid: null, audio: null });
    expect(g.mood).toBeNull();
    expect(ids(g.camera)).toEqual(['handheld']);
    // no plan but a beat: hype punches on the back-beat (default: 2 and 4), groove (no mood) none
    const beat = none.update({ songTime: 4.61, playing: true, grid, audio: null, mood: MOODS.highEnergyRap });
    expect(ids(beat.camera)).toEqual(['handheld', 'zoom-punch']);
    const d2 = new Director();
    expect(ids(d2.update({ songTime: 4.11, playing: true, grid, audio: null }).camera)).toEqual(['handheld']);
  });

  it('is deterministic and seek-safe: any path to a time gives the same cues', () => {
    // reference: played through at 60 fps (no jumps), every frame recorded
    const times: number[] = [];
    for (let k = 0; k < 110 * 60; k++) times.push(k / 60);
    const ref = new Map<number, string>();
    {
      const { at } = make();
      for (const t of times) {
        const f = at(t);
        if (t > 0) expect(f.jumped).toBe(false);
        ref.set(t, cam(f));
      }
    }
    // second director, same order → identical
    const again = make();
    for (const t of times) expect(cam(again.at(t))).toBe(ref.get(t));
    // backwards, and random jumps on one more director
    const back = make();
    for (const t of times.filter((_, k) => k % 7 === 0).reverse()) expect(cam(back.at(t)), `t=${t}`).toBe(ref.get(t));
    const jump = make();
    let h = 12345;
    for (let i = 0; i < 600; i++) {
      h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      const t = times[(h >>> 8) % times.length];
      expect(cam(jump.at(t)), `t=${t}`).toBe(ref.get(t));
    }
    // and the cues are not trivial
    const seen = new Set<string>();
    for (const t of times) for (const c of JSON.parse(ref.get(t)!).camera) seen.add(c.id);
    for (const id of ['handheld', 'zoom-punch', 'push-in', 'pull-back', 'crash-zoom']) expect(seen, id).toContain(id);
  });

  it('big camera cues hold the big-move slot, use the budget and add trauma', () => {
    const { d, at } = make();
    at(0);
    const crash = d.getCameraSchedule()!.cues.find((c) => c.id === 'crash-zoom')!;
    const block = crash.blockIndex;
    const blockStart = d.getCameraSchedule()!.lines.find((l) => l.plan.blockIndex === block)!.tl.appear;
    const before = at(Math.max(blockStart, crash.start - 0.45) );
    const during = at(crash.start + crash.duration * 0.6);
    expect(during.camera.some((c) => c.id === 'crash-zoom' && c.big)).toBe(true);
    expect(during.bigMove.owner).toBe('camera');
    expect(during.bigMove.remaining).toBe(before.bigMove.remaining - 1);
    expect(during.bigMove.cooldownUntil).toBeCloseTo(crash.start + crash.duration + BIG_MOVE_COOLDOWN_BEATS * 0.5, 6);
    expect(during.trauma).toBeGreaterThanOrEqual(crashKick(crash.intensity) - 1.6 * crash.duration * 0.25 - 1e-9);
    expect(during.shake.x !== 0 || during.shake.y !== 0).toBe(true);
    // the text layer (or anyone else) cannot start a big move meanwhile
    expect(d.requestBigMove('decor', 0.5)).toBe(false);
    // the anticipation comes first, as a small pull-back, with no big owner yet
    const ant = at(crash.start - 0.05);
    expect(ant.camera.some((c) => c.id === 'pull-back' && c.reason === 'anticipation')).toBe(true);
    expect(ant.camera.some((c) => c.big)).toBe(false);
    const after = at(crash.start + crash.duration + 0.01);
    expect(after.bigMove.owner).toBeNull();
  });

  it('never shows a big camera cue while a big text entrance runs, and at most one big cue at a time', () => {
    let bigFrames = 0;
    for (const m of [MOODS.highEnergyRap, MOODS.happyPop, MOODS.metal]) {
      for (const seed of [3, 8, 21, 34]) {
        const p = planFor(seed);
        const d = new Director({ isBigEntrance: isBig });
        d.setPlan(p);
        for (let t = 0; t < 110; t += 1 / 30) {
          const f = d.update({ songTime: t, playing: true, grid, audio: null, mood: m });
          const big = f.camera.filter((c) => c.big);
          expect(big.length).toBeLessThanOrEqual(1);
          if (big.length === 0) continue;
          bigFrames++;
          for (const l of f.lines) {
            const hero = l.words[l.heroWordIndex];
            const textBigRunning = isBig(l.plan.heroEntrance.id) && hero.visible && hero.enterProgress < 1;
            expect(textBigRunning, `seed ${seed} t=${t}`).toBe(false);
          }
          expect(f.bigMove.owner).toBe('camera');
        }
      }
    }
    expect(bigFrames).toBeGreaterThan(50);
  });

  it('the mood picks the camera language, and it is latched once the mood is confident', () => {
    // (the kit may turn it into `still` / `oner`: moments.test.ts)
    const neutral = { ...plan, styleKit: undefined };
    const count = (m: SongMood | null) => {
      const { at } = make(m, neutral);
      const n: Record<string, number> = {};
      let prev = new Set<string>();
      for (let t = 0; t < 110; t += 1 / 30) {
        const now = new Set<string>();
        for (const c of at(t).camera) {
          const key = `${c.id}@${c.start}`;
          now.add(key);
          if (!prev.has(key)) n[c.id] = (n[c.id] ?? 0) + 1;
        }
        prev = now;
      }
      return n;
    };
    const ballad = count(MOODS.slowMinorBallad);
    const rap = count(MOODS.highEnergyRap);
    const pop = count(MOODS.happyPop);
    expect(ballad['whip-pan'] ?? 0).toBe(0);
    expect(ballad['push-in']).toBeGreaterThan((rap['push-in'] ?? 0) * 2);
    expect(rap['zoom-punch']).toBeGreaterThan((ballad['zoom-punch'] ?? 0) * 5);
    expect(pop['zoom-punch']).toBeGreaterThan((ballad['zoom-punch'] ?? 0) * 3);
    expect((rap['crash-zoom'] ?? 0) + (rap['whip-pan'] ?? 0)).toBeGreaterThan((ballad['crash-zoom'] ?? 0) + (ballad['whip-pan'] ?? 0));

    // latch: an unconfident mood is followed, a confident one sticks for the song
    const { d, at } = make(null, neutral);
    const unsure = { ...MOODS.slowMinorBallad, confidence: 0.3, locked: false };
    at(1, grid, unsure);
    expect(d.cameraStyle().id).toBe('ballad');
    at(1.1, grid, { ...MOODS.happyPop, confidence: 0.4, locked: false });
    expect(d.cameraStyle().id).toBe('bounce');
    at(1.2, grid, MOODS.highEnergyRap);
    expect(d.cameraStyle().id).toBe('hype');
    at(1.3, grid, MOODS.slowMinorBallad);
    expect(d.cameraStyle().id).toBe('hype');
    // a new plan (new song) releases the latch; a forced style wins over everything
    d.setPlan(neutral);
    at(1, grid, MOODS.slowMinorBallad);
    expect(d.cameraStyle().id).toBe('ballad');
    d.setCameraStyle(cameraStyleById('heavy'));
    expect(at(1.1, grid, MOODS.slowMinorBallad).camera[0].intensity).toBe(cameraStyleById('heavy').handheld);
  });

  it('without a locked grid the cues are line-based only', () => {
    const { at } = make();
    const seen = new Map<string, Set<string>>();
    for (let t = 0; t < 110; t += 1 / 30) {
      for (const c of at(t, null).camera) {
        if (!seen.has(c.id)) seen.set(c.id, new Set());
        seen.get(c.id)!.add(c.reason ?? '');
      }
    }
    // 'payoff': the focused punch of a payoff hit (package 3, planned from the lyrics — no grid needed)
    expect([...seen.get('zoom-punch')!].filter((r) => r !== 'payoff').sort()).toEqual(['hero', 'line']);
    expect(seen.has('push-in')).toBe(true);
    expect(seen.has('crash-zoom')).toBe(true);
  });
});

describe('Stage 6: the new moves in the schedule and the style-kit lean', () => {
  const NEW = ['arc', 'drift', 'boom', 'dolly-zoom', 'step-zoom', 'dutch-in', 'rack-focus'];

  it('a neutral kit leans nothing; an on-family move is favoured, an off-family one damped', () => {
    for (const id of [...NEW, 'push-in', 'whip-pan', 'roll']) expect(moveLean(NEUTRAL_KIT, id)).toBeCloseTo(1, 9);
    expect(moveLean(null, 'arc')).toBe(1);
    const dreamy = kitOf({ dreamy: 1, cinematic: 0.6 });
    expect(moveLean(dreamy, 'drift')).toBeGreaterThan(1.3);
    expect(moveLean(dreamy, 'step-zoom')).toBeLessThan(0.9);
  });

  it('every new move shows up in real schedules (across styles / seeds) and stays non-big except the dolly zoom', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const plan = planFor(seed, plainRegistry);
      for (const id of STYLE_IDS) {
        for (const c of schedule(plan, id, 0.5, true, NEUTRAL_KIT).cues) {
          if (!NEW.includes(c.id)) continue;
          seen.add(c.id);
          expect(c.big, c.id).toBe(c.id === 'dolly-zoom');
          expect(c.duration, c.id).toBeGreaterThan(0.3);
        }
      }
    }
    expect([...seen].sort()).toEqual([...NEW].sort());
  });

  it('two songs with the same energy move differently by kit: dreamy floats and racks, raw cants and steps', () => {
    const dreamy = kitOf({ dreamy: 1, cinematic: 0.7, editorial: 0.5 });
    const raw = kitOf({ raw: 1, kinetic: 0.6, neon: 0.5 });
    const count = (kit: StyleKit, ids: string[]) => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const plan = planFor(seed, plainRegistry);
        n += schedule(plan, 'groove', 0.5, true, kit).cues.filter((c) => ids.includes(c.id)).length;
      }
      return n;
    };
    const soft = ['arc', 'drift', 'rack-focus'];
    const hard = ['dutch-in', 'step-zoom', 'whip-pan'];
    expect(count(dreamy, soft)).toBeGreaterThan(count(raw, soft) * 1.5);
    expect(count(raw, hard)).toBeGreaterThan(count(dreamy, hard) * 1.5);
  });

  it('a dolly zoom builds into a block that opens without a crash zoom and silences the punches', () => {
    let found = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planFor(seed, plainRegistry);
      const s = schedule(plan, 'heavy', 0.5, true, kitOf({ cinematic: 1, raw: 0.8 }));
      for (const d of s.cues.filter((c) => c.id === 'dolly-zoom')) {
        found++;
        const k = s.lines.findIndex((l) => l.lineIndex === d.lineIndex);
        const next = s.lines[k + 1];
        expect(next.plan.blockIndex).not.toBe(s.lines[k].plan.blockIndex);
        expect(d.start + d.duration).toBeLessThanOrEqual(next.tl.appear + 1e-9);
        expect(s.cues.some((c) => c.id === 'crash-zoom' && c.lineIndex === next.lineIndex)).toBe(false);
        expect(s.quiet.some((q) => q.start <= d.start && q.end >= d.start + d.duration)).toBe(true);
      }
    }
    expect(found).toBeGreaterThan(0);
  });
});
