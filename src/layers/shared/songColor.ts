// The song's own colours (user, 11 Dec 2026: "the cover is often the wrong source — a very
// cheerful song can have a black cover"). Pure, deterministic per song.
//
// A colour SCRIPT is a hand-made pair of sections, the way a film's colour script is: the verse's
// ground + key and the chorus' ground + key. Bright scripts put two clean hues against each other
// (a cobalt ground with a yellow key), dark ones keep one lamp in the dark. The song picks:
//
//   fit      the script's valence × energy ranges around the song's mood (FADE outside them)
//   words    a colour the title names (+1.6) or the lyrics keep naming (+0.8): "Yellow" is yellow;
//            the image of the title (+0.6) and the motifs (+0.35 each, at most 2) — always × fit,
//            so a party song that says "die" does not go black
//   genre    +0.4 for a matching tag; the style kit's family up to +0.4
//   cover    only a whisper (+COVER_LEAN): between scripts that fit alike, the one nearest to the
//            cover's hues wins. The cover never decides and never darkens a cheerful song.
//   seed     pickAmongFits, then a small hue shift, so two songs on one script are related, not equal
//
// Chosen twice (background/BackgroundLayer.ts): early from genre + lyrics + title, and at the mood
// lock with the real sound. The early choice stays unless it clearly no longer fits (KEEP).
import type { SongMood } from '../../core/types';
import { conceptAgreement, defaultConcepts } from '../../plan/concepts';
import { pickAmongFits, rng } from '../../plan/seed';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../plan/styleKit';
import { hueDelta, labToLch, lchToSrgb, mixHue, srgbToOklab } from './color';
import { CHROMATIC_MIN, enforceContrast, swatchFromSrgb, withPaper, type Palette, type PaletteRoles, type Swatch } from './palette';

/** [chroma, hue] in OKLCh */
type CH = readonly [number, number];
interface Section {
  /** ground: the background body */
  g: CH;
  /** key: accent light and the hero word */
  k: CH;
}
export interface ColorScript {
  id: string;
  verse: Section;
  chorus: Section;
  /** 0 near-black grounds … 1 the lightest, most saturated grounds that still carry white type */
  bright: number;
  /** valence / energy ranges it belongs to */
  v: readonly [number, number];
  e: readonly [number, number];
  genres?: readonly string[];
  /** motif concepts (concepts.en.json families) */
  motifs?: readonly string[];
  /** colour names it answers to (COLOUR_WORDS) */
  colours?: readonly string[];
  families?: readonly StyleFamily[];
}

const s = (g: CH, k: CH): Section => ({ g, k });

