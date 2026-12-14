// SongMood — what the song "is" (CLAUDE.md "Yön ilkesi"), estimated without any LLM from:
//   • the Apple Music genre string      → normalised genre tags + an energy / valence prior
//   • the lyrics                        → word valence (lexicon + simple negation), motif concepts
//   • live audio (as it plays)          → energy (RMS level + onset density, long window), tempo
//   • live key estimate                 → major / minor
//
// Pure helpers first, then MoodEstimator, the small stateful accumulator the app feeds every
// frame. Before any audio was heard the genre + lyrics already give an early guess
// (confidence ≤ 0.25); confidence rises over the first ~10 s of audio. At LOCK_CONFIDENCE the
// categorical parts (mode, genres) freeze for the rest of the song so looks / scenes / camera
// language do not flip mid-song; energy (and with it valence, slightly) keeps evolving.
//
// Energy (0..1) — recalibrated after the 10-song test of 8 Dec 2026, where every song landed on
// 0.36–0.63 (Adele's piano ballad 0.56 ≈ Believer 0.59): the old inputs were all relative
// measures (AGC-normalised RMS, onsets against an adaptive threshold), so mastering made every
// song look alike. The audio energy now uses gain-invariant measures (src/core/audio/timbre.ts),
// long-window means over the audio heard:
//
//   feature   weight  ramp 0 → 1            what it separates
//   hits      0.42    1.5 → 6 hits/s        percussive high-band transients: a drum kit vs none
//   bright    0.16    −45 → −12 dB          power ≥ 4 kHz / total: cymbals, distortion, synths
//   full      0.10    0.40 → 1.00           share of the spectrum in use: band vs solo instrument
//   bass      0.06    −25 → 0 dB            power ≤ 150 Hz / total
//   pulse     0.12    0.45 → 0.90           beat-grid confidence (a steady beat; ballads 0.25–0.5,
//                                           clear beats ≥ 0.7 in the test logs)
//   tempo     0.06    70 → 170 BPM × pulse  only counts when there is a pulse (octave errors)
//   audio energy = 0.08 + Σ weight · feature          (pulse / tempo unknown: weights renormalised)
//
//   Weights and ramps: least squares on 42 labelled real-instrument mixes (Apple Loops: solo
//   piano / strings / acoustic guitar / pads → 0.2, chill and slow hip-hop bands → 0.5, disco,
//   house, dubstep, rock, hard hip-hop → 0.78; scripts/calibration/explore.calib.ts), rounded;
//   pulse and tempo could not be fitted there (every loop is perfectly periodic) and take their
//   ramps from the song logs. Result on that set (scripts/calibration/energy.calib.ts): solo
//   piano / pads 0.11–0.33, strings and strummed acoustic guitar up to 0.53 (bright, and a loop
//   is a perfect pulse), bands with a drum kit 0.43–0.77, disco / house / dubstep / breaks
//   0.75–0.92, guitar-wall rock only 0.47–0.56 (cymbals and distortion mask the hits — the
//   camera style compensates with lower thresholds for rock tags); real ambient masters
//   0.16–0.30. The same mix at −18 dB gives the same value. Frames without timbre data (synthetic / demo) fall
//   back to the old level + onset formula.
//   The audio energy is blended with the genre prior, the audio taking over (up to 90 %, 100 %
//   without a genre) during the first AUDIO_WARMUP_SEC ("Alternatif" covers Bon Iver and
//   Imagine Dragons alike: once the song is heard the genre should hardly count).
//   NOT verified on full songs with vocals yet: the 's' samples of the song log now carry every
//   feature (hit, bright, full, bass, pulse, eAudio) so the next 10-song run can re-fit the ramps.
//
// Valence (−1..+1), each term × its weight, divided by max(0.6, Σ weights present):
//   0.30 · mode       major +1 (× MAJOR_TRUST) / minor −1, × key confidence (a relative major/minor mix-up has a
//                     small margin, so it counts little); a minor key loses up to 60 % of its
//                     weight as the drive rises — danceable minor songs (Get Lucky) are not sad
//   0.40 · lyrics     lexicon valence × coverage
//   0.25 · genre prior
//   0.20 · drive      (audio energy − 0.45) / 0.35, clamped to ±1: slow and sparse pulls down,
//                     driving pulls up — unless the words are dark: the upward pull fades to 0
//                     as the lyric valence goes from 0 to −DARK_LYRICS (loud + dark words is
//                     aggressive, not happy: Believer, HUMBLE)
//   (before: 0.45 mode + 0.40 lyrics + 0.25 genre — a wrong mode alone decided the sign: Billie
//   Eilish "when the party's over" +0.48 on a relative-major reading, Get Lucky −0.23.)
//
// Lock (one rule for camera style, look and scene — they all read `mood.locked`):
//   • confidence ≥ LOCK_CONFIDENCE and ≥ MIN_LOCK_AUDIO_SEC of audio heard (not the intro's
//     first bars alone), or
//   • ≥ FORCE_LOCK_AUDIO_SEC of audio heard, whatever the confidence (no genre, no lyrics, no
//     beat: it will not get better), or
//   • ≥ NO_AUDIO_LOCK_SEC of playback without audio (no capture device: genre + lyrics are all
//     that will ever be known).
//   Until one of these holds the confidence is capped just under LOCK_CONFIDENCE, so
//   "confidence ≥ LOCK_CONFIDENCE" and "locked" mean the same everywhere. (Before, the scene had
//   a "song time ≥ 30 s" fallback: seeking to 0:30 picked the scene from 0.2 s of audio — Adele
//   got its scene 5 s before its mood locked.)
import type { AudioFrame, BeatGrid, KeyEstimate, LyricsResult, SongMood } from '../core/types';
import valenceData from '../data/valence.en.json';
import { defaultConcepts, type ConceptLookup } from './concepts';
import { isTurkish } from '../core/text/language';
import { normalizeWord } from './stopwords';
import { turkishValence } from './turkishWords';

