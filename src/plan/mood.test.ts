import { describe, expect, it } from 'vitest';
import type { AudioFrame, BeatGrid, KeyEstimate } from '../core/types';
import {
  FORCE_LOCK_AUDIO_SEC, LOCK_CONFIDENCE, MIN_LOCK_AUDIO_SEC, MoodEstimator, NO_AUDIO_LOCK_SEC, audioEnergy,
  defaultValenceLexicon, energyFeatures, estimateMood, genrePrior, lineValences, lyricMotifs, lyricValence, moodSettled,
  normalizeGenres, type AudioStats, type LyricValence, type MoodInputs,
} from './mood';
import { SONG, makeLyrics } from './testHelpers';

describe('genre normalisation', () => {
  it('maps Apple Music genre strings to tags', () => {
    const cases: [string, string[]][] = [
      ['Alternative', ['alternative']],
      ['Hip-Hop/Rap', ['hiphop']],
      ['R&B/Soul', ['rnb', 'soul']],
      ['Electronic', ['electronic']],
      ['Dance', ['dance']],
      ['Singer/Songwriter', ['singer-songwriter']],
      ['Pop', ['pop']],
      ['Rock', ['rock']],
      ['Metal', ['metal', 'rock']],
      ['Country', ['country']],
      ['Jazz', ['jazz']],
      ['Classical', ['classical']],
      ['Soundtrack', ['soundtrack']],
      ['K-Pop', ['kpop', 'pop']],
      ['Latin', ['latin']],
      ['Indie Rock', ['rock', 'indie']],
      ['Indie Pop', ['indie', 'pop']],
      ['Hard Rock', ['rock']],
      ['Pop Punk', ['punk', 'rock', 'pop']],
      ['House', ['electronic', 'dance']],
      ['Drum & Bass', ['electronic']],
      ['Rhythm and Blues', ['rnb']],
      ['Blues', ['blues']],
      ['Reggae', ['reggae']],
      ['Urbano latino', ['latin']],
      ['Christian & Gospel', ['gospel']],
    ];
    for (const [input, tags] of cases) expect(normalizeGenres(input), input).toEqual(tags);
  });

  it('is case / whitespace tolerant and empty for unknown input', () => {
    expect(normalizeGenres('  hip hop ')).toEqual(['hiphop']);
    expect(normalizeGenres('ALTERNATIVE')).toEqual(['alternative']);
    expect(normalizeGenres('Spoken Word')).toEqual([]);
    expect(normalizeGenres('')).toEqual([]);
    expect(normalizeGenres(null)).toEqual([]);
    expect(normalizeGenres(undefined)).toEqual([]);
  });

  it('gives sensible priors', () => {
    expect(genrePrior([])).toBeNull();
    expect(genrePrior(['nope'])).toBeNull();
    const metal = genrePrior(normalizeGenres('Metal'))!;
    const folk = genrePrior(normalizeGenres('Singer/Songwriter'))!;
    const dance = genrePrior(normalizeGenres('Dance'))!;
    expect(metal.energy).toBeGreaterThan(0.8);
    expect(metal.valence).toBeLessThan(0);
    expect(folk.energy).toBeLessThan(0.4);
    expect(dance.energy).toBeGreaterThan(0.8);
    expect(dance.valence).toBeGreaterThan(0.2);
  });
});

