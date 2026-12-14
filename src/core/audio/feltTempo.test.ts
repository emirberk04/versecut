import { describe, expect, it } from 'vitest';
import type { BeatGrid } from '../types';
import {
  APPLY_BPM, ENTER_HOLD_SEC, EXIT_HOLD_SEC, FeltTempo, MIN_EVIDENCE_SEC, slowEvidence, type TempoContext,
} from './feltTempo';
import { audioEnergy, timbreEnergy } from '../../plan/mood';
import { lyricSyllableRate } from '../timing/wordTiming';
import { TempoEstimator, circularDiff } from './tempo';

const grid = (bpm: number | null, phaseMs: number | null = 1000, confidence = 0.6): BeatGrid => ({ bpm, confidence, phaseMs });
const ctx = (energy: number | null, syllableRate: number | null = null, seconds = 20): TempoContext => ({ energy, seconds, syllableRate });

/** Run `felt` for `sec` seconds at 2 updates per second; returns the last grid. */
function run(felt: FeltTempo, raw: BeatGrid, c: TempoContext | null, sec: number, clock: { ms: number }, half: number | null = null): BeatGrid {
  let g = raw;
  for (let i = 0; i < sec * 2; i++) {
    clock.ms += 500;
    g = felt.update(raw, half, c, clock.ms);
  }
  return g;
}

// timbre energy / syllables per second / raw BPM as measured in the logs of the 10-song test
// (scripts/calibration replay; the table at the top of feltTempo.ts)
const SONGS: { name: string; raw: number; energy: number[]; syl: number | null; felt: number }[] = [
  { name: 'Adele – Someone Like You (round 2)', raw: 135, energy: [0.33, 0.27, 0.3, 0.32, 0.38, 0.36, 0.4, 0.43, 0.41, 0.37], syl: 1.45, felt: 67.5 },
  { name: 'Adele – Someone Like You (word-synced run)', raw: 135, energy: [0.31, 0.33, 0.29, 0.37, 0.43, 0.44, 0.41, 0.39], syl: 1.68, felt: 67.5 },
  { name: 'Bon Iver – Holocene', raw: 148, energy: [0.35, 0.33, 0.32, 0.31, 0.36, 0.34, 0.33, 0.31], syl: 1.14, felt: 74 },
  { name: 'The Weeknd – Blinding Lights (body)', raw: 171, energy: [0.54, 0.58, 0.6, 0.64, 0.66, 0.68], syl: 2.03, felt: 171 },
  { name: 'Kendrick Lamar – HUMBLE.', raw: 150, energy: [0.46, 0.67, 0.73, 0.77, 0.76, 0.8], syl: 4.35, felt: 150 },
  { name: 'Daft Punk – Get Lucky', raw: 116, energy: [0.8, 0.78, 0.87, 0.89, 0.88], syl: 2.7, felt: 116 },
  { name: 'Imagine Dragons – Believer', raw: 125, energy: [0.55, 0.61, 0.65, 0.73, 0.69], syl: 3.71, felt: 125 },
  { name: 'Tame Impala – The Less I Know the Better', raw: 117, energy: [0.7, 0.66, 0.59, 0.61], syl: 1.71, felt: 117 },
  { name: 'Dua Lipa – Levitating (quiet intro, 103)', raw: 103, energy: [0.11, 0.29, 0.52, 0.64, 0.67, 0.73], syl: 3.66, felt: 103 },
  { name: 'Arctic Monkeys – Do I Wanna Know?', raw: 85, energy: [0.46, 0.51, 0.59, 0.61, 0.55], syl: 2.2, felt: 85 },
  { name: 'Slayyyter – brand new chanel$ (calm timbre, words on the beat)', raw: 126, energy: [0.4, 0.44, 0.41, 0.42, 0.45, 0.46, 0.42], syl: 2.49, felt: 126 },
  { name: 'Rihanna – Umbrella', raw: 174, energy: [0.83, 0.8, 0.73, 0.69, 0.64, 0.58], syl: 2.58, felt: 174 },
];