// ---------------------------------------------------------------------------------------
// genre

/**
 * Normalised genre tags, in this (priority) order. `normalizeGenres` returns a subset.
 * prior = [energy 0..1, valence −1..+1] a song of that genre has before anything else is known.
 */
export const GENRE_PRIORS = {
  metal: [0.95, -0.4],
  punk: [0.9, -0.1],
  hiphop: [0.7, 0],
  electronic: [0.75, 0.1],
  dance: [0.85, 0.4],
  kpop: [0.75, 0.4],
  latin: [0.7, 0.4],
  rock: [0.7, 0],
  alternative: [0.6, -0.1],
  indie: [0.5, 0],
  pop: [0.6, 0.3],
  funk: [0.75, 0.5],
  rnb: [0.45, 0.1],
  soul: [0.45, 0.15],
  reggae: [0.5, 0.4],
  country: [0.5, 0.2],
  folk: [0.3, 0],
  'singer-songwriter': [0.3, -0.1],
  blues: [0.4, -0.2],
  jazz: [0.35, 0.1],
  classical: [0.25, 0],
  soundtrack: [0.35, -0.05],
  ambient: [0.1, 0],
  gospel: [0.5, 0.3],
  world: [0.5, 0.1],
  kids: [0.5, 0.6],
  holiday: [0.5, 0.5],
} as const satisfies Record<string, readonly [number, number]>;

export type GenreTag = keyof typeof GENRE_PRIORS;

/** Apple Music genre strings (and common sub-genres) → tags. Every matching rule adds its tags. */
const GENRE_RULES: readonly [RegExp, readonly GenreTag[]][] = [
  [/metal|grindcore|deathcore|metalcore/, ['metal', 'rock']],
  [/punk|hardcore|\bemo\b/, ['punk', 'rock']],
  [/hip[\s-]?hop|\brap\b|\btrap\b|\bdrill\b|grime/, ['hiphop']],
  [/electro|elektronik|\bedm\b|techno|house|trance|dubstep|drum\s*(&|and|n)\s*bass|\bidm\b|synth|breakbeat|hardstyle|bass\b/, ['electronic']],
  [/dance|\bdans\b|disco|house|techno|trance|\bedm\b|club/, ['dance']],
  [/k-?pop|korean/, ['kpop', 'pop']],
  [/latin|reggaeton|salsa|bachata|urbano|regional mexicano|m[uú]sica mexicana|tropical|brazil|samba|bossa/, ['latin']],
  [/rock|grunge|shoegaze/, ['rock']],
  [/alternative|alternatif|\balt\b|grunge|shoegaze|new wave|post-/, ['alternative']],
  [/indie/, ['indie']],
  [/\bpop\b|j-pop|c-pop|mandopop|cantopop|bollywood|teen/, ['pop']],
  [/funk|disco/, ['funk']],
  [/r\s*(&|and|n)\s*b|\brnb\b|rhythm and blues|contemporary r/, ['rnb']],
  [/soul|motown/, ['soul']],
  [/reggae|dancehall|\bska\b|\bdub\b/, ['reggae']],
  [/country|americana|bluegrass/, ['country']],
  [/folk|\bhalk\b|americana|bluegrass/, ['folk']],
  [/singer|songwriter|söz yazar|akustik|acoustic/, ['singer-songwriter']],
  [/blues/, ['blues']],
  [/jazz|\bcaz\b|swing|bebop|big band/, ['jazz']],
  [/classical|klasik|opera|orchestra|baroque|chamber|symphon/, ['classical']],
  [/soundtrack|film müzi|müzikal|score|\bost\b|musical|anime|video game|film/, ['soundtrack']],
  [/ambient|new age|yeni çağ|chill|lo-?fi|downtempo|easy listening|meditation/, ['ambient']],
  [/christian|dini|gospel|worship/, ['gospel']],
  [/world|dünya|afro|african|k-?indie|turkish|arabic|indian|asia|celtic/, ['world']],
  [/children|çocuk|kids|disney/, ['kids']],
  [/holiday|noel|christmas/, ['holiday']],
];

