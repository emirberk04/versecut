import { describe, expect, it } from 'vitest';
import { chooseTypeSystem } from '../layers/text/typeSystem';
import { VERSUS, cardRows, layoutCard, parseDuo, pickSongCard } from '../layers/text/titleCard/card';
import { artistSeed, leadArtist } from './house';
import { defaultConcepts } from './concepts';
import { rng, songSeed } from './seed';
import { STYLE_FAMILIES, type StyleFamily, type StyleKit } from './styleKit';
import { titleConceptOf } from './titleConcept';

const kitOf = (f: StyleFamily): StyleKit => ({
  weights: Object.fromEntries(STYLE_FAMILIES.map((x) => [x, x === f ? 1 : 0.3])) as Record<StyleFamily, number>, primary: f, secondary: f,
});

describe('Paket 12D: artist house look', () => {
  it('a feature keeps the lead artist\'s house', () => {
    expect(leadArtist('Ayla Moon feat. Kid Ray')).toBe('ayla moon');
    expect(artistSeed('Ayla Moon & Kid Ray')).toBe(artistSeed('AYLA MOON'));
    expect(artistSeed('')).toBe(0);
  });

  it('two songs of one artist share a type system far more often than two strangers, yet stay varied', () => {
    let same = 0, strangers = 0, n = 0;
    const distinct: number[] = [];
    for (let a = 0; a < 60; a++) {
      const kit = kitOf(STYLE_FAMILIES[a % 6]);
      const pick = (artist: string, song: number) => chooseTypeSystem({
        lyricsText: 'hello world', kit, random: rng(songSeed(artist, `song ${song}`)), artistSeed: artistSeed(artist),
      }).system.id;
      const ids = Array.from({ length: 8 }, (_, s) => pick(`artist ${a}`, s));
      distinct.push(new Set(ids).size);
      for (let s = 1; s < 8; s++) { n++; if (ids[s] === ids[0]) same++; if (pick(`other ${a}-${s}`, s) === ids[0]) strangers++; }
    }
    expect(same / n).toBeGreaterThan(0.12);
    expect(same / n).toBeGreaterThan(2 * (strangers / n));
    expect(distinct.reduce((a, b) => a + b, 0) / distinct.length).toBeGreaterThan(3);
  });
});

describe('Paket 12D: versus lockup', () => {
  it('reads a clear pair, not a band name or a crowd', () => {
    expect(parseDuo('Ayla Moon & Kid Ray')).toEqual({ a: 'Ayla Moon', join: '&', b: 'Kid Ray' });
    expect(parseDuo('Ayla Moon', 'Glass (feat. Kid Ray)')).toEqual({ a: 'Ayla Moon', join: 'feat.', b: 'Kid Ray' });
    for (const a of ['Ayla Moon', 'Ayla & The Rays', 'Moon & Sons', 'Ayla, Kid Ray & Sol', 'Ray & Ray', 'Alexander']) expect(parseDuo(a), a).toBeNull();
  });

  it('only a pair gets it; both names share one width inside the frame, top to bottom', () => {
    expect(pickSongCard(kitOf('raw'), 5, { artist: 'Ayla', title: 'Glass' }).id).not.toBe('versus');
    let n = 0;
    for (let s = 0; s < 200; s++) if (pickSongCard(kitOf('raw'), s * 7919, { artist: 'Ayla & Kid Ray', title: 'Glass' }).id === 'versus') n++;
    expect(n).toBeGreaterThan(120);
    const rows = cardRows(VERSUS, 'Glass', 'Ayla Moon & Kid', '');
    expect(rows.map((r) => r.text)).toEqual(['Glass', 'Ayla Moon', '&', 'Kid']);
    const m = rows.map((r) => ({ kind: r.kind, em: r.text.length * 0.5, chars: r.text.length, capHeight: 0.7, ascender: 0.9, descender: -0.2 }));
    for (const [w, h] of [[1778, 1000], [562, 1000]]) {
      const l = layoutCard(VERSUS, m, { width: w, height: h }, 'open').rows;
      expect(Math.min(l[1].width, l[3].width) / Math.max(l[1].width, l[3].width)).toBeGreaterThan(0.45);
      l.forEach((r, i) => {
        expect(r.width).toBeLessThanOrEqual(w * 0.85);
        if (i) expect(l[i - 1].y).toBeGreaterThan(r.y + 0.7 * r.size);
      });
    }
  });
});

describe('Paket 12D: title concept', () => {
  it('names the thing in the title, ignoring the bracketed tail', () => {
    const id = titleConceptOf('Diamonds (Acoustic Version)', defaultConcepts);
    expect(id && defaultConcepts.entry(id)?.drawing).toBeTruthy();
    expect(titleConceptOf('Because Of Them', defaultConcepts)).toBeNull();
    expect(titleConceptOf(null, defaultConcepts)).toBeNull();
  });
});
