// Song style kit (Stage 6) — the one place that says what "family" of edit a song belongs to,
// so typography, entrances, transitions, layouts, camera moves, looks and scenes chosen by
// different layers still read as ONE hand-made edit (user, 8 Dec 2026: "her şey bir bütüne
// girince güzel oluyor"). Two songs with the same spirit get related kits; different spirits
// get clearly different ones (CLAUDE.md direction principle).
//
// Known at plan time (before any audio): Apple Music genre + lyric valence + motif concepts +
// the song seed. It never changes during the song. Live energy / BPM still drive intensities
// and the mood-locked choices (look, camera style, scene); those selectors multiply their own
// scores by `familyAffinity(kit, meta.families)` so they lean towards the kit.
//
// Families (edit traditions, not genres):
//   cinematic  film titles, slow push-ins, letterbox, elegant serif / condensed caps, restraint
//   kinetic    pop lyric edits: snappy, bouncy, rounded heavy type, bright, rhythmic
//   raw        rock / punk / hard rap: condensed grotesk, hard cuts, grit, glitch, shake
//   dreamy     shoegaze / ambient / slow R&B: soft focus, blur, light weights, float
//   editorial  folk / indie / jazz: print, paper, serif italic, typewriter, quiet layout
//   neon       synthwave / electronic night: glow, wide or mono type, lines, grids
import { normalizeGenres, lyricValence, type GenreTag } from './mood';

export const STYLE_FAMILIES = ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'] as const;
export type StyleFamily = (typeof STYLE_FAMILIES)[number];

export interface StyleKit {
  /** 0..1 per family, max = 1 */
  weights: Record<StyleFamily, number>;
  /** strongest family */
  primary: StyleFamily;
  /** second strongest (pairings, accents) */
  secondary: StyleFamily;
}

type W = Partial<Record<StyleFamily, number>>;

/** Genre → family affinities (tuned by ear; edit here). */
export const GENRE_FAMILIES: Record<GenreTag, W> = {
  metal: { raw: 1, cinematic: 0.3 },
  punk: { raw: 1, kinetic: 0.3 },
  hiphop: { raw: 0.75, kinetic: 0.5, neon: 0.4, cinematic: 0.45 },
  electronic: { neon: 1, kinetic: 0.4, dreamy: 0.3 },
  dance: { kinetic: 1, neon: 0.6 },
  kpop: { kinetic: 1, neon: 0.4 },
  latin: { kinetic: 1, editorial: 0.2 },
  rock: { raw: 0.85, cinematic: 0.6 },
  alternative: { raw: 0.45, dreamy: 0.5, editorial: 0.45, cinematic: 0.5 },
  indie: { editorial: 0.8, dreamy: 0.6 },
  pop: { kinetic: 0.85, cinematic: 0.5, dreamy: 0.2 },
  funk: { kinetic: 0.8, editorial: 0.4 },
  rnb: { dreamy: 0.75, neon: 0.5, cinematic: 0.5 },
  soul: { cinematic: 0.6, editorial: 0.6 },
  reggae: { kinetic: 0.6, editorial: 0.5 },
  country: { editorial: 0.8, cinematic: 0.5 },
  folk: { editorial: 1, dreamy: 0.3 },
  'singer-songwriter': { editorial: 0.8, cinematic: 0.7, dreamy: 0.3 },
  blues: { editorial: 0.7, raw: 0.4, cinematic: 0.3 },
  jazz: { editorial: 0.9, cinematic: 0.4 },
  classical: { cinematic: 1, editorial: 0.3 },
  soundtrack: { cinematic: 1, dreamy: 0.3 },
  ambient: { dreamy: 1, cinematic: 0.3 },
  gospel: { cinematic: 0.6, kinetic: 0.4 },
  world: { editorial: 0.6, kinetic: 0.4 },
  kids: { kinetic: 1 },
  holiday: { kinetic: 0.6, cinematic: 0.4 },
};

/** Motif concept (family id, see concepts.en.json) → family nudges. */
export const MOTIF_FAMILIES: Record<string, W> = {
  night: { neon: 0.4, cinematic: 0.2 },
  city: { neon: 0.5 },
  drive: { neon: 0.5, cinematic: 0.2 },
  road: { cinematic: 0.3, editorial: 0.2 },
  dream: { dreamy: 0.6 },
  sky: { dreamy: 0.3, cinematic: 0.2 },
  rain: { dreamy: 0.3, cinematic: 0.3 },
  fire: { raw: 0.3, cinematic: 0.2 },
  break: { raw: 0.3 },
  fear: { raw: 0.2, cinematic: 0.3 },
  home: { editorial: 0.5 },
  heart: { kinetic: 0.2, editorial: 0.2 },
  money: { kinetic: 0.3, raw: 0.3 },
  dance: { kinetic: 0.6 },
  spin: { neon: 0.3, dreamy: 0.3 },
  words: { editorial: 0.3, raw: 0.2 },
};