describe('lyric valence', () => {
  it('the lexicon is well formed', () => {
    const entries = Object.entries(defaultValenceLexicon.words);
    expect(entries.length).toBeGreaterThan(300);
    for (const [w, v] of entries) {
      expect(w).toMatch(/^[a-z0-9]+$/);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
      expect(v).not.toBe(0);
    }
    expect(defaultValenceLexicon.negators).toContain('dont');
    for (const n of defaultValenceLexicon.negators) expect(defaultValenceLexicon.words[n]).toBeUndefined();
  });

  it('scores words and flips negated ones', () => {
    expect(lineValences('I am so happy')).toEqual([0.9]);
    expect(lineValences('I am not happy')[0]).toBeCloseTo(-0.63);
    expect(lineValences("I don't feel happy")[0]).toBeLessThan(0);
    expect(lineValences('never been so happy')[0]).toBeLessThan(0);
    expect(lineValences("You can't hurt me")[0]).toBeGreaterThan(0);
    expect(lineValences('no more tears')[0]).toBeGreaterThan(0);
    // the negator is too far away / in another clause position to matter
    expect(lineValences('not that it ever made me happy')[0]).toBe(0.9);
    // negation does not leak across words it already passed by more than the window
    expect(lineValences('never say that you were lonely and sad').every((v) => v < 0)).toBe(true);
    expect(lineValences('la la la')).toEqual([]);
    expect(lineValences('constructor toString')).toEqual([]);
  });

  it('separates happy from sad lyrics; no hits → weight 0', () => {
    const happy = lyricValence(['We dance in the sunshine', 'I love the way you smile', 'Happy, free and alive', 'I love the way you smile']);
    const sad = lyricValence(['I cry alone in the dark', 'My broken heart is empty', 'Tears fall, I am lost', 'Lonely nights and pain']);
    expect(happy.valence).toBeGreaterThan(0.5);
    expect(sad.valence).toBeLessThan(-0.4);
    expect(happy.weight).toBe(1);
    expect(lyricValence(['la la la', 'oh oh oh'])).toMatchObject({ valence: 0, hits: 0, weight: 0 });
    expect(lyricValence([])).toMatchObject({ valence: 0, hits: 0, tokens: 0 });
    // negation flips the song
    const denied = lyricValence(["I'm not happy", "I don't love you", 'never beautiful', 'no joy']);
    expect(denied.valence).toBeLessThan(0);
    // few hits are shrunk
    expect(Math.abs(lyricValence(['happy']).valence)).toBeLessThan(Math.abs(happy.valence));
  });

  it('accepts LyricLine objects', () => {
    const ly = makeLyrics(['I love the sunshine', 'Happy and free']);
    expect(lyricValence(ly.lines).valence).toBeGreaterThan(0.4);
  });
});

describe('motifs', () => {
  it('returns the most frequent concepts first', () => {
    const motifs = lyricMotifs(makeLyrics(SONG).lines);
    // SONG: "burning" ×6, "fire" ×3 → fire leads
    expect(motifs[0]).toBe('fire');
    expect(motifs.length).toBeLessThanOrEqual(3);
    expect(motifs).toContain('night');
  });

  it('needs a repeat and breaks ties by first appearance', () => {
    expect(lyricMotifs(['the rain', 'the fire'])).toEqual([]);
    expect(lyricMotifs(['rain and fire', 'fire and rain'])).toEqual(['rain', 'fire']);
    expect(lyricMotifs(['rain rain', 'fire fire fire', 'ocean ocean', 'moon moon'], undefined, 2)).toEqual(['fire', 'rain']);
  });
});

const base: MoodInputs = {
  genres: [], lyrics: null, motifs: [], audio: null, bpm: null, bpmConfidence: 0, mode: null, modeConfidence: 0,
};