const GENRE_ORDER = Object.keys(GENRE_PRIORS) as GenreTag[];

/**
 * "Hip-Hop/Rap" → ['hiphop'], "R&B/Soul" → ['rnb','soul'], "Indie Rock" → ['rock','indie'],
 * "Singer/Songwriter" → ['singer-songwriter'], "K-Pop" → ['kpop','pop'] … Unknown / empty → [].
 * Tags come back in GENRE_PRIORS order (most defining first), not in input order.
 */
export function normalizeGenres(genre: string | null | undefined): GenreTag[] {
  if (!genre) return [];
  const s = genre.toLowerCase().replace(/[‐‑–—]/g, '-').trim();
  if (!s) return [];
  const found = new Set<GenreTag>();
  for (const [re, tags] of GENRE_RULES) if (re.test(s)) for (const t of tags) found.add(t);
  // "rhythm and blues" is not blues
  if (found.has('rnb') && !/blues/.test(s.replace(/rhythm\s*(and|&|n)\s*blues/g, ''))) found.delete('blues');
  return GENRE_ORDER.filter((t) => found.has(t));
}

/** Energy / valence prior of a tag list: the first (most defining) tag counts double. */
export function genrePrior(genres: readonly string[]): { energy: number; valence: number } | null {
  let e = 0;
  let v = 0;
  let wSum = 0;
  genres.forEach((g, i) => {
    const p = (GENRE_PRIORS as Record<string, readonly [number, number]>)[g];
    if (!p) return;
    const w = i === 0 ? 2 : 1;
    e += p[0] * w;
    v += p[1] * w;
    wSum += w;
  });
  return wSum > 0 ? { energy: e / wSum, valence: v / wSum } : null;
}

// ---------------------------------------------------------------------------------------
// lyrics: valence + motifs

export interface ValenceLexicon {
  /** normalised word → −1..+1 */
  words: Readonly<Record<string, number>>;
  negators: readonly string[];
}

export const defaultValenceLexicon: ValenceLexicon = valenceData as unknown as ValenceLexicon;

/** a negator this many tokens (or fewer) before a word flips it: "not happy", "don't feel good" */
export const NEGATION_WINDOW = 3;
/** negated words flip and lose strength: "not happy" is less negative than "sad" */
export const NEGATION_FACTOR = -0.7;

export interface LyricValence {
  /** −1..+1; shrunk towards 0 when only few words matched */
  valence: number;
  /** lexicon hits */
  hits: number;
  /** tokens looked at */
  tokens: number;
  /** 0..1 how much weight the lyric valence deserves (few hits → low) */
  weight: number;
}

function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s—/]+/)) {
    const n = normalizeWord(raw);
    if (n) out.push(n);
  }
  return out;
}

/** Signed valence of each scored word in a line (negation applied), in order. */
export function lineValences(text: string, lexicon: ValenceLexicon = defaultValenceLexicon): number[] {
  const tokens = tokenize(text);
  const negators = new Set(lexicon.negators);
  const out: number[] = [];
  let lastNegator = -Infinity;
  tokens.forEach((tok, i) => {
    if (isTurkish(tok)) {
      // Turkish negates after the word ("mutlu değilim", "umudum yok") or inside it ("sevmiyorum")
      const v = turkishValence(tok, NEGATION_FACTOR);
      const next = tokens[i + 1];
      if (v !== null) out.push(next && /^(?:değil|yok)/u.test(next) ? v * NEGATION_FACTOR : v);
      return;
    }
    if (negators.has(tok)) { lastNegator = i; return; }
    const v = lexicon.words[tok];
    if (v === undefined || !Object.prototype.hasOwnProperty.call(lexicon.words, tok)) return;
    out.push(i - lastNegator <= NEGATION_WINDOW ? v * NEGATION_FACTOR : v);
  });
  return out;
}

/**
 * Valence of a whole lyric (repeated lines count every time: the hook defines the song).
 * Accepts the lines of a LyricsResult or plain strings.
 */
export function lyricValence(lines: readonly (string | { text: string })[], lexicon: ValenceLexicon = defaultValenceLexicon): LyricValence {
  let sum = 0;
  let hits = 0;
  let tokens = 0;
  for (const l of lines) {
    const text = typeof l === 'string' ? l : l.text;
    tokens += tokenize(text).length;
    for (const v of lineValences(text, lexicon)) { sum += v; hits++; }
  }
  if (hits === 0) return { valence: 0, hits: 0, tokens, weight: 0 };
  // mean, shrunk for small samples, then stretched: lyric means rarely leave ±0.5
  const shrunk = (sum / hits) * (hits / (hits + 4));
  return {
    valence: Math.max(-1, Math.min(1, shrunk * 1.6)),
    hits,
    tokens,
    weight: Math.min(1, hits / 8),
  };
}

