// Scene selection (docs "Sahne seçimi: enerji × ton", CLAUDE.md Yön ilkesi). Pure:
// (SongMood, seed, lyric stats) → scene id + seeded per-song variation + motif objects.
// Same song → same scene; two songs on the same scene still differ (hue, density, speed, warp,
// layout seeds); songs of the same spirit land on the same scene ("akraba").
//
// 1. Dominant lyric motif: a concept that occurs ≥ MOTIF_OVERRIDE_MIN times in the lyrics and
//    maps to a scene (rain / water / city → rain-glass, sky / night → starfield, fire → nebula,
//    light → gradient, spin → op-art, words → type-wall; none for the 4c scenes) gives that scene
//    a strong bonus: (MOTIF_BONUS + up to MOTIF_BONUS_COUNT more for ≥ 8 occurrences) × energy
//    fit. Energy fit is 1 inside the scene's MOTIF_ENERGY range and fades to 0 over
//    MOTIF_ENERGY_FADE outside it, so a loud song that says "rain" four times as a metaphor
//    does not get the quiet rain-on-glass scene (10-song test, 8 Dec 2026: an absolute override
//    did exactly that), while a quiet song about rain still does. Several motifs can each
//    support their scene; the usual score decides between them.
// 2. The seed chooses among the scenes that fit (pickAmongFits: best fit most likely). e = energy 0..1,
//    v = valence −1..1, tri(x, c, w) = max(0, 1 − |x − c| / w), bpm = mood.tempo, wps = sung
//    words per second (lyricWordRate). Genre: only the best matching tag counts, once, and it
//    counts × (GENRE_FLOOR + (1 − GENRE_FLOOR) × energy fit of the scene, SCENE_ENERGY below):
//    a genre tag is one word for very different songs ("Pop" is Adele's piano ballad and
//    Levitating), so it may only choose among the scenes the song's energy suits. (10-song test,
//    8 Dec 2026: the piano ballad got halftone, the bright pop scene, from its tag alone.)
//
//  | scene           | mood term                                              | genre tags (weight)                                  | motifs (+0.6, max 2)   |
//  |-----------------|--------------------------------------------------------|------------------------------------------------------|------------------------|
//  | gradient        | 1.8·tri(e,.4,.6) + 1.2·max(0,v) + major .3             | gospel holiday 2.5 · kids reggae world 2 · country   | light heart fly        |
//  |                 |                                                        | 1.5 · pop 1.2 · soundtrack classical 1               |                        |
//  | nebula          | .5 + 1.2·tri(e,.5,.3) + 1.2·max(0,−v) + minor .3       | soundtrack classical 2.5 · ambient 2 · rock 1.6 ·    | fire break fall night  |
//  |                 |                                                        | metal alternative 1.2                                | dream                  |
//  | starfield       | 3.4·max(0,e−.45) + max(0,v)                            | dance 2.5 · electronic 2 · kpop 1.2                  | sky night fly run      |
//  | rain-glass      | 2.2·max(0,.6−e)/.6 + 1.4·max(0,−v) + minor .3          | rnb singer-songwriter 2.5 · soul blues 2 · jazz 1    | rain water cold city   |
//  | halftone        | 2·tri(e,.64,.28) + 1.3·max(0,v) + major .3             | pop kpop 2.5 · latin punk 2 · funk 1.5 · indie 1     | heart light run        |
//  | riso            | 1.8·tri(e,.3,.3) + .9·(1 − |v + .1|)                   | indie 2.5 · folk 2 · ambient singer-songwriter 1.5   | heart cold dream       |
//  | cut-paper       | 1.3·tri(e,.55,.28) + .6·max(0,v) − .5·max(0,−v)        | jazz funk 2.5 · soul blues 1.5 · latin world 1       | city run               |
//  |                 | + .5·tri(bpm,105,25)                                   |                                                      |                        |
//  | op-art          | 2.2·max(0,e−.5)/.5·(1−.7|v|) + .8·tri(bpm,126,16)      | electronic 2 · dance 1.5 · alternative ambient 1     | spin dream fall mind   |
//  | type-wall       | 2.4·clamp01((wps−2.6)/1.6) + .5·e + .4·max(0,−v)       | hiphop 2.5 · alternative 1.6 · punk electronic 1.2 · | words mind city        |
//  |                 |                                                        | rock .8                                              |                        |
//  | film-grit       | 2.4·max(0,e−.55)/.45 + 1.4·max(0,−v) + minor .3        | metal 2.5 · punk 1.6 · rock 1.4 · alternative 1 ·    | fear break fire night  |
//  |                 |                                                        | electronic .8                                        |                        |
//  | dither          | 1.2·tri(e,.42,.3) + tri(v,−.3,.5) + minor .4           | alternative 1.8 · electronic 1.6 · indie ambient 1   | cold mind night words  |
//  | double-exposure | 1.6·tri(e,.35,.35) + (1 − |v + .2|)                    | country 2.5 · folk 2 · singer-songwriter 1.8 ·       | home road dream mind   |
//  |                 |                                                        | soundtrack 1.2 · blues world 1                       |                        |
//  | glow-lines      | 1.6·tri(e,.6,.28) + 1.5·tri(v,−.25,.38) + minor .3      | pop 1.8 · alternative 1.1 · rnb 1 · electronic rock .8| drive night city run   |
//  |                 | + .4·tri(bpm,110,18)                                   |                                                      |                        |
//  | metaball        | 2·tri(e,.68,.25) + 1.8·max(0,v−.3) + major .3          | kids 2.5 · latin 2.2 · kpop 1.8 · reggae 1.5 ·       | dance heart run fly    |
//  |                 | + .6·tri(bpm,120,14)                                   | dance pop 1.2 · funk world 1                         |                        |
//  | void-light      | 1.6·tri(e,.3,.3) + 1.2·tri(v,−.4,.5) + 1.1·sparse         | gospel 2.4 · soul 1.6 · hiphop rnb 1.2 · soundtrack 1| alone light angel      |
//  |                 | (sparse = clamp01((1.7 − wps)/.7), 0 without lyrics)   |                                                      | death goodbye          |
//  | tape-minimal    | 1.7·tri(e,.52,.26) + 1.2·(1 − |v|/.6)₊                 | hiphop 2 · alternative 1.2 · pop .8 · el. .7         | money secret numbers   |
//  | pulsar-ridges   | 1.5·tri(e,.62,.26) + 1.1·tri(v,−.4,.4) + minor .3      | rock 1.9 · punk alternative 1.6 · indie 1.4 ·        | electric music death   |
//  |                 |                                                        | electronic 1                                         | alone                  |
//  | charcoal-palimp.| 1.7·tri(e,.2,.26) + 1.1·tri(v,−.25,.45)                | folk singer-songwriter 2.3 · blues 1.5 · classical   | time goodbye tears     |
//  |                 |                                                        | country 1.2                                          | home forever           |
//  | title-list      | 1.5·tri(e,.62,.26) + 1.3·tri(v,.35,.4) + .6·wordy      | hiphop 2.1 · rnb 1.2 · pop alternative 1             | crown money win world  |
//  |                 | (wordy = clamp01((wps − 2.4)/1.4))                     |                                                      |                        |
//  | ink-water       | 1.8·tri(e,.22,.26) + .9·(1 − |v|/.6)₊                  | ambient 2.5 · rnb 1.6 · electronic soundtrack 1.2 ·  | water dream sleep      |
//  |                 |                                                        | soul 1                                               | smoke secret           |
//  | musica-viva     | 1.4·tri(e,.48,.26) + .8·(1 − |v|/.6)₊ + .9·tri(bpm,    | classical 2.4 · jazz 2.2 · funk electronic 1         | music time numbers     |
//  |                 | 126,14)                                                |                                                      |                        |
//  | glacier         | 1.5·tri(e,.36,.28) + 1.7·tri(v,−.65,.4) + minor .3     | ambient 1.8 · alternative 1.6 · electronic           | cold alone fear death  |
//  |                 |                                                        | soundtrack 1.2 · indie rock 1                        | world                  |
//  | word-map        | 2·clamp01((wps−2.2)/1.4)·tri(e,.5,.45) + 1.1·tri(v,    | hiphop alternative 1.6 · punk 1.4 · rock 1 · folk .8 | city road world drive  |
//  |                 | −.1,.5)                                                |                                                      |                        |
//  | cel-sky         | 1.7·tri(e,.5,.26) + 1.7·max(0,v−.2) + major .3         | kpop 2.2 · pop 2 · kids 1.5 · dance 1 · hiphop .8    | sky fly smile rainbow  |
//  |                 |                                                        |                                                      | flower                 |
//  | wrapped-shapes  | 1.5·tri(e,.82,.2) + max(0,v) + .5·tri(bpm,118,16)      | dance 2 · pop 1.8 · kpop 1.6 · indie funk 1.2 ·      | party dance win music  |
//  |                 |                                                        | latin 1                                              |                        |
//  | color-code      | 1.4·tri(e,.56,.26) + .9·tri(v,.1,.35) + 1.2·tri(bpm,   | indie 1.6 · alternative 1.2 · electronic pop 1   | secret numbers         |
//  |                 | 124,12)                                                |                                                      | electric question      |
//
//  | stage-led       | 1.8·tri(e,.78,.26) + .8·wordy + .6·tri(v,.05,.6)       | hiphop 2.4 · electronic 1.6 · dance 1.4 · kpop 1.2 · | music party electric   |
//  |                 |                                                        | pop 1                                                | win crown              |
//  | caustics        | 1.6·tri(e,.36,.3) + tri(v,.2,.45)                      | rnb ambient 1.6 · pop 1.2 · indie alternative 1      | water dream sleep      |
//  |                 |                                                        |                                                      | secret fall            |
//  | candlelit       | 1.8·tri(e,.18,.28) + 1.1·tri(v,−.35,.5) + .6·sparse    | soul 2.2 · classical 2 · gospel singer-s. blues 1.8  | fire angel alone death |
//  |                 |                                                        | soundtrack 1.4 · hiphop folk 1                       | goodbye crown          |
//  | eclipse-total.  | 1.7·tri(e,.6,.32) + 1.2·tri(v,−.45,.45) + minor .3     | soundtrack 2 · alternative 1.8 · rock 1.6 · metal pop| light night sky fear   |
//  |                 |                                                        | 1.2 · hiphop electronic 1                            | world forever          |
//  | chrome-relic    | 1.6·tri(e,.5,.26) + .9·(1 − |v|/.6)₊ + .4·tri(bpm,     | rnb 2.1 · hiphop pop 1.2 · electronic alternative 1  | money drive crown      |
//  |                 | 88,18)                                                 |                                                      | camera eyes            |
//  Package 12C: SCENE_TRIM is added to every row (balance of the 31 scenes, see below).
//
//  Stage 6 — one edit: every positive score is multiplied by a MILD family lean of the song's
//  style kit, (familyAffinity(kit, scene.families) / mean affinity)^0.4 (≈ 0.75 … 1.3; neutral
//  kit / no kit = 1). Mild on purpose: the scene must above all suit the song's energy and
//  lyrics; the kit only tips close calls towards the family the type, look and camera share.
//
//  In words (docs table): low energy + dark → rain-glass; low energy + bright → gradient;
//  low energy + tender / nostalgic (indie, folk, lo-fi) → riso; mid energy + groove (jazz, soul,
//  funk) → cut-paper; mid-high energy + bright pop → halftone; dark → nebula
//  (smoke) at mid energy, damaged film (film-grit) at high energy; high energy + bright →
//  starfield; driving, hypnotic electronic → op-art; dense, wordy songs (rap, spoken, political)
//  → type-wall — the song's own words become the wall; cold / introspective post-punk, minimal
//  electronic → dither; country / americana / folk, place and memory → double-exposure;
//  nostalgic, slightly dark synth-pop (minor, mid energy) → glow-lines; joyful, bouncy, major
//  pop / latin / k-pop / kids → metaball (the discs dance to the beat).
//  The sanity grid in background.test.ts checks that every scene wins somewhere and none dominates.
import type { Plan, SongMood } from '../../core/types';
import { conceptAgreement, defaultConcepts, type ConceptLookup } from '../../plan/concepts';
import { liftRepertoire, repertoire } from '../../plan/repertoire';
import { pickAmongFits, rng } from '../../plan/seed';
import { normalizeWord } from '../../plan/stopwords';
import { STYLE_FAMILIES, familyAffinity, type StyleKit } from '../../plan/styleKit';
import { PAPER_SCENES, type Polarity } from '../shared/polarity';
import { motifSpec } from './motifs';
import { SCENES, SCENE_IDS, isSceneId, type ParticleSpec, type SceneId, type SceneVariation } from './scenes';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