describe('estimateMood (pure)', () => {
  it('is null when nothing is known', () => {
    expect(estimateMood(base)).toBeNull();
  });

  it('gives an early guess from genre + lyrics alone', () => {
    const sadFolk = estimateMood({ ...base, genres: normalizeGenres('Singer/Songwriter'), lyrics: lyricValence(['I cry alone', 'broken and lost', 'tears and pain', 'so lonely']) })!;
    const dance = estimateMood({ ...base, genres: normalizeGenres('Dance'), lyrics: lyricValence(['dance all night', 'I love this party', 'happy and alive', 'sunshine smile']) })!;
    expect(sadFolk.energy).toBeLessThan(0.4);
    expect(sadFolk.valence).toBeLessThan(-0.3);
    expect(dance.energy).toBeGreaterThan(0.7);
    expect(dance.valence).toBeGreaterThan(0.3);
    for (const m of [sadFolk, dance]) {
      expect(m.confidence).toBeGreaterThan(0);
      expect(m.confidence).toBeLessThan(0.3);
      expect(m.mode).toBeNull();
      expect(m.tempo).toBeNull();
      expect(m.locked).toBe(false);
    }
  });

  it('audio energy follows onset density, level and tempo', () => {
    const calm = audioEnergy({ seconds: 20, meanRms: 0.2, onsetRate: 1 }, 72);
    const busy = audioEnergy({ seconds: 20, meanRms: 0.55, onsetRate: 5.5 }, 150);
    expect(calm).toBeLessThan(0.25);
    expect(busy).toBeGreaterThan(0.8);
    expect(audioEnergy({ seconds: 20, meanRms: 0.55, onsetRate: 5.5 }, null)).toBeGreaterThan(0.8);
  });

  it('the audio takes over from the genre prior as it is heard', () => {
    const quiet = { meanRms: 0.2, onsetRate: 0.8 };
    const e = (seconds: number) => estimateMood({ ...base, genres: ['metal'], audio: { seconds, ...quiet }, bpm: 70, bpmConfidence: 0.8 })!.energy;
    expect(e(0.5)).toBeGreaterThan(0.85);
    expect(e(5)).toBeLessThan(e(0.5));
    expect(e(10)).toBeLessThan(e(5));
    expect(e(60)).toBeCloseTo(e(10), 6);
    expect(e(10)).toBeLessThan(0.35);
  });

  it('mode moves the valence; a weak key estimate is ignored', () => {
    const audio = { seconds: 20, meanRms: 0.4, onsetRate: 3 };
    const major = estimateMood({ ...base, audio, mode: 'major', modeConfidence: 0.8 })!;
    const minor = estimateMood({ ...base, audio, mode: 'minor', modeConfidence: 0.8 })!;
    const weak = estimateMood({ ...base, audio, mode: 'minor', modeConfidence: 0.1 })!;
    expect(major.valence).toBeGreaterThan(0.25);
    expect(minor.valence).toBeLessThan(-0.25);
    expect(major.mode).toBe('major');
    expect(weak.mode).toBeNull();
    expect(weak.valence).toBe(estimateMood({ ...base, audio })!.valence); // only the drive term is left
  });

  it('confidence rises with every source and reaches the lock threshold', () => {
    const full = estimateMood({
      ...base, genres: ['pop'], lyrics: lyricValence(['happy happy love', 'smile smile dance', 'sunshine and joy']),
      audio: { seconds: 10, meanRms: 0.4, onsetRate: 3 }, bpm: 120, bpmConfidence: 0.6, mode: 'major', modeConfidence: 0.6,
    })!;
    expect(full.confidence).toBeCloseTo(1, 6);
    const audioOnly = estimateMood({ ...base, audio: { seconds: 10, meanRms: 0.4, onsetRate: 3 }, bpm: 120, bpmConfidence: 0.6, mode: 'major', modeConfidence: 0.6 })!;
    expect(audioOnly.confidence).toBeGreaterThanOrEqual(LOCK_CONFIDENCE);
    const early = estimateMood({ ...base, genres: ['pop'], audio: { seconds: 2, meanRms: 0.4, onsetRate: 3 } })!;
    expect(early.confidence).toBeLessThan(LOCK_CONFIDENCE);
  });
});

