import { describe, expect, it } from 'vitest';
import type { BeatState } from '../../core/types';
import { bandClock, crashAt, strike, type BandSection } from './clock';
import { drumHits, memberPose, MEMBERS, type PoseInput } from './poses';
import { shotAt } from './shots';

const beatAt = (time: number, bpm = 120): BeatState => {
  const beatSec = 60 / bpm;
  const pos = time / beatSec;
  const index = Math.floor(pos);
  const phase = pos - index;
  return { bpm, beatSec, confidence: 0.9, locked: true, phase, index, pulse: Math.exp(-phase * 6) };
};

const input = (time: number, sections: BandSection[] = [], intensity = 0.6): PoseInput => ({
  clock: bandClock(time, beatAt(time)), time, intensity, sections, seed: 1234,
});

describe('band clock', () => {
  it('a strike is down (lift 0) with full impact exactly on its beat, raised in between', () => {
    expect(strike(8, 2, 0).lift).toBeCloseTo(0, 5);
    expect(strike(8, 2, 0).impact).toBeCloseTo(1, 5);
    expect(strike(9, 2, 0).lift).toBeGreaterThan(0.9);
    expect(strike(8.5, 2, 0).impact).toBeLessThan(0.05);
  });

  it('kick lands on the downbeat, snare on 2 and 4', () => {
    // 120 BPM: beat 8 (bar 2, beat 1) is at 4 s, beat 9 at 4.5 s
    const down = drumHits(input(4));
    expect(down.kick.impact).toBeCloseTo(1, 5);
    expect(down.snare.impact).toBeLessThan(0.01);
    const two = drumHits(input(4.5));
    expect(two.snare.impact).toBeCloseTo(1, 5);
    expect(two.kick.impact).toBeLessThan(0.01);
  });

  it('crash only on bar one of a section change', () => {
    const sections: BandSection[] = [{ start: 0, section: 'verse', lastChorus: false }, { start: 7.9, section: 'chorus', lastChorus: false }];
    const t = 8; // beat 16 = downbeat right after the chorus starts
    expect(crashAt(bandClock(t, beatAt(t)), t, sections).impact).toBeCloseTo(1, 5);
    expect(crashAt(bandClock(10, beatAt(10)), 10, sections).impact).toBe(0);
    expect(crashAt(bandClock(6, beatAt(6)), 6, sections).impact).toBe(0);
  });
});

describe('band poses', () => {
  it('are pure functions of the song time (seek-safe)', () => {
    for (const id of MEMBERS) {
      const a = memberPose(id, input(37.31));
      memberPose(id, input(12)); // something else in between
      const b = memberPose(id, input(37.31));
      expect(b).toEqual(a);
    }
  });

  it('idle without a grid: small, finite motion', () => {
    const beat: BeatState = { bpm: null, beatSec: 0.5, confidence: 0, locked: false, phase: 0, index: 0, pulse: 0 };
    const p = memberPose('drums', { clock: bandClock(3.3, beat), time: 3.3, intensity: 0.5, sections: [], seed: 1 });
    expect(Number.isFinite(p.nod)).toBe(true);
    expect(Math.abs(p.nod)).toBeLessThan(0.25);
  });
});

describe('band shots', () => {
  it('cut only on downbeats and are deterministic', () => {
    let prevKey = -1;
    for (let t = 0; t < 60; t += 0.05) {
      const c = bandClock(t, beatAt(t));
      const s = shotAt(c, t, [], 99, () => false);
      expect(shotAt(c, t, [], 99, () => false)).toEqual(s);
      if (s.cutKey !== prevKey) {
        expect(s.startBeat % 4).toBe(0);
        prevKey = s.cutKey;
      }
    }
  });

  it('chorus cuts faster than verse', () => {
    const count = (section: BandSection['section']) => {
      const secs: BandSection[] = [{ start: 0, section, lastChorus: false }];
      const keys = new Set<number>();
      for (let t = 0.01; t < 64; t += 0.1) keys.add(shotAt(bandClock(t, beatAt(t)), t, secs, 7, () => false).cutKey);
      return keys.size;
    };
    expect(count('chorus')).toBeGreaterThan(count('verse'));
  });

  it('stay wide while a lyric line is on screen (close-ups only when the band has the screen)', () => {
    const close = new Set(['drums-low', 'bass-close', 'keys-close', 'guitar-close', 'hands-insert']);
    const secs: BandSection[] = [{ start: 0, section: 'chorus', lastChorus: false }];
    const lyricFree = (t: number) => t >= 30 && t < 50;
    let sawClose = false;
    for (let t = 0.01; t < 80; t += 0.1) {
      const s = shotAt(bandClock(t, beatAt(t)), t, secs, 5, lyricFree);
      if (close.has(s.shot.id)) {
        expect(lyricFree(t)).toBe(true);
        sawClose = true;
      }
    }
    expect(sawClose).toBe(true);
  });
});