const tri = (x: number, c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w);

export const MOTIF_OVERRIDE_MIN = 3;

export const MOTIF_SCENES: Record<string, readonly SceneId[]> = {
  // the first scene is the concept's home; the others are further pictures of the same word and
  // get a part of the bonus (MOTIF_SECOND) inside their own energy range (package 12C) — the table decides
  rain: ['rain-glass'], water: ['rain-glass', 'caustics'], city: ['rain-glass'],
  sky: ['starfield', 'eclipse-totality'], night: ['starfield', 'eclipse-totality'],
  fire: ['nebula', 'candlelit'],
  light: ['gradient', 'eclipse-totality'],
  spin: ['op-art'],
  words: ['type-wall'],
  dance: ['metaball'],
  party: ['stage-led'], music: ['stage-led'], electric: ['stage-led'],
  money: ['chrome-relic'],
  angel: ['candlelit'],
};

/** score bonus of a dominant motif for its scene, at full energy fit */
export const MOTIF_BONUS = 2;
/** extra bonus as the count goes from MOTIF_OVERRIDE_MIN to MOTIF_OVERRIDE_MIN + 5 */
export const MOTIF_BONUS_COUNT = 1;
/** share of the bonus for a concept's further scenes (its home scene gets all of it) */
export const MOTIF_SECOND = 0.4;
/** energy range [lo, hi] in which a motif may pull its scene; outside it fades over the FADE */
export const MOTIF_ENERGY: Partial<Record<SceneId, [number, number]>> = {
  'rain-glass': [0, 0.5],
  starfield: [0.3, 1],
  nebula: [0.25, 0.8],
  gradient: [0, 0.7],
  'op-art': [0.45, 1],
  'type-wall': [0.3, 1],
  metaball: [0.45, 1],
  caustics: [0.1, 0.6],
  candlelit: [0, 0.4],
  'eclipse-totality': [0.35, 0.85],
  'stage-led': [0.55, 1],
  'chrome-relic': [0.25, 0.65],
};
export const MOTIF_ENERGY_FADE = 0.2;

