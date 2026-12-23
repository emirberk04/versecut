// Package 2A: album cover as material + instrumental moments (pure parts).
import { describe, expect, it } from 'vitest';
import type { MusicEventState, Plan } from '../../core/types';
import { songArc } from '../../plan/arc';
import { buildPlan } from '../../plan/PlanBuilder';
import { CHORUS, VERSE_A, VERSE_B, VERSE_C, makeLyrics, option } from '../../plan/testHelpers';
import type { StyleFamily } from '../../plan/styleKit';
import { lineAppearTime, lineHoldBeats, lineTimeline } from '../../director/timeline';
import { buildEmblemSchedule } from '../decor/emblem';
import { coverStats, coverTypeReadable, cropUv, overlapShare } from './coverStats';
import { COVER_PLAN, TREATMENTS, buildCoverPlan, chooseTreatments, hookWords, plateAt } from './coverPlan';
import { INSTR, activeWindow, instrumentalWindows, momentClock } from './instrumental';
import { MOMENT_KINDS, chooseMoments, type MomentKind } from './moments';
import { PAD, collageLayout, freeRegion, overlaps, pieceBounds, plateSpot, type Rect } from './layout';
import { duotoneInks } from './CoverLayer';
import { remapBand } from './coverImage';
import { CoverStore } from '../shared/coverStore';

const registry = {
  entrances: [option('a'), option('b'), option('big', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero'), option('trail', { cameraModes: ['track', 'static'] })],
};
const isBig = (id: string) => id === 'big';
/** 3 empty LRC lines (12 s) of instrumental after the second chorus, and a 4-bar-ish bridge gap */
const GAP = ['', '', ''];
const SONG_I = [...VERSE_A, ...CHORUS, ...VERSE_B, ...CHORUS, ...GAP, ...VERSE_C, ...CHORUS];
const plan = (texts: string[], seed = 7, kit?: StyleFamily, start = 2): Plan => buildPlan({
  lyrics: makeLyrics(texts, 4, start), seed, registry, options: kit ? { forceKit: kit } : undefined,
});

// ---- synthetic covers ---------------------------------------------------------------------
const N = 64;
function img(f: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [r, g, b] = f(x / N, y / N);
    const i = (y * N + x) * 4;
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255; d[i + 3] = 255;
  }
  return d;
}
const FLAT = coverStats(img(() => [0.2, 0.25, 0.3]), N);
/** a night field with a hard warm sun and a bright stripe: an image with detail */
const RICH = coverStats(img((x, y) => {
  if ((x - 0.68) ** 2 + (y - 0.4) ** 2 < 0.02) return [1, 0.55, 0.15];
  if (y > 0.78 && y < 0.84) return [0.9, 0.9, 0.85];
  if (x < 0.2 && ((Math.floor(x * 40) + Math.floor(y * 40)) % 2)) return [0.7, 0.2, 0.5];
  return [0.05 + 0.1 * y, 0.1 + 0.2 * y, 0.25 + 0.2 * y];
}), N);

describe('cover stats', () => {
  it('a flat cover is flat and has no crops; a rich one has detail and crops on its details', () => {
    expect(FLAT.flat).toBe(true);
    expect(FLAT.crops).toEqual([]);
    expect(RICH.flat).toBe(false);
    expect(RICH.crops.length).toBeGreaterThanOrEqual(3);
    // the best crops sit on the detailed parts (sun, stripe, checker), not the empty gradient
    const c = RICH.crops[0];
    const centre = [c.x + c.s / 2, c.y + c.s / 2];
    const onDetail = (centre[0] - 0.68) ** 2 + (centre[1] - 0.4) ** 2 < 0.06 || Math.abs(centre[1] - 0.81) < 0.2 || centre[0] < 0.35;
    expect(onDetail).toBe(true);
  });

  it('crops barely overlap, stay inside the cover and map to texture UV (v up)', () => {
    for (let i = 0; i < RICH.crops.length; i++) {
      const a = RICH.crops[i];
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.s).toBeLessThanOrEqual(1 + 1e-9);
      for (let j = i + 1; j < RICH.crops.length; j++) expect(overlapShare(a, RICH.crops[j])).toBeLessThanOrEqual(0.3 + 1e-9);
    }
    expect(cropUv({ x: 0.1, y: 0.2, s: 0.3 })).toEqual([0.1, 0.5, 0.3, 0.3]);
  });

  it('cover-in-type reads on the ground or falls back', () => {
    expect(coverTypeReadable([0.04, 0.05, 0.07], 'dark')).toBe(true);
    expect(coverTypeReadable([0.93, 0.9, 0.85], 'light')).toBe(true);
    // a mid-grey ground: the lifted fill does not reach 3:1 → normal fill
    expect(coverTypeReadable([0.45, 0.45, 0.45], 'dark')).toBe(false);
  });

  it('the type fill band keeps the image (order of tones) inside the band', () => {
    const d = new Uint8ClampedArray([0, 128, 255, 255, 40, 40, 40, 255]);
    remapBand(d, 0.5, 1);
    expect(d[0]).toBeGreaterThanOrEqual(127);
    expect(d[0]).toBeLessThan(d[1]);
    expect(d[1]).toBeLessThan(d[2]);
  });
});

