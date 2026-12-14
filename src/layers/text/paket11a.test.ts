// Paket 11A: flats (plates / bars), syllable-step, new layouts' plates.
import { describe, expect, it } from 'vitest';
import type { PaletteRoles } from '../shared/palette';
import { PLATE_CONTRAST, contrast, labelColors, plateColor } from './flats';
import { getEntrance, getEntranceMeta, restPose } from './entrances';
import { makeTarget } from './entrances/readable';
import type { EntranceParams } from './entrances/types';
import { getLayout } from './layouts';
import type { LayoutInput } from './layouts/types';

const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
const measureLine = (texts: string[], heroIndex: number, width = 1778, seed = 7): LayoutInput => ({
  words: texts.map((text, index) => ({ index, text, isHero: index === heroIndex, emWidth: 0.45 * text.length })),
  heroIndex, viewport: { width, height: 1000 }, font, intensity: 0.9, section: 'verse', seed,
});

const params = (over: Partial<EntranceParams> = {}): EntranceParams => ({
  durationBeats: 1, durationSec: 0.5, intensity: 0.7, direction: 'right', easing: null, phase: 'in', seed: 7, ...over,
});

const roles = (text: [number, number, number], accent: [number, number, number], deep: [number, number, number]): PaletteRoles => ({
  deep, mid: deep, accent, glow: accent, text, hero: text,
} as PaletteRoles);

describe('Kruger plate colour', () => {
  it('always reads against the text (WCAG ≥ 4.5), on dark and on paper', () => {
    const cases: PaletteRoles[] = [
      roles([0.95, 0.95, 0.95], [0.9, 0.3, 0.2], [0.05, 0.05, 0.08]),
      roles([0.95, 0.95, 0.95], [0.9, 0.9, 0.85], [0.1, 0.1, 0.1]),
      roles([0.08, 0.07, 0.06], [0.2, 0.25, 0.6], [0.9, 0.88, 0.84]),
      roles([0.08, 0.07, 0.06], [0.1, 0.1, 0.1], [0.9, 0.88, 0.84]),
      roles([0.6, 0.6, 0.6], [0.6, 0.6, 0.6], [0.6, 0.6, 0.6]),
    ];
    for (const r of cases) expect(contrast(plateColor(r), r.text)).toBeGreaterThanOrEqual(PLATE_CONTRAST - 1e-6);
    for (const r of cases) { const l = labelColors(r); expect(contrast(l.plate, l.ink)).toBeGreaterThanOrEqual(4.5 - 1e-6); }
  });
});

describe('bass-bars', () => {
  it('bars come and go; at rest no bar and no mask is left', () => {
    const e = getEntrance('bass-bars')!;
    const meta = getEntranceMeta('bass-bars')!;
    const t = makeTarget(false, 0, meta.bars);
    expect(t.bars!.length).toBe(meta.bars);
    let seen = 0;
    for (let k = 1; k < 20; k++) {
      t.pose = restPose();
      for (const b of t.bars!) b.opacity = 0;
      e.apply(t, k / 20, params());
      seen = Math.max(seen, ...t.bars!.map((b) => b.opacity));
    }
    expect(seen).toBeGreaterThan(0.5);
    t.pose = restPose();
    for (const b of t.bars!) b.opacity = 0;
    e.apply(t, 1, params());
    expect(t.bars!.every((b) => b.opacity === 0)).toBe(true);
    expect(t.pose.clip).toBeNull();
  });
});

describe('syllable-step', () => {
  it('a later syllable is still down while the first one has risen', () => {
    const e = getEntrance('syllable-step')!;
    const t = makeTarget(true, 0);
    const syllables = [{ at: 0, from: 0 }, { at: 0.5, from: 4 }];
    e.apply(t, 0.3, params({ durationSec: 1, syllables }));
    const g = t.glyphs!;
    expect(g[0].pose.opacity).toBeGreaterThan(0.9);
    expect(g[5].pose.opacity).toBe(0);
    for (const x of g) x.pose = restPose();
    e.apply(t, 1, params({ durationSec: 1, syllables }));
    for (const x of g) expect(x.pose.opacity).toBe(1);
  });
});

describe('kruger-bar plates', () => {
  it('every word gets a plate; the hero has a band of its own', () => {
    const inp = measureLine(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2);
    const { words } = getLayout('kruger-bar')!.place(inp);
    for (const w of words) expect(w.plate).toBeDefined();
    const heroY = words[2].y;
    expect(words.filter((w) => w.y === heroY)).toHaveLength(1);
  });

  it('plates stay on screen at every aspect', () => {
    for (const width of [2333, 1778, 1333, 563]) {
      for (const seed of [1, 2, 3, 4]) {
        const inp = measureLine(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT', 'AGAIN'], 2, width, seed);
        inp.words.forEach((iw, i) => {
          const p = getLayout('kruger-bar')!.place(inp).words[i];
          const pl = p.plate!;
          const l = p.x - pl.padX * p.fontSize, r = p.x + (iw.emWidth + pl.padX) * p.fontSize;
          const b = p.y + (font.descender - pl.padBottom) * p.fontSize, t = p.y + (font.capHeight + pl.padTop) * p.fontSize;
          expect(Math.max(-l, r), `${width}`).toBeLessThanOrEqual(width / 2);
          expect(Math.max(-b, t)).toBeLessThanOrEqual(500);
        });
      }
    }
  });
});