/** genre tag → weight per scene (only the best matching tag of a song counts) */
const GENRES: Record<SceneId, Record<string, number>> = {
  gradient: { country: 1.5, gospel: 2.5, holiday: 2.5, kids: 2, reggae: 2, world: 2, pop: 1.2, soundtrack: 1, classical: 1 },
  nebula: { soundtrack: 2.5, classical: 2.5, ambient: 2, rock: 1.6, metal: 1.2, alternative: 1.2 },
  starfield: { dance: 2.5, electronic: 2, kpop: 1.2 },
  'rain-glass': { rnb: 2.5, 'singer-songwriter': 2.5, soul: 2, blues: 2, jazz: 1 },
  halftone: { pop: 2.5, kpop: 2.5, latin: 2, punk: 2, funk: 1.5, indie: 1 },
  riso: { indie: 2.5, folk: 2, ambient: 1.5, 'singer-songwriter': 1.5 },
  'cut-paper': { jazz: 2.5, funk: 2.5, soul: 1.5, blues: 1.5, latin: 1, world: 1 },
  'op-art': { electronic: 2, dance: 1.5, alternative: 1, ambient: 1 },
  'type-wall': { hiphop: 2.5, alternative: 1.6, punk: 1.2, electronic: 1.2, rock: 0.8 },
  'film-grit': { metal: 2.5, punk: 1.6, rock: 1.4, alternative: 1, electronic: 0.8 },
  dither: { alternative: 1.8, electronic: 1.6, indie: 1, ambient: 1 },
  'double-exposure': { country: 2.5, folk: 2, 'singer-songwriter': 1.8, soundtrack: 1.2, blues: 1, world: 1 },
  'glow-lines': { pop: 1.8, alternative: 1.1, electronic: 0.8, rnb: 1, rock: 0.8 },
  metaball: { kids: 2.5, latin: 2.2, kpop: 1.8, reggae: 1.5, dance: 1.2, pop: 1.2, funk: 1, world: 1 },
  'void-light': { gospel: 2.4, soul: 1.6, hiphop: 1.2, rnb: 1.2, soundtrack: 1 },
  'tape-minimal': { hiphop: 2, alternative: 1.2, electronic: 0.7, pop: 0.8 },
  'pulsar-ridges': { rock: 1.9, punk: 1.6, alternative: 1.6, indie: 1.4, electronic: 1 },
  'charcoal-palimpsest': { folk: 2.3, 'singer-songwriter': 2.3, blues: 1.5, classical: 1.2, country: 1.2 },
  'title-list': { hiphop: 2.1, rnb: 1.2, pop: 1, alternative: 1 },
  'ink-water': { ambient: 2.5, rnb: 1.6, electronic: 1.2, soundtrack: 1.2, soul: 1 },
  'musica-viva': { classical: 2.4, jazz: 2.2, funk: 1, electronic: 1 },
  glacier: { ambient: 1.8, alternative: 1.6, electronic: 1.2, soundtrack: 1.2, indie: 1, rock: 1 },
  'word-map': { hiphop: 1.6, alternative: 1.6, punk: 1.4, rock: 1, folk: 0.8 },
  'cel-sky': { kpop: 2.2, pop: 2, kids: 1.5, dance: 1, hiphop: 0.8 },
  'wrapped-shapes': { dance: 2, pop: 1.8, kpop: 1.6, indie: 1.2, funk: 1.2, latin: 1 },
  'color-code': { indie: 1.6, electronic: 1, alternative: 1.2, pop: 1 },
  'stage-led': { hiphop: 2.4, electronic: 1.6, dance: 1.4, pop: 1, kpop: 1.2 },
  caustics: { rnb: 1.6, ambient: 1.6, pop: 1.2, indie: 1, alternative: 1, hiphop: 0.8 },
  candlelit: { classical: 2, soul: 2.2, gospel: 1.8, 'singer-songwriter': 1.8, blues: 1.8, soundtrack: 1.4, hiphop: 1, folk: 1 },
  'eclipse-totality': { soundtrack: 2, rock: 1.6, alternative: 1.8, metal: 1.2, pop: 1.2, hiphop: 1, electronic: 1 },
  'chrome-relic': { rnb: 2.1, hiphop: 1.2, pop: 1.2, electronic: 1, alternative: 1 },
};