export const COLOR_SCRIPTS: readonly ColorScript[] = [
  // ---- cheerful: clean, light grounds, two hues against each other
  { id: 'sunshine', bright: 1, v: [0.25, 1], e: [0.45, 1], verse: s([0.13, 255], [0.16, 92]), chorus: s([0.16, 25], [0.17, 93]), genres: ['pop', 'dance', 'kids'], motifs: ['light', 'sky', 'dance'], colours: ['yellow'], families: ['kinetic'] },
  { id: 'poolside', bright: 1, v: [0.25, 1], e: [0.4, 1], verse: s([0.09, 205], [0.14, 30]), chorus: s([0.17, 355], [0.16, 88]), genres: ['latin', 'pop', 'reggae'], motifs: ['water', 'dance', 'kiss'], families: ['kinetic'] },
  { id: 'bubblegum', bright: 1, v: [0.2, 1], e: [0.4, 0.95], verse: s([0.15, 300], [0.14, 355]), chorus: s([0.18, 350], [0.12, 205]), genres: ['kpop', 'pop', 'kids'], motifs: ['heart', 'kiss'], colours: ['pink'], families: ['kinetic', 'dreamy'] },
  { id: 'citrus', bright: 0.95, v: [0.2, 1], e: [0.45, 1], verse: s([0.1, 150], [0.18, 112]), chorus: s([0.15, 36], [0.17, 95]), genres: ['reggae', 'funk', 'latin', 'world'], motifs: ['dance', 'spin'], colours: ['green', 'orange'], families: ['kinetic'] },
  { id: 'disco-gold', bright: 0.7, v: [0.15, 1], e: [0.5, 1], verse: s([0.11, 10], [0.14, 80]), chorus: s([0.16, 312], [0.15, 85]), genres: ['funk', 'dance', 'soul'], motifs: ['party', 'dance', 'crown', 'money'], colours: ['gold'], families: ['kinetic', 'cinematic'] },
  { id: 'sky-high', bright: 1, v: [0.2, 1], e: [0.35, 0.9], verse: s([0.13, 248], [0.11, 50]), chorus: s([0.11, 225], [0.13, 95]), genres: ['pop', 'indie', 'alternative'], motifs: ['sky', 'fly', 'dream'], colours: ['blue'], families: ['kinetic', 'editorial'] },
  { id: 'candy-red', bright: 0.95, v: [0.2, 1], e: [0.5, 1], verse: s([0.16, 22], [0.05, 90]), chorus: s([0.19, 5], [0.16, 92]), genres: ['rock', 'pop', 'punk'], motifs: ['heart', 'run'], colours: ['red'], families: ['kinetic', 'raw'] },
  { id: 'festival', bright: 0.8, v: [0.15, 1], e: [0.6, 1], verse: s([0.16, 280], [0.19, 125]), chorus: s([0.2, 335], [0.13, 205]), genres: ['electronic', 'dance', 'kpop', 'latin'], motifs: ['party', 'night', 'light', 'music'], families: ['kinetic', 'neon'] },
  { id: 'picnic', bright: 0.85, v: [0.15, 1], e: [0.15, 0.6], verse: s([0.08, 155], [0.08, 90]), chorus: s([0.11, 40], [0.09, 225]), genres: ['folk', 'country', 'indie', 'singer-songwriter', 'reggae'], motifs: ['home', 'road', 'flower'], colours: ['green'], families: ['editorial'] },
  { id: 'peach-soda', bright: 0.85, v: [0.15, 1], e: [0.1, 0.55], verse: s([0.09, 12], [0.11, 60]), chorus: s([0.11, 335], [0.11, 88]), genres: ['rnb', 'soul', 'pop', 'singer-songwriter'], motifs: ['heart', 'kiss', 'dream'], colours: ['pink'], families: ['dreamy', 'editorial'] },

  // ---- warm and tender
  { id: 'candle', bright: 0.25, v: [-0.05, 0.6], e: [0, 0.45], verse: s([0.05, 50], [0.12, 70]), chorus: s([0.09, 22], [0.13, 80]), genres: ['soul', 'jazz', 'classical', 'singer-songwriter', 'gospel', 'holiday'], motifs: ['home', 'heart', 'light'], colours: ['gold'], families: ['cinematic', 'editorial'] },
  { id: 'rosewood', bright: 0.35, v: [-0.1, 0.5], e: [0.05, 0.6], verse: s([0.07, 350], [0.1, 12]), chorus: s([0.11, 12], [0.1, 30]), genres: ['rnb', 'pop', 'soul'], motifs: ['heart', 'kiss'], colours: ['red', 'pink'], families: ['cinematic', 'dreamy'] },
  { id: 'olive-cream', bright: 0.5, v: [-0.05, 0.5], e: [0.1, 0.6], verse: s([0.05, 120], [0.07, 95]), chorus: s([0.09, 42], [0.08, 140]), genres: ['folk', 'indie', 'country', 'jazz', 'blues'], motifs: ['road', 'home', 'time'], colours: ['green'], families: ['editorial'] },
  { id: 'dusk', bright: 0.45, v: [-0.15, 0.45], e: [0.15, 0.7], verse: s([0.08, 285], [0.12, 35]), chorus: s([0.11, 345], [0.13, 60]), genres: ['pop', 'indie', 'alternative', 'rnb'], motifs: ['sky', 'time', 'dream', 'goodbye'], colours: ['purple', 'orange'], families: ['dreamy', 'cinematic'] },
  { id: 'lagoon', bright: 0.45, v: [-0.15, 0.5], e: [0.15, 0.7], verse: s([0.07, 200], [0.1, 190]), chorus: s([0.1, 255], [0.12, 165]), genres: ['indie', 'electronic', 'ambient', 'alternative'], motifs: ['water', 'dream', 'sleep'], colours: ['blue', 'green'], families: ['dreamy'] },
  { id: 'terracotta', bright: 0.5, v: [-0.15, 0.5], e: [0.35, 0.8], verse: s([0.06, 210], [0.12, 48]), chorus: s([0.12, 38], [0.08, 200]), genres: ['world', 'latin', 'rock', 'funk', 'hiphop'], motifs: ['road', 'fire', 'city'], colours: ['orange'], families: ['editorial', 'kinetic'] },

  // ---- confident, night, drive
  { id: 'electric-blue', bright: 0.45, v: [-0.15, 0.5], e: [0.5, 1], verse: s([0.12, 265], [0.14, 212]), chorus: s([0.17, 264], [0.2, 345]), genres: ['electronic', 'pop', 'dance', 'kpop'], motifs: ['night', 'city', 'light', 'phone'], colours: ['blue'], families: ['neon', 'kinetic'] },
  { id: 'acid', bright: 0.1, v: [-0.4, 0.4], e: [0.55, 1], verse: s([0.03, 140], [0.2, 125]), chorus: s([0.06, 130], [0.19, 110]), genres: ['hiphop', 'electronic', 'dance'], motifs: ['money', 'phone', 'numbers'], colours: ['green', 'yellow'], families: ['raw', 'neon'] },
  { id: 'ultraviolet', bright: 0.4, v: [-0.3, 0.4], e: [0.45, 1], verse: s([0.12, 295], [0.14, 305]), chorus: s([0.16, 305], [0.17, 50]), genres: ['electronic', 'hiphop', 'alternative', 'rnb'], motifs: ['night', 'spin', 'mind', 'dream'], colours: ['purple'], families: ['neon', 'dreamy'] },
  { id: 'orange-crush', bright: 0.3, v: [-0.25, 0.35], e: [0.5, 1], verse: s([0.04, 220], [0.17, 52]), chorus: s([0.13, 33], [0.07, 225]), genres: ['rock', 'hiphop', 'alternative'], motifs: ['drive', 'run', 'fire', 'city'], colours: ['orange'], families: ['raw', 'kinetic'] },
  { id: 'cobalt-red', bright: 0.35, v: [-0.2, 0.4], e: [0.5, 1], verse: s([0.1, 258], [0.19, 28]), chorus: s([0.15, 24], [0.05, 235]), genres: ['rock', 'pop', 'punk', 'hiphop'], motifs: ['run', 'win', 'heart'], colours: ['red', 'blue'], families: ['raw', 'kinetic'] },
  { id: 'bronze', bright: 0.1, v: [-0.25, 0.4], e: [0.35, 0.95], verse: s([0.025, 60], [0.11, 80]), chorus: s([0.05, 50], [0.13, 85]), genres: ['hiphop', 'rnb', 'soundtrack'], motifs: ['money', 'crown', 'win'], colours: ['gold', 'black'], families: ['cinematic', 'raw'] },
  { id: 'white-hot', bright: 0.15, v: [-0.15, 0.6], e: [0.6, 1], verse: s([0.006, 250], [0.01, 250]), chorus: s([0.16, 264], [0.02, 95]), genres: ['hiphop', 'electronic', 'alternative'], motifs: ['words', 'numbers', 'cold'], colours: ['white'], families: ['raw', 'editorial'] },

  // ---- dark and driving
  { id: 'blood', bright: 0.05, v: [-1, 0], e: [0.5, 1], verse: s([0.035, 22], [0.2, 27]), chorus: s([0.13, 26], [0.02, 90]), genres: ['metal', 'rock', 'hiphop', 'punk'], motifs: ['anger', 'devil', 'pain', 'death'], colours: ['red'], families: ['raw'] },
  { id: 'ember', bright: 0.1, v: [-0.6, 0.35], e: [0.35, 1], verse: s([0.02, 40], [0.16, 45]), chorus: s([0.1, 34], [0.17, 62]), genres: ['rock', 'alternative', 'soundtrack', 'metal'], motifs: ['fire', 'devil', 'break'], colours: ['orange'], families: ['cinematic', 'raw'] },
  { id: 'noir-red', bright: 0, v: [-1, 0.2], e: [0.35, 1], verse: s([0.004, 30], [0.01, 90]), chorus: s([0.012, 25], [0.2, 27]), genres: ['hiphop', 'rock', 'alternative', 'metal'], motifs: ['death', 'secret', 'night', 'fear'], colours: ['black'], families: ['raw', 'cinematic'] },
  { id: 'toxic', bright: 0.1, v: [-1, 0], e: [0.5, 1], verse: s([0.05, 160], [0.19, 140]), chorus: s([0.1, 300], [0.19, 130]), genres: ['metal', 'electronic', 'hiphop', 'punk'], motifs: ['mind', 'devil', 'anger'], colours: ['green'], families: ['raw', 'neon'] },
  { id: 'steel', bright: 0.2, v: [-0.6, 0.2], e: [0.4, 1], verse: s([0.015, 250], [0.04, 235]), chorus: s([0.04, 255], [0.06, 220]), genres: ['hiphop', 'rock', 'electronic', 'alternative'], motifs: ['cold', 'city', 'road'], colours: ['white', 'grey', 'black'], families: ['raw', 'cinematic'] },
  { id: 'crimson-night', bright: 0.1, v: [-0.7, 0.15], e: [0.35, 0.9], verse: s([0.07, 280], [0.18, 15]), chorus: s([0.13, 12], [0.06, 310]), genres: ['alternative', 'rnb', 'rock', 'pop'], motifs: ['night', 'kiss', 'break', 'fear', 'devil'], colours: ['red'], families: ['cinematic', 'neon'] },

  // ---- sad and quiet
  { id: 'midnight', bright: 0.15, v: [-1, 0.05], e: [0, 0.6], verse: s([0.07, 260], [0.04, 240]), chorus: s([0.1, 265], [0.09, 245]), genres: ['pop', 'rnb', 'singer-songwriter', 'alternative', 'jazz'], motifs: ['night', 'alone', 'sky', 'sleep'], colours: ['blue', 'black'], families: ['cinematic', 'dreamy'] },
  { id: 'rain-grey', bright: 0.25, v: [-1, 0.05], e: [0, 0.6], verse: s([0.02, 235], [0.04, 220]), chorus: s([0.04, 230], [0.09, 72]), genres: ['singer-songwriter', 'indie', 'alternative', 'pop'], motifs: ['rain', 'tears', 'goodbye'], colours: ['grey'], families: ['cinematic', 'editorial'] },
  { id: 'bruise', bright: 0.2, v: [-1, 0], e: [0.05, 0.65], verse: s([0.07, 290], [0.08, 320]), chorus: s([0.1, 345], [0.09, 5]), genres: ['rnb', 'alternative', 'pop', 'indie'], motifs: ['heart', 'break', 'pain', 'tears'], colours: ['purple'], families: ['dreamy', 'cinematic'] },
  { id: 'winter', bright: 0.4, v: [-1, 0.1], e: [0, 0.55], verse: s([0.03, 222], [0.05, 215]), chorus: s([0.05, 240], [0.02, 230]), genres: ['classical', 'ambient', 'folk', 'alternative', 'soundtrack'], motifs: ['cold', 'alone', 'sky'], colours: ['white', 'blue'], families: ['dreamy', 'cinematic'] },
  { id: 'faded', bright: 0.35, v: [-0.6, 0.15], e: [0, 0.6], verse: s([0.025, 70], [0.06, 80]), chorus: s([0.05, 42], [0.08, 20]), genres: ['folk', 'country', 'blues', 'singer-songwriter', 'soundtrack'], motifs: ['time', 'home', 'camera', 'goodbye'], colours: ['grey'], families: ['editorial', 'cinematic'] },
  { id: 'deep-forest', bright: 0.2, v: [-0.7, 0.2], e: [0, 0.6], verse: s([0.05, 165], [0.08, 135]), chorus: s([0.06, 195], [0.09, 88]), genres: ['folk', 'indie', 'alternative', 'ambient', 'world'], motifs: ['road', 'flower', 'water', 'alone'], colours: ['green'], families: ['editorial', 'dreamy'] },
];