describe('slowEvidence', () => {
  it('needs statistics before it says anything', () => {
    expect(slowEvidence(135, null)).toBe('none');
    expect(slowEvidence(135, ctx(null))).toBe('none');
    expect(slowEvidence(135, ctx(0.2, 1.5, MIN_EVIDENCE_SEC - 1))).toBe('none');
    expect(slowEvidence(135, ctx(0.2, 1.5, MIN_EVIDENCE_SEC))).toBe('slow');
  });
  it('a calm song with few syllables per beat is slow; words on every beat are not', () => {
    expect(slowEvidence(135, ctx(0.33, 1.5))).toBe('slow');
    expect(slowEvidence(126, ctx(0.38, 2.5))).toBe('none');
    expect(slowEvidence(126, ctx(0.2, 2.5))).toBe('slow'); // nearly silent: whatever the words do
  });
  it('without lyrics the energy alone decides, with a tighter threshold', () => {
    expect(slowEvidence(135, ctx(0.33))).toBe('slow');
    expect(slowEvidence(135, ctx(0.38))).toBe('none');
  });
  it('drums are evidence against, and sooner than calm is evidence for', () => {
    expect(slowEvidence(171, ctx(0.6, 2))).toBe('fast');
    expect(slowEvidence(171, ctx(0.6, 2, 3.5))).toBe('fast');
    expect(slowEvidence(171, ctx(0.45, 2))).toBe('none'); // the gap between the two thresholds
  });
});