/**
 * Song motifs: concept ids that occur at least `minCount` times across the lyrics, most
 * frequent first (ties: first appearance), at most `max`.
 */
export function lyricMotifs(
  lines: readonly (string | { text: string })[],
  concepts: ConceptLookup = defaultConcepts,
  max = 3,
  minCount = 2,
): string[] {
  const counts = new Map<string, { n: number; first: number }>();
  let pos = 0;
  for (const l of lines) {
    for (const tok of tokenize(typeof l === 'string' ? l : l.text)) {
      pos++;
      const id = concepts.lookup(tok);
      if (!id) continue;
      const c = counts.get(id);
      if (c) c.n++;
      else counts.set(id, { n: 1, first: pos });
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c.n >= minCount)
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, max)
    .map(([id]) => id);
}

// ---------------------------------------------------------------------------------------
// combination (pure)

export const LOCK_CONFIDENCE = 0.7;
/** key confidence needed before the mode is reported at all */
export const MIN_KEY_CONFIDENCE = 0.25;
/** seconds of audible audio until the audio part of the confidence is full */
export const AUDIO_WARMUP_SEC = 10;
/** the mood never locks on less audio than this, seconds (unless there is no audio at all) */
export const MIN_LOCK_AUDIO_SEC = 8;
/** with this much audio heard the mood locks whatever its confidence, seconds */
export const FORCE_LOCK_AUDIO_SEC = 20;
/** playback seconds without any audio after which the mood locks on genre + lyrics alone */
export const NO_AUDIO_LOCK_SEC = 12;
/**
 * The intro is not the song (10-song test round 2: Levitating and Blinding Lights locked on
 * their quiet intros at energy 0.33 / 0.26 → "ballad" camera, rain-glass scene, while the body
 * runs at ≈ 0.7). With synced lyrics the identity is decided on the BODY: when the first lyric
 * line starts the energy statistics restart (tempo / key keep what they learnt), and the lock
 * needs this much audio heard from there on (or BODY_FORCE_LOCK_SEC / LONG_INTRO_LOCK_SEC).
 */
export const BODY_LOCK_AUDIO_SEC = 8;
export const BODY_FORCE_LOCK_SEC = 14;
/** an intro longer than this (audio heard) locks anyway */
export const LONG_INTRO_LOCK_SEC = 60;
/** less audio than this counts as "no audio" for NO_AUDIO_LOCK_SEC, seconds */
export const NO_AUDIO_MAX_SEC = 2;

/** share of the energy that comes from the audio once it is warmed up, when a genre prior exists */
export const AUDIO_ENERGY_SHARE = 0.9;
/** Energy feature weights and ramps (table at the top of this file). */
export const ENERGY_BIAS = 0.08;
export const ENERGY_FEATURES = {
  hits: { weight: 0.42, lo: 1.5, hi: 6 },
  bright: { weight: 0.16, lo: -45, hi: -12 },
  full: { weight: 0.1, lo: 0.4, hi: 1 },
  bass: { weight: 0.06, lo: -25, hi: 0 },
  pulse: { weight: 0.12, lo: 0.45, hi: 0.9 },
  tempo: { weight: 0.06, lo: 70, hi: 170 },
} as const;

/** Valence weights (list at the top of this file). */
export const VALENCE_WEIGHTS = { mode: 0.3, lyrics: 0.4, genre: 0.25, drive: 0.2 } as const;
/**
 * A "major" reading counts this much of the mode weight: minor pop songs are often heard as their
 * relative major (same notes; logs of 11 Dec 2026: Set Fire to the Rain, Billie Jean both "major",
 * confidence ≥ 0.65), and that alone made sad or tense songs look cheerful.
 */
export const MAJOR_TRUST = 0.6;
/** share of a minor key's weight that full drive takes away */
export const MINOR_DRIVE_DISCOUNT = 0.6;
/** drive = (audio energy − DRIVE_CENTER) / DRIVE_SPAN, clamped to ±1 */
export const DRIVE_CENTER = 0.45;
export const DRIVE_SPAN = 0.35;
/** lyric valence at which a positive drive no longer lifts the valence */
export const DARK_LYRICS = 0.25;

