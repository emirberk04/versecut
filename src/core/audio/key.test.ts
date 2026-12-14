import { describe, expect, it } from 'vitest';
import { KEY_FFT_SIZE, KeyEstimator, MAJOR_PROFILE, MINOR_PROFILE, chromaFromSpectrum, correlateKey } from './key';
import { addNote, fftMagDb, midiHz } from './testSignal';

const SR = 48000;

/** Render chords (arrays of MIDI notes, `chordSec` each) and feed the estimator like the AudioEngine does. */
function analyse(chords: number[][], chordSec = 1, est = new KeyEstimator(), sampleRate = SR): KeyEstimator {
  const pcm = new Float32Array(Math.round(chords.length * chordSec * sampleRate));
  chords.forEach((notes, i) => {
    for (const n of notes) addNote(pcm, sampleRate, n, i * chordSec, chordSec, n < 48 ? 0.3 : 0.15);
  });
  const hop = Math.round(0.25 * sampleRate);
  for (let end = KEY_FFT_SIZE; end <= pcm.length; end += hop) {
    est.pushSpectrum(fftMagDb(pcm.subarray(end - KEY_FFT_SIZE, end)), sampleRate, KEY_FFT_SIZE, 0.25);
  }
  return est;
}

/** root-position triad on `root` (MIDI) with a bass note an octave below */
const triad = (root: number, minor = false) => [root - 12, root, root + (minor ? 3 : 4), root + 7];
const repeat = <T,>(xs: T[], n: number) => Array.from({ length: n }, () => xs).flat();

describe('chromaFromSpectrum', () => {
  it('puts a single tone into its pitch class', () => {
    for (const note of [45, 57, 60, 66, 71, 79]) {
      const pcm = new Float32Array(KEY_FFT_SIZE);
      for (let i = 0; i < pcm.length; i++) pcm[i] = 0.3 * Math.sin((2 * Math.PI * midiHz(note) * i) / SR);
      const chroma = chromaFromSpectrum(fftMagDb(pcm), SR, KEY_FFT_SIZE)!;
      expect(chroma).not.toBeNull();
      expect(chroma[note % 12]).toBeGreaterThan(0.95);
    }
  });

  it('separates neighbouring semitones at the low end of the range', () => {
    const pcm = new Float32Array(KEY_FFT_SIZE);
    addNote(pcm, SR, 45, 0, 1, 0.3); // A2 = 110 Hz; its neighbours are ±6.5 Hz away
    const chroma = chromaFromSpectrum(fftMagDb(pcm), SR, KEY_FFT_SIZE)!;
    expect(chroma[9]).toBeGreaterThan(0.6); // A (fundamental + octaves)
    expect(chroma[8] + chroma[10]).toBeLessThan(0.02);
  });

  it('returns null for silence', () => {
    expect(chromaFromSpectrum(fftMagDb(new Float32Array(KEY_FFT_SIZE)), SR, KEY_FFT_SIZE)).toBeNull();
    expect(chromaFromSpectrum(new Float32Array(KEY_FFT_SIZE / 2).fill(-Infinity), SR, KEY_FFT_SIZE)).toBeNull();
  });
});

describe('correlateKey', () => {
  it('recovers every key from its own profile', () => {
    for (let tonic = 0; tonic < 12; tonic++) {
      for (const [mode, profile] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]] as const) {
        const chroma = new Array(12).fill(0).map((_, k) => profile[(k - tonic + 12) % 12]);
        const c = correlateKey(chroma)!;
        expect(c.tonic).toBe(tonic);
        expect(c.mode).toBe(mode);
        expect(c.r).toBeCloseTo(1, 6);
        expect(c.otherModeR).toBeLessThan(c.r);
      }
    }
  });

  it('gives null for an empty or flat chroma', () => {
    expect(correlateKey(new Array(12).fill(0))).toBeNull();
    expect(correlateKey(new Array(12).fill(1))).toBeNull();
  });
});

describe('KeyEstimator on synthetic chords', () => {
  it('C major: I–IV–V–I', () => {
    const k = analyse(repeat([triad(60), triad(65), triad(67), triad(60)], 3)).estimate();
    expect(k.name).toBe('C major');
    expect(k.tonic).toBe(0);
    expect(k.mode).toBe('major');
    expect(k.confidence).toBeGreaterThan(0.5);
  });

  it('A minor: i–iv–v–i (same notes as C major, different centre)', () => {
    const k = analyse(repeat([triad(57, true), triad(62, true), triad(64, true), triad(57, true)], 3)).estimate();
    expect(k.name).toBe('A minor');
    expect(k.mode).toBe('minor');
    expect(k.confidence).toBeGreaterThan(0.3);
  });

  it('transposed keys: F# minor with a major dominant, Eb major', () => {
    const fs = analyse(repeat([triad(54, true), triad(59, true), triad(61), triad(54, true)], 3)).estimate();
    expect(fs.name).toBe('F# minor');
    const eb = analyse(repeat([triad(63), triad(68), triad(70), triad(63)], 3)).estimate();
    expect(eb.name).toBe('Eb major');
  });

  it('a scale over a tonic drone', () => {
    // E major scale, one note per chord slot, over an E–B drone
    const scale = [64, 66, 68, 69, 71, 73, 75, 76];
    const k = analyse(scale.concat([...scale].reverse()).map((n) => [40, 52, 59, n]), 0.75).estimate();
    expect(k.name).toBe('E major');
  });

  it('works at 44.1 kHz too', () => {
    const k = analyse(repeat([triad(62, true), triad(67, true), triad(69), triad(62, true)], 3), 1, new KeyEstimator(), 44100).estimate();
    expect(k.name).toBe('D minor');
  });

  it('confidence grows with the amount of audio; reset forgets', () => {
    const chords = [triad(60), triad(65), triad(67), triad(60)];
    const short = analyse(chords).estimate();
    const long = analyse(repeat(chords, 3)).estimate();
    expect(short.seconds).toBeLessThan(long.seconds);
    expect(short.confidence).toBeLessThan(long.confidence);

    const est = analyse(repeat(chords, 3));
    est.reset();
    expect(est.estimate()).toMatchObject({ tonic: null, mode: null, name: null, confidence: 0, seconds: 0 });
  });

  it('silence adds nothing', () => {
    const est = new KeyEstimator();
    est.pushSpectrum(fftMagDb(new Float32Array(KEY_FFT_SIZE)), SR, KEY_FFT_SIZE, 0.25);
    expect(est.estimate().mode).toBeNull();
    expect(est.estimate().seconds).toBe(0);
  });

  it('a later key change can take over (half-life), and a seek-style gap changes nothing', () => {
    const est = new KeyEstimator({ halfLifeSec: 6 });
    analyse(repeat([triad(60), triad(65), triad(67), triad(60)], 2), 1, est);
    expect(est.estimate().name).toBe('C major');
    const before = est.estimate();
    // nothing pushed (pause / seek): the estimate is unchanged
    expect(est.estimate()).toEqual(before);
    analyse(repeat([triad(54, true), triad(59, true), triad(61), triad(54, true)], 5), 1, est);
    expect(est.estimate().name).toBe('F# minor');
  });
});