describe('FeltTempo', () => {
  it.each(SONGS)('$name: $raw → $felt', (song) => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    const seen = new Set<number>();
    let last = song.raw;
    for (const e of song.energy) {
      // each logged value stands for ~10 s of the song
      for (let i = 0; i < 20; i++) {
        clock.ms += 500;
        last = felt.update(grid(song.raw), null, ctx(e, song.syl), clock.ms).bpm!;
        if (clock.ms > (ENTER_HOLD_SEC + 1) * 1000) seen.add(last);
      }
    }
    expect(last).toBeCloseTo(song.felt, 5);
    // decided once, then stable: no flip-flop over the song
    expect([...seen]).toEqual([song.felt]);
  });

  it('halves only after the evidence has held, and reports every other beat', () => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    const raw = grid(134, 5000);
    expect(run(felt, raw, ctx(0.3, 1.5), ENTER_HOLD_SEC - 1, clock, 5000 - 60000 / 134).bpm).toBe(134);
    const g = run(felt, raw, ctx(0.3, 1.5), 2, clock, 5000 - 60000 / 134);
    expect(g.bpm).toBe(67);
    expect(g.phaseMs).toBeCloseTo(5000 - 60000 / 134, 6);
    expect(g.confidence).toBe(raw.confidence);
    expect(felt.halved).toBe(true);
  });

  it('a denser chorus does not un-halve a ballad; drums after a quiet intro do, once', () => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    run(felt, grid(135), ctx(0.3, 1.5), 10, clock);
    expect(felt.halved).toBe(true);
    // chorus: energy in the gap, and a short spike over the exit threshold
    expect(run(felt, grid(135), ctx(0.46, 1.5), 30, clock).bpm).toBe(67.5);
    expect(run(felt, grid(135), ctx(0.55, 1.5), EXIT_HOLD_SEC - 1, clock).bpm).toBe(67.5);
    expect(run(felt, grid(135), ctx(0.44, 1.5), 10, clock).bpm).toBe(67.5);
    // the band comes in for good
    expect(run(felt, grid(135), ctx(0.6, 1.5), EXIT_HOLD_SEC + 1, clock).bpm).toBe(135);
    // … and a quieter bridge (still in the gap) does not bring the half tempo back
    expect(run(felt, grid(135), ctx(0.42, 1.5), 30, clock).bpm).toBe(135);
  });

  it('quiet intro of a fast song: back at full tempo ≈ 5 s after the statistics restart at the first line', () => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    expect(run(felt, grid(171), ctx(0.21, 2, 12), 8, clock).bpm).toBe(85.5);
    // first lyric line: statistics restart (seconds from 0), drums in
    let g = grid(171);
    let backAt = -1;
    for (let i = 0; i < 20 && backAt < 0; i++) {
      clock.ms += 500;
      g = felt.update(grid(171), null, ctx(0.62, 2, i * 0.5), clock.ms);
      if (g.bpm === 171) backAt = i * 0.5;
    }
    expect(backAt).toBeGreaterThan(0);
    expect(backAt).toBeLessThanOrEqual(5.5);
  });

  it('the decision stands while there is no evidence (seek, statistics restart)', () => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    run(felt, grid(135), ctx(0.3, 1.5), 10, clock);
    expect(run(felt, grid(135), null, 20, clock).bpm).toBe(67.5);
    expect(run(felt, grid(135), ctx(0.3, 1.5, 1), 20, clock).bpm).toBe(67.5);
    expect(felt.map(grid(135, null), null)).toEqual({ bpm: 67.5, confidence: 0.6, phaseMs: null });
    felt.reset();
    expect(felt.update(grid(135), null, null, clock.ms + 500).bpm).toBe(135);
  });

  it('only tempos in the double range are halved, with hysteresis around the limit', () => {
    const felt = new FeltTempo();
    const clock = { ms: 0 };
    // a slow song the estimator already reads at its felt tempo stays as it is
    expect(run(felt, grid(84), ctx(0.2, 1.3), 10, clock).bpm).toBe(84);
    expect(felt.isSlow).toBe(true);
    expect(felt.halved).toBe(false);
    // the estimator moves to the double: halved at once (the song is already known to be slow)
    expect(run(felt, grid(168), ctx(0.2, 1.3), 0.5, clock).bpm).toBe(84);
    // refined around the limit: no flip-flop
    expect(run(felt, grid(APPLY_BPM + 1), ctx(0.2, 1.3), 1, clock).bpm).toBe((APPLY_BPM + 1) / 2);
    expect(run(felt, grid(APPLY_BPM - 2), ctx(0.2, 1.3), 1, clock).bpm).toBe((APPLY_BPM - 2) / 2);
    expect(run(felt, grid(100), ctx(0.2, 1.3), 1, clock).bpm).toBe(100);
    expect(run(felt, grid(APPLY_BPM - 2), ctx(0.2, 1.3), 1, clock).bpm).toBe(APPLY_BPM - 2);
  });

  it('no tempo yet: the grid passes through', () => {
    const felt = new FeltTempo();
    expect(felt.update(grid(null, null, 0), null, ctx(0.2, 1), 0)).toEqual(grid(null, null, 0));
  });
});

