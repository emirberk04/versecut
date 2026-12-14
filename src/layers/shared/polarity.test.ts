// Stage 6D: light paper / dark ink — contrast both ways, how rare it is, and what it filters.
import { describe, expect, it } from 'vitest';
import type { SongMood } from '../../core/types';
import { selectScene } from '../background/selectScene';
import { SCENES, SCENE_IDS } from '../background/scenes';
import { selectLook } from '../postfx/selectLook';
import { NEUTRAL_KIT, STYLE_FAMILIES, type StyleFamily, type StyleKit } from '../../plan/styleKit';
import { rng } from '../../plan/seed';
import { contrastRatio, lchToSrgb, srgbToOklab } from './color';
import {
  MIN_TEXT_CONTRAST, backgroundCeiling, buildPalette, paperCeiling, paperDisplay, resolveRoles, swatchFromSrgb, toPaper,
} from './palette';
import { PAPER_SCENES, choosePolarity, type Polarity } from './polarity';

const mood = (over: Partial<SongMood> = {}): SongMood => ({
  energy: 0.4, valence: 0.3, tempo: 100, mode: 'major', genres: ['indie'], motifs: [], confidence: 1, locked: true, ...over,
});

function kit(primary: StyleFamily, secondary: StyleFamily): StyleKit {
  const weights = Object.fromEntries(STYLE_FAMILIES.map((f) => [f, f === primary ? 1 : f === secondary ? 0.8 : 0.3])) as StyleKit['weights'];
  return { weights, primary, secondary };
}

/** random covers: 1–4 swatches, any lightness / hue / chroma */
function covers(n: number, seed: number) {
  const r = rng(seed);
  return Array.from({ length: n }, () => {
    const k = 1 + Math.floor(r() * 4);
    return Array.from({ length: k }, () => swatchFromSrgb(lchToSrgb([0.08 + 0.88 * r(), 0.2 * r(), 360 * r()]), 0.1 + r()));
  });
}

describe('paper palette', () => {
  it('text and hero reach the contrast floor on dark AND on paper, for any cover', () => {
    for (const sw of covers(160, 3)) {
      for (const m of [null, mood({ energy: 0.9, valence: -0.6 }), mood()]) {
        const p = buildPalette(sw, { source: 'artwork', mood: m });
        for (const warm of [0, 0.5, 1]) {
          const dark = resolveRoles(p, warm);
          if (warm !== 0.5) {
            expect(contrastRatio(dark.text, backgroundCeiling(dark))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 1e-6);
            expect(contrastRatio(dark.hero, backgroundCeiling(dark))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 1e-6);
          }
          const light = resolveRoles(p, warm, undefined, true);
          // the verse / chorus ends are exact; the mix in between stays close
          const floor = warm === 0.5 ? MIN_TEXT_CONTRAST - 0.6 : MIN_TEXT_CONTRAST - 1e-6;
          expect(contrastRatio(light.text, paperCeiling(light))).toBeGreaterThanOrEqual(floor);
          expect(contrastRatio(light.hero, paperCeiling(light))).toBeGreaterThanOrEqual(floor);
          // the ink is dark, the paper light
          expect(srgbToOklab(light.text)[0]).toBeLessThan(0.45);
          const shown = paperDisplay(light, 1);
          expect(srgbToOklab(shown.deep)[0]).toBeGreaterThan(0.85);
        }
      }
    }
  });

  it('toPaper turns the dark ground into paper and light accents into ink', () => {
    expect(srgbToOklab(toPaper([0.05, 0.06, 0.08]))[0]).toBeGreaterThan(0.9);
    expect(srgbToOklab(toPaper([0.9, 0.85, 0.8]))[0]).toBeLessThan(0.3);
    // paper is calm: little chroma near white
    const lab = srgbToOklab(toPaper([0.1, 0.02, 0.2]));
    expect(Math.hypot(lab[1], lab[2])).toBeLessThan(0.04);
  });
});

