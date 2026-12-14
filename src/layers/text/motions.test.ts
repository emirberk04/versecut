// Specific tests for the Stage 2 entrances and layouts (the generic contract — rest pose at
// progress 1, every word inside the viewport … — is in text.test.ts).
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../plan/PlanBuilder';
import { GATED_ENTRANCES } from '../../plan/motionRules';
import type { LyricLine, LyricsResult, SectionKind } from '../../core/types';
import { getEase } from './easing';
import {
  REF_FONT_SIZE, getEntrance, getEntranceMeta, listEntrances, resetPose, restPose,
  type EntranceParams, type GlyphTarget, type WordTarget,
} from './entrances';
import { getLayout, getLayoutMeta, listLayouts, type LayoutInput, type WordPlacement } from './layouts';

function target(glyphCount = 0): WordTarget {
  const glyphs: GlyphTarget[] | null = glyphCount
    ? Array.from({ length: glyphCount }, (_, index) => ({
      index, char: 'W', pose: restPose(), bounds: [-150 + index * 50, -20, -100 + index * 50, 110], text: null as never,
    }))
    : null;
  return {
    pose: restPose(), bounds: [-150, -20, 150, 110], width: 300, height: 130, em: REF_FONT_SIZE,
    text: 'WORD', isHero: false, index: 0, count: 3, glyphs, mesh: null as never, object: null as never,
  };
}
const params = (over: Partial<EntranceParams> = {}): EntranceParams => ({
  durationBeats: 0.5, durationSec: 0.25, intensity: 0.5, direction: 'up', easing: null, phase: 'in', seed: 1, ...over,
});
const apply = (id: string, progress: number, over: Partial<EntranceParams> = {}, t = target()) => {
  resetPose(t.pose);
  if (t.glyphs) for (const g of t.glyphs) resetPose(g.pose);
  getEntrance(id)!.apply(t, progress, params(over));
  return t;
};

describe('entrance library', () => {
  it('has the Stage 2 entrances (first, ids are stable) with the roles the plan needs', () => {
    const ids = listEntrances().map((e) => e.id);
    expect(ids.slice(0, 6)).toEqual(['mask-up', 'letter-rise', 'zoom-punch', 'from-behind-camera', 'blur-in', 'drop-bounce']);
    // the big-move budget needs a non-big hero entrance besides the big one
    const heroes = listEntrances().filter((e) => e.meta.role !== 'word');
    expect(heroes.some((e) => e.meta.isBig)).toBe(true);
    expect(heroes.filter((e) => !e.meta.isBig && e.meta.role === 'hero').map((e) => e.id)).toContain('zoom-punch');
    expect(getEntranceMeta('from-behind-camera')).toMatchObject({ isBig: true, role: 'hero' });
    expect(getEntranceMeta('letter-rise')?.perGlyph).toBe(true);
  });

  it('every entrance is pure, at rest at 1, invisible at 0 (in and out), and blur ends at 0', () => {
    for (const { id } of listEntrances()) {
      for (const phase of ['in', 'out'] as const) {
        const a = apply(id, 0.37, { phase, intensity: 0.8 });
        const b = apply(id, 0.37, { phase, intensity: 0.8 });
        expect(a.pose).toEqual(b.pose);
        const end = apply(id, 1, { phase }, target(4));
        // at rest (a mask may stay in place — it covers the whole word)
        const norm = (p: typeof end.pose) => ({ ...p, x: p.x + 0, y: p.y + 0, clip: null });
        expect(norm(end.pose)).toEqual(restPose());
        for (const g of end.glyphs!) expect(norm(g.pose)).toEqual(restPose());
        const start = apply(id, 0, { phase }, target(4));
        const hidden = start.pose.opacity === 0 || start.glyphs!.every((g) => g.pose.opacity === 0)
          || (start.pose.clip !== null && id === 'mask-up');
        expect(hidden, `${id} ${phase}`).toBe(true);
      }
    }
  });
});

