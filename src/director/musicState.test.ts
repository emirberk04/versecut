import { describe, expect, it } from 'vitest';
import type { BeatGrid, DirectorFrame } from '../core/types';
import { MUSIC_DRIVE, applyMusic, dropEnvelope } from '../layers/background/drive';
import { buildPlan } from '../plan/PlanBuilder';
import { CHORUS, VERSE_A, makeLyrics, option } from '../plan/testHelpers';
import { Director, FLASH_SEC } from './Director';
import {
  MUSIC_REACTION, buildPushCue, buildTrauma, debugMusicAt, dropCue, dropKick, instrumentalAt, instrumentalWindows, scriptedMusicAt,
  type SongMusicEvents,
} from './musicState';
import { lineAppearTime } from './timeline';
import { pushInShape } from '../layers/camera/moves/pushIn';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
// lines 4 s apart from t = 2; two empty lines (an 8 s pause) between verse and chorus
const lyrics = makeLyrics([...VERSE_A, '', '', ...CHORUS, ...CHORUS]);
const plan = buildPlan({ lyrics, seed: 1234, registry });
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };
const textLines = lyrics.lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);
const firstChorus = lyrics.lines.find((l) => l.words.length && l.section === 'chorus')!;

const NONE: SongMusicEvents = { build: 0, buildSince: null, silence: 0, silenceAt: null, dropAt: null, dropStrength: 0, dropSeq: 0 };

function make() {
  const d = new Director();
  d.setPlan(plan);
  return d;
}
const at = (d: Director, songTime: number, music: SongMusicEvents | null = null, playing = true): DirectorFrame =>
  d.update({ songTime, playing, grid, audio: null, music });

/** play from `from` to `to` at 60 fps with a music source; returns every frame */
function play(d: Director, from: number, to: number, music: (t: number) => SongMusicEvents | null): DirectorFrame[] {
  const out: DirectorFrame[] = [];
  for (let i = 0; from + i / 60 <= to + 1e-9; i++) { const t = from + i / 60; out.push(at(d, t, music(t))); }
  return out;
}

describe('instrumental windows (from the plan)', () => {
  it('finds the long gap between verse and chorus, not the ordinary line changes', () => {
    const w = instrumentalWindows(plan, textLines, null);
    const gaps = w.filter((x) => x.kind === 'gap');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].end).toBeCloseTo(lineAppearTime(firstChorus) - MUSIC_REACTION.INSTRUMENTAL.leadSec, 6);
    expect(gaps[0].end - gaps[0].start).toBeGreaterThanOrEqual(MUSIC_REACTION.INSTRUMENTAL.minWindowSec);
    // the 2 s intro is too short
    expect(w.some((x) => x.kind === 'intro')).toBe(false);
    for (const x of w) expect(x.end).toBeGreaterThan(x.start);
  });

  it('with a known tempo the threshold is 4 bars (clamped to 5–10 s)', () => {
    // the raw gap is just under 8 s. Fast song: 4 bars are shorter → a window; slower songs: 4 bars ≥ 8 s → none
    expect(instrumentalWindows(plan, textLines, 0.3).some((x) => x.kind === 'gap')).toBe(true);
    expect(instrumentalWindows(plan, textLines, 0.45).some((x) => x.kind === 'gap')).toBe(true);
    expect(instrumentalWindows(plan, textLines, 0.5).some((x) => x.kind === 'gap')).toBe(false);
    expect(instrumentalWindows(plan, textLines, 1).some((x) => x.kind === 'gap')).toBe(false);
  });

  it('progress runs 0 → 1 across the window and is null outside', () => {
    const w = instrumentalWindows(plan, textLines, null);
    const g = w.find((x) => x.kind === 'gap')!;
    expect(instrumentalAt(w, g.start - 0.01)).toBeNull();
    expect(instrumentalAt(w, g.start)!.progress).toBe(0);
    expect(instrumentalAt(w, (g.start + g.end) / 2)!.progress).toBeCloseTo(0.5, 6);
    expect(instrumentalAt(w, g.end - 1e-6)!.progress).toBeCloseTo(1, 4);
    expect(instrumentalAt(w, g.end)).toBeNull();
    expect(instrumentalWindows(null, [], null)).toEqual([]);
  });
});