export interface AudioStats {
  /** seconds of audible (non-silent, playing) audio heard */
  seconds: number;
  /** long-window mean of AudioFrame.rms (0..1, AGC-normalised: says little about the song) */
  meanRms: number;
  /** long-window onsets per second (adaptive threshold: says little about the song) */
  onsetRate: number;
  // ---- gain-invariant timbre statistics (absent when the frames carry no timbre: demo, tests)
  /** percussive high-band hits per second */
  hitRate?: number;
  /** mean power ≥ 4 kHz relative to the total, dB */
  brightDb?: number;
  /** mean share of the spectrum in use, 0..1 */
  fullness?: number;
  /** mean power ≤ 150 Hz relative to the total, dB */
  bassDb?: number;
  /** standard deviation of the frame level, dB (logged for calibration; not used yet) */
  levelStdDb?: number;
  /** smoothed beat-grid confidence 0..1; null until a first tempo estimate could exist */
  pulse?: number | null;
}

export interface MoodInputs {
  /** normalised tags (normalizeGenres) */
  genres: readonly string[];
  lyrics: LyricValence | null;
  motifs: readonly string[];
  audio: AudioStats | null;
  bpm: number | null;
  /** beat grid confidence 0..1 */
  bpmConfidence: number;
  mode: 'major' | 'minor' | null;
  /** key confidence 0..1 */
  modeConfidence: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (v: number, lo: number, hi: number) => clamp01((v - lo) / (hi - lo));

/** The 0..1 energy features of the timbre statistics (null without timbre data). For logs / tests. */
export function energyFeatures(stats: AudioStats, bpm: number | null): Record<keyof typeof ENERGY_FEATURES, number | null> | null {
  if (stats.hitRate === undefined || stats.brightDb === undefined || stats.fullness === undefined || stats.bassDb === undefined) return null;
  const F = ENERGY_FEATURES;
  const pulse = stats.pulse == null ? null : ramp(stats.pulse, F.pulse.lo, F.pulse.hi);
  return {
    hits: ramp(stats.hitRate, F.hits.lo, F.hits.hi),
    bright: ramp(stats.brightDb, F.bright.lo, F.bright.hi),
    full: ramp(stats.fullness, F.full.lo, F.full.hi),
    bass: ramp(stats.bassDb, F.bass.lo, F.bass.hi),
    pulse,
    tempo: pulse === null || bpm === null ? null : ramp(bpm, F.tempo.lo, F.tempo.hi) * pulse,
  };
}

/** 0..1 energy from the live audio alone. */
export function audioEnergy(stats: AudioStats, bpm: number | null): number {
  const f = energyFeatures(stats, bpm);
  if (!f) {
    // legacy (no timbre data): level + onset density (+ tempo)
    const onset = ramp(stats.onsetRate, 0.5, 6);
    const level = ramp(stats.meanRms, 0.15, 0.6);
    if (bpm === null) return clamp01((0.45 * onset + 0.3 * level) / 0.75);
    return clamp01(0.45 * onset + 0.3 * level + 0.25 * ramp(bpm, 70, 170));
  }
  let sum = 0;
  let weights = 0;
  let total = 0;
  for (const k of Object.keys(ENERGY_FEATURES) as (keyof typeof ENERGY_FEATURES)[]) {
    const w = ENERGY_FEATURES[k].weight;
    total += w;
    // a known pulse without a tempo cannot happen; an unknown feature drops out of the mean
    const v = f[k];
    if (v === null) continue;
    sum += w * v;
    weights += w;
  }
  return clamp01(ENERGY_BIAS + (weights > 0 ? (sum / weights) * total : 0));
}

/**
 * 0..1 energy from the timbre alone (hits, brightness, fullness, bass): audioEnergy without the
 * pulse and tempo terms. The felt-tempo decision (core/audio/feltTempo.ts) uses this one so that
 * the tempo it picks cannot feed back into its own evidence. Null without timbre data.
 */
export function timbreEnergy(stats: AudioStats): number | null {
  if (stats.hitRate === undefined) return null;
  return audioEnergy({ ...stats, pulse: null }, null);
}

/** Combine everything known right now into a SongMood (null when nothing at all is known). */
export function estimateMood(input: MoodInputs): SongMood | null {
  const prior = genrePrior(input.genres);
  const audio = input.audio && input.audio.seconds > 0 ? input.audio : null;
  const lyr = input.lyrics && input.lyrics.hits > 0 ? input.lyrics : null;
  if (!prior && !audio && !lyr && input.motifs.length === 0) return null;

  // ---- energy
  let energy = prior?.energy ?? 0.5;
  let drive: number | null = null;
  if (audio) {
    const heard = clamp01(audio.seconds / AUDIO_WARMUP_SEC);
    const a = heard * (prior ? AUDIO_ENERGY_SHARE : 1);
    const fromAudio = audioEnergy(audio, input.bpm);
    energy = energy * (1 - a) + fromAudio * a;
    drive = Math.max(-1, Math.min(1, (fromAudio - DRIVE_CENTER) / DRIVE_SPAN)) * heard;
  } else if (lyr && !prior) {
    energy = 0.5;
  }

  // ---- valence
  const W = VALENCE_WEIGHTS;
  const mode = input.mode && input.modeConfidence >= MIN_KEY_CONFIDENCE ? input.mode : null;
  let valence = 0;
  if (mode === 'major') valence += W.mode * MAJOR_TRUST * clamp01(input.modeConfidence);
  if (mode === 'minor') valence -= W.mode * clamp01(input.modeConfidence) * (1 - MINOR_DRIVE_DISCOUNT * Math.max(0, drive ?? 0));
  if (lyr) valence += W.lyrics * lyr.valence * lyr.weight;
  if (prior) valence += W.genre * prior.valence;
  // loud and driving lifts the valence only when the words are not dark
  const lift = drive !== null && drive > 0 && lyr ? drive * clamp01(1 + (lyr.valence * lyr.weight) / DARK_LYRICS) : drive;
  if (lift !== null) valence += W.drive * lift;
  // one source alone should still be able to say "clearly happy / sad"
  const sources = (mode ? W.mode : 0) + (lyr ? W.lyrics * lyr.weight : 0) + (prior ? W.genre : 0) + (lift !== null ? W.drive * Math.abs(lift) : 0);
  if (sources > 0) valence /= Math.max(0.6, sources);

  // ---- confidence
  let confidence = 0;
  if (prior) confidence += 0.15;
  if (lyr) confidence += 0.1 * lyr.weight;
  if (audio) {
    confidence += 0.5 * clamp01(audio.seconds / AUDIO_WARMUP_SEC);
    if (input.bpm !== null) confidence += 0.15 * clamp01(input.bpmConfidence / 0.5);
    if (mode) confidence += 0.1 * clamp01(input.modeConfidence / 0.5);
  }

  return {
    energy: clamp01(energy),
    valence: Math.max(-1, Math.min(1, valence)),
    tempo: input.bpm,
    mode,
    genres: [...input.genres],
    motifs: [...input.motifs],
    confidence: clamp01(confidence),
    locked: false,
    key: null,
  };
}

/** The one "is the mood settled" rule for every consumer (camera style, look, scene). */
export function moodSettled(mood: SongMood | null | undefined): boolean {
  return !!mood && (mood.locked === true || mood.confidence >= LOCK_CONFIDENCE);
}

// ---------------------------------------------------------------------------------------
// stateful accumulator

export interface MoodEstimatorOptions {
  lexicon?: ValenceLexicon;
  concepts?: ConceptLookup;
  /** long window of the energy average, seconds. Default 30. */
  energyWindowSec?: number;
  /** frames with a normalised RMS below this are silence and do not count. Default 0.02. */
  silenceRms?: number;
}

export interface MoodUpdate {
  audio: AudioFrame | null;
  grid: BeatGrid | null;
  key: KeyEstimate | null;
  /** false while paused: nothing is accumulated */
  playing: boolean;
  /** performance.now() ms of this update (playback clock for the no-audio lock). Default: the audio frame's time. */
  now?: number;
  /** song position, seconds (intro vs body: see BODY_LOCK_AUDIO_SEC). Optional. */
  songTime?: number;
}

/** time constant of the pulse (beat confidence) smoothing, seconds */
const PULSE_TAU_SEC = 6;
/** a first tempo estimate needs about this much audio (TempoEstimator minSec): before it the pulse is unknown */
const PULSE_KNOWN_AFTER_SEC = 5;

/**
 * Per-song mood state. Usage:
 *   setTrack({ genre })        on track change (resets everything)
 *   setGenre(genre)            when the genre arrives after the track change (no reset)
 *   setLyrics(lyrics)          when the lyrics arrive (may be later, or never)
 *   update({ audio, grid, key, playing })   every frame → SongMood | null
 * Seeking needs no call: the averages are over audio heard, not over song position.
 */
export class MoodEstimator {
  private readonly lexicon: ValenceLexicon;
  private readonly concepts: ConceptLookup;
  private readonly windowSec: number;
  private readonly silenceRms: number;