/** colour words → colour name; the few Turkish ones are exact words, no stemming */
export const COLOUR_WORDS: Readonly<Record<string, string>> = {
  yellow: 'yellow', blue: 'blue', navy: 'blue', red: 'red', scarlet: 'red', crimson: 'red', ruby: 'red', green: 'green', emerald: 'green',
  purple: 'purple', violet: 'purple', lavender: 'purple', lilac: 'purple', pink: 'pink', orange: 'orange', tangerine: 'orange',
  gold: 'gold', golden: 'gold', black: 'black', white: 'white', grey: 'grey', gray: 'grey', silver: 'grey',
  sarı: 'yellow', mavi: 'blue', kırmızı: 'red', yeşil: 'green', mor: 'purple', pembe: 'pink', turuncu: 'orange', altın: 'gold', siyah: 'black', kara: 'black', beyaz: 'white', gri: 'grey',
};

const words = (t: string) => t.toLowerCase().replace(/[’']/g, '').split(/[^\p{L}]+/u).filter(Boolean);

/** Colours the song names: in its title, or at least `min` times in the lyrics. */
export function namedColours(title: string, lines: readonly { text: string }[], min = 4): { title: string[]; lyrics: string[] } {
  const pick = (w: string) => (Object.prototype.hasOwnProperty.call(COLOUR_WORDS, w) ? COLOUR_WORDS[w] : null);
  // "(feat. Black Thought)", "- Red Version" name people and editions, not the song
  const clean = title.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+-\s+.*$/, '');
  const n = new Map<string, number>();
  for (const l of lines) for (const w of words(l.text)) { const c = pick(w); if (c) n.set(c, (n.get(c) ?? 0) + 1); }
  return {
    title: [...new Set(words(clean).map(pick).filter((c): c is string => !!c))],
    lyrics: [...n.entries()].filter(([, k]) => k >= min).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 1).map(([c]) => c),
  };
}

