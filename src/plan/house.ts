// Package 12D — "artist house look": songs by one artist look related, never identical (Hipgnosis
// for Pink Floyd, Peter Saville for New Order: one hand across the sleeves, a new sleeve each time).
//
// The artist's name seeds a lean, the song still decides inside it:
//   type system   three "house" systems per artist weigh HOUSE_LEAN × (TextLayer → chooseTypeSystem)
//   title card    HOUSE_SHARE of the songs use the artist's card, the others their own pick
// The style kit (genre, lyrics) stays the stronger force: a house system only gains weight, it never
// enters a song whose kit has nothing to do with it. Pure.

/** weight factor of an artist's house systems */
export const HOUSE_LEAN = 10;
export const HOUSE_SYSTEMS = 3;
export const HOUSE_SHARE = 0.6;

/** The first-named artist: "A feat. B", "A & B", "A, B" → "a" (a feature keeps the lead's house). */
export function leadArtist(artist: string | null | undefined): string {
  return (artist ?? '').split(/\s+(?:feat\.?|ft\.?|featuring|with|x|×|vs\.?|&)\s+|\s*[,;]\s+/i)[0].trim().toLowerCase();
}

/** Seed of an artist (0 = unknown: no house). */
export function artistSeed(artist: string | null | undefined): number {
  const a = leadArtist(artist);
  if (!a) return 0;
  return hash(0x811c9dc5, a) || 1;
}

function hash(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Weight factor per option id for an artist: the HOUSE_SYSTEMS best of a kit-weighted seeded draw
 * (`weight` = the option's own weight, so the house suits the artist's kind of music).
 */
export function houseLean(seed: number, options: readonly { id: string; weight: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!seed) return out;
  // weighted sampling without replacement (Efraimidis–Spirakis): key = u^(1/w)
  const keyed = options
    .map((o) => ({ id: o.id, k: Math.pow((hash(seed, o.id) + 1) / 4294967297, 1 / Math.max(1e-3, o.weight)) }))
    .sort((a, b) => b.k - a.k || (a.id < b.id ? -1 : 1));
  for (const o of keyed.slice(0, HOUSE_SYSTEMS)) out.set(o.id, HOUSE_LEAN);
  return out;
}
