// Genre repertoires — which scenes and looks an editor would consider for a kind of song.
//
// The scoring tables (selectScene.ts, selectLook.ts) know the single best fit, but one best fit
// per genre means a rap listener sees the same wall and the same grade all evening (variety audit,
// 11 Dec 2026: 91 % of rap songs got one look, 94 % of metal one scene). So every genre has a hand
// picked set; members that suit the song's energy and valence are lifted to LIFT × the best score
// and the seed chooses among them (seed.ts pickAmongFits). The table's best fit stays the most
// likely, a lyric motif still pulls its scene on top of this, and nothing outside the set is barred.
import type { SongMood } from '../core/types';
import type { GenreTag } from './mood';

export const LIFT = 0.86;

type Band = readonly [number, number];
/** energy band [lo, hi] and valence band a member needs to be lifted; absent = any */
interface Suits { e?: Band; v?: Band }

const SCENE_SUITS: Record<string, Suits> = {
  // quiet rooms
  candlelit: { e: [0, 0.55] }, 'rain-glass': { e: [0, 0.6], v: [-1, 0.35] }, 'void-light': { e: [0, 0.62], v: [-1, 0.4] },
  'ink-water': { e: [0, 0.62] }, 'charcoal-palimpsest': { e: [0, 0.68], v: [-1, 0.4] }, riso: { e: [0.1, 0.7] },
  gradient: { e: [0, 0.6], v: [-0.2, 1] }, glacier: { e: [0, 0.7] }, 'double-exposure': { e: [0, 0.72] },
  nebula: { e: [0.15, 0.75], v: [-1, 0.3] }, caustics: { e: [0, 0.72] },
  // loud or printed
  'stage-led': { e: [0.5, 1] }, 'film-grit': { e: [0.45, 1], v: [-1, 0.35] }, 'op-art': { e: [0.5, 1] },
  halftone: { e: [0.42, 1], v: [-0.45, 1] }, 'type-wall': { e: [0.4, 1] }, 'word-map': { e: [0.35, 0.95] },
  'pulsar-ridges': { e: [0.4, 1], v: [-1, 0.4] }, 'glow-lines': { e: [0.35, 0.95] }, starfield: { e: [0.3, 1] },
  // bright graphics
  'cel-sky': { e: [0.25, 0.85], v: [-0.25, 1] }, 'wrapped-shapes': { e: [0.35, 1], v: [-0.35, 1] },
  'color-code': { e: [0.3, 0.9], v: [-0.35, 1] }, metaball: { e: [0.4, 1], v: [-0.3, 1] },
  'cut-paper': { e: [0.25, 0.85], v: [-0.45, 1] }, 'musica-viva': { e: [0.2, 0.85] },
  // dark symbols
  'eclipse-totality': { e: [0.25, 0.95], v: [-1, 0.35] }, 'chrome-relic': { e: [0.2, 0.9] },
  'tape-minimal': { e: [0.2, 0.9] }, 'title-list': { e: [0.25, 0.9] }, dither: { e: [0.2, 0.8], v: [-1, 0.35] },
};

const GENRE_SCENES: Record<GenreTag, readonly string[]> = {
  metal: ['film-grit', 'pulsar-ridges', 'eclipse-totality', 'stage-led', 'type-wall', 'charcoal-palimpsest', 'void-light'],
  punk: ['film-grit', 'type-wall', 'halftone', 'tape-minimal', 'word-map', 'charcoal-palimpsest'],
  hiphop: ['stage-led', 'tape-minimal', 'title-list', 'type-wall', 'chrome-relic', 'word-map', 'film-grit', 'eclipse-totality', 'void-light', 'caustics'],
  rock: ['film-grit', 'pulsar-ridges', 'eclipse-totality', 'double-exposure', 'starfield', 'halftone', 'charcoal-palimpsest', 'glow-lines', 'stage-led'],
  alternative: ['eclipse-totality', 'tape-minimal', 'dither', 'caustics', 'glacier', 'double-exposure', 'charcoal-palimpsest', 'pulsar-ridges', 'nebula', 'riso'],
  indie: ['riso', 'cel-sky', 'dither', 'double-exposure', 'color-code', 'glacier', 'gradient', 'cut-paper'],
  pop: ['halftone', 'wrapped-shapes', 'cel-sky', 'metaball', 'color-code', 'glow-lines', 'cut-paper', 'chrome-relic', 'starfield', 'gradient', 'caustics'],
  kpop: ['wrapped-shapes', 'cel-sky', 'color-code', 'halftone', 'stage-led', 'metaball', 'chrome-relic'],
  dance: ['halftone', 'metaball', 'op-art', 'stage-led', 'musica-viva', 'wrapped-shapes', 'starfield', 'glow-lines'],
  electronic: ['op-art', 'starfield', 'stage-led', 'glow-lines', 'metaball', 'dither', 'pulsar-ridges', 'musica-viva', 'caustics', 'chrome-relic'],
  rnb: ['chrome-relic', 'rain-glass', 'caustics', 'void-light', 'nebula', 'ink-water', 'candlelit', 'glow-lines'],
  soul: ['cut-paper', 'candlelit', 'rain-glass', 'chrome-relic', 'musica-viva', 'caustics'],
  funk: ['cut-paper', 'musica-viva', 'metaball', 'halftone', 'wrapped-shapes'],
  jazz: ['cut-paper', 'musica-viva', 'candlelit', 'title-list', 'riso', 'ink-water'],
  blues: ['cut-paper', 'candlelit', 'rain-glass', 'film-grit', 'charcoal-palimpsest', 'double-exposure'],
  latin: ['metaball', 'wrapped-shapes', 'cut-paper', 'halftone', 'color-code', 'cel-sky'],
  reggae: ['cut-paper', 'metaball', 'cel-sky', 'riso', 'caustics'],
  country: ['double-exposure', 'glacier', 'riso', 'cel-sky', 'candlelit'],
  folk: ['riso', 'double-exposure', 'glacier', 'candlelit', 'charcoal-palimpsest', 'cut-paper'],
  'singer-songwriter': ['rain-glass', 'double-exposure', 'charcoal-palimpsest', 'riso', 'candlelit', 'ink-water', 'glacier', 'void-light'],
  classical: ['candlelit', 'ink-water', 'musica-viva', 'glacier', 'void-light'],
  soundtrack: ['eclipse-totality', 'glacier', 'void-light', 'ink-water', 'double-exposure', 'starfield', 'candlelit', 'nebula'],
  ambient: ['ink-water', 'caustics', 'nebula', 'gradient', 'glacier', 'starfield'],
  gospel: ['candlelit', 'eclipse-totality', 'cut-paper', 'gradient', 'starfield'],
  world: ['cut-paper', 'glacier', 'musica-viva', 'riso', 'double-exposure'],
  kids: ['cel-sky', 'wrapped-shapes', 'metaball', 'color-code', 'cut-paper'],
  holiday: ['candlelit', 'cel-sky', 'cut-paper', 'starfield', 'wrapped-shapes'],
};

