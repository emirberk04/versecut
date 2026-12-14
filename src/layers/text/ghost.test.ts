// Next-line preview (./ghost.ts): when a ghost shows, how its words resolve, and that the
// Director hands the line over exactly where the ghost ends.
import { describe, expect, it } from 'vitest';
import type { BeatGrid, LyricsResult, Plan } from '../../core/types';
import { buildPlan } from '../../plan/PlanBuilder';
import { makeWordSynced, option } from '../../plan/testHelpers';
import { Director } from '../../director/Director';
import { lineHoldBeats, lineTimeline } from '../../director/timeline';
import { getEntrance, getEntranceMeta, listEntrances, resetPose, type EntranceParams } from './entrances';
import { isReadable, makeTarget, readableAt } from './entrances/readable';
import {
  GHOST, GHOST_LOOKS, GHOST_NEON_FALLBACK, GHOST_SETTLE, floorAtGhost, ghostDrift, ghostEnvelope, ghostOpacity, ghostWindow, minShownOpacity,
  poseGhost, resolveFromGhost, songWordRate, type GhostInput, type GhostLook,
} from './ghost';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
const TEXTS = ['Cold light on an empty street', 'I count the hours in the dark', 'Every window keeps a secret', 'Nobody answers when I call'];

function plan(lyrics: LyricsResult): Plan {
  const p = buildPlan({ lyrics, seed: 5, registry });
  for (const pl of p.lines) {
    pl.entrance = { id: 'mask-up', durationBeats: 0.5, direction: 'up' };
    pl.heroEntrance = { id: 'mask-up', durationBeats: 0.5, direction: 'up' };
    pl.cameraMode = 'static';
    delete pl.transitionIn;
  }
  return p;
}

function input(p: Plan, i: number, beatSec = 0.5, over: Partial<GhostInput> = {}): GhostInput {
  const lines = p.lyrics.lines;
  return {
    lineIndex: i, line: lines[i], pl: p.lines[i], hero: p.lines[i].heroWordIndex, beatSec,
    prev: i > 0 ? lines[i - 1] : null, prevPlan: i > 0 ? p.lines[i - 1] : null, ...over,
  };
}

