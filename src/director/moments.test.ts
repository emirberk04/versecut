// Package 11C — director moments: blackout beats, breath blackouts, the single light, the title
// drop and the freeze frame; the `still` / `oner` camera languages. Invented lines only.
import { describe, expect, it } from 'vitest';
import type { BeatGrid, DirectorFrame, LyricsResult, Plan, SongMood } from '../core/types';
import { buildPlan } from '../plan/PlanBuilder';
import { AUTO_STYLE } from '../plan/profile';
import { CHORUS, VERSE_A, VERSE_B, VERSE_C, makeLyrics, option } from '../plan/testHelpers';
import { NEUTRAL_KIT, type StyleKit } from '../plan/styleKit';
import {
  buildCameraSchedule, cameraStyleById, cameraStyleIdFor, forcedLanguage, kitLanguage, type CameraSchedule, type CameraStyleId,
} from './cameraCues';
import { Director } from './Director';
import { FLASH_LIMIT } from './flashGovernor';
import { MOMENTS, PictureClock, blackoutAt, freezeTime, lightAt, resumeOnset, titleDropAt } from './moments';
import type { SongMusicEvents } from './musicState';

const registry = { entrances: [option('a')], layouts: [option('center-hero')] };
const STYLES: CameraStyleId[] = ['ballad', 'groove', 'bounce', 'hype', 'heavy', 'still', 'oner'];
const BRIDGE = ['Who is calling from the water', 'Only silence, only stone', 'Turn the lantern to the harbour', 'Nobody sails here alone'];

/** words over the first 2.4 s of a 4 s line: every line change leaves ~1.6 s */
function song(): LyricsResult {
  const l = makeLyrics([...VERSE_A, ...CHORUS, ...VERSE_B, ...CHORUS, ...BRIDGE, ...CHORUS, ...VERSE_C.slice(0, 2)]);
  for (const line of l.lines) {
    const n = line.words.length;
    line.words.forEach((w, i) => { w.start = line.start + (2.4 * i) / n; w.end = line.start + (2.4 * (i + 1)) / n; });
  }
  return l;
}
const lyrics = song();
const planFor = (seed: number, title?: string, options = {}): Plan =>
  buildPlan({ lyrics, seed, registry, title, options: { forceCameraMode: 'static', ...options } });