const LOOK_SUITS: Record<string, Suits> = {
  sinema: { e: [0, 0.8] }, kagit: { e: [0, 0.68] }, ruya: { e: [0, 0.62] }, gumus: { e: [0, 0.8], v: [-1, 0.35] },
  vhs: { e: [0.2, 0.8], v: [-1, 0.35] }, temiz: { v: [-0.35, 1] }, 'neon-gece': { e: [0.35, 1] }, kirlian: { e: [0.55, 1] },
  ham: { e: [0.45, 1] }, xerox: { e: [0.4, 1] }, bleach: { e: [0.35, 1], v: [-1, 0.35] },
  aerochrome: { e: [0.2, 0.85] }, capraz: { e: [0.3, 0.95], v: [-0.5, 1] },
};

const GENRE_LOOKS: Record<GenreTag, readonly string[]> = {
  metal: ['ham', 'bleach', 'xerox', 'gumus'],
  punk: ['xerox', 'ham', 'bleach', 'capraz'],
  hiphop: ['ham', 'capraz', 'gumus', 'bleach', 'vhs', 'neon-gece', 'xerox'],
  rock: ['ham', 'bleach', 'xerox', 'capraz', 'gumus', 'sinema'],
  alternative: ['aerochrome', 'sinema', 'xerox', 'capraz', 'ruya', 'gumus', 'vhs', 'ham', 'bleach'],
  indie: ['kagit', 'aerochrome', 'vhs', 'capraz', 'ruya'],
  pop: ['temiz', 'neon-gece', 'capraz', 'sinema', 'vhs', 'aerochrome', 'ruya'],
  kpop: ['temiz', 'neon-gece', 'capraz', 'aerochrome'],
  dance: ['neon-gece', 'kirlian', 'temiz', 'capraz'],
  electronic: ['neon-gece', 'kirlian', 'aerochrome', 'vhs', 'ruya', 'temiz'],
  rnb: ['sinema', 'neon-gece', 'vhs', 'ruya', 'gumus', 'capraz'],
  soul: ['sinema', 'gumus', 'capraz', 'vhs'],
  funk: ['capraz', 'temiz', 'vhs', 'sinema'],
  jazz: ['gumus', 'kagit', 'sinema'],
  blues: ['gumus', 'sinema', 'kagit'],
  latin: ['temiz', 'capraz', 'neon-gece'],
  reggae: ['capraz', 'temiz', 'vhs'],
  country: ['kagit', 'sinema', 'capraz'],
  folk: ['kagit', 'sinema', 'gumus', 'ruya'],
  'singer-songwriter': ['sinema', 'kagit', 'ruya', 'gumus', 'vhs'],
  classical: ['sinema', 'gumus', 'ruya'],
  soundtrack: ['sinema', 'gumus', 'bleach', 'ruya'],
  ambient: ['ruya', 'aerochrome', 'sinema'],
  gospel: ['sinema', 'temiz', 'capraz'],
  world: ['kagit', 'capraz', 'sinema'],
  kids: ['temiz', 'kagit'],
  holiday: ['temiz', 'ruya', 'kagit'],
};

const inBand = (x: number, b: Band | undefined) => !b || (x >= b[0] && x <= b[1]);

/** The scenes / looks of the song's most defining genre that suit its energy and valence. */
export function repertoire(kind: 'scene' | 'look', mood: Pick<SongMood, 'genres' | 'energy' | 'valence'>): Set<string> {
  const table = kind === 'scene' ? GENRE_SCENES : GENRE_LOOKS;
  const suits = kind === 'scene' ? SCENE_SUITS : LOOK_SUITS;
  const ids = table[mood.genres[0] as GenreTag] ?? [];
  return new Set(ids.filter((id) => inBand(mood.energy, suits[id]?.e) && inBand(mood.valence, suits[id]?.v)));
}

/** Lift the repertoire's members to LIFT × the best score (× `lean`, ≤ 1: the kit's taste). */
export function liftRepertoire(scores: Record<string, number>, set: ReadonlySet<string>, lean: (id: string) => number = () => 1): void {
  const top = Math.max(0, ...Object.values(scores));
  for (const id of set) if (id in scores) scores[id] = Math.max(scores[id], top * LIFT * lean(id));
}

/** Every look of the song's most defining genre, whatever its energy (empty = unknown genre). */
export const genreLooks = (mood: Pick<SongMood, 'genres'>): readonly string[] => GENRE_LOOKS[mood.genres[0] as GenreTag] ?? [];