describe('ghost window', () => {
  it('after a breath: ≈ 1 s ahead, inside the empty screen, ≤ 45 % of it', () => {
    const p = plan(makeWordSynced(TEXTS, {}, 0.4, 5.5, 2));
    for (let i = 1; i < TEXTS.length; i++) {
      const win = ghostWindow(input(p, i))!;
      expect(win).not.toBeNull();
      const lines = p.lyrics.lines;
      const tl = lineTimeline(lines[i - 1], lines[i], 0.5, lineHoldBeats(p.lines[i - 1], lines[i - 1]));
      expect(win.start).toBeGreaterThanOrEqual(tl.exitEnd - 1e-9);
      expect(win.full - win.start).toBeLessThanOrEqual(GHOST.maxGapShare * (win.full - tl.exitEnd) + 1e-9);
      expect(win.onset - win.start).toBeLessThanOrEqual(1.0 + 1e-9);
      expect(win.onset - win.start).toBeGreaterThan(0.5);
      expect(win.fadeSec).toBeLessThanOrEqual(win.full - win.start);
    }
  });

  it('the lead follows the tempo (1–2 beats) and is clamped by the gap', () => {
    const p = plan(makeWordSynced(TEXTS, {}, 0.4, 6.5, 2));
    const fast = ghostWindow(input(p, 1, 60 / 170))!; // 2 beats = 0.71 s
    expect(fast.onset - fast.start).toBeCloseTo(2 * (60 / 170), 5);
    const mid = ghostWindow(input(p, 1, 0.75))!; // 1.33 beats
    expect(mid.onset - mid.start).toBeCloseTo(1, 5);
    const slow = ghostWindow(input(plan(makeWordSynced(TEXTS, {}, 1.0, 11, 2)), 1, 1.2))!; // 1 beat = 1.2 s
    expect(slow.onset - slow.start).toBeCloseTo(1.2, 5);
    // a short breath: the 45 % share wins
    const q = plan(makeWordSynced(TEXTS, {}, 0.4, 4.0, 2));
    const w = ghostWindow(input(q, 1, 0.4));
    if (w) expect(w.onset - w.start).toBeLessThan(1);
  });

  it('no ghost: short gap, no breath, fast line / song, off, world turn, over the title card', () => {
    const short = plan(makeWordSynced(TEXTS, {}, 0.4, 3.3, 2)); // sung gap ≈ 1.0 s
    expect(ghostWindow(input(short, 1))).toBeNull();
    const tight = plan(makeWordSynced(TEXTS, {}, 0.4, 2.45, 2)); // no breath
    expect(ghostWindow(input(tight, 1, 0.5, { mode: 'force' }))).toBeNull();
    const rap = plan(makeWordSynced(TEXTS, {}, 0.2, 4.5, 2));
    expect(ghostWindow(input(rap, 1))).toBeNull();
    const p = plan(makeWordSynced(TEXTS, {}, 0.4, 5.5, 2));
    expect(ghostWindow(input(p, 1, 0.5, { songFast: true }))).toBeNull();
    expect(ghostWindow(input(p, 1, 0.5, { mode: 'off' }))).toBeNull();
    p.lines[1].transitionIn = { id: 'world-turn', durationBeats: 2, direction: 'in', big: true, lead: 0.5, acrossBreath: true } as never;
    expect(ghostWindow(input(p, 1))).toBeNull();
    const first = ghostWindow(input(p, 0))!;
    expect(first).not.toBeNull();
    expect(ghostWindow(input(p, 0, 0.5, { owned: [{ start: 0.2, end: first.full - 0.3, skip: true }] }))).toBeNull();
  });

  it('instrumental windows push the start to their end; force relaxes the gap rule', () => {
    const p = plan(makeWordSynced(TEXTS, {}, 0.4, 5.5, 2));
    const free = ghostWindow(input(p, 2))!;
    const pushed = ghostWindow(input(p, 2, 0.5, { owned: [{ start: free.start - 3, end: free.start + 0.2 }] }))!;
    expect(pushed.start).toBeCloseTo(free.start + 0.2, 6);
    const short = plan(makeWordSynced(TEXTS, {}, 0.4, 3.3, 2));
    expect(ghostWindow(input(short, 1, 0.5, { mode: 'force' }))).not.toBeNull();
  });

  it('envelope / drift are pure in song time (seek mid-ghost = playing through)', () => {
    const p = plan(makeWordSynced(TEXTS, {}, 0.4, 5.5, 2));
    const win = ghostWindow(input(p, 1))!;
    const mid = (win.start + win.full) / 2;
    const played: number[] = [];
    for (let t = win.start - 0.1; t <= mid + 1e-9; t += 1 / 60) played.push(ghostEnvelope(win, t));
    expect(ghostEnvelope(win, mid)).toBeCloseTo(played[played.length - 1], 2);
    expect(ghostEnvelope(win, win.start - 0.01)).toBe(0);
    expect(ghostEnvelope(win, win.full)).toBe(1);
    expect(ghostDrift(win, win.full)).toBe(1);
    for (let k = 1; k < played.length; k++) expect(played[k]).toBeGreaterThanOrEqual(played[k - 1] - 1e-12);
  });

  it('song word rate', () => {
    expect(songWordRate(makeWordSynced(TEXTS, {}, 0.2, 4, 2).lines)).toBe(0); // < 4 s of lines: unknown
    expect(songWordRate(makeWordSynced([...TEXTS, ...TEXTS], {}, 0.2, 4, 2).lines)).toBeGreaterThan(GHOST.fastSongWps);
    expect(songWordRate(makeWordSynced(TEXTS, {}, 0.45, 4, 2).lines)).toBeLessThan(GHOST.fastSongWps);
  });
});