  private genres: string[] = [];
  private lyrics: LyricValence | null = null;
  private motifs: string[] = [];

  private lastFrameMs = NaN;
  private seconds = 0;
  // exponentially forgotten sums (cumulative mean until the window is full)
  private wTime = 0;
  private wRms = 0;
  private wOnsets = 0;
  // the same for the timbre statistics (frames that carry timbre data)
  private tTime = 0;
  private tHits = 0;
  private tBright = 0;
  private tFull = 0;
  private tBass = 0;
  private tLevel = 0;
  private tLevelSq = 0;
  private pulse: number | null = null;
  /** seconds of playback seen (with or without audio) */
  private played = 0;
  /** song time the first lyric line starts (null: no synced lyrics) */
  private bodyStart: number | null = null;
  private bodyEntered = false;
  /** audible seconds heard at / after bodyStart */
  private bodySeconds = 0;
  /** the caller passes the song position (else the body rule cannot apply) */
  private hasSongTime = false;
  private lastNowMs = NaN;

  private lastGrid: BeatGrid | null = null;
  private lastKey: KeyEstimate | null = null;
  private lockedMode: 'major' | 'minor' | null = null;
  private lockedModeConfidence = 0;
  private lockedGenres: string[] | null = null;
  private current: SongMood | null = null;

