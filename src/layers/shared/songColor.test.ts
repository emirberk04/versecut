import { describe, expect, it } from 'vitest';
import type { SongMood } from '../../core/types';
import { contrastRatio, srgbToLch } from './color';
import { backgroundCeiling, MIN_TEXT_CONTRAST, paperCeiling, swatchFromSrgb } from './palette';
import { chooseScript, COLOR_SCRIPTS, namedColours, scriptPalette } from './songColor';

const mood = (valence: number, energy: number, genres: string[] = ['pop'], motifs: string[] = []): SongMood => ({
  valence, energy, genres, motifs, mode: null, tempo: null, confidence: 1, locked: true,
} as SongMood);
const BLACK = [swatchFromSrgb([0.02, 0.02, 0.02], 0.9), swatchFromSrgb([0.3, 0.3, 0.3], 0.1)];
const VIVID = [swatchFromSrgb([1, 0.85, 0.1], 0.6), swatchFromSrgb([1, 0.3, 0.5], 0.4)];

describe('song colours', () => {
  it('a cheerful song with a black cover stays colourful; a sad one with a vivid cover stays quiet', () => {
    for (let seed = 1; seed < 60; seed++) {
      const happy = chooseScript({ seed: seed * 7919, mood: mood(0.55, 0.65), cover: BLACK });
      expect(happy.bright, happy.id).toBeGreaterThanOrEqual(0.45);
      const p = scriptPalette(happy, { seed, mood: mood(0.55, 0.65) });
      expect(srgbToLch(p.chorus.mid)[1]).toBeGreaterThan(0.07);
      const sad = chooseScript({ seed: seed * 7919, mood: mood(-0.4, 0.3), cover: VIVID });
      expect(sad.bright, sad.id).toBeLessThanOrEqual(0.45);
    }
  });

  it('every script keeps the words readable, dark and on paper, at every hue shift', () => {
    for (const c of COLOR_SCRIPTS) for (let seed = 1; seed < 12; seed++) {
      const p = scriptPalette(c, { seed: seed * 104729, mood: mood((c.v[0] + c.v[1]) / 2, c.e[1]) });
      for (const r of [p.verse, p.chorus]) {
        const top = backgroundCeiling(r);
        expect(contrastRatio(r.text, top), c.id).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 0.01);
        expect(contrastRatio(r.hero, top), c.id).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 0.01);
      }
      for (const r of [p.paperVerse, p.paperChorus]) expect(contrastRatio(r.hero, paperCeiling(r)), c.id).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST - 0.01);
    }
  });

  it('a colour in the title wins while it fits the mood', () => {
    const named = namedColours('Yellow (Live)', []);
    expect(named.title).toEqual(['yellow']);
    for (let seed = 1; seed < 30; seed++) expect(chooseScript({ seed, mood: mood(0.4, 0.6), named }).colours).toContain('yellow');
    expect(namedColours('Song (feat. Black Thought) - Red Version', []).title).toEqual([]);
    expect(namedColours('x', [1, 2, 3, 4].map(() => ({ text: 'so blue, so Blue' }))).lyrics).toEqual(['blue']);
  });

  it('the early choice stays unless the sound contradicts it', () => {
    const early = chooseScript({ seed: 5, mood: mood(0.3, 0.6) });
    expect(chooseScript({ seed: 5, mood: mood(0.4, 0.65) }, early.id).id).toBe(early.id);
    expect(chooseScript({ seed: 5, mood: mood(-0.5, 0.2) }, early.id).id).not.toBe(early.id);
  });

  it('every script is reachable and none swallows the grid', () => {
    const n = new Map<string, number>();
    let total = 0;
    for (const g of ['pop', 'hiphop', 'rock', 'metal', 'electronic', 'dance', 'rnb', 'folk', 'country', 'alternative', 'latin', 'jazz', 'reggae', 'classical'])
      for (let v = -0.6; v <= 0.75; v += 0.15) for (let e = 0.15; e <= 0.95; e += 0.1) for (let s = 1; s < 8; s++) {
        const id = chooseScript({ seed: (s * 2654435761 + Math.round(v * 997) * 31 + Math.round(e * 100)) >>> 0, mood: mood(v, e, [g]) }).id;
        n.set(id, (n.get(id) ?? 0) + 1); total++;
      }
    for (const c of COLOR_SCRIPTS) expect(n.get(c.id) ?? 0, c.id).toBeGreaterThan(0);
    expect(Math.max(...n.values()) / total).toBeLessThan(0.12);
  });
});
