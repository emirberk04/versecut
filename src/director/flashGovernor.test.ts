// Package 6A: the flash governor (WCAG 2.3.1: at most 3 flashes in any 1 s), calm mode and the
// live style swap in the Director. Synthetic lyrics only.
import { describe, expect, it } from 'vitest';
import type { BeatGrid } from '../core/types';
import { buildPlan } from '../plan/PlanBuilder';
import type { EngineStyle } from '../plan/profile';
import { CHORUS, VERSE_A, makeLyrics, option } from '../plan/testHelpers';
import { resolveProfile } from '../style/profile';
import { CAMERA_STYLE_IDS, cameraStyleIdFor } from './cameraCues';
import { Director } from './Director';
import { FLASH_LIMIT, FlashGovernor, maxFlashesInWindow } from './flashGovernor';

const L = FLASH_LIMIT;

/** drive a governor through a list of hits (song time, delta) frame by frame at 60 fps */
function run(g: FlashGovernor, hits: { at: number; delta: number; commit?: boolean }[], from = 0, to = 5) {
  const out = new Map<number, number>();
  for (let t = from; t <= to + 1e-9; t += 1 / 60) {
    g.begin(t, false);
    for (const h of hits) {
      if (h.at > t || h.at <= t - 1 / 60) continue;
      if (h.commit) g.commit(`c${h.at}`, h.at, h.delta);
      else out.set(h.at, g.gate(`h${h.at}`, h.at, h.delta));
    }
  }
  return out;
}

describe('flash governor', () => {
  it('admits three flashes per second and attenuates the rest below the threshold', () => {
    const g = new FlashGovernor();
    const hits = [0.1, 0.3, 0.5, 0.7, 0.9, 1.0].map((at) => ({ at, delta: 0.3 }));
    const s = run(g, hits);
    expect([0.1, 0.3, 0.5].map((t) => s.get(t))).toEqual([1, 1, 1]);
    for (const t of [0.7, 0.9, 1.0]) expect(s.get(t)! * 0.3).toBeLessThan(L.THRESHOLD);
    // the window slides: 1.2 s is more than 1 s after the 0.1 one → admitted again
    const g2 = new FlashGovernor();
    const s2 = run(g2, [...hits, { at: 1.15, delta: 0.3 }]);
    expect(s2.get(1.15)).toBe(1);
    const counted = g2.list().filter((d) => d.counted).map((d) => d.at);
    expect(maxFlashesInWindow(counted)).toBeLessThanOrEqual(L.MAX_FLASHES);
  });

  it('caps a single full-frame jump', () => {
    const g = new FlashGovernor();
    const s = run(g, [{ at: 0.5, delta: 1 }]);
    expect(s.get(0.5)! * 1).toBeCloseTo(L.SINGLE_MAX);
  });

  it('small changes are free and not counted', () => {
    const g = new FlashGovernor();
    const s = run(g, [0.1, 0.2, 0.3, 0.4, 0.5].map((at) => ({ at, delta: 0.05 })));
    for (const v of s.values()) expect(v).toBe(1);
    expect(g.list().every((d) => !d.counted)).toBe(true);
  });

  it('committed cuts count and make the attenuable flashes yield', () => {
    const g = new FlashGovernor();
    const s = run(g, [
      { at: 0.1, delta: 0.15, commit: true }, { at: 0.2, delta: 0.15, commit: true }, { at: 0.3, delta: 0.15, commit: true },
      { at: 0.5, delta: 0.3 },
    ]);
    expect(s.get(0.5)! * 0.3).toBeLessThan(L.THRESHOLD);
  });

  it('off: everything passes unchanged', () => {
    const g = new FlashGovernor();
    g.enabled = false;
    const s = run(g, [0.1, 0.2, 0.3, 0.4, 0.5].map((at) => ({ at, delta: 0.8 })));
    for (const v of s.values()) expect(v).toBe(1);
  });

  it('is deterministic under seek: the same timeline replays to the same decisions', () => {
    const hits = [0.1, 0.25, 0.4, 0.55, 0.7, 2.1, 2.2, 2.3, 2.4].map((at) => ({ at, delta: 0.35 }));
    const a = run(new FlashGovernor(), hits, 0, 3);
    const g = new FlashGovernor();
    run(g, hits, 0, 3);
    g.begin(0, true); // seek back to the start: window cleared
    const b = run(g, hits, 0, 3);
    expect([...b]).toEqual([...a]);
    // seeking into the middle of a burst never admits more than the limit afterwards
    const c = new FlashGovernor();
    c.begin(2.15, true);
    run(c, hits, 2.15, 3);
    expect(maxFlashesInWindow(c.list().filter((d) => d.counted).map((d) => d.at))).toBeLessThanOrEqual(L.MAX_FLASHES);
  });
});