  constructor(options: MoodEstimatorOptions = {}) {
    this.lexicon = options.lexicon ?? defaultValenceLexicon;
    this.concepts = options.concepts ?? defaultConcepts;
    this.windowSec = options.energyWindowSec ?? 30;
    this.silenceRms = options.silenceRms ?? 0.02;
  }

  /** New track (or null: nothing playing). Clears lyrics, audio statistics and the lock. */
  setTrack(track: { genre?: string | null } | null): void {
    this.genres = normalizeGenres(track?.genre);
    this.lyrics = null;
    this.motifs = [];
    this.lastFrameMs = NaN;
    this.seconds = 0;
    this.wTime = this.wRms = this.wOnsets = 0;
    this.tTime = this.tHits = this.tBright = this.tFull = this.tBass = this.tLevel = this.tLevelSq = 0;
    this.pulse = null;
    this.played = 0;
    this.bodyStart = null;
    this.bodyEntered = false;
    this.bodySeconds = 0;
    this.hasSongTime = false;
    this.lastNowMs = NaN;
    this.lockedMode = null;
    this.lockedModeConfidence = 0;
    this.lockedGenres = null;
    this.lastGrid = null;
    this.lastKey = null;
    this.current = this.compute();
  }

  /**
   * The genre of the current track became known / changed without a track change (the
   * player can report it in a later update than the title). Ignored once the mood is locked.
   */
  setGenre(genre: string | null | undefined): void {
    if (this.lockedGenres) return;
    const next = normalizeGenres(genre);
    if (next.length === 0 || next.join() === this.genres.join()) return;
    this.genres = next;
    this.current = this.compute();
  }

  /** Lyrics of the current track (null / unsynced / instrumental are fine). */
  setLyrics(lyrics: Pick<LyricsResult, 'lines' | 'plainText'> | null): void {
    const lines: (string | { text: string })[] = lyrics?.lines.length ? lyrics.lines : (lyrics?.plainText?.split('\n') ?? []);
    this.lyrics = lines.length ? lyricValence(lines, this.lexicon) : null;
    this.motifs = lines.length ? lyricMotifs(lines, this.concepts) : [];
    const first = lyrics?.lines.find((l) => typeof (l as { start?: unknown }).start === 'number' && (l as { text: string }).text.trim());
    this.bodyStart = first ? (first as { start: number }).start : null;
    this.current = this.compute();
  }

  get mood(): SongMood | null {
    return this.current;
  }

  get locked(): boolean {
    return this.lockedGenres !== null;
  }

  /** Long-window audio statistics (debug panel). */
  get stats(): AudioStats {
    const out: AudioStats = {
      seconds: this.seconds,
      meanRms: this.wTime > 0 ? this.wRms / this.wTime : 0,
      onsetRate: this.wTime > 0 ? this.wOnsets / this.wTime : 0,
    };
    if (this.tTime > 0) {
      const level = this.tLevel / this.tTime;
      out.hitRate = this.tHits / this.tTime;
      out.brightDb = this.tBright / this.tTime;
      out.fullness = this.tFull / this.tTime;
      out.bassDb = this.tBass / this.tTime;
      out.levelStdDb = Math.sqrt(Math.max(0, this.tLevelSq / this.tTime - level * level));
      out.pulse = this.pulse ?? (this.seconds >= PULSE_KNOWN_AFTER_SEC ? 0 : null);
    }
    return out;
  }

  /** Seconds of audio behind the timbre statistics (≤ the window; restarts at the first lyric line). */
  get timbreSeconds(): number {
    return this.tTime;
  }

  /** Energy from the audio alone (before the genre prior), for the song log / debug panel. */
  get audioEnergy(): number | null {
    return this.seconds > 0 ? audioEnergy(this.stats, this.lastGrid?.bpm ?? null) : null;
  }