describe('letter-rise', () => {
  it('letters rise in order with a ~20 ms stagger, power3.out', () => {
    const t = apply('letter-rise', 0.2, { durationSec: 0.5 }, target(5));
    const ys = t.glyphs!.map((g) => g.pose.y);
    for (const y of ys) expect(y).toBeLessThan(0);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThan(ys[i - 1]); // later letters are lower
    expect(t.pose.y).toBe(0); // the word itself stays
    // stagger 0.02 s / 0.5 s = 0.04 of the entrance per letter
    const step = 0.04;
    const span = 1 - step * 4;
    const t2 = apply('letter-rise', step * 2, { durationSec: 0.5, intensity: 0 }, target(5));
    expect(t2.glyphs![2].pose.opacity).toBe(0);
    expect(t2.glyphs![1].pose.y).toBeCloseTo(-35 * (1 - getEase('power3.out')(step / span)), 6);
  });

  it('long words still land: the stagger is capped', () => {
    const t = apply('letter-rise', 0.7, { durationSec: 0.05 }, target(12));
    expect(t.glyphs![11].pose.opacity).toBeGreaterThan(0);
  });

  it('first letter leaves first on exit, upwards; calm verse moves less than chorus', () => {
    const t = apply('letter-rise', 0.9, { phase: 'out' }, target(4));
    expect(t.glyphs![0].pose.y).toBeGreaterThan(t.glyphs![3].pose.y);
    expect(t.glyphs![0].pose.y).toBeGreaterThan(0);
    const calm = apply('letter-rise', 0.1, { intensity: 0.1 }).pose.y;
    const loud = apply('letter-rise', 0.1, { intensity: 1 }).pose.y;
    expect(loud).toBeLessThan(calm);
  });
});

describe('zoom-punch', () => {
  it('slams from ~140 % to 100 % with expo.out within 0.25 beat', () => {
    const t = apply('zoom-punch', 0.02, { durationBeats: 0.25, intensity: 0.57 });
    expect(t.pose.scaleX).toBeGreaterThan(1.3);
    expect(t.pose.scaleX).toBeLessThanOrEqual(1.4);
    expect(t.pose.scaleY).toBe(t.pose.scaleX);
    // given 0.5 beat, it still lands after 0.25 beat
    expect(apply('zoom-punch', 0.5, { durationBeats: 0.5 }).pose).toEqual(restPose());
    expect(apply('zoom-punch', 0.25, { durationBeats: 0.5 }).pose.scaleX).toBeGreaterThan(1);
    const soft = apply('zoom-punch', 0.1, { intensity: 0, durationBeats: 0.25 }).pose.scaleX;
    const hard = apply('zoom-punch', 0.1, { intensity: 1, durationBeats: 0.25 }).pose.scaleX;
    expect(hard).toBeGreaterThan(soft);
  });
});

describe('from-behind-camera', () => {
  it('starts screen-filling and white, shrinks into place', () => {
    const t = apply('from-behind-camera', 0.02, { intensity: 1 });
    expect(t.pose.scaleX).toBeGreaterThan(4);
    expect(t.pose.whiten).toBeGreaterThan(0.8);
    const mid = apply('from-behind-camera', 0.5, { intensity: 1 }).pose;
    expect(mid.scaleX).toBeGreaterThan(1);
    expect(mid.scaleX).toBeLessThan(1.2);
    expect(mid.whiten).toBe(0);
  });
});

describe('blur-in', () => {
  it('blur ~20 px → 0 with power2.out, more blur when intense', () => {
    const t = apply('blur-in', 0, { intensity: 0.5 });
    expect(t.pose.blur).toBeCloseTo(19, 6);
    expect(t.pose.opacity).toBe(0);
    const half = apply('blur-in', 0.5, { intensity: 0.5 }).pose;
    expect(half.blur).toBeCloseTo(19 * (1 - getEase('power2.out')(0.5)), 6);
    expect(apply('blur-in', 0.2, { intensity: 1 }).pose.blur).toBeGreaterThan(apply('blur-in', 0.2, { intensity: 0 }).pose.blur);
  });
});

describe('drop-bounce', () => {
  it('falls from above, overshoots below the rest line and squashes, then settles', () => {
    expect(apply('drop-bounce', 0.05, { direction: 'down' }).pose.y).toBeGreaterThan(100);
    // back.out(1.7) overshoots around 60–80 %
    const over = apply('drop-bounce', 0.7, { direction: 'down', intensity: 1 }).pose;
    expect(over.y).toBeLessThan(0);
    expect(over.scaleY).toBeLessThan(1);
    expect(over.scaleX).toBeGreaterThan(1);
    // exit falls on through the floor
    expect(apply('drop-bounce', 0.2, { direction: 'down', phase: 'out' }).pose.y).toBeLessThan(0);
    // 'up' pops from below
    expect(apply('drop-bounce', 0.05, { direction: 'up' }).pose.y).toBeLessThan(0);
  });
});

