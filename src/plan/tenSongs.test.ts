// Replay of the ten test songs (8 Dec 2026) through the mood → camera style → look → scene
// chain. Lyric and genre inputs are measured, the audio statistics are assumed (see
// tenSongs.fixture.ts) — so this pins down the MAPPING ("a quiet piano song filed under Pop gets
// the ballad camera and the Sinema look"), not the audio estimate itself (timbre.test.ts and
// scripts/calibration do that).
import { describe, expect, it } from 'vitest';
import { TEN_SONGS, replay, type TestSong } from './tenSongs.fixture';

describe('the ten test songs', () => {
  const r = Object.fromEntries(TEN_SONGS.map((s) => [s.id, replay(s)]));
  const ids = (want: TestSong['want']) => TEN_SONGS.filter((s) => s.want === want).map((s) => s.id);
  const energies = (want: TestSong['want']) => ids(want).map((id) => r[id].mood.energy);

  it('energy has a spread: ballads low, loud rock high, the rest in order between', () => {
    for (const e of energies('low')) expect(e).toBeLessThan(0.4);
    for (const e of energies('mid')) { expect(e).toBeGreaterThan(0.42); expect(e).toBeLessThan(0.72); }
    for (const e of energies('mid-high')) expect(e).toBeGreaterThan(0.62);
    for (const e of energies('high')) expect(e).toBeGreaterThan(0.75);
    expect(Math.max(...energies('low'))).toBeLessThan(Math.min(...energies('mid')));
    expect(Math.max(...energies('mid'))).toBeLessThan(Math.max(...energies('mid-high')));
    const all = TEN_SONGS.map((s) => r[s.id].mood.energy);
    expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.45); // was 0.27 (0.36–0.63)
  });

  it('camera: ballads get the ballad style, rap hype, loud rock heavy; not one style for all', () => {
    for (const id of ids('low')) expect(r[id].style, id).toBe('ballad');
    expect(r.humble.style).toBe('hype');
    expect(r.believer.style).toBe('heavy');
    for (const id of ['get-lucky', 'levitating', 'blinding']) expect(['bounce', 'hype', 'groove'], id).toContain(r[id].style);
    expect(new Set(Object.values(r).map((x) => x.style)).size).toBeGreaterThanOrEqual(4);
  });

  it('look: a quiet grade for the quiet songs, a bright one for dance-pop, a hard one for rap and loud rock', () => {
    // the seed picks among the looks that fit (plan/repertoire.ts), so a family of looks is expected, not one
    for (const id of ids('low')) expect(['sinema', 'kagit', 'ruya', 'gumus', 'vhs', 'aerochrome'], id).toContain(r[id].look);
    for (const id of ['get-lucky', 'levitating', 'blinding']) expect(['neon-gece', 'temiz', 'kirlian', 'capraz', 'vhs', 'aerochrome'], id).toContain(r[id].look);
    for (const id of ['humble', 'believer']) expect(['ham', 'bleach', 'xerox', 'gumus', 'capraz'], id).toContain(r[id].look);
    expect(new Set(Object.values(r).map((x) => x.look)).size).toBeGreaterThanOrEqual(4);
  });

  it('scene: a loud song with a rain metaphor does not get rain on glass; the scenes differ', () => {
    expect(r.believer.scene.id).not.toBe('rain-glass');
    expect(new Set(Object.values(r).map((x) => x.scene.id)).size).toBeGreaterThanOrEqual(5);
  });

  it('valence: the sad major-key ballad is not bright, the upbeat minor-key dance song is not dark', () => {
    expect(r.billie.mood.valence).toBeLessThan(0.1);
    expect(r['get-lucky'].mood.valence).toBeGreaterThan(0.1);
    expect(r.levitating.mood.valence).toBeGreaterThan(0.3);
    expect(r.believer.mood.valence).toBeLessThan(0.1); // even with the (wrong) major key the log had
  });
});