export interface StyleKitInput {
  genre: string | null | undefined;
  /** lyric lines (text) */
  lines: readonly { text: string }[];
  /** motif concept ids (family ids), strongest first */
  motifs?: readonly string[];
  /** sung syllables per second (core/timing lyricSyllableRate), null = unknown (unsynced lyrics) */
  syllableRate?: number | null;
  seed: number;
}

/**
 * The pace of the singing is the one thing known about the sound before it plays: the genre tag
 * calls a piano ballad and a club track both "Pop". Slow singing (≤ 1.5 syllables/s full, none
 * from 2.1) leans cinematic / dreamy, away from the bouncy kit.
 */
export const SLOW_SINGING = { full: 1.5, none: 2.1, cinematic: 0.12, dreamy: 0.3, kinetic: -0.4, raw: -0.1 } as const;

/** How far the seed can tip a kit: enough for two songs of one genre to land in neighbouring families. */
const KIT_JITTER = 0.4;

/** Small deterministic jitter so two songs in the same genre are related, not identical. */
function jitter(seed: number, i: number): number {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function styleKitFor(input: StyleKitInput): StyleKit {
  const acc: Record<StyleFamily, number> = { cinematic: 0.15, kinetic: 0.15, raw: 0.1, dreamy: 0.1, editorial: 0.1, neon: 0.1 };
  const genres = normalizeGenres(input.genre);
  // the best-matching genre counts fully, the others half
  genres.forEach((g, k) => {
    const w = GENRE_FAMILIES[g];
    for (const f of STYLE_FAMILIES) acc[f] += (w[f] ?? 0) * (k === 0 ? 1 : 0.5);
  });
  // lyric valence: dark words lean cinematic / raw / dreamy, bright words kinetic / editorial
  const lv = lyricValence(input.lines);
  const v = lv.valence * lv.weight;
  if (v < 0) { acc.cinematic += -v * 0.6; acc.dreamy += -v * 0.4; acc.raw += -v * 0.3; }
  else { acc.kinetic += v * 0.7; acc.editorial += v * 0.2; }
  for (const m of (input.motifs ?? []).slice(0, 3)) {
    const w = MOTIF_FAMILIES[m];
    if (w) for (const f of STYLE_FAMILIES) acc[f] += w[f] ?? 0;
  }
  if (input.syllableRate != null) {
    const P = SLOW_SINGING;
    const slow = Math.min(1, Math.max(0, (P.none - input.syllableRate) / (P.none - P.full)));
    acc.cinematic += P.cinematic * slow;
    acc.dreamy += P.dreamy * slow;
    acc.kinetic = Math.max(0.05, acc.kinetic + P.kinetic * slow);
    acc.raw = Math.max(0.05, acc.raw + P.raw * slow);
  }
  STYLE_FAMILIES.forEach((f, i) => { acc[f] += KIT_JITTER * jitter(input.seed, i); });
  const max = Math.max(...STYLE_FAMILIES.map((f) => acc[f]));
  const weights = {} as Record<StyleFamily, number>;
  for (const f of STYLE_FAMILIES) weights[f] = acc[f] / max;
  const sorted = [...STYLE_FAMILIES].sort((a, b) => weights[b] - weights[a]);
  return { weights, primary: sorted[0], secondary: sorted[1] };
}

/**
 * Selection multiplier for an option tagged with `families` (MotionMeta.families etc.).
 * Untagged options are neutral (1). Tagged: 0.3 (off-family) … 1.6 (the kit's primary).
 * Never 0 — variety across a song still matters; the kit only leans.
 */
export function familyAffinity(kit: StyleKit | null | undefined, families: readonly StyleFamily[] | undefined): number {
  if (!kit || !families || families.length === 0) return 1;
  let best = 0;
  for (const f of families) best = Math.max(best, kit.weights[f] ?? 0);
  return 0.3 + 1.3 * best;
}

/** Neutral kit (no genre, no lyrics): everything equal. */
export const NEUTRAL_KIT: StyleKit = {
  weights: { cinematic: 1, kinetic: 1, raw: 1, dreamy: 1, editorial: 1, neon: 1 },
  primary: 'cinematic',
  secondary: 'kinetic',
};
