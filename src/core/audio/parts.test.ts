import { describe, expect, it } from 'vitest';
import type { AudioFrame } from '../types';
import { PartsTracker, singingAt } from './parts';

const audio = (rise: number, riseLow: number, hit: boolean): AudioFrame => ({
  time: 0, rms: 0.5, bass: 0.4, mid: 0.3, treble: 0.3, onset: false, onsetStrength: 0, timbre: { rise, riseLow, riseHigh: 0, hit },
} as unknown as AudioFrame);
const base = { dt: 1 / 60, jumped: false, playing: true, singing: false };

/** a 120 BPM kit: kick on beats of one parity, snare on the other; returns what was seen on each beat */
function play(snareParity: number, beats: number) {
  const t = new PartsTracker();
  const seen: { index: number; kick: number; snare: number }[] = [];
  for (let f = 0; f < beats * 30; f++) {
    const index = Math.floor(f / 30), phase = (f % 30) / 30;
    const on = f % 30 === 0, sn = index % 2 === snareParity;
    t.update({ ...base, beat: { index, phase, beatSec: 0.5, locked: true }, audio: on ? (sn ? audio(8, 1, true) : audio(3, 9, false)) : audio(0, 0, false) });
    if (on) seen.push({ index, kick: t.parts.kick, snare: t.parts.snare });
  }
  return { t, seen };
}

describe('instrument parts', () => {
  it('learns which beats the snare falls on', () => {
    for (const p of [0, 1]) {
      const { t, seen } = play(p, 24);
      expect(t.parts.backbeat).toBe(p);
      for (const s of seen.slice(12)) {
        if (s.index % 2 === p) { expect(s.snare).toBeGreaterThan(0.5); expect(s.kick).toBeLessThan(0.2); }
        else { expect(s.kick).toBeGreaterThan(0.5); expect(s.snare).toBeLessThan(0.2); }
      }
    }
  });

  it('without audio the locked grid plays the kit; without a grid nothing moves', () => {
    const t = new PartsTracker();
    t.update({ ...base, audio: null, beat: { index: 2, phase: 0, beatSec: 0.5, locked: true } });
    expect(t.parts.kick).toBeGreaterThan(0.5);
    expect(t.parts.snare).toBe(0);
    const u = new PartsTracker();
    u.update({ ...base, audio: null, beat: { index: 2, phase: 0, beatSec: 0.5, locked: false } });
    expect(u.parts.kick + u.parts.snare).toBe(0);
  });

  it('the voice follows the sung words', () => {
    const lines = [{ words: [{ start: 1, end: 2 }, { start: 3, end: 4 }] }] as never;
    expect([0.5, 1.5, 2.5, 3.5, 5].map((t) => singingAt(lines, [0], t))).toEqual([false, true, false, true, false]);
  });
});