/** share of a genre weight that counts even at an energy the scene does not suit */
export const GENRE_FLOOR = 0.4;

/** How well an energy suits each scene, 0..1 (the shape of the energy part of its mood term). */
export const SCENE_ENERGY: Record<SceneId, (e: number) => number> = {
  gradient: (e) => tri(e, 0.4, 0.6),
  nebula: (e) => tri(e, 0.5, 0.45),
  starfield: (e) => clamp01((e - 0.4) / 0.2),
  'rain-glass': (e) => clamp01((0.6 - e) / 0.3),
  halftone: (e) => tri(e, 0.64, 0.28),
  riso: (e) => tri(e, 0.3, 0.3),
  'cut-paper': (e) => tri(e, 0.55, 0.28),
  'op-art': (e) => clamp01((e - 0.5) / 0.3),
  'type-wall': (e) => clamp01((e - 0.2) / 0.3),
  'film-grit': (e) => clamp01((e - 0.55) / 0.25),
  dither: (e) => tri(e, 0.42, 0.3),
  'double-exposure': (e) => tri(e, 0.35, 0.35),
  'glow-lines': (e) => tri(e, 0.6, 0.28),
  metaball: (e) => tri(e, 0.68, 0.25),
  'void-light': (e) => tri(e, 0.3, 0.3),
  'tape-minimal': (e) => tri(e, 0.52, 0.26),
  'pulsar-ridges': (e) => tri(e, 0.62, 0.26),
  'charcoal-palimpsest': (e) => tri(e, 0.2, 0.26),
  'title-list': (e) => tri(e, 0.62, 0.26),
  'ink-water': (e) => tri(e, 0.22, 0.26),
  'musica-viva': (e) => tri(e, 0.48, 0.26),
  glacier: (e) => tri(e, 0.36, 0.28),
  'word-map': (e) => tri(e, 0.5, 0.45),
  'cel-sky': (e) => tri(e, 0.5, 0.26),
  'wrapped-shapes': (e) => tri(e, 0.82, 0.2),
  'color-code': (e) => tri(e, 0.56, 0.26),
  'stage-led': (e) => tri(e, 0.78, 0.26),
  caustics: (e) => tri(e, 0.36, 0.3),
  candlelit: (e) => tri(e, 0.18, 0.28),
  'eclipse-totality': (e) => tri(e, 0.6, 0.32),
  'chrome-relic': (e) => tri(e, 0.5, 0.26),
};