describe('the Director hands the line over where the ghost ends', () => {
  it('ghost-only before `full` (screen otherwise empty), the line with its first word from `full`', () => {
    const lyrics = makeWordSynced(TEXTS, {}, 0.4, 5.5, 2);
    const p = plan(lyrics);
    for (const bpm of [70, 120, 160]) {
      const grid: BeatGrid = { bpm, confidence: 1, phaseMs: 0 };
      const d = new Director();
      d.setPlan(p);
      d.update({ songTime: 0, playing: true, grid, audio: null });
      for (let i = 1; i < TEXTS.length; i++) {
        const f0 = d.update({ songTime: lyrics.lines[i].words[0].start - 3, playing: true, grid, audio: null });
        const win = ghostWindow(input(p, i, f0.beat.beatSec, { hero: d.resolveHero(i, null) }));
        expect(win, `bpm ${bpm} line ${i}`).not.toBeNull();
        // seek straight into the middle of the ghost
        const mid = d.update({ songTime: (win!.start + win!.full) / 2, playing: false, grid, audio: null });
        expect(mid.lines.length).toBe(0);
        expect(mid.upcoming?.lineIndex).toBe(i);
        const before = d.update({ songTime: win!.full - 0.002, playing: true, grid, audio: null });
        expect(before.lines.length).toBe(0);
        const after = d.update({ songTime: win!.full + 0.002, playing: true, grid, audio: null });
        expect(after.lines[0]?.lineIndex).toBe(i);
        expect(after.lines[0].words[0].visible).toBe(true);
      }
    }
  });
});

const KIT_LOOKS: [string, GhostLook][] = [...Object.entries(GHOST_LOOKS), ['neon-fallback', GHOST_NEON_FALLBACK]];

describe('a ghosted word resolves without an invisible frame', () => {
  for (const { id } of listEntrances()) {
    it(`${id}: continuous from the ghost, never below it, readable at its readable point`, () => {
      const e = getEntrance(id)!;
      const meta = getEntranceMeta(id);
      for (const [kit, look] of KIT_LOOKS) {
        for (const direction of meta?.directions?.length ? meta.directions : (['up'] as const)) {
          for (const intensity of [0.2, 1]) {
            for (const isHero of [false, true]) {
              const params: EntranceParams = { durationBeats: 1, durationSec: 0.4, intensity, direction, easing: null, phase: 'in', seed: 11 };
              const floor = ghostOpacity(look, isHero);
              const r = readableAt(id, intensity);
              // the ghost pose itself
              const g = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0);
              g.isHero = isHero;
              poseGhost(g, look, 1, 1, [0, -1]);
              for (let k = 0; k <= 200; k++) {
                const p = k / 200;
                const t = makeTarget(!!meta?.perGlyph, meta?.copies ?? 0);
                t.isHero = isHero;
                resetPose(t.pose);
                e.apply(t, GHOST_SETTLE.has(id) ? 1 : p, params);
                resolveFromGhost(t, id, p, r, look);
                const tag = `${id} ${kit} ${direction} i${intensity} hero ${isHero} p ${p}`;
                expect(minShownOpacity(t), tag).toBeGreaterThanOrEqual(floor - 1e-9);
                expect(t.pose.clip, tag).toBeNull();
                if (t.copies) for (const c of t.copies) expect(c.pose.opacity, tag).toBe(0);
                if (k === 0) {
                  // the first frame of the entrance IS the ghost: nothing jumps
                  expect(t.pose.opacity, tag).toBeCloseTo(g.pose.opacity, 9);
                  expect(t.pose.scaleX, tag).toBeCloseTo(g.pose.scaleX, 9);
                  expect(t.pose.x, tag).toBeCloseTo(0, 9);
                  expect(t.pose.y, tag).toBeCloseTo(0, 9);
                  expect(t.pose.rotZ, tag).toBeCloseTo(0, 9);
                  expect(t.pose.blur, tag).toBeCloseTo(g.pose.blur, 9);
                  expect(t.pose.stroke, tag).toBeCloseTo(g.pose.stroke, 9);
                }
                if (p >= r - 1e-9) expect(isReadable(t), tag).toBe(true);
              }
            }
          }
        }
      }
    });
  }
});

describe('treatments after the resolve never take a ghosted word below its ghost', () => {
  it('a dimmed word (held fill) and hidden letters (spelled) are floored at the ghost', () => {
    const t = makeTarget(true, 0);
    t.pose.opacity = 0.05;
    t.glyphs!.forEach((g, i) => { g.pose.opacity = i < 3 ? 1 : 0; });
    floorAtGhost(t, 0.2);
    expect(minShownOpacity(t)).toBeGreaterThanOrEqual(0.2 - 1e-9);
    expect(t.glyphs![0].pose.opacity).toBe(1);
  });
});