export interface SongColorInput {
  seed: number;
  mood: SongMood;
  kit?: StyleKit | null;
  named?: { title: readonly string[]; lyrics: readonly string[] } | null;
  /** the image the title names (plan/titleConcept.ts) */
  titleConcept?: string | null;
  /** the cover's dominant colours: a whisper, see the header */
  cover?: readonly Swatch[] | null;
}

/** how fast a script's fit falls outside its ranges */
const FADE = 0.28;
export const COVER_LEAN = 0.25;
const TEMPERATURE = 0.1;
const GATE = 0.78;
/** the early choice stays at the lock while it still scores this share of the best */
export const KEEP = 0.7;

const inRange = (x: number, [lo, hi]: readonly [number, number]) => Math.max(0, 1 - (x < lo ? lo - x : x > hi ? x - hi : 0) / FADE);

/** 0..1: how much of the cover's colour lives in the script's hues (0 for a colourless cover). */
export function coverKinship(c: ColorScript, cover: readonly Swatch[] | null | undefined): number {
  if (!cover?.length) return 0;
  let sum = 0;
  let w = 0;
  for (const sw of cover) {
    const [, C, h] = labToLch(sw.lab);
    if (C < CHROMATIC_MIN) continue;
    const k = sw.weight * Math.min(0.2, C);
    let near = 0;
    for (const [c2, h2] of [c.verse.g, c.verse.k, c.chorus.g, c.chorus.k]) if (c2 >= CHROMATIC_MIN) near = Math.max(near, Math.cos((hueDelta(h, h2) * Math.PI) / 180));
    sum += k * near;
    w += k;
  }
  return w > 0 ? sum / w : 0;
}

