// Palette: colour maths, extraction from synthetic artwork, roles + contrast, verse/chorus, fallback.
import { describe, expect, it } from 'vitest';
import type { SongMood } from '../../core/types';
import { rng } from '../../plan/seed';
import {
  contrastRatio, lchToSrgb, linearToOklab, oklabToLinear, parseHex, srgbToLch, srgbToOklab, toHex, toLinear, type RGB,
} from './color';
import {
  MIN_TEXT_CONTRAST, PALETTE_ROLES, backgroundCeiling, buildPalette, extractSwatches, fallbackSwatches, keyColors,
  parsePaletteOverride, resolveRoles, swatchFromSrgb, warmth, type PaletteRoles, type Swatch,
} from './palette';

const mood = (over: Partial<SongMood> = {}): SongMood => ({
  energy: 0.5, valence: 0, tempo: 110, mode: null, genres: [], motifs: [], confidence: 0.9, ...over,
});

/** RGBA pixels: `parts` = [colour, share] filled in order (row-major), n×n */
function image(parts: [RGB, number][], n = 48): Uint8ClampedArray {
  const px = new Uint8ClampedArray(n * n * 4);
  let i = 0;
  for (const [c, share] of parts) {
    const count = Math.round(share * n * n);
    for (let k = 0; k < count && i < n * n; k++, i++) {
      px[i * 4] = Math.round(c[0] * 255);
      px[i * 4 + 1] = Math.round(c[1] * 255);
      px[i * 4 + 2] = Math.round(c[2] * 255);
      px[i * 4 + 3] = 255;
    }
  }
  return px;
}

const dE = (a: RGB, b: RGB) => {
  const x = srgbToOklab(a);
  const y = srgbToOklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

function checkContrast(r: PaletteRoles) {
  const bg = backgroundCeiling(r);
  expect(contrastRatio(r.text, bg)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 1e-6);
  expect(contrastRatio(r.hero, bg)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 1e-6);
  expect(contrastRatio(r.text, r.deep)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
}

describe('colour maths', () => {
  it('OKLab round-trips and white/black contrast is 21', () => {
    for (const c of [[0.2, 0.5, 0.9], [1, 0.4, 0.1], [0.03, 0.03, 0.05]] as [number, number, number][]) {
      const back = oklabToLinear(linearToOklab(c));
      back.forEach((v, i) => expect(v).toBeCloseTo(c[i], 5));
    }
    expect(contrastRatio([1, 1, 1], [0, 0, 0])).toBeCloseTo(21, 5);
    expect(toHex(parseHex('#ff8800')!)).toBe('#ff8800');
    expect(parseHex('f80')).toEqual(parseHex('ff8800'));
  });

  it('lchToSrgb always lands in gamut and keeps lightness when it can', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const c = lchToSrgb([r(), r() * 0.4, r() * 360]);
      c.forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); });
    }
    expect(srgbToLch(lchToSrgb([0.6, 0.5, 30]))[0]).toBeCloseTo(0.6, 2);
  });
});

describe('extractSwatches', () => {
  const RED: RGB = [0.82, 0.1, 0.1];
  const BLUE: RGB = [0.1, 0.2, 0.8];

  it('a two-colour image gives exactly those two colours, half each', () => {
    const sw = extractSwatches(image([[RED, 0.5], [BLUE, 0.5]]));
    expect(sw).toHaveLength(2);
    const red = sw.find((s) => dE(s.rgb, RED) < 0.01);
    const blue = sw.find((s) => dE(s.rgb, BLUE) < 0.01);
    expect(red?.weight).toBeCloseTo(0.5, 2);
    expect(blue?.weight).toBeCloseTo(0.5, 2);
  });

  it('is deterministic', () => {
    const r = rng(3);
    const px = new Uint8ClampedArray(48 * 48 * 4).map((_, i) => (i % 4 === 3 ? 255 : Math.floor(r() * 256)));
    expect(extractSwatches(px)).toEqual(extractSwatches(px));
  });

  it('keeps a small vivid area (an orange sun on a night sky)', () => {
    const ORANGE: RGB = [1, 0.54, 0.16];
    const sw = extractSwatches(image([[[0.05, 0.13, 0.26], 0.6], [[0.12, 0.27, 0.4], 0.33], [ORANGE, 0.07]]));
    expect(sw.some((s) => dE(s.rgb, ORANGE) < 0.03)).toBe(true);
  });

  it('skips transparent pixels and returns [] for an empty image', () => {
    const px = image([[RED, 1]]);
    for (let i = 3; i < px.length; i += 4) px[i] = 0;
    expect(extractSwatches(px)).toEqual([]);
  });
});