const textLines = lyrics.lines.map((_, i) => i);
const schedule = (plan: Plan, style: CameraStyleId, kit: StyleKit | null = null, beatSec = 0.5, forceMoment?: string): CameraSchedule =>
  buildCameraSchedule({
    plan, textLines, beatSec, beatLocked: true, style: cameraStyleById(style), kit, forceMoment,
    heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: () => false,
  });
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe('blackout beat', () => {
  it('never covers a sung word, is short, opens with the new section, ≤ 2 per song and ≥ 30 s apart', () => {
    let seen = 0;
    for (const seed of SEEDS) for (const style of STYLES) {
      const plan = planFor(seed);
      const s = schedule(plan, style);
      const beats = s.moments.blackouts.filter((b) => b.kind === 'beat');
      expect(beats.length).toBeLessThanOrEqual(MOMENTS.BLACKOUT.maxPerSong);
      beats.forEach((b, i) => {
        seen++;
        expect(b.open - b.start).toBeGreaterThanOrEqual(MOMENTS.BLACKOUT.sec[0] - 1e-9);
        expect(b.open - b.start).toBeLessThanOrEqual(MOMENTS.BLACKOUT.sec[1] + 1e-9);
        if (i) expect(b.open - beats[i - 1].open).toBeGreaterThanOrEqual(MOMENTS.BLACKOUT.minApartSec);
        const first = lyrics.lines[b.lineIndex].words[0].start;
        expect(first - b.open).toBeCloseTo(0.045, 6);
        expect(plan.lines[b.lineIndex].blockIndex).not.toBe(plan.lines[b.lineIndex - 1].blockIndex);
        // a big move of its block, and the camera keeps its own away from it
        for (const c of s.claims) if (c.owner !== 'director') expect(c.start >= b.open || c.end <= b.start).toBe(true);
        expect(s.claims.some((c) => c.owner === 'director' && c.start === b.start)).toBe(true);
      });
      for (const b of s.moments.blackouts) {
        for (const l of lyrics.lines) for (const w of l.words) expect(w.start < b.open && w.end > b.start, `seed ${seed} ${style} "${w.text}"`).toBe(false);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('is a hard cut both ways and pure in the song time', () => {
    const plan = SEEDS.map((x) => planFor(x)).find((p) => schedule(p, 'still').moments.blackouts.some((b) => b.kind === 'beat'))!;
    const m = schedule(plan, 'still').moments;
    const b = m.blackouts.find((x) => x.kind === 'beat')!;
    expect(blackoutAt(m, b.start - 1e-3).level).toBe(0);
    expect(blackoutAt(m, b.start).level).toBe(1);
    expect(blackoutAt(m, b.open - 1e-3).level).toBe(1);
    expect(blackoutAt(m, b.open).level).toBe(0);
    expect(schedule(plan, 'still').moments).toEqual(m);
  });

  it('calm mode plans none', () => {
    for (const seed of SEEDS) {
      const plan = planFor(seed, undefined, { style: { ...AUTO_STYLE, calm: true } });
      for (const st of STYLES) expect(schedule(plan, st).moments.blackouts.filter((b) => b.kind === 'beat')).toHaveLength(0);
    }
  });

  it('`&moment=` forces / removes the moments', () => {
    const plan = planFor(3);
    expect(schedule(plan, 'groove', null, 0.5, 'blackout').moments.blackouts.length).toBeGreaterThan(2);
    expect(schedule(plan, 'groove', null, 0.5, 'light').moments.light).not.toBeNull();
    expect(schedule(plan, 'still', null, 0.5, 'off').moments).toEqual({ blackouts: [], light: null, titleDrop: null });
  });
});

describe('breath blackout', () => {
  const l = song();
  // the second verse starts 5 s later: a 6.6 s breath after the first chorus (no instrumental at 100 bpm: 4 bars = 9.6 s)
  l.lines.forEach((line, i) => { if (i >= 8) { line.start += 5; line.end += 5; for (const w of line.words) { w.start += 5; w.end += 5; } } });
  const at = (style: CameraStyleId) => {
    const plan = buildPlan({ lyrics: l, seed: 5, registry, options: { forceCameraMode: 'static' } });
    return buildCameraSchedule({
      plan, textLines, beatSec: 0.6, beatLocked: true, style: cameraStyleById(style), kit: null,
      heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: () => false,
    });
  };
  it('only in the locked-off language: falls after the line has left, open again before the next one appears', () => {
    expect(at('groove').moments.blackouts.some((b) => b.kind === 'breath')).toBe(false);
    const s = at('still');
    const b = s.moments.blackouts.find((x) => x.kind === 'breath')!;
    expect(b.lineIndex).toBe(8);
    expect(b.start).toBeGreaterThanOrEqual(s.lines[7].tl.exitEnd - 1e-9);
    expect(b.open).toBeLessThanOrEqual(s.lines[8].tl.appear + 1e-9);
    let prev = 0;
    for (let t = b.start; t < b.dark; t += 0.02) { const v = blackoutAt(s.moments, t).level; expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
    expect(blackoutAt(s.moments, (b.dark + b.openStart) / 2).level).toBe(1);
  });
});

describe('single light', () => {
  const s = schedule(planFor(2), 'ballad', null, 0.5, 'light');
  const m = s.moments;
  it('one block, the break; the camera is locked off in it', () => {
    expect(m.light!.lines).toEqual([16, 17, 18, 19]);
    for (const c of s.cues) expect(m.light!.lines).not.toContain(c.lineIndex);
    for (const x of s.lines) if (m.light!.lines.includes(x.lineIndex)) expect(x.mode).toBe('static');
  });
  it('is (nearly) on every word when it is sung', () => {
    for (const i of m.light!.lines) for (const [w, word] of lyrics.lines[i].words.entries()) {
      const l = lightAt(m, word.start)!;
      expect(l.target!.lineIndex).toBe(i);
      expect(w >= l.target!.wordIndex && w <= (l.target!.toWordIndex ?? l.target!.wordIndex), `${i}:${w}`).toBe(true);
      expect((word.start - l.since) / l.travelSec).toBeGreaterThan(0.6);
    }
    expect(lightAt(m, m.light!.start - 0.01)).toBeNull();
    expect(lightAt(m, m.light!.end)).toBeNull();
  });
});

describe('title drop', () => {
  it('happens once, on the first line that sings the name', () => {
    const plan = planFor(4, 'Hearts on Fire');
    const m = schedule(plan, 'hype').moments;
    expect(m.titleDrop).toMatchObject({ lineIndex: 5, wordIndex: 0, toWordIndex: 2 });
    expect(titleDropAt(m, m.titleDrop!.at)!.progress).toBeGreaterThan(0);
    expect(titleDropAt(m, lyrics.lines[13].start + 1)).toBeNull();
    expect(schedule(planFor(4, 'Quiet Machines'), 'hype').moments.titleDrop).toBeNull();
  });
});

describe('picture clock (freeze frame)', () => {
  const run = (c: PictureClock, from: number, to: number, sil: (t: number) => boolean, resume: number | null = null, hit: (t: number) => boolean = () => false) => {
    const out: { t: number; time: number; frozen: number }[] = [];
    for (let t = from; t <= to; t += 1 / 120) out.push({ t, ...c.update(t, sil(t) ? 1 : 0, sil(t) ? 10 : null, false, resume, hit(t)) });
    return out;
  };
  const gap = (t: number) => t >= 10.1 && t < 11.5;
  it('slows to a stop, holds, catches up; never runs backwards', () => {
    const f = run(new PictureClock(), 9, 13, gap);
    f.forEach((x, i) => { expect(x.time).toBeLessThanOrEqual(x.t + 1e-9); if (i) expect(x.time).toBeGreaterThanOrEqual(f[i - 1].time); });
    const held = f.filter((x) => x.frozen === 1);
    expect(held.length).toBeGreaterThan(100);
    for (const x of held) expect(x.time).toBeCloseTo(freezeTime(11, 10), 9);
    for (const x of f) if (x.t < 10.1 || x.t > 11.5 + MOMENTS.FREEZE.releaseSec + 0.02) expect(x.time).toBeCloseTo(x.t, 9);
  });
  it('a hit cuts straight back; the next sung word is never late; a seek clears it', () => {
    const cut = run(new PictureClock(), 9, 12, gap, null, (t) => t >= 11).filter((x) => x.t >= 11);
    for (const x of cut) expect(x.time).toBeCloseTo(x.t, 9);
    const word = run(new PictureClock(), 9, 12, gap, 11).filter((x) => x.t >= 11 - 0.045);
    for (const x of word) expect(x.time).toBeCloseTo(x.t, 9);
    const c = new PictureClock();
    run(c, 9, 11, gap);
    expect(c.update(40, 0, null, true)).toEqual({ time: 40, frozen: 0 });
    // seeking into a silence gives the same picture as playing into it
    expect(new PictureClock().update(11, 1, 10, true).time).toBeCloseTo(freezeTime(11, 10), 9);
  });
  it('resumeOnset: the next word after a rest, none when words are due inside the silence', () => {
    const at = (i: number) => lyrics.lines[i].words;
    const rest = at(1)[at(1).length - 1].end;
    expect(resumeOnset(lyrics.lines, textLines, rest)).toBe(at(2)[0].start);
    expect(resumeOnset(lyrics.lines, textLines, at(1)[2].start)).toBeNull();
    expect(resumeOnset(lyrics.lines, textLines, 1e6)).toBeNull();
  });
});

const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };
const mood: SongMood = { energy: 0.9, valence: 0, tempo: 120, mode: 'minor', genres: ['hiphop'], motifs: [], confidence: 0.9, locked: true };
const NONE: SongMusicEvents = { build: 0, buildSince: null, silence: 0, silenceAt: null, dropAt: null, dropStrength: 0, dropSeq: 0 };
const direct = (plan: Plan, style: CameraStyleId) => {
  const d = new Director({ cameraStyle: cameraStyleById(style) });
  d.setPlan(plan);
  return { d, at: (t: number, music: SongMusicEvents | null = null, calm = 0): DirectorFrame => d.update({ songTime: t, playing: true, grid, audio: null, mood, music, comfort: { calm, flashLimit: true } }) };
};

describe('Director', () => {
  const plan = SEEDS.map((x) => planFor(x)).find((p) => direct(p, 'hype').at(0) && schedule(p, 'hype', p.styleKit ?? null).moments.blackouts.length > 0)!;

  it('fills blackout / language / clocks; the reopen counts as a flash and no white one sits on it', () => {
    const { d, at } = direct(plan, 'hype');
    at(0);
    const b = d.getCameraSchedule()!.moments.blackouts[0];
    let dark = 0;
    for (let t = b.start - 1; t < b.open + 1; t += 1 / 60) {
      const f = at(t);
      expect(f.cameraLanguage).toBe('hype');
      expect(f.songTime).toBe(t);
      const inside = t >= b.start && t < b.open;
      expect(f.blackout).toBe(inside ? 1 : 0);
      if (inside) { dark++; expect(f.blackoutKind).toBe('beat'); expect(f.flash).toBe(0); }
      if (t >= b.open && t < b.open + MOMENTS.BLACKOUT.noFlashAfterSec) expect(f.flash).toBe(0);
    }
    expect(dark).toBeGreaterThan(10);
    const e = d.flash.list().find((x) => x.key.startsWith('blackout:'))!;
    expect(e).toMatchObject({ counted: true, committed: true, at: b.open });
    expect(e.delta).toBeGreaterThanOrEqual(FLASH_LIMIT.THRESHOLD);
    // any frame can be rebuilt after a seek
    expect(direct(plan, 'hype').at((b.start + b.open) / 2).blackout).toBe(1);
    // calm: no cut to black
    expect(at((b.start + b.open) / 2, null, 1).blackout).toBe(0);
  });

  it('a drop heard in the dark opens the picture at once', () => {
    const { d, at } = direct(plan, 'hype');
    at(0);
    const b = d.getCameraSchedule()!.moments.blackouts[0];
    const dropAt = b.start + 0.15;
    const ev = { ...NONE, dropAt, dropStrength: 0.9, dropSeq: 1 };
    at(b.start - 0.02, NONE);
    expect(at(dropAt - 0.05, NONE).blackout).toBe(1);
    for (let t = dropAt + 0.05; t < b.open + 0.5; t += 1 / 60) expect(at(t, ev).blackout).toBe(0);
  });

  it('single light: nothing flashes in the dark', () => {
    const { d, at } = direct(buildPlan({ lyrics, seed: 2, registry, options: { forceCameraMode: 'static' } }), 'groove');
    at(0);
    // put the section there whatever the seed drew (lightAt reads the schedule)
    const s = d.getCameraSchedule()!;
    s.moments = schedule(planFor(2), 'groove', null, 0.5, 'light').moments;
    const m = s.moments.light!;
    let lit = 0;
    for (let t = m.start; t < m.end; t += 1 / 60) {
      const f = at(t);
      if ((f.light?.amount ?? 0) > 0) lit++;
      expect(f.flash).toBe(0);
    }
    expect(lit).toBeGreaterThan(300);
  });

  it('a freeze frame holds lines, camera and beat; the music clock runs on', () => {
    const { at } = direct(plan, 'groove');
    const end = lyrics.lines[2].words.at(-1)!.end;
    const sil = { ...NONE, silence: 1, silenceAt: end - 0.3 };
    for (let t = end - 1; t < end - 0.2; t += 1 / 60) at(t, NONE);
    const a = at(end + 0.1, sil);
    const c = at(end + 0.3, sil);
    expect(a.frozen).toBe(1);
    expect(c.time).toBe(a.time);
    expect(c.dt).toBe(0);
    expect(c.songTime! - a.songTime!).toBeCloseTo(0.2, 6);
    expect(c.lines).toEqual(a.lines);
    expect(c.beat).toEqual(a.beat);
    expect(c.camera).toEqual(a.camera);
  });

  it('still: the camera never moves, not even on a drop; oner: it never stops', () => {
    const { d, at } = direct(plan, 'still');
    const ev = (t: number): SongMusicEvents => (t >= 40.1 ? { ...NONE, dropAt: 40, dropStrength: 1, dropSeq: 1 } : { ...NONE, build: 0.9, buildSince: 34 });
    for (let t = 34; t < 60; t += 1 / 30) {
      const f = at(t, ev(t));
      expect(f.camera.filter((c) => c.id !== 'handheld')).toEqual([]);
      expect(f.camera[0].intensity).toBe(0);
      expect(f.trauma).toBeLessThanOrEqual(cameraStyleById('still').traumaScale! + 1e-9);
      for (const l of f.lines) expect(l.cameraMode).toBe('static');
    }
    expect(d.getCameraSchedule()!.cues).toEqual([]);
    const o = direct(plan, 'oner');
    for (let t = 0; t < 100; t += 0.5) expect(o.at(t).camera.some((c) => c.id === 'oner')).toBe(true);
  });
});

describe('camera languages from the kit', () => {
  const kit = (primary: StyleKit['primary'], secondary: StyleKit['primary']): StyleKit => ({ ...NEUTRAL_KIT, primary, secondary });
  const share = (m: SongMood, k: StyleKit, id: CameraStyleId) => SEEDS.concat(SEEDS.map((x) => x * 977)).filter((x) => cameraStyleIdFor(m, null, x, k) === id).length / (2 * SEEDS.length);
  it('raw / editorial at the energy extremes may lock off; cinematic / dreamy slow songs may run as one take', () => {
    expect(share(mood, kit('raw', 'neon'), 'still')).toBeGreaterThan(0.25);
    expect(share(mood, kit('raw', 'neon'), 'still')).toBeLessThan(0.65);
    expect(share({ ...mood, energy: 0.6 }, kit('raw', 'neon'), 'still')).toBe(0);
    expect(share({ ...mood, energy: 0.3 }, kit('cinematic', 'dreamy'), 'oner')).toBeGreaterThan(0.2);
    expect(share(mood, kit('cinematic', 'dreamy'), 'oner')).toBe(0);
    expect(share(mood, kit('kinetic', 'neon'), 'still')).toBe(0);
  });
  it('a pool without the language keeps the mood’s own; `&cam=` names a language or a move', () => {
    const k = kit('raw', 'neon');
    const seed = SEEDS.find((x) => kitLanguage('hype', mood, k, x) === 'still')!;
    expect(cameraStyleIdFor(mood, ['hype', 'heavy'], seed, k)).toBe('hype');
    expect(cameraStyleIdFor(mood, ['still'], seed, null)).toBe('still');
    expect(forcedLanguage('oner')).toBe('oner');
    expect(forcedLanguage('carousel')).toBeNull();
    expect(forcedLanguage(undefined)).toBeNull();
  });
});