export function scoreScript(c: ColorScript, i: SongColorInput): number {
  const { mood } = i;
  const fit = inRange(mood.valence, c.v) * inRange(mood.energy, c.e);
  if (fit <= 0) return 0;
  let x = 1;
  // a dark image only pulls a song that is dark itself ("Die Young" is a party)
  const literal = (id: string) => conceptAgreement(defaultConcepts.entry(id), mood.valence);
  if (c.genres?.length && mood.genres.some((g) => c.genres!.includes(g))) x += 0.4;
  if (i.kit) x += 0.4 * Math.max(0, (familyAffinity(i.kit, c.families) - 0.3) / 1.3);
  x += 0.35 * Math.min(2, mood.motifs.reduce((n, m) => n + (c.motifs?.includes(m) ? literal(m) : 0), 0));
  if (i.titleConcept && c.motifs?.includes(i.titleConcept)) x += 0.6 * literal(i.titleConcept);
  if (i.named?.title.some((n) => c.colours?.includes(n))) x += 1.6;
  else if (i.named?.lyrics.some((n) => c.colours?.includes(n))) x += 0.8;
  x += COVER_LEAN * coverKinship(c, i.cover);
  return fit * x;
}

/** The song's script. `keep` = the script on screen: it stays while it still fits (KEEP). */
export function chooseScript(i: SongColorInput, keep: string | null = null): ColorScript {
  const scored = COLOR_SCRIPTS.map((c) => ({ id: c, score: scoreScript(c, i), ok: true }));
  const top = Math.max(...scored.map((x) => x.score));
  const kept = keep ? scored.find((x) => x.id.id === keep) : undefined;
  if (kept && top > 0 && kept.score >= KEEP * top) return kept.id;
  const r = rng((i.seed ^ 0xc0102) >>> 0);
  const noise = scored.map(() => r());
  if (top <= 0) return COLOR_SCRIPTS.find((c) => c.id === 'dusk')!; // a mood between all ranges
  return pickAmongFits(scored, noise, TEMPERATURE, GATE) ?? scored.reduce((a, b) => (b.score > a.score ? b : a)).id;
}