describe('scripted events (demo / &music=)', () => {
  const script = [{ buildStart: 10, silenceStart: 17.5, dropAt: 18, strength: 0.9 }];
  it('is a pure function of the song time: build → gap → drop', () => {
    expect(scriptedMusicAt(script, 9.9).build).toBe(0);
    expect(scriptedMusicAt(script, 14).build).toBeGreaterThan(0.3);
    expect(scriptedMusicAt(script, 17.4).build).toBeGreaterThan(0.95);
    const gap = scriptedMusicAt(script, 17.8);
    expect(gap.silence).toBe(1);
    expect(gap.silenceAt).toBe(17.5);
    expect(gap.build).toBe(1); // the tension is held through the gap
    expect(gap.dropAt).toBeNull();
    const after = scriptedMusicAt(script, 18.01);
    expect(after).toMatchObject({ build: 0, silence: 0, dropAt: 18, dropStrength: 0.9, scripted: true });
    expect(scriptedMusicAt(script, 60).dropAt).toBe(18);
  });

  it('debug kinds repeat every 8 s; unknown kinds give nothing', () => {
    expect(debugMusicAt(undefined, 3)).toBeNull();
    expect(debugMusicAt('nope', 3)).toBeNull();
    expect(debugMusicAt('drop', 4.1)!.dropAt).toBe(4);
    expect(debugMusicAt('drop', 12.1)!.dropAt).toBe(12);
    expect(debugMusicAt('drop', 9)!.dropAt).toBe(4); // the previous cycle's drop is still "the last drop"
    expect(debugMusicAt('silence', 4.3)!.silence).toBe(1);
    expect(debugMusicAt('build', 5)!.build).toBeGreaterThan(0.3);
    const all = debugMusicAt('all', 8 + 5.8)!;
    expect(all.silence).toBe(1);
    expect(debugMusicAt('all', 8 + 6.05)!.dropAt).toBe(14);
  });
});

describe('Director: frame.music', () => {
  it('is always filled; the instrumental window comes from the plan and is seek-safe', () => {
    const d = make();
    // 150 BPM: 4 bars = 6.4 s
    const fast: BeatGrid = { bpm: 150, confidence: 1, phaseMs: 0 };
    const at = (dir: Director, songTime: number) => dir.update({ songTime, playing: true, grid: fast, audio: null });
    const w = instrumentalWindows(plan, textLines, 0.4).find((x) => x.kind === 'gap')!;
    const mid = (w.start + w.end) / 2;
    const f = at(d, mid);
    expect(f.music).toBeDefined();
    expect(f.music!.instrumental).toMatchObject({ start: w.start, end: w.end, kind: 'gap' });
    expect(f.music!.instrumental!.progress).toBeCloseTo(0.5, 6);
    expect(f.music).toMatchObject({ build: 0, silence: 0, dropAt: null });
    // jump around: same answer
    at(d, 40);
    expect(at(d, mid).music!.instrumental!.progress).toBeCloseTo(0.5, 6);
    expect(at(d, 3).music!.instrumental).toBeNull();
    // without a plan: still there, nothing happening
    const empty = new Director();
    expect(empty.update({ songTime: 1, playing: true, grid: null, audio: null }).music).toMatchObject({ build: 0, silence: 0, dropAt: null, instrumental: null });
  });

  it('passes live events through while playing; paused playback reports no build / silence', () => {
    const d = make();
    at(d, 5);
    const live: SongMusicEvents = { ...NONE, build: 0.6, buildSince: 3 };
    expect(at(d, 5.02, live).music).toMatchObject({ build: 0.6, buildSince: 3 });
    const sil: SongMusicEvents = { ...NONE, silence: 1, silenceAt: 4.9 };
    expect(at(d, 5.04, sil).music).toMatchObject({ silence: 1, silenceAt: 4.9 });
    const paused = at(d, 5.04, { ...sil, build: 0.5 }, false).music!;
    expect(paused.silence).toBe(0);
    expect(paused.build).toBe(0);
  });

  it('a seek clears the live drop and holds the silence back until the detector reports none', () => {
    const d = make();
    at(d, 27);
    const dropped: SongMusicEvents = { ...NONE, dropAt: 27, dropStrength: 0.8, dropSeq: 1 };
    expect(at(d, 27.05, dropped).music!.dropAt).toBe(27);
    // jump back: the same (stale) drop + a silence still reported by the detector
    const stale: SongMusicEvents = { ...dropped, silence: 1, silenceAt: 26.5 };
    const j = at(d, 10, stale);
    expect(j.jumped).toBe(true);
    expect(j.music).toMatchObject({ dropAt: null, dropStrength: 0, silence: 0, silenceAt: null });
    expect(at(d, 10.02, stale).music).toMatchObject({ dropAt: null, silence: 0 });
    // the detector was reset (no silence), then finds a new one and a new drop
    at(d, 10.04, { ...dropped });
    expect(at(d, 10.06, { ...dropped, silence: 1, silenceAt: 10 }).music!.silence).toBe(1);
    expect(at(d, 10.4, { ...NONE, dropAt: 10.3, dropStrength: 0.7, dropSeq: 2 }).music).toMatchObject({ dropAt: 10.3, dropStrength: 0.7 });
  });

  it('ignores a drop that is not "now" (stale clock mapping)', () => {
    const d = make();
    at(d, 30);
    expect(at(d, 30.02, { ...NONE, dropAt: 12, dropStrength: 0.9, dropSeq: 5 }).music!.dropAt).toBeNull();
    expect(at(d, 30.04, { ...NONE, dropAt: 12, dropStrength: 0.9, dropSeq: 5 }).music!.dropAt).toBeNull();
  });

  it('scripted events survive seeks (pure in song time)', () => {
    const d = make();
    const script = (t: number) => scriptedMusicAt([{ buildStart: 20, silenceStart: 25.5, dropAt: 26, strength: 0.9 }], t);
    at(d, 5, script(5));
    const f = at(d, 26.1, script(26.1));
    expect(f.jumped).toBe(true);
    expect(f.music!.dropAt).toBe(26);
    expect(at(d, 25.8, script(25.8)).music!.silence).toBe(1);
  });
});