const MOTIFS: Record<SceneId, string[]> = {
  gradient: ['light', 'heart', 'fly'],
  nebula: ['fire', 'break', 'fall', 'night', 'dream'],
  starfield: ['sky', 'night', 'fly', 'run'],
  'rain-glass': ['rain', 'water', 'cold', 'city'],
  halftone: ['heart', 'light', 'run'],
  riso: ['heart', 'cold', 'dream'],
  'cut-paper': ['city', 'run'],
  'op-art': ['spin', 'dream', 'fall', 'mind'],
  'type-wall': ['words', 'mind', 'city'],
  'film-grit': ['fear', 'break', 'fire', 'night'],
  dither: ['cold', 'mind', 'night', 'words'],
  'double-exposure': ['home', 'road', 'dream', 'mind'],
  'glow-lines': ['drive', 'night', 'city', 'run'],
  metaball: ['dance', 'heart', 'run', 'fly'],
  'void-light': ['alone', 'light', 'angel', 'death', 'goodbye'],
  'tape-minimal': ['money', 'secret', 'numbers'],
  'pulsar-ridges': ['electric', 'music', 'death', 'alone'],
  'charcoal-palimpsest': ['time', 'goodbye', 'tears', 'home', 'forever'],
  'title-list': ['crown', 'money', 'win', 'world'],
  'ink-water': ['water', 'dream', 'sleep', 'smoke', 'secret'],
  'musica-viva': ['music', 'time', 'numbers'],
  glacier: ['cold', 'alone', 'fear', 'death', 'world'],
  'word-map': ['city', 'road', 'world', 'drive'],
  'cel-sky': ['sky', 'fly', 'smile', 'rainbow', 'flower'],
  'wrapped-shapes': ['party', 'dance', 'win', 'music'],
  'color-code': ['secret', 'numbers', 'electric', 'question'],
  'stage-led': ['music', 'party', 'electric', 'win', 'crown'],
  caustics: ['water', 'dream', 'sleep', 'secret', 'fall'],
  candlelit: ['fire', 'angel', 'alone', 'death', 'goodbye', 'crown'],
  'eclipse-totality': ['light', 'night', 'sky', 'fear', 'world', 'forever'],
  'chrome-relic': ['money', 'drive', 'crown', 'camera', 'eyes'],
};

export type SceneScores = Record<SceneId, number>;

export interface SceneChoice {
  id: SceneId;
  variation: SceneVariation;
  /** motif objects (layer 3) for this song on this scene */
  motif: ParticleSpec;
  /** concept that chose the motif objects, null = the scene's default */
  motifConcept: string | null;
  /** dominant lyric motif whose bonus supported the chosen scene, null = table / forced */
  override: string | null;
  scores: SceneScores;
}

const zeroScores = (): SceneScores => Object.fromEntries(SCENE_IDS.map((id) => [id, 0])) as SceneScores;

export interface LyricStats {
  /** sung words per second (lyricWordRate); 0 = unknown */
  wordRate?: number;
}