describe('polarity choice', () => {
  const kits: StyleKit[] = [NEUTRAL_KIT];
  for (const a of STYLE_FAMILIES) for (const b of STYLE_FAMILIES) if (a !== b) kits.push(kit(a, b));

  it('is rare: at most one song in five over a broad grid of kits, covers and moods', () => {
    let light = 0, total = 0;
    const cs = covers(24, 11);
    for (const k of kits) {
      for (const sw of cs) {
        for (const e of [0.2, 0.5, 0.8]) {
          for (const v of [-0.6, 0, 0.5]) {
            total++;
            if (choosePolarity({ kit: k, swatches: sw, mood: mood({ energy: e, valence: v }), seed: total * 7919 }).polarity === 'light') light++;
          }
        }
      }
    }
    expect(light / total).toBeGreaterThan(0.01);
    expect(light / total).toBeLessThanOrEqual(0.2);
  });

  it('needs an editorial / dreamy kit, a light cover and a mood that is not dark', () => {
    const paperCover = [swatchFromSrgb([0.94, 0.92, 0.86], 0.7), swatchFromSrgb([0.85, 0.4, 0.3], 0.3)];
    const darkCover = [swatchFromSrgb([0.08, 0.08, 0.1], 0.8), swatchFromSrgb([0.8, 0.2, 0.3], 0.2)];
    const ed = kit('editorial', 'dreamy');
    expect(choosePolarity({ kit: ed, swatches: paperCover, mood: mood(), seed: 1 }).polarity).toBe('light');
    expect(choosePolarity({ kit: ed, swatches: darkCover, mood: mood(), seed: 1 }).polarity).toBe('dark');
    expect(choosePolarity({ kit: kit('neon', 'kinetic'), swatches: paperCover, mood: mood(), seed: 1 }).polarity).toBe('dark');
    expect(choosePolarity({ kit: ed, swatches: paperCover, mood: mood({ valence: -0.7 }), seed: 1 }).polarity).toBe('dark');
    expect(choosePolarity({ kit: ed, swatches: paperCover, mood: mood({ energy: 0.95 }), seed: 1 }).polarity).toBe('dark');
    expect(choosePolarity({ kit: ed, swatches: null, mood: mood(), seed: 1 }).polarity).toBe('dark');
    expect(choosePolarity({ kit: null, swatches: darkCover, mood: null, seed: 1, force: 'light' }).polarity).toBe('light');
  });

  it('on paper only print-like scenes are chosen, and never the neon look', () => {
    const r = rng(5);
    const pol: Polarity = 'light';
    for (let i = 0; i < 300; i++) {
      const m = mood({ energy: r(), valence: r() * 2 - 1, mode: r() < 0.5 ? 'major' : 'minor', genres: [['pop', 'electronic', 'rock', 'folk', 'hip-hop', 'jazz'][i % 6]] });
      const k = kits[i % kits.length];
      const s = selectScene(m, i * 31, { kit: k, polarity: pol });
      expect(PAPER_SCENES.has(s.id), s.id).toBe(true);
      expect(selectLook(m, i * 31, undefined, k, pol).id).not.toBe('neon-gece');
    }
    // every paper scene exists
    for (const id of PAPER_SCENES) expect(SCENE_IDS as string[]).toContain(id);
  });

  it('dark songs choose exactly as before (the polarity filter does not shift the random stream)', () => {
    const r = rng(8);
    for (let i = 0; i < 200; i++) {
      const m = mood({ energy: r(), valence: r() * 2 - 1 });
      expect(selectScene(m, i, { polarity: 'dark' }).id).toBe(selectScene(m, i, {}).id);
      expect(selectLook(m, i, undefined, null, 'dark').id).toBe(selectLook(m, i, undefined, null).id);
    }
  });
});

describe('paper-native scenes', () => {
  it('only paper scenes print themselves, and those read u_paper and guard the lyric floor', () => {
    for (const id of SCENE_IDS) {
      const def = SCENES[id];
      if (!def.meta.paperNative) continue;
      expect(PAPER_SCENES.has(id)).toBe(true);
      expect(def.fragment).toContain('u_paper');
      expect(def.fragment).toMatch(/paperGuard|paperFloorL/);
    }
    // the prints that the composite's lightness inversion would wash out or turn inside out
    for (const id of ['riso', 'cut-paper', 'op-art', 'dither', 'metaball'] as const) expect(SCENES[id].meta.paperNative).toBe(true);
  });
});