  update(input: MoodUpdate): SongMood | null {
    const f = input.audio;
    // entering the body (first lyric line): forget the intro's level / timbre (not tempo, key)
    if (input.songTime !== undefined) this.hasSongTime = true;
    const inBody = this.bodyStart !== null && input.songTime !== undefined && input.songTime >= this.bodyStart - 0.5;
    if (inBody && !this.bodyEntered && this.lockedGenres === null) {
      this.bodyEntered = true;
      this.wTime = this.wRms = this.wOnsets = 0;
      this.tTime = this.tHits = this.tBright = this.tFull = this.tBass = this.tLevel = this.tLevelSq = 0;
    }
    if (f && input.playing && f.time !== this.lastFrameMs) {
      const dt = Number.isNaN(this.lastFrameMs) ? 0 : Math.min(0.25, Math.max(0, (f.time - this.lastFrameMs) / 1000));
      this.lastFrameMs = f.time;
      if (dt > 0 && f.rms >= this.silenceRms) {
        const keep = Math.exp(-dt / this.windowSec);
        this.wTime = this.wTime * keep + dt;
        this.wRms = this.wRms * keep + f.rms * dt;
        this.wOnsets = this.wOnsets * keep + (f.onset ? 1 : 0);
        this.seconds += dt;
        if (inBody) this.bodySeconds += dt;
        const t = f.timbre;
        if (t) {
          this.tTime = this.tTime * keep + dt;
          this.tHits = this.tHits * keep + (t.hit ? 1 : 0);
          this.tBright = this.tBright * keep + t.brightDb * dt;
          this.tFull = this.tFull * keep + t.fullness * dt;
          this.tBass = this.tBass * keep + t.bassDb * dt;
          this.tLevel = this.tLevel * keep + t.levelDb * dt;
          this.tLevelSq = this.tLevelSq * keep + t.levelDb * t.levelDb * dt;
        }
        // pulse: smoothed beat-grid confidence, from the first tempo estimate on
        const g = input.grid;
        if (g && g.bpm !== null) {
          this.pulse = this.pulse === null ? g.confidence : this.pulse + (g.confidence - this.pulse) * (1 - Math.exp(-dt / PULSE_TAU_SEC));
        } else if (this.pulse !== null) {
          this.pulse *= Math.exp(-dt / PULSE_TAU_SEC);
        }
      }
    } else if (!f || !input.playing) {
      this.lastFrameMs = NaN; // do not count the pause as one long frame
    }
    // playback clock (for the no-audio lock): runs with or without an audio frame
    const nowMs = input.now ?? f?.time ?? NaN;
    if (input.playing && Number.isFinite(nowMs)) {
      if (!Number.isNaN(this.lastNowMs) && nowMs > this.lastNowMs) this.played += Math.min(0.25, (nowMs - this.lastNowMs) / 1000);
      this.lastNowMs = nowMs;
    } else {
      this.lastNowMs = NaN;
    }
    this.lastGrid = input.grid;
    this.lastKey = input.key;
    this.current = this.compute();
    return this.current;
  }

  private compute(): SongMood | null {
    const grid = this.lastGrid;
    const key = this.lastKey;
    const locked = this.lockedGenres !== null;
    const liveMode = key?.mode ?? null;
    const liveConf = key?.confidence ?? 0;
    const useLocked = this.lockedMode !== null;
    // while the live key agrees with the locked mode its confidence may still grow; when it
    // disagrees the locked mode keeps what it had (no valence jump)
    if (useLocked && liveMode === this.lockedMode) this.lockedModeConfidence = Math.max(this.lockedModeConfidence, liveConf);
    const mood = estimateMood({
      genres: this.lockedGenres ?? this.genres,
      lyrics: this.lyrics,
      motifs: this.motifs,
      audio: this.seconds > 0 ? this.stats : null,
      bpm: grid?.bpm ?? null,
      bpmConfidence: grid?.bpm ? grid.confidence : 0,
      mode: useLocked ? this.lockedMode : liveMode,
      modeConfidence: useLocked ? this.lockedModeConfidence : liveConf,
    });
    if (!mood) return null;
    mood.key = key?.name ?? null;

    const body = this.bodyStart !== null && this.hasSongTime;
    const lockable = locked
      || (body
        ? (mood.confidence >= LOCK_CONFIDENCE && this.bodySeconds >= BODY_LOCK_AUDIO_SEC)
          || this.bodySeconds >= BODY_FORCE_LOCK_SEC || this.seconds >= LONG_INTRO_LOCK_SEC
        : (mood.confidence >= LOCK_CONFIDENCE && this.seconds >= MIN_LOCK_AUDIO_SEC) || this.seconds >= FORCE_LOCK_AUDIO_SEC)
      || (this.played >= NO_AUDIO_LOCK_SEC && this.seconds < NO_AUDIO_MAX_SEC);
    if (!lockable) {
      // "confidence ≥ LOCK_CONFIDENCE" must mean "locked" for every consumer
      mood.confidence = Math.min(mood.confidence, LOCK_CONFIDENCE - 0.01);
    } else {
      if (!locked) this.lockedGenres = [...mood.genres];
      // the mode locks with the genres; if the key was still unknown then, it locks the
      // first time it becomes known
      if (this.lockedMode === null && mood.mode !== null) {
        this.lockedMode = mood.mode;
        this.lockedModeConfidence = liveConf;
      }
      mood.locked = true;
      // never fall back below the threshold once locked (e.g. the grid briefly loses confidence)
      mood.confidence = Math.max(mood.confidence, LOCK_CONFIDENCE);
    }
    return mood;
  }
}