export function scoreScenes(mood: SongMood, lyric: LyricStats = {}): SceneScores {
  const e = clamp01(mood.energy);
  const v = Math.max(-1, Math.min(1, mood.valence));
  const tags = mood.genres.map((g) => g.toLowerCase());
  const bpm = mood.tempo ?? 0;
  const wps = lyric.wordRate ?? 0;
  const s = zeroScores();
  for (const id of SCENE_IDS) {
    let g = 0;
    for (const t of tags) g = Math.max(g, GENRES[id][t] ?? 0);
    s[id] += g * (GENRE_FLOOR + (1 - GENRE_FLOOR) * SCENE_ENERGY[id](e));
    s[id] += 0.6 * Math.min(2, mood.motifs.filter((m) => MOTIFS[id].includes(m)).length);
  }
  const major = mood.mode === 'major' ? 0.3 : 0;
  const minor = mood.mode === 'minor' ? 0.3 : 0;
  const pos = Math.max(0, v);
  const neg = Math.max(0, -v);
  s.gradient += 1.8 * tri(e, 0.4, 0.6) + 1.2 * pos + major;
  s.nebula += 0.5 + 1.2 * tri(e, 0.5, 0.3) + 1.2 * neg + minor;
  s.starfield += 3.4 * Math.max(0, e - 0.45) + 1.0 * pos;
  s['rain-glass'] += (2.2 * Math.max(0, 0.6 - e)) / 0.6 + 1.4 * neg + minor;
  s.halftone += 2 * tri(e, 0.64, 0.28) + 1.3 * pos + major;
  s.riso += 1.8 * tri(e, 0.3, 0.3) + 0.9 * (1 - Math.min(1, Math.abs(v + 0.1)));
  s['cut-paper'] += 1.3 * tri(e, 0.55, 0.28) + 0.6 * pos - 0.5 * neg + (bpm ? 0.5 * tri(bpm, 105, 25) : 0);
  s['op-art'] += ((2.2 * Math.max(0, e - 0.5)) / 0.5) * (1 - 0.7 * Math.abs(v)) + (bpm ? 0.8 * tri(bpm, 126, 16) : 0);
  s['type-wall'] += 2.4 * clamp01((wps - 2.6) / 1.6) + 0.5 * e + 0.4 * neg;
  s['film-grit'] += (2.4 * Math.max(0, e - 0.55)) / 0.45 + 1.4 * neg + minor;
  s.dither += 1.2 * tri(e, 0.42, 0.3) + 1.0 * tri(v, -0.3, 0.5) + (mood.mode === 'minor' ? 0.4 : 0);
  s['double-exposure'] += 1.6 * tri(e, 0.35, 0.35) + 1.0 * (1 - Math.min(1, Math.abs(v + 0.2)));
  s['glow-lines'] += 1.6 * tri(e, 0.6, 0.28) + 1.5 * tri(v, -0.25, 0.38) + minor + (bpm ? 0.4 * tri(bpm, 110, 18) : 0);
  s.metaball += 2 * tri(e, 0.68, 0.25) + 1.8 * Math.max(0, v - 0.3) + major + (bpm ? 0.6 * tri(bpm, 120, 14) : 0);
  // package 11D (K scales the twelve together; tuned on the grid test)
  const K = SCENE_11D_GAIN;
  const flat = Math.max(0, 1 - Math.abs(v) / 0.6);
  const sparse = wps > 0 ? clamp01((1.7 - wps) / 0.7) : 0;
  const wordy = clamp01((wps - 2.4) / 1.4);
  s['void-light'] += K * (1.6 * tri(e, 0.3, 0.3) + 1.2 * tri(v, -0.4, 0.5) + 1.1 * sparse);
  s['tape-minimal'] += K * (1.7 * tri(e, 0.52, 0.26) + 1.2 * flat);
  s['pulsar-ridges'] += K * (1.5 * tri(e, 0.62, 0.26) + 1.1 * tri(v, -0.4, 0.4) + minor);
  s['charcoal-palimpsest'] += K * (1.7 * tri(e, 0.2, 0.26) + 1.1 * tri(v, -0.25, 0.45));
  s['title-list'] += K * (1.5 * tri(e, 0.62, 0.26) + 1.3 * tri(v, 0.35, 0.4) + 0.6 * wordy);
  s['ink-water'] += K * (1.8 * tri(e, 0.22, 0.26) + 0.9 * flat);
  s['musica-viva'] += K * (1.4 * tri(e, 0.48, 0.26) + 0.8 * flat + (bpm ? 0.9 * tri(bpm, 126, 14) : 0));
  s.glacier += K * (1.5 * tri(e, 0.36, 0.28) + 1.7 * tri(v, -0.65, 0.4) + minor);
  s['word-map'] += K * (2.0 * clamp01((wps - 2.2) / 1.4) * tri(e, 0.5, 0.45) + 1.1 * tri(v, -0.1, 0.5));
  s['cel-sky'] += K * (1.7 * tri(e, 0.5, 0.26) + 1.7 * Math.max(0, v - 0.2) + major);
  s['wrapped-shapes'] += K * (1.5 * tri(e, 0.82, 0.2) + 1.0 * pos + (bpm ? 0.5 * tri(bpm, 118, 16) : 0));
  s['color-code'] += K * (1.4 * tri(e, 0.56, 0.26) + 0.9 * tri(v, 0.1, 0.35) + (bpm ? 1.2 * tri(bpm, 124, 12) : 0));
  // package 12C
  s['stage-led'] += 1.8 * tri(e, 0.78, 0.26) + 0.8 * wordy + 0.6 * tri(v, 0.05, 0.6);
  s.caustics += 1.6 * tri(e, 0.36, 0.3) + 1.0 * tri(v, 0.2, 0.45);
  s.candlelit += 1.8 * tri(e, 0.18, 0.28) + 1.1 * tri(v, -0.35, 0.5) + 0.6 * sparse;
  s['eclipse-totality'] += 1.7 * tri(e, 0.6, 0.32) + 1.2 * tri(v, -0.45, 0.45) + minor;
  s['chrome-relic'] += 1.6 * tri(e, 0.5, 0.26) + 0.9 * flat + (bpm ? 0.4 * tri(bpm, 88, 18) : 0);
  for (const id of SCENE_IDS) s[id] = Math.max(0, s[id] + (SCENE_TRIM[id] ?? 0));
  return s;
}

/**
 * Package 12C: additive balance of the table, on top of the fit terms above. With 31 scenes the
 * broad old ones (rain-on-glass fits every quiet song a little) beat the precise new ones almost
 * everywhere; the trims shave the former and lift the latter. Solved on the song grid of
 * scripts/calibration/shares.calib.ts (every genre × energy × valence × tempo × word rate, with
 * the song's own style kit), |trim| ≤ 0.8, so a scene still only wins where it fits.
 */