describe('treatment choice', () => {
  it('no cover / a flat cover → nothing fires', () => {
    const p = plan(SONG_I);
    for (const stats of [null, FLAT]) {
      const cp = buildCoverPlan(p, { stats, isBigEntrance: isBig, emblem: true, title: true });
      expect(cp.cover).toBe(false);
      expect(cp.treatments).toEqual([]);
      expect(cp.typeLines.size).toBe(0);
      expect(cp.plates).toEqual([]);
      expect(cp.moments.every((m) => m.kind !== 'cover')).toBe(true);
    }
  });

  it('deterministic per seed, and one or two line treatments', () => {
    for (let seed = 1; seed < 40; seed++) {
      const p = plan(SONG_I, seed);
      const a = chooseTreatments(p, RICH);
      expect(chooseTreatments(p, RICH)).toEqual(a);
      expect(a.treatments.length).toBeGreaterThanOrEqual(1);
      expect(a.treatments.length).toBeLessThanOrEqual(2);
    }
  });

  it('leans to the kit: editorial → in-type / collage more, dreamy → duotone more', () => {
    const count = (kit: StyleFamily) => {
      const n: Record<string, number> = {};
      for (let seed = 1; seed <= 120; seed++) {
        for (const t of chooseTreatments(plan(SONG_I, seed, kit), RICH).treatments) n[t] = (n[t] ?? 0) + 1;
      }
      return n;
    };
    const dreamy = count('dreamy');
    const raw = count('raw');
    expect(dreamy.duotone ?? 0).toBeGreaterThan(raw.duotone ?? 0);
    expect(raw.collage ?? 0).toBeGreaterThan(dreamy.collage ?? 0);
    expect(TREATMENTS.collage.families).toContain('raw');
  });

  it('rare: cover-in-type on few lines, a block holds at most one treatment, none in open / resolve', () => {
    for (let seed = 1; seed < 30; seed++) {
      const p = plan(SONG_I, seed);
      const arc = songArc(p);
      const cp = buildCoverPlan(p, { stats: RICH, isBigEntrance: isBig, emblem: true, title: true });
      const text = p.lines.filter((l) => l.heroWordIndex >= 0).length;
      expect(cp.typeLines.size).toBeLessThanOrEqual(Math.max(COVER_PLAN.typeMax, p.lines.filter((l) => l.signature).length));
      expect(cp.typeLines.size).toBeLessThan(text / 2);
      const typeBlocks = new Set([...cp.typeLines].map((i) => p.lines[i].blockIndex));
      const plateBlocks = cp.plates.map((x) => x.blockIndex);
      expect(new Set(plateBlocks).size).toBe(plateBlocks.length);
      for (const b of plateBlocks) {
        expect(typeBlocks.has(b)).toBe(false);
        const stage = arc.blocks[b].stage;
        expect(stage === 'open' || stage === 'resolve').toBe(false);
      }
      for (const i of cp.typeLines) expect(['open', 'resolve']).not.toContain(arc.at(i).stage);
    }
  });

  it('plates never overlap in time and are found by time; big plates only with budget', () => {
    const p = plan(SONG_I, 3);
    const cp = buildCoverPlan(p, { stats: RICH, force: 'duotone', isBigEntrance: isBig });
    expect(cp.plates.length).toBeGreaterThan(0);
    for (let i = 1; i < cp.plates.length; i++) expect(cp.plates[i].start).toBeGreaterThanOrEqual(cp.plates[i - 1].end - 1e-6);
    const x = cp.plates[0];
    expect(plateAt(cp, (x.start + x.end) / 2)).toBe(x);
  });

  it('blocks with a big emblem get no plate', () => {
    const p = plan(SONG_I, 5);
    const all = buildCoverPlan(p, { stats: RICH, force: 'collage' });
    const b = all.plates[0].blockIndex;
    const cp = buildCoverPlan(p, { stats: RICH, force: 'collage', emblemBigBlocks: new Set([b]) });
    expect(cp.plates.some((x) => x.blockIndex === b)).toBe(false);
  });
});

