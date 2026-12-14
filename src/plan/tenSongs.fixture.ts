// The ten songs of the test of 8 Dec 2026 as numbers (test / calibration data, not used at
// runtime; no lyric text). Two kinds of values:
//   MEASURED  genre (as Apple Music reported it, Turkish locale), the key estimate logged at the
//             mood lock, lyric valence and concept counts (from the cached lyrics through
//             lyricValence / countConcepts — scripts/calibration/lyrics.calib.ts).
//   ASSUMED   the timbre statistics and the tempo: the old logs carry no timbre data, so these
//             are what each recording is EXPECTED to read, picked from the classes measured on
//             real instrument loops (scripts/calibration/energy.calib.ts: solo piano / voice
//             hits 0–2 /s, bright −40…−50 dB; band with a kit 3–5 /s; dance / pop production
//             5–6 /s, bright −13…−20 dB). The next real test run replaces them: the song log now
//             records them (fields hit / bright / full / bass / pulse / eAudio of the 's' records).
import type { SongMood } from '../core/types';
import { cameraStyleIdFor } from '../director/cameraCues';
import { selectScene } from '../layers/background/selectScene';
import { selectLook } from '../layers/postfx/selectLook';
import { audioEnergy, estimateMood, normalizeGenres, type AudioStats, type LyricValence } from './mood';
import { songSeed } from './seed';

export interface TestSong {
  id: string;
  artist: string;
  title: string;
  /** Apple Music genre string as logged */
  genre: string;
  lyricValence: number;
  lyricHits: number;
  /** lyricMotifs() */
  motifs: string[];
  /** countConcepts() entries with ≥ 3 occurrences */
  counts: Record<string, number>;
  /** key mode logged at the mood lock (not always the real one) */
  mode: 'major' | 'minor';
  /** ASSUMED */
  bpm: number;
  /** ASSUMED */
  stats: Omit<AudioStats, 'seconds' | 'meanRms' | 'onsetRate'>;
  /** what the user's brief asks for */
  want: 'low' | 'mid' | 'mid-high' | 'high';
}