// ---- Director: calm + live swap ----------------------------------------------------------

const registry = {
  entrances: [option('mask-up'), option('zoom-punch', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero')],
};
const lyrics = makeLyrics([...VERSE_A, '', ...CHORUS, ...CHORUS, ...CHORUS]);
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };
const st = (calm: boolean, p = {}): EngineStyle => ({ profile: resolveProfile(p), calm });

describe('Director comfort', () => {
  it('calm 1 removes flash, trauma and shake; flashes stay within the limit without calm', () => {
    const plan = buildPlan({ lyrics, seed: 7, registry, options: { style: st(false, { motion: 'bold' }) } });
    const d = new Director({ isBigEntrance: (id) => id === 'zoom-punch' });
    d.setPlan(plan);
    const flashes: number[] = [];
    let prev = 0;
    for (let t = 0; t < 60; t += 1 / 60) {
      const f = d.update({ songTime: t, playing: true, grid, audio: null, comfort: { calm: 0, flashLimit: true } });
      if (f.flash - prev > 0.1) flashes.push(t);
      prev = f.flash;
    }
    expect(flashes.length).toBeGreaterThan(0); // the governor lets ordinary hits through
    expect(maxFlashesInWindow(flashes)).toBeLessThanOrEqual(L.MAX_FLASHES);

    const c = new Director({ isBigEntrance: (id) => id === 'zoom-punch' });
    c.setPlan(plan);
    for (let t = 0; t < 60; t += 1 / 60) {
      const f = c.update({ songTime: t, playing: true, grid, audio: null, comfort: { calm: 1, flashLimit: true } });
      expect(f.flash).toBe(0);
      expect(f.trauma).toBe(0);
      expect(Math.hypot(f.shake.x, f.shake.y, f.shake.rot)).toBe(0);
      for (const cue of f.camera) if (['crash-zoom', 'roll', 'whip-pan', 'dolly-zoom'].includes(cue.id)) expect(cue.intensity).toBe(0);
    }
  });

  it('a live swap keeps the song state: same line on screen, no jump', () => {
    const a = buildPlan({ lyrics, seed: 7, registry, options: { style: st(false) } });
    const b = buildPlan({ lyrics, seed: 7, registry, options: { style: st(true) } });
    const d = new Director();
    d.setPlan(a);
    let f = d.update({ songTime: 0, playing: true, grid, audio: null });
    for (let t = 0; t < 24; t += 1 / 60) f = d.update({ songTime: t, playing: true, grid, audio: null });
    const before = f.lines.map((l) => l.lineIndex);
    d.setPlan(b, { live: true });
    const g = d.update({ songTime: 24 + 1 / 60, playing: true, grid, audio: null });
    expect(g.jumped).toBe(false);
    expect(g.lines.map((l) => l.lineIndex)).toEqual(before);
    expect(g.worldRoll ?? 0).toBeCloseTo(f.worldRoll ?? 0, 6);
  });
});

describe('camera style pool', () => {
  const mood = { energy: 0.9, valence: 0.2, tempo: 128, mode: null, genres: [], motifs: [], confidence: 0.9, locked: true };
  it('keeps the mood style when allowed, else the nearest allowed one', () => {
    const own = cameraStyleIdFor(mood);
    expect(cameraStyleIdFor(mood, 'auto')).toBe(own);
    expect(cameraStyleIdFor(mood, [own])).toBe(own);
    expect(cameraStyleIdFor(mood, ['ballad'])).toBe('ballad');
    const other = CAMERA_STYLE_IDS.filter((s) => s !== own);
    expect(other).toContain(cameraStyleIdFor(mood, other, 3));
    expect(cameraStyleIdFor(mood, ['nope'])).toBe(own); // unusable pool → mood's own
  });
});