export const SCENE_TRIM: Partial<Record<SceneId, number>> = {
  starfield: 0.15, 'op-art': 0.25, 'film-grit': -0.5, dither: 0.15, 'glow-lines': 0.35, 'void-light': 0.1, 'word-map': 0.15, 'color-code': 0.2, 'tape-minimal': 0.25, caustics: 0.4, 'chrome-relic': 0.6,
};

/** overall weight of the package 11D mood terms against the older fourteen */
export const SCENE_11D_GAIN = 1;

/** Stage 6: mild lean of a scene towards the song's style kit (1 without a kit / for a neutral kit). */
export function sceneLean(kit: StyleKit | null | undefined, id: SceneId): number {
  const fam = SCENES[id].meta.families;
  if (!kit || !fam || fam.length === 0) return 1;
  let mean = 0;
  for (const f of STYLE_FAMILIES) mean += familyAffinity(kit, [f]);
  mean /= STYLE_FAMILIES.length;
  return (familyAffinity(kit, fam) / mean) ** 0.4;
}

/**
 * Sung words per second over the lyrics: per line, the span from its first to its last word
 * START (a held last word does not count as slow singing), summed over lines with ≥ 2 words.
 * Rap ≈ 3.5–5, pop ≈ 2–2.5, ballads ≈ 1–1.5. 0 without synced words.
 */
export function lyricWordRate(plan: Pick<Plan, 'lyrics'> | null | undefined): number {
  if (!plan || !plan.lyrics.synced) return 0;
  let gaps = 0;
  let span = 0;
  for (const l of plan.lyrics.lines) {
    const w = l.words;
    if (w.length < 2) continue;
    const d = w[w.length - 1].start - w[0].start;
    if (!(d > 0)) continue;
    gaps += w.length - 1;
    span += d;
  }
  return span >= 4 ? gaps / span : 0;
}

/** concept id → occurrences over the whole lyrics (for the motif override) */
export function countConcepts(lines: readonly { text: string }[], concepts: ConceptLookup = defaultConcepts): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    for (const raw of l.text.split(/[\s—/]+/)) {
      const id = concepts.lookup(normalizeWord(raw));
      if (id) out[id] = (out[id] ?? 0) + 1;
    }
  }
  return out;
}

/**
 * The most frequent lyric motif that maps to a scene (≥ MOTIF_OVERRIDE_MIN occurrences), or
 * null. No longer absolute: selectScene turns it into an energy-aware bonus (motifBonuses).
 */
export function motifOverride(counts: Readonly<Record<string, number>> | null | undefined): { id: SceneId; concept: string } | null {
  if (!counts) return null;
  let best: { id: SceneId; concept: string; n: number } | null = null;
  for (const [concept, n] of Object.entries(counts)) {
    const id = MOTIF_SCENES[concept]?.[0];
    if (!id || n < MOTIF_OVERRIDE_MIN) continue;
    if (!best || n > best.n || (n === best.n && concept < best.concept)) best = { id, concept, n };
  }
  return best && { id: best.id, concept: best.concept };
}

/** How well a song of this energy suits a motif-driven scene, 0..1 (see MOTIF_ENERGY). */
export function motifEnergyFit(id: SceneId, energy: number): number {
  const range = MOTIF_ENERGY[id];
  if (!range) return 1;
  const e = clamp01(energy);
  const out = e < range[0] ? range[0] - e : e > range[1] ? e - range[1] : 0;
  return clamp01(1 - out / MOTIF_ENERGY_FADE);
}

/** Score bonus per scene from the dominant lyric motifs, and the concept behind each. */
export function motifBonuses(
  counts: Readonly<Record<string, number>> | null | undefined,
  energy: number,
  /** song valence: an image against the song's mood pulls less (concepts.conceptAgreement) */
  valence = 0,
): Partial<Record<SceneId, { bonus: number; concept: string }>> {
  const out: Partial<Record<SceneId, { bonus: number; concept: string }>> = {};
  if (!counts) return out;
  for (const concept of Object.keys(counts).sort()) {
    const n = counts[concept];
    if (n < MOTIF_OVERRIDE_MIN) continue;
    const homes = MOTIF_SCENES[concept] ?? [];
    const agree = conceptAgreement(defaultConcepts.entry(concept), valence);
    for (const id of homes) {
      const bonus = (id === homes[0] ? 1 : MOTIF_SECOND) * (MOTIF_BONUS + MOTIF_BONUS_COUNT * clamp01((n - MOTIF_OVERRIDE_MIN) / 5)) * motifEnergyFit(id, energy) * agree;
      const prev = out[id];
      if (bonus > 0 && (!prev || bonus > prev.bonus)) out[id] = { bonus, concept };
    }
  }
  return out;
}

/** Seeded per-song variation (deterministic in seed + scene + mood energy). */
export function varyScene(id: SceneId, mood: SongMood | null, seed: number): SceneVariation {
  let h = seed >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  const r = rng(h);
  const e = clamp01(mood?.energy ?? 0.4);
  const v: SceneVariation = {
    hue: (r() - 0.5) * 16,
    density: 0.75 + 0.5 * r(),
    speed: (0.8 + 0.4 * r()) * (0.75 + 0.5 * e),
    warp: 0.8 + 0.5 * r(),
    r: [r(), r(), r(), r()],
  };
  // double exposure: the silhouette follows the song's first motif that has a shape (r[3] bucket)
  if (id === 'double-exposure') {
    const shape = mood?.motifs.map((m) => SILHOUETTE_MOTIFS[m]).find((x) => x !== undefined);
    if (shape !== undefined) v.r[3] = (shape + 0.5) / 4;
  }
  return v;
}