describe('MoodEstimator', () => {
  const grid: BeatGrid = { bpm: 128, confidence: 0.8, phaseMs: 0 };
  const key = (mode: 'major' | 'minor', confidence: number): KeyEstimate => ({ tonic: 9, mode, name: `A ${mode}`, confidence, seconds: 10 });
  /** feed `seconds` of 60 fps frames; onsets every `onsetEvery` frames */
  function feed(est: MoodEstimator, startMs: number, seconds: number, opts: { rms?: number; onsetEvery?: number; grid?: BeatGrid | null; key?: KeyEstimate | null; playing?: boolean } = {}) {
    const frames = Math.round(seconds * 60);
    let mood = est.mood;
    for (let i = 0; i < frames; i++) {
      const audio: AudioFrame = {
        time: startMs + (i * 1000) / 60, rms: opts.rms ?? 0.5, bass: 0.5, mid: 0.5, treble: 0.5,
        onset: opts.onsetEvery ? i % opts.onsetEvery === 0 : false, onsetStrength: 0.5,
      };
      mood = est.update({ audio, grid: opts.grid === undefined ? grid : opts.grid, key: opts.key ?? null, playing: opts.playing ?? true });
    }
    return mood;
  }

  it('is null before anything is known, then guesses from genre and lyrics', () => {
    const est = new MoodEstimator();
    expect(est.mood).toBeNull();
    est.setTrack({ genre: null });
    expect(est.mood).toBeNull();
    est.setTrack({ genre: 'Hip-Hop/Rap' });
    expect(est.mood).toMatchObject({ genres: ['hiphop'], mode: null, tempo: null, locked: false });
    expect(est.mood!.energy).toBeCloseTo(0.7);
    est.setLyrics(makeLyrics(SONG));
    expect(est.mood!.motifs[0]).toBe('fire');
    expect(est.mood!.confidence).toBeGreaterThan(0.15);
    expect(est.mood!.confidence).toBeLessThan(0.3);
    expect(est.locked).toBe(false);
  });

  it('a genre that arrives late is taken without a reset, but not after the lock', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: null });
    feed(est, 0, 3, { onsetEvery: 20 });
    est.setGenre('Electronic');
    expect(est.mood!.genres).toEqual(['electronic']);
    expect(est.stats.seconds).toBeGreaterThan(2.5);
    est.setGenre(null); // an update without genre does not erase it
    expect(est.mood!.genres).toEqual(['electronic']);
    feed(est, 3000, 12, { onsetEvery: 20 });
    expect(est.locked).toBe(true);
    est.setGenre('Jazz');
    expect(est.mood!.genres).toEqual(['electronic']);
  });

  it('measures onset rate and level over the audio heard', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    feed(est, 0, 8, { rms: 0.5, onsetEvery: 15 }); // 4 onsets / s
    expect(est.stats.seconds).toBeCloseTo(8, 0);
    expect(est.stats.onsetRate).toBeCloseTo(4, 0);
    expect(est.stats.meanRms).toBeCloseTo(0.5, 2);
    expect(est.mood!.tempo).toBe(128);
  });

  it('confidence rises over the first seconds and locks mode + genres', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Alternative' });
    est.setLyrics(makeLyrics(SONG));
    const conf: number[] = [];
    let t = 0;
    for (let s = 0; s < 12; s++) {
      conf.push(feed(est, t, 1, { onsetEvery: 20, key: key('minor', Math.min(0.6, s * 0.1)) })!.confidence);
      t += 1000;
    }
    for (let i = 1; i < conf.length; i++) expect(conf[i]).toBeGreaterThanOrEqual(conf[i - 1] - 1e-9);
    expect(conf[1]).toBeLessThan(LOCK_CONFIDENCE);
    expect(conf[conf.length - 1]).toBeGreaterThanOrEqual(LOCK_CONFIDENCE);
    expect(est.locked).toBe(true);
    expect(est.mood).toMatchObject({ locked: true, mode: 'minor', genres: ['alternative'], key: 'A minor' });

    // the key estimate flips later: the locked mode (and so the sign of its valence part) stays
    const valenceBefore = est.mood!.valence;
    const after = feed(est, t, 5, { onsetEvery: 20, key: key('major', 0.9) })!;
    expect(after.mode).toBe('minor');
    expect(after.genres).toEqual(['alternative']);
    expect(after.valence).toBeCloseTo(valenceBefore, 2); // only the live energy (drive) moves it
    expect(after.key).toBe('A major'); // informational field follows the live estimate
    expect(after.locked).toBe(true);
    // confidence never drops below the lock threshold again (grid lost)
    expect(feed(est, t + 5000, 1, { grid: null })!.confidence).toBeGreaterThanOrEqual(LOCK_CONFIDENCE);
  });

  it('energy keeps evolving after the lock', () => {
    const est = new MoodEstimator({ energyWindowSec: 10 });
    est.setTrack({ genre: 'Pop' });
    const quiet = feed(est, 0, 15, { rms: 0.2, onsetEvery: 60, key: key('major', 0.7) })!;
    expect(quiet.locked).toBe(true);
    const loud = feed(est, 15_000, 30, { rms: 0.7, onsetEvery: 10, key: key('major', 0.7) })!;
    expect(loud.energy).toBeGreaterThan(quiet.energy + 0.25);
    expect(loud.mode).toBe('major');
  });

  it('a mode that was unknown at lock time locks when it first becomes known', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    est.setLyrics(makeLyrics(SONG));
    const m = feed(est, 0, 12, { onsetEvery: 20, key: null })!;
    expect(m.locked).toBe(true);
    expect(m.mode).toBeNull();
    expect(feed(est, 12_000, 1, { key: key('major', 0.5) })!.mode).toBe('major');
    expect(feed(est, 13_000, 1, { key: key('minor', 0.9) })!.mode).toBe('major');
  });

  it('pause and silence do not count; a pause is not one long frame', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    feed(est, 0, 2, { onsetEvery: 20 });
    const s = est.stats.seconds;
    feed(est, 2000, 5, { playing: false });
    feed(est, 7000, 5, { rms: 0.001 });
    expect(est.stats.seconds).toBeCloseTo(s, 1);
    est.update({ audio: null, grid: null, key: null, playing: true });
    feed(est, 600_000, 1, { onsetEvery: 20 });
    expect(est.stats.seconds).toBeLessThan(s + 1.1);
  });

  it('setTrack resets the lock and the statistics', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Metal' });
    feed(est, 0, 15, { onsetEvery: 8, key: key('minor', 0.8) });
    expect(est.locked).toBe(true);
    est.setTrack({ genre: 'Jazz' });
    expect(est.locked).toBe(false);
    expect(est.stats.seconds).toBe(0);
    expect(est.mood).toMatchObject({ genres: ['jazz'], mode: null, tempo: null, locked: false });
    est.setTrack(null);
    expect(est.mood).toBeNull();
  });
});