function sectionRoles(sec: Section, bright: number, chroma: number, dg: number, dk: number): PaletteRoles {
  const [gC, gH] = [sec.g[0] * chroma, sec.g[1] + dg];
  const [kC, kH] = [sec.k[0] * chroma, sec.k[1] + dk];
  // yellow and lime are only themselves when light; red and blue when deeper
  const lightHue = Math.max(0, Math.cos(((kH - 105) * Math.PI) / 180)) * Math.min(1, kC / 0.1);
  return enforceContrast({
    deep: lchToSrgb([0.125 + 0.125 * bright, gC * 0.82, gH]),
    mid: lchToSrgb([0.28 + 0.13 * bright, gC, gH]),
    // scenes pour the accent into the ground, where a dark yellow is olive: there it turns amber
    accent: lchToSrgb([0.64 + 0.07 * lightHue, kC, kC > 0.03 && kH > 72 && kH < 118 ? mixHue(kH, 58, 0.7) : kH]),
    glow: lchToSrgb([0.86, kC * 0.55, kH]),
    text: lchToSrgb([0.96, 0.012, kH]),
    hero: lchToSrgb([0.82 + 0.07 * lightHue, kC, kH]),
  });
}

/** The script as the song's palette: same roles, same contrast rules as a cover palette. */
export function scriptPalette(c: ColorScript, i: Pick<SongColorInput, 'seed' | 'mood' | 'named'>): Palette {
  const r = rng((i.seed ^ 0x7155) >>> 0);
  // a named colour stays what it is called
  const named = !!i.named && [...i.named.title, ...i.named.lyrics].some((n) => c.colours?.includes(n));
  const k = named ? 0.35 : 1;
  const dg = (r() * 2 - 1) * 9 * k;
  const dk = (r() * 2 - 1) * 6 * k;
  const chroma = 0.9 + 0.2 * Math.min(1, Math.max(0, i.mood.energy));
  const verse = sectionRoles(c.verse, c.bright * 0.85, chroma, dg, dk);
  const chorus = sectionRoles(c.chorus, c.bright, chroma, dg, dk);
  return {
    source: 'song', script: c.id,
    swatches: [swatchFromSrgb(verse.mid, 0.4), swatchFromSrgb(chorus.mid, 0.3), swatchFromSrgb(verse.accent, 0.15), swatchFromSrgb(chorus.accent, 0.15)],
    ...withPaper(verse, chorus),
  };
}

/**
 * Colours chosen by hand (a pack, "My colours"): the first IS the ground, the second the key —
 * unlike a cover, nothing is guessed from areas or warmth. The chorus keeps both and opens up.
 */
export function ownPalette(hex: readonly string[]): Palette | null {
  const c = hex.map(parseHex).filter((x): x is [number, number, number] => !!x).map((x) => labToLch(srgbToOklab(x)));
  if (!c.length) return null;
  const ground = c[0];
  const key = c[1] ?? ([0.8, ground[1] * 0.6, ground[2] + 40] as const);
  const bright = Math.min(1, Math.max(0, (ground[0] - 0.12) / 0.36));
  // a light tint (cream, ice) as a dark ground keeps its hue, not its paleness
  const g: CH = [Math.min(0.19, ground[1]), ground[2]];
  const k: CH = [Math.min(0.2, key[1]), key[2]];
  const verse = sectionRoles({ g, k }, bright * 0.75, 1, 0, 0);
  const chorus = sectionRoles({ g: [Math.min(0.21, g[0] * 1.12), g[1]], k }, Math.min(1, bright + 0.12), 1.05, 0, 0);
  return {
    source: 'override',
    swatches: [swatchFromSrgb(verse.mid, 0.6), swatchFromSrgb(verse.accent, 0.4)],
    ...withPaper(verse, chorus),
  };
}

function parseHex(h: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