describe('TempoEstimator.getHalfPhase', () => {
  /** An arpeggio: a note on every eighth (the estimator's "beat"), every other one stronger. */
  function arpeggio(est: TempoEstimator, feltBpm: number, seconds: number, strongOffsetMs: number): number {
    const eighth = 30000 / feltBpm;
    const start = 5000;
    let prev = start;
    let now = start;
    const fps = 60;
    for (let f = 1; f <= seconds * fps; f++) {
      now = start + (f * 1000) / fps;
      let v = 0.02;
      const from = Math.ceil((prev - start - strongOffsetMs) / eighth);
      const to = Math.floor((now - start - strongOffsetMs) / eighth);
      for (let k = from; k <= to; k++) {
        const t = start + strongOffsetMs + k * eighth;
        if (t > prev && t <= now) v += k % 2 === 0 ? 1 : 0.55;
      }
      est.push(now, v);
      est.estimate(now);
      prev = now;
    }
    return now;
  }

  it('picks the stronger half of the beats, whenever it is asked', () => {
    const feltBpm = 67;
    const offset = 210;
    const eighth = 30000 / feltBpm;
    for (let seconds = 7; seconds <= 20; seconds++) {
      const est = new TempoEstimator();
      arpeggio(est, feltBpm, seconds, offset);
      const g = est.getGrid();
      expect(g.bpm).not.toBeNull();
      expect(Math.abs(g.bpm! - 2 * feltBpm)).toBeLessThan(2); // the estimator hears the eighths
      const half = est.getHalfPhase();
      expect(half).not.toBeNull();
      // the half grid sits on the strong notes (not one eighth away)
      expect(Math.abs(circularDiff(half!, 5000 + offset, 2 * eighth))).toBeLessThan(0.2 * eighth);
    }
  });

  it('is null without a phase and after reset', () => {
    const est = new TempoEstimator();
    expect(est.getHalfPhase()).toBeNull();
    arpeggio(est, 70, 8, 100);
    expect(est.getHalfPhase()).not.toBeNull();
    est.reset({ keepTempo: true });
    expect(est.getHalfPhase()).toBeNull();
  });

  it('felt grid of an arpeggio ballad: half the tempo, on the strong notes', () => {
    const est = new TempoEstimator();
    const felt = new FeltTempo();
    const now = arpeggio(est, 67, 14, 300);
    const clock = { ms: now };
    const g = run(felt, est.getGrid(), ctx(0.3, 1.5), 6, clock, est.getHalfPhase());
    expect(Math.abs(g.bpm! - 67)).toBeLessThan(1);
    expect(Math.abs(circularDiff(g.phaseMs!, 5000 + 300, 60000 / 67))).toBeLessThan(60);
  });
});

describe('felt-tempo context', () => {
  it('lyricSyllableRate: median syllables per second from line starts, tempo-free', () => {
    const line = (text: string, start: number) => ({ text, start });
    // 9 syllables every 4 s → 2.25 /s; an instrumental break and an empty line do not count
    const lines = [
      line('one two three four five six seven eight', 10), line('one two three four five six seven eight', 14),
      line('', 16), line('one two three four five six seven eight', 18), line('one two three four five six seven eight', 22),
      line('one two three four', 26), line('after a long break', 60), line('the end', 64),
    ];
    expect(lyricSyllableRate(lines)).toBeCloseTo(2.25, 5);
    expect(lyricSyllableRate(lines.slice(0, 3))).toBeNull(); // too few lines
    expect(lyricSyllableRate([])).toBeNull();
    // a ballad line (6 syllables per 4.5 s) against a rap line (14 per 3 s)
    const many = (text: string, span: number) => Array.from({ length: 8 }, (_, i) => line(text, i * span));
    expect(lyricSyllableRate(many('quiet now the river', 4.5))!).toBeLessThan(1.6);
    expect(lyricSyllableRate(many('lock down stay steady lock down stay steady lock down stay', 3))!).toBeGreaterThan(3.5);
  });

  it('timbreEnergy ignores pulse and tempo (the octave decision cannot feed itself)', () => {
    const stats = { seconds: 20, meanRms: 0.5, onsetRate: 2, hitRate: 2.3, brightDb: -29, fullness: 0.75, bassDb: -22 };
    const e = timbreEnergy(stats)!;
    expect(e).toBeGreaterThan(0.25);
    expect(e).toBeLessThan(0.4); // Adele's numbers: under ENTER_ENERGY
    expect(timbreEnergy({ ...stats, pulse: 0.95 })).toBe(e);
    expect(audioEnergy({ ...stats, pulse: 0.95 }, 135)).not.toBe(audioEnergy({ ...stats, pulse: 0.95 }, 67.5));
    expect(timbreEnergy({ seconds: 20, meanRms: 0.5, onsetRate: 2 })).toBeNull(); // no timbre data
    // a pop production: far over EXIT_ENERGY
    expect(timbreEnergy({ ...stats, hitRate: 5, brightDb: -20, fullness: 0.92, bassDb: -6 })!).toBeGreaterThan(0.6);
  });
});