describe('Turkish-locale Apple Music genres (10-song test)', () => {
  it('maps the Turkish genre names', async () => {
    const { normalizeGenres } = await import('./mood');
    expect(normalizeGenres('Alternatif')).toContain('alternative');
    expect(normalizeGenres('Elektronik')).toContain('electronic');
    expect(normalizeGenres('Caz')).toContain('jazz');
    expect(normalizeGenres('Şarkıcı/Söz Yazarı')).toContain('singer-songwriter');
    expect(normalizeGenres('Film Müzikleri')).toContain('soundtrack');
  });
});

// ---------------------------------------------------------------------------------------
// 10-song test of 8 Dec 2026: energy spread, valence, one lock rule

/** timbre statistics typical of the classes measured in scripts/calibration (real instrument loops) */
const STATS = {
  soloPiano: { seconds: 20, meanRms: 0.5, onsetRate: 2.5, hitRate: 1.2, brightDb: -48, fullness: 0.4, bassDb: -40, pulse: 0.5 },
  bandWithKit: { seconds: 20, meanRms: 0.5, onsetRate: 2.5, hitRate: 4.2, brightDb: -27, fullness: 0.82, bassDb: -6, pulse: 0.8 },
  dance: { seconds: 20, meanRms: 0.5, onsetRate: 2.5, hitRate: 5.6, brightDb: -15, fullness: 0.95, bassDb: -4, pulse: 0.99 },
} satisfies Record<string, AudioStats>;