export const TEN_SONGS: TestSong[] = [
  {
    id: 'adele', artist: 'Adele', title: 'Someone Like You', genre: 'Pop', lyricValence: 0.114, lyricHits: 46,
    motifs: ['heart', 'mind'], counts: { heart: 6, mind: 4 }, mode: 'minor', bpm: 67.5, // felt tempo: half of the estimator's 135 (core/audio/feltTempo.ts)
    stats: { hitRate: 1.2, brightDb: -42, fullness: 0.5, bassDb: -25, pulse: 0.35 }, want: 'low',
  },
  {
    id: 'billie', artist: 'Billie Eilish', title: "when the party's over", genre: 'Alternatif', lyricValence: -0.17, lyricHits: 16,
    motifs: ['home'], counts: { home: 3 }, mode: 'major', bpm: 84,
    stats: { hitRate: 0.8, brightDb: -45, fullness: 0.5, bassDb: -8, pulse: 0.3 }, want: 'low',
  },
  {
    id: 'bon-iver', artist: 'Bon Iver', title: 'Holocene', genre: 'Alternatif', lyricValence: 0.179, lyricHits: 13,
    motifs: ['road', 'cold', 'night'], counts: { road: 12, cold: 3 }, mode: 'minor', bpm: 74, // felt tempo: half of 148
    stats: { hitRate: 2.3, brightDb: -31, fullness: 0.68, bassDb: -15, pulse: 0.6 }, want: 'low',
  },
  {
    id: 'arctic', artist: 'Arctic Monkeys', title: 'Do I Wanna Know?', genre: 'Alternatif', lyricValence: 0.289, lyricHits: 42,
    motifs: ['fall'], counts: { fall: 5 }, mode: 'minor', bpm: 85,
    stats: { hitRate: 2.8, brightDb: -27, fullness: 0.82, bassDb: -6, pulse: 0.9 }, want: 'mid',
  },
  {
    id: 'tame', artist: 'Tame Impala', title: 'The Less I Know the Better', genre: 'Alternatif', lyricValence: 0.56, lyricHits: 30,
    motifs: ['heart', 'mind'], counts: { heart: 5, mind: 3 }, mode: 'minor', bpm: 117,
    stats: { hitRate: 3.9, brightDb: -25, fullness: 0.88, bassDb: -5, pulse: 0.95 }, want: 'mid',
  },
  {
    id: 'get-lucky', artist: 'Daft Punk', title: 'Get Lucky (feat. Pharrell Williams) [Radio Edit]', genre: 'Pop', lyricValence: 0.315, lyricHits: 115,
    motifs: ['night', 'light', 'sky'], counts: { night: 56, light: 6, sky: 3 }, mode: 'minor', bpm: 116,
    stats: { hitRate: 5.0, brightDb: -20, fullness: 0.92, bassDb: -6, pulse: 0.9 }, want: 'mid-high',
  },
  {
    id: 'levitating', artist: 'Dua Lipa', title: 'Levitating', genre: 'Pop', lyricValence: 0.457, lyricHits: 86,
    motifs: ['night', 'fly', 'sky'], counts: { night: 8, fly: 8, sky: 3 }, mode: 'major', bpm: 103,
    stats: { hitRate: 5.2, brightDb: -18, fullness: 0.95, bassDb: -5, pulse: 0.95 }, want: 'mid-high',
  },
  {
    id: 'blinding', artist: 'The Weeknd', title: 'Blinding Lights', genre: 'R&B/Soul', lyricValence: 0.183, lyricHits: 31,
    motifs: ['light', 'cold', 'water'], counts: { light: 6 }, mode: 'major', bpm: 171,
    stats: { hitRate: 5.2, brightDb: -18, fullness: 0.95, bassDb: -5, pulse: 0.95 }, want: 'mid-high',
  },
  {
    id: 'humble', artist: 'Kendrick Lamar', title: 'HUMBLE.', genre: 'Hip-Hop/Rap', lyricValence: -0.23, lyricHits: 37,
    motifs: ['fall'], counts: { fall: 24 }, mode: 'major', bpm: 150,
    stats: { hitRate: 4.2, brightDb: -24, fullness: 0.8, bassDb: -3, pulse: 0.95 }, want: 'mid-high',
  },
  {
    id: 'believer', artist: 'Imagine Dragons', title: 'Believer', genre: 'Alternatif', lyricValence: -0.293, lyricHits: 55,
    motifs: ['fall', 'break', 'rain'], counts: { fall: 8, break: 4, rain: 4, words: 3, water: 3, fly: 3, heart: 3, drive: 3 }, mode: 'major', bpm: 125,
    stats: { hitRate: 5.0, brightDb: -17, fullness: 0.94, bassDb: -5, pulse: 0.95 }, want: 'high',
  },
];

/** key confidence assumed for the logged mode (the old logs did not record it) */
export const ASSUMED_KEY_CONFIDENCE = 0.5;

export const lyricOf = (s: TestSong): LyricValence => ({ valence: s.lyricValence, hits: s.lyricHits, tokens: s.lyricHits * 8, weight: 1 });

/** One song through mood → camera style → look → scene, as the app does at the mood lock. */
export function replay(s: TestSong) {
  const audio = { seconds: 20, meanRms: 0.5, onsetRate: 2.5, ...s.stats };
  const mood = estimateMood({
    genres: normalizeGenres(s.genre), lyrics: lyricOf(s), motifs: s.motifs, audio,
    bpm: s.bpm, bpmConfidence: s.stats.pulse ?? 0, mode: s.mode, modeConfidence: ASSUMED_KEY_CONFIDENCE,
  }) as SongMood;
  const seed = songSeed(s.artist, s.title);
  return {
    mood, audioEnergy: audioEnergy(audio, s.bpm), style: cameraStyleIdFor(mood), look: selectLook(mood, seed).id,
    scene: selectScene(mood, seed, { motifCounts: s.counts }),
  };
}