describe('Director: reactions to the music', () => {
  it('build: a push-in that follows the build, and a bounded trauma floor', () => {
    const d = make();
    const frames = play(d, 3, 5, (t) => ({ ...NONE, build: Math.min(1, (t - 3) / 2), buildSince: 3 }));
    const quiet = play(make(), 3, 5, () => NONE);
    let prev = -1;
    frames.forEach((f, i) => {
      const cue = f.camera.find((c) => c.reason === 'build');
      if (f.music!.build === 0) { expect(cue).toBeUndefined(); return; }
      expect(cue).toMatchObject({ id: 'push-in', big: false });
      // the push-in move's own shape gives back the build value
      expect(pushInShape(cue!.progress)).toBeCloseTo(f.music!.build, 6);
      expect(pushInShape(cue!.progress)).toBeGreaterThanOrEqual(prev);
      prev = pushInShape(cue!.progress);
      expect(f.trauma).toBeGreaterThanOrEqual(buildTrauma(f.music!.build) - 1e-9);
      expect(f.trauma).toBeLessThanOrEqual(Math.max(quiet[i].trauma, MUSIC_REACTION.BUILD_TRAUMA_MAX) + 1e-9);
      expect(f.flash).toBe(quiet[i].flash);
    });
    expect(buildTrauma(1)).toBe(MUSIC_REACTION.BUILD_TRAUMA_MAX);
    expect(buildTrauma(1) ** 2).toBeLessThan(0.06); // shake amplitude: a tremble
    expect(buildPushCue(0, 0, 1, 1).progress).toBe(0);
  });

  it('silence: a freeze frame — the picture clock stops, so do the camera cues; nothing shakes', () => {
    const d = make();
    const silenceAt = 6.5;
    const frames = play(d, 6, 7.2, (t) => (t >= silenceAt + 0.12 && t < 7
      ? { ...NONE, build: 0.8, buildSince: 4, silence: Math.min(1, (t - silenceAt - 0.12) / 0.05), silenceAt }
      : { ...NONE, build: t < 7 ? 0.8 : 0, buildSince: t < 7 ? 4 : null }));
    const key = (f: DirectorFrame) => JSON.stringify(f.camera.filter((c) => c.id !== 'handheld' && c.reason !== 'build').map((c) => [c.id, c.start, c.progress]));
    const frozen = frames.filter((f) => f.music!.silence === 1 && f.frozen === 1);
    expect(frozen.length).toBeGreaterThan(5);
    for (const f of frozen) {
      expect(key(f)).toBe(key(frozen[0]));
      expect(f.trauma).toBe(0);
      expect(f.shake).toEqual({ x: 0, y: 0, rot: 0 });
      // handheld and every time-based layer hold their pose: they run on frame.time
      expect(f.time).toBe(frozen[0].time);
      // the build's push is held (the pose does not let go in the gap)
      expect(pushInShape(f.camera.find((c) => c.reason === 'build')!.progress)).toBeCloseTo(0.8, 6);
    }
    // the music's clock runs on, and the picture has caught up soon after the silence
    expect(frozen[frozen.length - 1].songTime!).toBeGreaterThan(frozen[0].songTime!);
    expect(frames[frames.length - 1].time).toBe(frames[frames.length - 1].songTime);
    frames.forEach((f, i) => { if (i) expect(f.time).toBeGreaterThanOrEqual(frames[i - 1].time); });
  });

  it('drop: one flash, a decaying kick and one camera answer; the strength bounds everything', () => {
    const dropAt = lineAppearTime(lyrics.lines[textLines[textLines.length - 2]]) + 1.7; // inside the last chorus
    const d = make();
    const frames = play(d, dropAt - 1, dropAt + 3, (t) => (t >= dropAt + 0.1 ? { ...NONE, dropAt, dropStrength: 0.9, dropSeq: 1 } : NONE));
    const base = play(make(), dropAt - 1, dropAt + 3, () => NONE);
    const seen = frames.findIndex((f) => f.music!.dropAt !== null);
    expect(frames[seen].time).toBeCloseTo(dropAt + 0.1, 1);
    const reaction = frames[seen].music!.dropReaction!;
    expect(['crash', 'punch', 'none']).toContain(reaction);
    // flash: only within FLASH_SEC of the drop, never above the cap
    frames.forEach((f, i) => {
      expect(f.flash).toBeLessThanOrEqual(Math.max(base[i].flash, MUSIC_REACTION.DROP.flashMax) + 1e-9);
      if (f.time > dropAt + FLASH_SEC + 1e-6 || f.time < dropAt) expect(f.flash).toBe(base[i].flash);
      expect(f.trauma).toBeLessThanOrEqual(1);
    });
    // kick: on top of the baseline right after the drop, gone later
    expect(frames[seen].trauma).toBeGreaterThanOrEqual(dropKick(0.9) - 1.6 * (frames[seen].time - dropAt) - 1e-6);
    const late = frames.length - 1;
    expect(frames[late].trauma).toBeCloseTo(base[late].trauma, 6);
    // camera: exactly one kind of cue, of the decided kind, and it ends
    const cues = frames.flatMap((f) => f.camera.filter((c) => c.reason === 'drop').map((c) => c.id));
    if (reaction === 'crash') {
      expect(new Set(cues)).toEqual(new Set(['crash-zoom']));
      expect(frames.some((f) => f.bigMove.owner === 'camera')).toBe(true);
    } else if (reaction === 'punch') expect(new Set(cues)).toEqual(new Set(['zoom-punch']));
    else expect(cues).toHaveLength(0);
    expect(frames[late].camera.some((c) => c.reason === 'drop')).toBe(false);
    for (const f of frames) for (const c of f.camera) if (c.reason === 'drop') { expect(c.intensity).toBeLessThanOrEqual(1); expect(c.progress).toBeGreaterThanOrEqual(0); expect(c.progress).toBeLessThanOrEqual(1); }
  });

  it('before the first chorus (arc: open) a drop gets the modest answer: a punch, never a crash', () => {
    const d = make();
    const dropAt = 7;
    const frames = play(d, 6.5, 8, (t) => (t >= dropAt + 0.1 ? { ...NONE, dropAt, dropStrength: 1, dropSeq: 1 } : NONE));
    const f = frames.find((x) => x.music!.dropAt !== null)!;
    expect(f.music!.dropReaction).not.toBe('crash');
    expect(frames.some((x) => x.camera.some((c) => c.id === 'crash-zoom' && c.reason === 'drop'))).toBe(false);
    for (const x of frames) expect(x.flash).toBeLessThanOrEqual(MUSIC_REACTION.DROP.modest + 1e-9);
  });

  it('cue helpers are bounded and end', () => {
    expect(dropCue('none', 10, 1, 0.5, 10.1, 1)).toBeNull();
    const crash = dropCue('crash', 10, 1, 0.5, 10.05, 1)!;
    expect(crash).toMatchObject({ id: 'crash-zoom', big: true, reason: 'drop' });
    expect(crash.start).toBeLessThan(10); // the slam (12 % in) sits on the drop
    expect(crash.start + 0.12 * crash.duration).toBeCloseTo(10, 6);
    expect(dropCue('crash', 10, 1, 0.5, 12, 1)).toBeNull();
    const punch = dropCue('punch', 10, 0.5, 0.5, 10.1, 1)!;
    expect(punch).toMatchObject({ id: 'zoom-punch', big: false });
    expect(dropCue('punch', 10, 0.5, 0.5, 9.99, 1)).toBeNull();
    expect(dropKick(0)).toBe(MUSIC_REACTION.DROP.kick[0]);
    expect(dropKick(5)).toBe(MUSIC_REACTION.DROP.kick[1]);
  });
});