/** motif concept → double-exposure silhouette (0 head, 1 hand, 2 tree, 3 mountain) */
export const SILHOUETTE_MOTIFS: Record<string, number> = {
  mind: 0, dream: 0, heart: 0, fear: 0,
  words: 1, break: 1,
  fall: 2, light: 2, home: 2,
  cold: 3, sky: 3, road: 3, run: 3,
};

/** The calm variation of the scene a song starts on (before its mood is known). */
export function neutralVariation(seed: number): SceneVariation {
  const r = rng((seed ^ 0x2e07a1) >>> 0);
  return { hue: 0, density: 0.6, speed: 0.6, warp: 1, r: [r(), r(), r(), r()] };
}

export interface SelectSceneOptions extends LyricStats {
  /** lyric concept → occurrences (whole song) for the motif bonus */
  motifCounts?: Readonly<Record<string, number>> | null;
  /** `&scene=` debug override */
  force?: string;
  /** Stage 6: the song's style kit (plan.styleKit) — a mild lean of the scores */
  kit?: StyleKit | null;
  /** Stage 6D: on light paper only print-like scenes (PAPER_SCENES) are candidates */
  polarity?: Polarity;
  /**
   * Package 6A: the style profile's scene pool (null / empty = every scene). Inside it the mood
   * scores pick as usual; when no pool scene can be used (paper polarity), the best usable scene
   * outside the pool is taken rather than crash.
   */
  pool?: readonly SceneId[] | null;
  /** the scene already on screen since the opening: kept when it still fits (SCENE_KEEP) */
  keep?: SceneId | null;
}

/** how freely the seed chooses among the scenes that fit (plan/seed.ts pickAmongFits) */
const SCENE_TEMPERATURE = 0.3;
const SCENE_GATE = 0.62;
/** the opening scene (chosen from genre + words) stays when the heard song still gives it this share of the best score */
export const SCENE_KEEP = 0.72;

export function selectScene(mood: SongMood | null, seed: number, opts: SelectSceneOptions = {}): SceneChoice {
  let id: SceneId;
  let scores = zeroScores();
  let override: string | null = null;
  if (isSceneId(opts.force)) {
    id = opts.force;
  } else {
    if (mood) {
      scores = scoreScenes(mood, opts);
      const bonuses = motifBonuses(opts.motifCounts, mood.energy, mood.valence);
      for (const k of SCENE_IDS) scores[k] += bonuses[k]?.bonus ?? 0;
      if (opts.kit) for (const k of SCENE_IDS) if (scores[k] > 0) scores[k] *= sceneLean(opts.kit, k);
      // the genre's hand-picked scenes join the race (plan/repertoire.ts), below a lyric motif's pull
      const fits: Record<string, number> = Object.fromEntries(SCENE_IDS.map((k) => [k, scores[k] - (bonuses[k]?.bonus ?? 0)]));
      liftRepertoire(fits, repertoire('scene', mood), opts.kit ? (k) => Math.min(1, sceneLean(opts.kit!, k as SceneId)) ** 0.5 : undefined);
      // the words name the scene (a motif sung ≥ 3 times, at a fitting energy): little room for the seed
      const strongMotif = SCENE_IDS.some((k) => (bonuses[k]?.bonus ?? 0) >= 1.5);
      const final = (k: SceneId) => Math.max(scores[k], fits[k]);
      const r = rng((seed ^ 0x5ce4e) >>> 0);
      // the jitter is drawn for every scene so the stream (and dark choices) stay as before
      const noise = SCENE_IDS.map(() => r());
      const pool = opts.pool && opts.pool.length ? new Set(opts.pool) : null;
      const pick = (usePool: boolean, usePolarity: boolean): SceneId | null => pickAmongFits(
        SCENE_IDS.map((k) => ({
          id: k, score: final(k),
          ok: !(usePolarity && opts.polarity === 'light' && !PAPER_SCENES.has(k)) && !(usePool && pool && !pool.has(k)),
        })), noise, strongMotif ? 0.12 : SCENE_TEMPERATURE, strongMotif ? 0.85 : SCENE_GATE);
      id = pick(true, true) ?? pick(false, true) ?? 'gradient';
      const keep = opts.keep;
      if (keep && keep !== id && !(opts.polarity === 'light' && !PAPER_SCENES.has(keep)) && !(pool && !pool.has(keep))
        && final(keep) >= SCENE_KEEP * Math.max(...SCENE_IDS.map(final))) id = keep;
      override = bonuses[id]?.concept ?? null;
    } else {
      // no mood at all (should not happen after the mood lock): the plain motif scene
      const ov = motifOverride(opts.motifCounts);
      id = ov?.id ?? 'gradient';
      override = ov?.concept ?? null;
    }
  }
  const variation = varyScene(id, mood, seed);
  const m = motifSpec(SCENES[id], mood?.motifs ?? [], variation);
  return { id, variation, motif: m.spec, motifConcept: m.concept, override, scores };
}