// ---- layouts ---------------------------------------------------------------------------

const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
const input = (texts: string[], heroIndex: number, width = 1778, intensity = 0.7, seed = 7): LayoutInput => ({
  words: texts.map((text, index) => ({ index, text, isHero: index === heroIndex, emWidth: 0.45 * text.length })),
  heroIndex, viewport: { width, height: 1000 }, font, intensity, section: 'verse', seed,
});

/** Corners of a placed word (rotation included). */
function corners(p: WordPlacement, emWidth: number): [number, number][] {
  const w = emWidth * p.fontSize;
  const ax = (p.anchor?.x ?? 0.5) * w;
  const ay = (p.anchor?.y ?? 0.5) * font.capHeight * p.fontSize;
  const lo = font.descender * p.fontSize - ay;
  const hi = font.ascender * p.fontSize - ay;
  const c = Math.cos(p.rotation ?? 0);
  const s = Math.sin(p.rotation ?? 0);
  return ([[-ax, lo], [w - ax, lo], [-ax, hi], [w - ax, hi]] as [number, number][])
    .map(([x, y]) => [p.x + x * c - y * s, p.y + x * s + y * c]);
}

const LINES: [string[], number][] = [
  [['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2],
  [['BURNING'], 0],
  [['A', 'VERY', 'LONG', 'LINE', 'WITH', 'MANY', 'SMALL', 'WORDS', 'BEFORE', 'THE', 'EXTRAORDINARILY', 'END'], 10],
  [['SUPERCALIFRAGILISTICEXPIALIDOCIOUS', 'IS', 'LONG'], 0],
  [['HOLD', 'ON'], 1],
];

describe('layouts', () => {
  it('Stage 2 layouts + the Stage 3b camera layouts; center-hero is the chorus punch layout', () => {
    expect(listLayouts().map((l) => l.id)).toEqual([
      'center-hero', 'stack', 'diagonal', 'trail', 'scatter-3d',
      // Stage 6D
      'circular', 'split', 'edge-vertical', 'echo-grid', 'giant-back',
      // Paket 11A
      'kruger-bar', 'diagonal-stair', 'corner-caption', 'swiss-grid', 'billing-block',
    ]);
    for (const id of ['center-hero', 'stack', 'diagonal']) expect(getLayoutMeta(id)!.cameraModes).toEqual(['static', 'track']);
    expect(getLayoutMeta('trail')!.cameraModes).toEqual(['track', 'static']);
    expect(getLayoutMeta('scatter-3d')!.cameraModes).toEqual(['journey']);
    expect(getLayoutMeta('center-hero')!.bestFor).toEqual(['chorus']);
    expect(getLayoutMeta('stack')!.bestFor).toContain('verse');
  });

  it('every word box (ascender–descender, rotation included) stays inside the viewport at 21:9, 16:9, 4:3, 9:16', () => {
    for (const { id } of listLayouts()) {
      for (const width of [2333, 1778, 1333, 563]) {
        for (const [texts, hero] of LINES) {
          for (const seed of [1, 2, 3, 4]) {
            const inp = input(texts, hero, width, 0.9, seed);
            const res = getLayout(id)!.place(inp);
            res.words.forEach((p, i) => {
              for (const [x, y] of corners(p, inp.words[i].emWidth)) {
                expect(Math.abs(x), `${id} ${width} ${texts[i]} x`).toBeLessThanOrEqual(width / 2 + 1e-6);
                expect(Math.abs(y), `${id} ${width} ${texts[i]} y`).toBeLessThanOrEqual(500 + 1e-6);
              }
            });
          }
        }
      }
    }
  });

  it('the hero is always the biggest word, clearly', () => {
    for (const { id } of listLayouts()) {
      for (const [texts, hero] of LINES) {
        if (texts.length < 2) continue;
        const { words } = getLayout(id)!.place(input(texts, hero));
        const others = words.filter((_, i) => i !== hero).map((w) => w.fontSize);
        expect(words[hero].fontSize, id).toBeGreaterThanOrEqual(Math.max(...others) * 1.5);
      }
    }
  });

  it('stack: left-aligned rows in reading order, hero on its own row, seeded', () => {
    const inp = input(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2);
    const { words } = getLayout('stack')!.place(inp);
    const rowsY = [...new Set(words.map((w) => w.y))];
    expect(rowsY.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < rowsY.length; i++) expect(rowsY[i]).toBeLessThan(rowsY[i - 1]); // top → bottom
    const heroRow = words.filter((w) => w.y === words[2].y);
    expect(heroRow).toHaveLength(1);
    // all rows start at the same left edge
    const lefts = rowsY.map((y) => Math.min(...words.filter((w) => w.y === y).map((w) => w.x)));
    for (const l of lefts) expect(l).toBeCloseTo(lefts[0], 6);
    for (const w of words) expect(w.anchor).toEqual({ x: 0, y: 0 });
    // the seed changes the poster, the same seed does not
    const other = getLayout('stack')!.place({ ...inp, seed: 99 });
    expect(other).not.toEqual(getLayout('stack')!.place(inp));
  });

  it('diagonal: one tilt of 15–30° for the whole line, both signs across seeds', () => {
    const signs = new Set<number>();
    for (let seed = 0; seed < 20; seed++) {
      const { words } = getLayout('diagonal')!.place(input(['WE', 'ARE', 'BURNING'], 2, 1778, 0.7, seed));
      const r = words[0].rotation!;
      for (const w of words) expect(w.rotation).toBe(r);
      const deg = (Math.abs(r) * 180) / Math.PI;
      expect(deg).toBeGreaterThanOrEqual(15);
      expect(deg).toBeLessThanOrEqual(30);
      signs.add(Math.sign(r));
      // words follow the axis: later words further along it
      const along = (w: WordPlacement) => w.x * Math.cos(r) + w.y * Math.sin(r);
      expect(along(words[1])).toBeGreaterThan(along(words[0]));
      expect(along(words[2])).toBeGreaterThan(along(words[1]));
    }
    expect(signs).toEqual(new Set([-1, 1]));
  });
});

describe('plan uses the library', () => {
  const line = (text: string, start: number, section: SectionKind, groupId: number): LyricLine => {
    const ws = text.split(' ');
    return {
      start, end: start + 4, text, section, groupId,
      words: ws.map((w, i) => ({ text: w, start: start + i * 0.5, end: start + i * 0.5 + 0.45, syllables: 1 })),
    } as LyricLine;
  };

  it('every entrance and layout gets used over many songs (each keeps its own vocabulary); center-hero mostly in choruses', () => {
    const lines: LyricLine[] = [];
    let t = 2;
    const verse = ['cold light on an empty street', 'i count the hours in the dark', 'every window keeps a secret', 'nobody answers when i call'];
    const chorus = ['we are burning through the night', 'hearts on fire hold on tight', 'let the thunder shake the sky', 'we are burning you and i'];
    for (let rep = 0; rep < 3; rep++) {
      verse.forEach((l) => { lines.push(line(`${l} ${rep}`, t, 'verse', -1)); t += 4; });
      chorus.forEach((l, i) => { lines.push(line(l, t, 'chorus', i)); t += 4; });
    }
    const lyrics = { source: 'none', synced: true, wordSynced: false, instrumental: false, lines } as unknown as LyricsResult;
    const seenE = new Set<string>();
    const seenL = new Set<string>();
    let centerChorus = 0, centerOther = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const plan = buildPlan({ lyrics, seed, registry: { entrances: listEntrances(), layouts: listLayouts() } });
      for (const p of plan.lines) {
        seenE.add(p.entrance.id); seenE.add(p.heroEntrance.id); seenL.add(p.layoutId);
        if (p.layoutId === 'center-hero') { if (p.section === 'chorus') centerChorus++; else centerOther++; }
        // word entrances are never hero-only ones
        expect(getEntranceMeta(p.entrance.id)!.role).not.toBe('hero');
      }
    }
    // Paket 11A: rule-gated entrances only run where their language belongs (motionRules.test.ts)
    expect([...seenE].filter((id) => !GATED_ENTRANCES.has(id)).sort())
      .toEqual(listEntrances().map((e) => e.id).filter((id) => !GATED_ENTRANCES.has(id)).sort());
    // every layout the plan can use under the static camera (journey-only layouts need a journey line)
    for (const id of ['center-hero', 'diagonal', 'stack']) expect(seenL.has(id), id).toBe(true);
    expect(centerChorus).toBeGreaterThan(centerOther * 2);
  });
});