describe('audio energy from timbre statistics', () => {
  it('separates a solo piano from a band from a dance track although level and onsets are equal', () => {
    const piano = audioEnergy(STATS.soloPiano, 70);
    const band = audioEnergy(STATS.bandWithKit, 110);
    const dance = audioEnergy(STATS.dance, 124);
    expect(piano).toBeLessThan(0.3);
    expect(band).toBeGreaterThan(0.5);
    expect(band).toBeLessThan(0.8);
    expect(dance).toBeGreaterThan(0.8);
    // the legacy formula (no timbre data) sees three identical songs
    const legacy = (st: AudioStats) => audioEnergy({ seconds: st.seconds, meanRms: st.meanRms, onsetRate: st.onsetRate }, 110);
    expect(legacy(STATS.soloPiano)).toBe(legacy(STATS.dance));
  });

  it('a fast tempo counts only with a steady pulse; an unknown pulse drops out instead of counting as 0', () => {
    const steady = audioEnergy({ ...STATS.bandWithKit, pulse: 0.95 }, 170);
    const shaky = audioEnergy({ ...STATS.bandWithKit, pulse: 0.3 }, 170);
    expect(steady).toBeGreaterThan(shaky + 0.1);
    expect(energyFeatures({ ...STATS.bandWithKit, pulse: 0.3 }, 170)!.tempo).toBe(0);
    const unknown = energyFeatures({ ...STATS.dance, pulse: null }, null)!;
    expect(unknown.pulse).toBeNull();
    expect(unknown.tempo).toBeNull();
    expect(audioEnergy({ ...STATS.dance, pulse: null }, null)).toBeGreaterThan(0.8);
    expect(energyFeatures({ seconds: 5, meanRms: 0.4, onsetRate: 3 }, 120)).toBeNull();
  });

  it('the genre prior cannot hide what is heard', () => {
    const m = (genres: string[], audio: AudioStats) => estimateMood({ ...base, genres, audio, bpm: 100, bpmConfidence: 0.8 })!;
    // a piano ballad filed under Pop stays quiet, a dance track filed under Singer/Songwriter stays loud
    expect(m(['pop'], STATS.soloPiano).energy).toBeLessThan(0.35);
    expect(m(['singer-songwriter'], STATS.dance).energy).toBeGreaterThan(0.75);
  });
});

describe('valence (10-song test)', () => {
  const lyr = (valence: number): LyricValence => ({ valence, hits: 40, tokens: 300, weight: 1 });

  it('a quiet, sad song with a major key estimate is not a happy song', () => {
    // logged: E major, v +0.48 → "bounce". Lyric valence −0.17, quiet audio.
    const m = estimateMood({ ...base, genres: ['alternative'], lyrics: lyr(-0.17), audio: STATS.soloPiano, bpm: 83, bpmConfidence: 0.4, mode: 'major', modeConfidence: 0.5 })!;
    expect(m.valence).toBeLessThan(0.1);
  });

  it('an upbeat dance song in a minor key with bright lyrics is not a sad song', () => {
    // logged: F# minor, v −0.23. Lyric valence +0.32, driving audio.
    const m = estimateMood({ ...base, genres: ['pop'], lyrics: lyr(0.32), audio: STATS.dance, bpm: 116, bpmConfidence: 0.9, mode: 'minor', modeConfidence: 0.6 })!;
    expect(m.valence).toBeGreaterThan(0.15);
  });

  it('the key counts by its confidence; a quiet minor song with dark lyrics stays dark', () => {
    const v = (modeConfidence: number) => estimateMood({ ...base, audio: STATS.bandWithKit, mode: 'major', modeConfidence })!.valence;
    expect(v(0.9)).toBeGreaterThan(v(0.4));
    const dark = estimateMood({ ...base, genres: ['alternative'], lyrics: lyr(-0.3), audio: STATS.soloPiano, mode: 'minor', modeConfidence: 0.7 })!;
    expect(dark.valence).toBeLessThan(-0.4);
  });
});