describe('instrumental windows', () => {
  const p = plan(SONG_I);
  const lyr = p.lyrics.lines;

  it('a lyric gap ≥ 6 s is a window; it starts ≥ 1 beat after the last line left and ends ≥ 1 s before the next appears', () => {
    for (const bs of [0.4, 0.5, 0.75, 1]) {
      const ws = instrumentalWindows(p, bs).filter((w) => !w.intro);
      expect(ws.length).toBe(1);
      const w = ws[0];
      const prev = lyr[w.prevLine];
      const next = lyr[w.nextLine];
      const tl = lineTimeline(prev, next, bs, lineHoldBeats(p.lines[w.prevLine], prev));
      expect(w.start).toBeGreaterThanOrEqual(tl.exitEnd + bs - 1e-9);
      expect(w.end).toBeLessThanOrEqual(lineAppearTime(next) - INSTR.leadSec + 1e-9);
      expect(w.end - w.start).toBeGreaterThanOrEqual(INSTR.minSec);
    }
  });

  it('short gaps stay a breath (no window); the intro only after the title card', () => {
    expect(instrumentalWindows(plan([...VERSE_A, ...CHORUS, '', ...VERSE_B])).filter((w) => !w.intro)).toEqual([]);
    // first line at 2 s: no intro window
    expect(instrumentalWindows(p).some((w) => w.intro)).toBe(false);
    // a 14 s intro: a window after the opening card
    const late = plan(SONG_I, 7, undefined, 14);
    const intro = instrumentalWindows(late).find((w) => w.intro)!;
    expect(intro).toBeTruthy();
    expect(intro.start).toBeGreaterThan(5);
    expect(intro.end).toBeLessThanOrEqual(lineAppearTime(late.lyrics.lines[0]) - INSTR.leadSec + 1e-9);
  });

  it('frame.music wins: no instrumental there → none; else clipped to both windows', () => {
    const ws = instrumentalWindows(p);
    const w = ws.find((x) => !x.intro)!;
    const mid = (w.start + w.end) / 2;
    const music = (inst: MusicEventState['instrumental']): MusicEventState => ({ build: 0, dropAt: null, dropStrength: 0, silence: 0, silenceAt: null, instrumental: inst });
    expect(activeWindow(ws, mid)).toMatchObject({ start: w.start, end: w.end });
    expect(activeWindow(ws, mid, music(null))).toBeNull();
    const a = activeWindow(ws, mid, music({ start: w.start + 1, end: w.end + 5, progress: 0.3 }))!;
    expect(a.start).toBeCloseTo(w.start + 1);
    expect(a.end).toBeCloseTo(w.end);
  });

  it('moment clock: shots on the beat, a drop cuts to the next shot exactly on it, silence freezes', () => {
    const win = { start: 10, end: 20 };
    const base = { build: 0, dropAt: null, dropStrength: 0, silence: 0, silenceAt: null, instrumental: null } as MusicEventState;
    const c = momentClock(win, 13.1, 0.5, 2, null);
    expect(c.shot).toBe(3);
    expect(c.shotT).toBeCloseTo(0.1);
    // drop at 12.3 (shot 2 running): from 12.3 on, shot 3 starts there
    const d1 = momentClock(win, 12.29, 0.5, 2, { ...base, dropAt: 12.3 });
    expect(d1.shot).toBe(2);
    const d2 = momentClock(win, 12.3, 0.5, 2, { ...base, dropAt: 12.3 });
    expect(d2.shot).toBe(3);
    expect(d2.shotT).toBeCloseTo(0);
    expect(d2.dropped).toBe(true);
    const f = momentClock(win, 15, 0.5, 2, { ...base, silence: 0.8, silenceAt: 14 });
    expect(f.frozen).toBe(true);
    expect(f.t).toBe(14);
    expect(f.shot).toBe(momentClock(win, 14, 0.5, 2, null).shot);
    // the last shot of the window is flagged (the whole sleeve)
    expect(momentClock(win, 19.5, 0.5, 2, null).last).toBe(true);
    expect(momentClock(win, 15.5, 0.5, 2, null).last).toBe(false);
  });
});

