import { describe, expect, it } from 'vitest';
import type { SongMood } from '../../core/types';
import { swatchFromSrgb } from '../shared/palette';
import { chooseScript, scriptPalette } from '../shared/songColor';
import { PaletteTimeline } from './paletteState';

const mood = { valence: 0.5, energy: 0.6, genres: ['pop'], motifs: [], mode: null, tempo: null, confidence: 1, locked: true } as unknown as SongMood;
const black = [swatchFromSrgb([0.02, 0.02, 0.02], 1)];

describe('PaletteTimeline with the song\'s own colours', () => {
  it('the cover arriving later never replaces them; asking for the cover does; a new track forgets them', () => {
    const t = new PaletteTimeline();
    t.reset(3, 0);
    const input = { seed: 3, mood };
    t.setSongPalette(scriptPalette(chooseScript(input), input), 0);
    t.setArtwork(black, 10);
    expect(t.source).toBe('song');
    t.lock(mood, 20);
    expect(t.source).toBe('song');
    t.setSongPalette(null, 30);
    expect(t.source).toBe('artwork');
    t.setProfileColors(['#ff0000'], 40);
    expect(t.source).toBe('override');
    t.setProfileColors(null, 50);
    t.reset(4, 60);
    expect(t.source).toBe('fallback');
  });
});