describe('buildPalette', () => {
  const cover = [swatchFromSrgb([0.05, 0.13, 0.26], 0.5), swatchFromSrgb([0.12, 0.27, 0.4], 0.3), swatchFromSrgb([1, 0.54, 0.16], 0.2)];

  it('verse is keyed on the cool colour, chorus on the warm one', () => {
    const p = buildPalette(cover, { source: 'artwork' });
    const hv = srgbToLch(p.verse.accent)[2];
    const hc = srgbToLch(p.chorus.accent)[2];
    expect(warmth(hc)).toBeGreaterThan(0.8);
    expect(warmth(hv)).toBeLessThan(0);
    expect(dE(p.chorus.accent, [1, 0.54, 0.16])).toBeLessThan(0.12);
  });

  it('enforces text / hero contrast for any cover, also bright ones', () => {
    const r = rng(11);
    const covers: Swatch[][] = [
      [swatchFromSrgb([0.97, 0.97, 0.95], 0.8), swatchFromSrgb([0.95, 0.9, 0.2], 0.2)],
      [swatchFromSrgb([1, 1, 0], 1)],
      [swatchFromSrgb([0, 0, 0], 1)],
    ];
    for (let i = 0; i < 60; i++) {
      covers.push(Array.from({ length: 1 + Math.floor(r() * 5) }, () => swatchFromSrgb([r(), r(), r()], r())));
    }
    for (const c of covers) {
      for (const m of [null, mood({ energy: 1, valence: 1 }), mood({ energy: 0, valence: -1 })]) {
        const p = buildPalette(c, { source: 'artwork', mood: m });
        checkContrast(p.verse);
        checkContrast(p.chorus);
        for (const t of [0.25, 0.5, 0.75]) checkContrast(resolveRoles(p, t));
      }
    }
  });

  it('is deterministic for the same swatches', () => {
    expect(buildPalette(cover, { source: 'artwork' })).toEqual(buildPalette(cover, { source: 'artwork' }));
  });

  it('a monochrome cover stays monochrome (no invented hue)', () => {
    const p = buildPalette([swatchFromSrgb([0.1, 0.1, 0.1], 0.6), swatchFromSrgb([0.8, 0.8, 0.8], 0.4)], { source: 'artwork' });
    expect(keyColors(p.swatches)).toBeNull();
    for (const k of PALETTE_ROLES) expect(srgbToLch(p.verse[k])[1]).toBeLessThan(0.03);
    expect(srgbToLch(p.chorus.accent)[1]).toBeLessThan(0.04);
  });

  it('backgrounds stay dark: deep / mid well below the text', () => {
    const p = buildPalette([swatchFromSrgb([0.95, 0.95, 0.9], 1)], { source: 'artwork' });
    expect(srgbToLch(p.verse.deep)[0]).toBeLessThan(0.22);
    expect(srgbToLch(p.verse.mid)[0]).toBeLessThan(0.4);
  });

  it('energy raises chroma (mood tone)', () => {
    const calm = buildPalette(cover, { source: 'artwork', mood: mood({ energy: 0 }) });
    const hot = buildPalette(cover, { source: 'artwork', mood: mood({ energy: 1 }) });
    expect(srgbToLch(hot.chorus.mid)[1]).toBeGreaterThan(srgbToLch(calm.chorus.mid)[1]);
  });

  it('resolveRoles: 0 = verse, 1 = chorus', () => {
    const p = buildPalette(cover, { source: 'artwork' });
    for (const k of PALETTE_ROLES) {
      expect(dE(resolveRoles(p, 0)[k], p.verse[k])).toBeLessThan(1e-6);
      expect(dE(resolveRoles(p, 1)[k], p.chorus[k])).toBeLessThan(1e-6);
    }
  });
});

describe('fallback palette (no artwork)', () => {
  it('is deterministic per seed and differs between seeds', () => {
    expect(fallbackSwatches(42, null)).toEqual(fallbackSwatches(42, null));
    expect(fallbackSwatches(42, mood())).not.toEqual(fallbackSwatches(43, mood()));
  });

  it('bright songs get warm hues, dark songs cool ones; no mood = nearly grey', () => {
    for (let seed = 1; seed < 30; seed++) {
      const warmMain = srgbToLch(fallbackSwatches(seed, mood({ valence: 0.8 }))[0].rgb)[2];
      const coolMain = srgbToLch(fallbackSwatches(seed, mood({ valence: -0.8 }))[0].rgb)[2];
      expect(warmMain).toBeGreaterThan(10);
      expect(warmMain).toBeLessThan(115);
      expect(coolMain).toBeGreaterThan(190);
      expect(coolMain).toBeLessThan(300);
      expect(Math.max(...fallbackSwatches(seed, null).map((s) => srgbToLch(s.rgb)[1]))).toBeLessThan(0.04);
    }
  });

  it('energy raises chroma', () => {
    const c = (e: number) => srgbToLch(fallbackSwatches(5, mood({ energy: e }))[1].rgb)[1];
    expect(c(1)).toBeGreaterThan(c(0));
  });
});

describe('parsePaletteOverride', () => {
  it('reads hex lists and the fallback keyword', () => {
    expect(parsePaletteOverride('fallback')).toBe('fallback');
    expect(parsePaletteOverride(null)).toBeNull();
    expect(parsePaletteOverride('nope')).toBeNull();
    const sw = parsePaletteOverride('ff3366,#1a1a2e, ffd166') as Swatch[];
    expect(sw).toHaveLength(3);
    expect(sw[0].weight).toBeGreaterThan(sw[2].weight);
    expect(sw.reduce((s, x) => s + x.weight, 0)).toBeCloseTo(1, 6);
    expect(toHex(sw[0].rgb)).toBe('#ff3366');
  });

  it('linear helpers are consistent', () => {
    expect(toLinear([1, 1, 1])).toEqual([1, 1, 1]);
  });
});