describe('moment choice', () => {
  it('deterministic, one per window, only available kinds, never the title in the intro', () => {
    const late = plan(SONG_I, 11, undefined, 14);
    const ws = instrumentalWindows(late);
    const a = chooseMoments(late, ws, { coverStyle: null, emblem: true, title: true, words: true });
    expect(chooseMoments(late, ws, { coverStyle: null, emblem: true, title: true, words: true })).toEqual(a);
    expect(a.length).toBe(ws.length);
    expect(a.every((m) => m.kind !== 'cover')).toBe(true);
    for (let seed = 1; seed < 40; seed++) {
      const pp = plan(SONG_I, seed, undefined, 14);
      const ms = chooseMoments(pp, instrumentalWindows(pp), { coverStyle: 'crops', emblem: true, title: true, words: true });
      for (const m of ms) if (m.window.intro) expect(m.kind).not.toBe('title');
    }
    expect(chooseMoments(late, ws, { emblem: true, force: 'off' })).toEqual([]);
    expect(chooseMoments(late, ws, { emblem: false, title: false, words: false, coverStyle: null })).toEqual([]);
  });

  it('arc: only the peak plays big; no words while nobody sings', () => {
    const tally = (stage: 'open' | 'peak' | 'resolve') => {
      const n: Record<MomentKind, number> = { emblem: 0, cover: 0, title: 0, words: 0 };
      for (let seed = 1; seed <= 200; seed++) {
        const pp = plan(SONG_I, seed);
        const arc = songArc(pp, { force: stage });
        for (const m of chooseMoments(pp, instrumentalWindows(pp), { arc, coverStyle: 'crops', emblem: true, title: true, words: true })) {
          n[m.kind]++;
          expect(m.big).toBe(stage === 'peak');
        }
      }
      return n;
    };
    const open = tally('open');
    const peak = tally('peak');
    const resolve = tally('resolve');
    // title and hook words are off in automatic choice (user, 22 Dec 2026): the song's object plays the gap
    for (const n of [open, peak, resolve]) { expect(n.title + n.words).toBe(0); expect(n.emblem).toBeGreaterThan(0); }
    // cover moments are off in automatic choice (user, 8 Dec 2026)
    expect(peak.cover + resolve.cover + open.cover).toBe(0);
    expect(MOMENT_KINDS.length).toBe(4);
  });

  it('the hook gives the ghost words (content words only)', () => {
    const p = buildPlan({ lyrics: makeLyrics(SONG_I), seed: 3, registry, title: 'Burning' });
    const w = hookWords(p);
    expect(w.length).toBeGreaterThan(0);
    expect(w.map((x) => x.toLowerCase())).not.toContain('we');
  });

  it('the cover store plays the moment of the window (words → title under the type-wall)', () => {
    const p = plan(SONG_I, 4);
    const cp = buildCoverPlan(p, { stats: RICH, instrForce: 'words', emblem: true, title: true });
    const s = new CoverStore();
    s.setPlan(p, cp);
    expect(hookWords(p).length).toBeGreaterThan(0);
    const w = cp.moments[0].window;
    const frame = { time: (w.start + w.end) / 2, beat: { beatSec: 0.5 } as never, music: undefined };
    expect(s.momentAt(frame)?.kind).toBe('words');
    s.sceneId = 'type-wall';
    expect(s.momentAt(frame)?.kind).toBe('title');
    expect(s.momentAt({ ...frame, time: w.start - 0.5 })).toBeNull();
  });
});