describe('one lock rule (mood = camera style = look = scene)', () => {
  const grid: BeatGrid = { bpm: 120, confidence: 0.9, phaseMs: 0 };
  const key: KeyEstimate = { tonic: 0, mode: 'major', name: 'C major', confidence: 0.7, seconds: 10 };
  function feed(est: MoodEstimator, startMs: number, seconds: number, o: { grid?: BeatGrid | null; key?: KeyEstimate | null; audio?: boolean } = {}) {
    let m = est.mood;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      const time = startMs + (i * 1000) / 60;
      const audio: AudioFrame | null = o.audio === false ? null : { time, rms: 0.5, bass: 0.5, mid: 0.5, treble: 0.5, onset: i % 20 === 0, onsetStrength: 0.5 };
      m = est.update({ audio, grid: o.grid === undefined ? grid : o.grid, key: o.key === undefined ? key : o.key, playing: true, now: time });
    }
    return m;
  }

  it('never locks before MIN_LOCK_AUDIO_SEC of audio, whatever the confidence of the rest', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    est.setLyrics(makeLyrics(SONG));
    const early = feed(est, 0, MIN_LOCK_AUDIO_SEC - 1)!;
    expect(early.locked).toBe(false);
    expect(early.confidence).toBeLessThan(LOCK_CONFIDENCE);
    expect(moodSettled(early)).toBe(false);
    const later = feed(est, (MIN_LOCK_AUDIO_SEC - 1) * 1000, 1.5)!;
    expect(later.locked).toBe(true);
    expect(moodSettled(later)).toBe(true);
  });

  it('a song without a beat or a key locks after FORCE_LOCK_AUDIO_SEC of audio', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: null });
    expect(feed(est, 0, FORCE_LOCK_AUDIO_SEC - 1, { grid: null, key: null })!.locked).toBe(false);
    expect(feed(est, (FORCE_LOCK_AUDIO_SEC - 1) * 1000, 1.5, { grid: null, key: null })!.locked).toBe(true);
  });

  it('without any audio it locks on genre + lyrics after NO_AUDIO_LOCK_SEC of playback', () => {
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    expect(feed(est, 0, NO_AUDIO_LOCK_SEC - 1, { audio: false, grid: null, key: null })!.locked).toBe(false);
    const m = feed(est, (NO_AUDIO_LOCK_SEC - 1) * 1000, 1.5, { audio: false, grid: null, key: null })!;
    expect(m.locked).toBe(true);
    expect(moodSettled(m)).toBe(true);
  });

  it('moodSettled: locked or confident, never null', () => {
    expect(moodSettled(null)).toBe(false);
    const m = estimateMood({ ...base, genres: ['pop'] })!;
    expect(moodSettled(m)).toBe(false);
    expect(moodSettled({ ...m, locked: true })).toBe(true);
    expect(moodSettled({ ...m, confidence: LOCK_CONFIDENCE })).toBe(true);
  });
});

describe('the intro is not the song (10-song test round 2: Levitating, Blinding Lights)', () => {
  it('with synced lyrics and a song position the lock waits for the body', async () => {
    const { BODY_LOCK_AUDIO_SEC } = await import('./mood');
    const grid: BeatGrid = { bpm: 120, confidence: 0.9, phaseMs: 0 };
    const key: KeyEstimate = { tonic: 0, mode: 'major', name: 'C major', confidence: 0.7, seconds: 10 };
    const est = new MoodEstimator();
    est.setTrack({ genre: 'Pop' });
    est.setLyrics({ lines: [{ text: 'first line', start: 25 } as never, { text: 'second', start: 29 } as never], plainText: undefined });
    let m = est.mood;
    // 24 s of intro: plenty of audio, but no lock yet
    for (let i = 0; i < 24 * 60; i++) {
      const time = (i * 1000) / 60;
      m = est.update({ audio: { time, rms: 0.5, bass: 0.5, mid: 0.5, treble: 0.5, onset: false, onsetStrength: 0 }, grid, key, playing: true, now: time, songTime: time / 1000 });
    }
    expect(m?.locked).toBeFalsy();
    // into the body: locks after BODY_LOCK_AUDIO_SEC of body audio
    for (let i = 24 * 60; i < (25 + BODY_LOCK_AUDIO_SEC + 1) * 60; i++) {
      const time = (i * 1000) / 60;
      m = est.update({ audio: { time, rms: 0.5, bass: 0.5, mid: 0.5, treble: 0.5, onset: i % 20 === 0, onsetStrength: 0.5 }, grid, key, playing: true, now: time, songTime: time / 1000 });
    }
    expect(m?.locked).toBe(true);
  });
});