describe('background drive: music on top of the section', () => {
  const section = { warm: 0.2, level: 0.55, sat: 0.9 };
  const m = (over: Partial<SongMusicEvents>) => ({ build: 0, dropAt: null, dropStrength: 0, silence: 0, silenceAt: null, instrumental: null, ...over });

  it('nothing happening: the section target itself', () => {
    expect(applyMusic(section, undefined, 5)).toBe(section);
    expect(applyMusic(section, m({}), 5)).toBe(section);
  });

  it('build lifts the level slowly and within bounds; warmth and chroma stay', () => {
    let prev = section.level;
    for (let b = 0.1; b <= 1.0001; b += 0.1) {
      const s = applyMusic(section, m({ build: b }), 5);
      expect(s.level).toBeGreaterThan(prev);
      expect(s.level).toBeLessThanOrEqual(1);
      expect(s.warm).toBe(section.warm);
      expect(s.sat).toBe(section.sat);
      prev = s.level;
    }
    expect(prev).toBeCloseTo(section.level + (1 - section.level) * MUSIC_DRIVE.buildLevel, 6);
  });

  it('silence dims to near-dark but never to black', () => {
    const s = applyMusic(section, m({ silence: 1, silenceAt: 4.8, build: 1 }), 5);
    expect(s.level).toBeCloseTo(MUSIC_DRIVE.silenceFloor, 6);
    expect(applyMusic({ warm: 0, level: 0.1 }, m({ silence: 1 }), 5).level).toBeCloseTo(0.1, 6); // already darker: untouched
    const half = applyMusic(section, m({ silence: 0.5 }), 5);
    expect(half.level).toBeGreaterThan(MUSIC_DRIVE.silenceFloor);
    expect(half.level).toBeLessThan(section.level);
  });

  it('drop snaps level and warmth up, holds, then lets go monotonically (no strobe)', () => {
    const music = m({ dropAt: 10, dropStrength: 1 });
    expect(dropEnvelope(music, 9.99)).toBe(0);
    expect(applyMusic(section, music, 10)).toMatchObject({ level: 1, warm: 1 });
    expect(applyMusic(section, music, 10 + MUSIC_DRIVE.dropHoldSec)).toMatchObject({ level: 1, warm: 1 });
    let prev = 1;
    for (let t = 10; t < 30; t += 0.1) {
      const s = applyMusic(section, music, t);
      expect(s.level).toBeLessThanOrEqual(prev + 1e-9);
      expect(s.level).toBeGreaterThanOrEqual(section.level - 1e-9);
      prev = s.level;
    }
    expect(prev).toBeCloseTo(section.level, 2);
    // a weak drop moves it only part of the way
    const weak = applyMusic(section, m({ dropAt: 10, dropStrength: 0.4 }), 10.1);
    expect(weak.level).toBeCloseTo(section.level + (1 - section.level) * 0.4, 6);
  });
});