describe('emblem moments', () => {
  it('emblem moments become appearances in their windows; other moments keep the emblem out', () => {
    const p = plan(SONG_I, 9);
    const ws = instrumentalWindows(p);
    const moments = chooseMoments(p, ws, { emblem: true, force: 'emblem' });
    const s = buildEmblemSchedule(p, { isBigEntrance: isBig, moments });
    const m = s.appearances.filter((a) => a.moment !== undefined);
    expect(m.length).toBe(moments.length);
    for (const a of m) expect(a.size).toBeGreaterThan(0.3);
    const cover = chooseMoments(p, ws, { coverStyle: 'crops', force: 'cover' });
    const s2 = buildEmblemSchedule(p, { isBigEntrance: isBig, moments: cover });
    for (const a of s2.appearances) for (const mm of cover) expect(a.end <= mm.window.start || a.start >= mm.window.end).toBe(true);
    // never overlapping
    for (let i = 1; i < s.appearances.length; i++) expect(s.appearances[i].start).toBeGreaterThanOrEqual(s.appearances[i - 1].end - 1e-9);
  });
});

describe('placement never enters the text box', () => {
  const boxes: [number, number, number, number][] = [[0, 0, 0.5, 0.18], [0.3, -0.1, 0.4, 0.12], [-0.4, 0.2, 0.3, 0.1], [0, 0, 0.85, 0.3], [0, 0.05, 0.6, 0.38]];
  const inBox = (r: Rect, b: number[]) => overlaps(r, [b[0] - b[2] - PAD + 1e-6, b[1] - b[3] - PAD + 1e-6, b[0] + b[2] + PAD - 1e-6, b[1] + b[3] + PAD - 1e-6]);

  it('plates', () => {
    for (const b of boxes) for (const side of [-1, 1]) {
      const s = plateSpot(b, side, 16 / 9, 0.62);
      if (!s) continue;
      expect(inBox([s.x - s.size / 2, s.y - s.size / 2, s.x + s.size / 2, s.y + s.size / 2], b)).toBe(false);
      expect(Math.abs(s.y) + s.size / 2).toBeLessThanOrEqual(0.5);
    }
  });

  it('collage pieces (every step, every seed): never in the box, never off screen', () => {
    for (const b of boxes) for (const side of [-1, 1]) for (let step = 0; step < 6; step++) {
      const pieces = collageLayout(b, side, 16 / 9, 4, 5, 77 + step, step);
      for (const c of pieces) {
        const r = pieceBounds(c);
        expect(inBox(r, b)).toBe(false);
        expect(r[1]).toBeGreaterThanOrEqual(-0.5);
        expect(r[3]).toBeLessThanOrEqual(0.5);
      }
    }
    // jumps: a new step gives a new layout (not a slide of the old one)
    const a = collageLayout(boxes[0], 1, 16 / 9, 4, 5, 9, 0);
    const b2 = collageLayout(boxes[0], 1, 16 / 9, 4, 5, 9, 1);
    expect(a.map((c) => c.x)).not.toEqual(b2.map((c) => c.x));
  });

  it('no free room → no region', () => {
    expect(freeRegion([0, 0, 0.88, 0.45], 1, 16 / 9)).toBeNull();
  });
});

describe('duotone inks', () => {
  it('dark ground: deep shadow, light ink; paper: ink shadow, paper light', () => {
    const roles = { deep: [0.05, 0.05, 0.08], mid: [0.12, 0.12, 0.2], accent: [0.8, 0.4, 0.2], glow: [0.95, 0.8, 0.6], text: [0.95, 0.95, 0.95], hero: [1, 1, 1] } as never;
    const dark = duotoneInks(roles, 0);
    expect(dark.shadow[0]).toBeLessThan(dark.light[0]);
    const paperRoles = { ...(roles as object), deep: [0.93, 0.9, 0.85], text: [0.1, 0.1, 0.12] } as never;
    const light = duotoneInks(paperRoles, 1);
    expect(light.shadow[0]).toBeLessThan(light.light[0]);
    expect(light.light[0]).toBeGreaterThan(0.7);
  });
});
