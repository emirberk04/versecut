import { describe, expect, it } from 'vitest';
import type { FrameTimbre } from '../types';
import { MUSIC_EVENTS, MusicEventDetector, type LiveMusicEvents, type MusicGrid } from './musicEvents';

// Synthetic FEATURE streams (60 fps): what timbre.ts would report for a few stylised passages.
const FPS = 60;
const BEAT = 0.5;

type Gen = (t: number) => FrameTimbre | null;

const frame = (levelDb: number, brightDb: number, bassDb: number, fullness: number, hit = false): FrameTimbre =>
  ({ levelDb, rise: 0, riseHigh: 0, riseLow: 0, hit, brightDb, bassDb, fullness });

/** time since the last multiple of `period` */
const since = (t: number, period: number) => t - Math.floor(t / period + 1e-9) * period;
/** true for exactly one frame per `period` */
const tick = (t: number, period: number) => since(t, period) < 1 / FPS - 1e-9;

/** a band: kick on every beat (+6 dB for 4 frames), hats on the off-beats (2 hits / s) */
const band = (level = -20): Gen => (t) => {
  const kick = since(t, BEAT) < 4 / FPS;
  return frame(level + (kick ? 6 : 0), kick ? -26 : -18, kick ? -1 : -4, 0.9, tick(t + BEAT / 2, BEAT));
};

/** build-up from t0 to t1: high band rises, bass leaves, the roll doubles every quarter */
const buildUp = (t0: number, t1: number, level = -22): Gen => (t) => {
  const p = (t - t0) / (t1 - t0);
  const rate = 2 * Math.pow(2, Math.floor(p * 4)); // 2 → 4 → 8 → 16 hits / s
  return frame(level + 3 * p, -18 + 14 * p, -4 - 26 * Math.min(1, p * 2), 0.8, tick(t, 1 / rate));
};

/** the drop: louder, the bass is back, the whole spectrum in use */
const dropBand = (level = -14): Gen => (t) => {
  const kick = since(t, BEAT) < 4 / FPS;
  return frame(level + (kick ? 4 : 0), -16, kick ? -0.5 : -2, 1, tick(t + BEAT / 2, BEAT));
};

/** solo piano: no high band to speak of, slow swells, nothing percussive */
const piano: Gen = (t) => frame(-30 + 4 * Math.sin(t * 0.7) + 3 * Math.sin(t * 2.3), -62 + 9 * Math.sin(t * 5.1), -45 + 8 * Math.sin(t * 1.3), 0.3);

interface Segment { until: number; gen: Gen }

function run(segments: Segment[], opts: { gainDb?: number; grid?: MusicGrid | null; energy?: number | null; det?: MusicEventDetector; from?: number } = {}) {
  const det = opts.det ?? new MusicEventDetector();
  if (opts.energy !== undefined) det.setContext({ energy: opts.energy });
  const drops: { at: number; strength: number; kind: string | null; seen: number }[] = [];
  const silences: number[] = [];
  let seq = det.state.dropSeq;
  let silent = false;
  let buildPeak = 0;
  let maxSilence = 0;
  const trace: { t: number; s: LiveMusicEvents }[] = [];
  const end = segments[segments.length - 1].until;
  for (let i = Math.round((opts.from ?? 0) * FPS); i / FPS < end; i++) {
    const t = i / FPS;
    const seg = segments.find((s) => t < s.until)!;
    let tb = seg.gen(t);
    if (tb && opts.gainDb) tb = { ...tb, levelDb: tb.levelDb + opts.gainDb };
    const s = det.push({ t, timbre: tb }, opts.grid ?? null);
    trace.push({ t, s });
    if (s.dropSeq !== seq) { seq = s.dropSeq; drops.push({ at: s.dropAt!, strength: s.dropStrength, kind: s.dropKind, seen: t }); }
    if (s.silence > 0 && !silent) { silent = true; silences.push(s.silenceAt!); }
    if (s.silence === 0) silent = false;
    buildPeak = Math.max(buildPeak, s.build);
    maxSilence = Math.max(maxSilence, s.silence);
  }
  return { det, drops, silences, buildPeak, maxSilence, trace };
}

const silenceGen: Gen = () => null;

/** 16 s of band, 8 s of build, one beat of silence, the drop at 24.5 s */
const EDM: Segment[] = [
  { until: 16, gen: band() }, { until: 24, gen: buildUp(16, 24) }, { until: 24.5, gen: silenceGen }, { until: 40, gen: dropBand() },
];

describe('MusicEventDetector', () => {
  it('build → silence → drop: one drop, at the right time, after a build and a silence', () => {
    const r = run(EDM);
    expect(r.drops).toHaveLength(1);
    const d = r.drops[0];
    expect(Math.abs(d.at - 24.5)).toBeLessThan(0.04);
    expect(d.kind).toBe('silence');
    expect(d.strength).toBeGreaterThan(0.7);
    // known a moment later (it has to be confirmed), but well within a beat
    expect(d.seen - d.at).toBeLessThan(0.2);
    expect(r.silences).toHaveLength(1);
    expect(Math.abs(r.silences[0] - 24)).toBeLessThan(0.04);
    expect(r.maxSilence).toBe(1);
  });

  it('the build rises smoothly through the build-up, is 0 before it and is cleared by the drop', () => {
    const r = run(EDM);
    const at = (t: number) => r.trace[Math.round(t * FPS)].s;
    expect(at(15.9).build).toBe(0);
    // registers once the rise has lasted (≈ 2 bars of evidence), then keeps growing
    expect(at(21).build).toBeGreaterThan(0.2);
    expect(at(23.9).build).toBeGreaterThan(at(21).build);
    expect(at(23.9).build).toBeGreaterThan(0.6);
    // held through the gap (the tension does not let go in the silence)
    expect(at(24.4).build).toBeGreaterThan(0.6);
    expect(at(25).build).toBe(0);
    expect(at(30).build).toBe(0);
    // smooth: never more than a small step per frame
    let maxStep = 0;
    for (let i = Math.round(16 * FPS); i < Math.round(24.4 * FPS); i++) maxStep = Math.max(maxStep, Math.abs(r.trace[i].s.build - r.trace[i - 1].s.build));
    expect(maxStep).toBeLessThan(0.05);
    for (const x of r.trace) { expect(x.s.build).toBeGreaterThanOrEqual(0); expect(x.s.build).toBeLessThanOrEqual(1); }
  });

  it('is gain-independent: the same events at −18 dB', () => {
    const a = run(EDM);
    const b = run(EDM, { gainDb: -18 });
    expect(b.drops).toHaveLength(1);
    expect(b.drops[0].at).toBeCloseTo(a.drops[0].at, 6);
    expect(b.drops[0].strength).toBeCloseTo(a.drops[0].strength, 6);
    expect(b.silences[0]).toBeCloseTo(a.silences[0], 6);
    expect(b.buildPeak).toBeCloseTo(a.buildPeak, 6);
  });

  it('snaps the drop to the beat grid when a beat is within ±80 ms', () => {
    const r = run(EDM, { grid: { beatSec: BEAT, phaseSec: 0 } });
    expect(r.drops[0].at).toBe(24.5);
    // a grid that is far from the jump leaves the measured time alone
    const off = run(EDM, { grid: { beatSec: BEAT, phaseSec: 0.25 } });
    expect(Math.abs(off.drops[0].at - 24.5)).toBeLessThan(0.04);
    expect(off.drops[0].at).not.toBe(24.75);
  });

  it('build → drop without a gap fires as a build drop', () => {
    const r = run([{ until: 16, gen: band() }, { until: 24, gen: buildUp(16, 24) }, { until: 40, gen: dropBand() }]);
    expect(r.drops).toHaveLength(1);
    expect(r.drops[0].kind).toBe('build');
    expect(Math.abs(r.drops[0].at - 24)).toBeLessThan(0.06);
    expect(r.silences).toHaveLength(0);
  });

  it('a steady band never fires anything', () => {
    const r = run([{ until: 120, gen: band() }]);
    expect(r.drops).toHaveLength(0);
    expect(r.silences).toHaveLength(0);
    expect(r.buildPeak).toBe(0);
  });

  it('a ballad never fires: solo piano, with and without the energy context', () => {
    for (const energy of [undefined, 0.15] as const) {
      const r = run([{ until: 180, gen: piano }], { energy });
      expect(r.drops).toHaveLength(0);
      expect(r.silences).toHaveLength(0);
      expect(r.buildPeak).toBe(0);
    }
  });

  it('a quiet song gets no plain entry; a mid-energy song gets a modest one', () => {
    const song: Segment[] = [{ until: 20, gen: band(-30) }, { until: 40, gen: dropBand(-16) }];
    expect(run(song, { energy: 0.2 }).drops).toHaveLength(0);
    const r = run(song, { energy: 0.6 });
    expect(r.drops).toHaveLength(1);
    expect(r.drops[0].kind).toBe('entry');
    expect(r.drops[0].strength).toBeGreaterThanOrEqual(MUSIC_EVENTS.DROP.minStrength);
    expect(r.drops[0].strength).toBeLessThanOrEqual(0.5);
  });

  it('a small step up (verse → chorus, +3 dB) is not a drop', () => {
    const r = run([{ until: 20, gen: band(-20) }, { until: 40, gen: band(-17) }], { energy: 0.6 });
    expect(r.drops).toHaveLength(0);
  });

  it('debounce: a second gap + re-entry within 4 bars does not fire again, a later one does', () => {
    const twice = (gap2: number): Segment[] => [
      { until: 10, gen: band() }, { until: 10.5, gen: silenceGen }, { until: gap2, gen: band() }, { until: gap2 + 0.5, gen: silenceGen }, { until: gap2 + 10, gen: band() },
    ];
    expect(run(twice(13)).drops).toHaveLength(1);
    const late = run(twice(24));
    expect(late.drops).toHaveLength(2);
    expect(Math.abs(late.drops[1].at - 24.5)).toBeLessThan(0.04);
  });

  it('a slow fade-out is not a sudden silence, and a song that stops for good lets the silence go', () => {
    const fade: Gen = (t) => frame(-20 - 12 * (t - 10), -18, -4, 0.9);
    const r = run([{ until: 10, gen: band() }, { until: 14, gen: fade }, { until: 20, gen: silenceGen }]);
    expect(r.silences).toHaveLength(0);
    const stop = run([{ until: 10, gen: band() }, { until: 20, gen: silenceGen }]);
    expect(stop.silences).toHaveLength(1);
    const at = (t: number) => stop.trace[Math.round(t * FPS)].s.silence;
    expect(at(10.3)).toBe(1);
    expect(at(10 + MUSIC_EVENTS.SILENCE.maxSec + MUSIC_EVENTS.SILENCE.fadeSec + 0.2)).toBe(0);
    // … and resuming after such a stop is not a drop
    const resume = run([{ until: 10, gen: band() }, { until: 20, gen: silenceGen }, { until: 30, gen: band() }]);
    expect(resume.drops).toHaveLength(0);
  });

  it('gaps that belong to the groove are ignored after the second', () => {
    // a quarter-second stop every 2 s
    const stopTime: Gen = (t) => (since(t, 2) > 1.75 ? null : band()(t));
    const r = run([{ until: 10, gen: band() }, { until: 40, gen: stopTime }]);
    expect(r.silences.length).toBeLessThanOrEqual(2);
    expect(r.drops.length).toBeLessThanOrEqual(1);
  });

  it('nothing is judged before the warm-up', () => {
    const r = run([{ until: 1, gen: band() }, { until: 1.5, gen: silenceGen }, { until: 2.5, gen: dropBand() }]);
    expect(r.drops).toHaveLength(0);
    expect(r.silences).toHaveLength(0);
  });

  it('reset clears the events (a seek keeps the level reference)', () => {
    const r = run(EDM);
    expect(r.det.state.dropAt).not.toBeNull();
    const body = r.det.bodyLevelDb;
    r.det.reset({ keepLevel: true });
    expect(r.det.state.dropAt).toBeNull();
    expect(r.det.state.build).toBe(0);
    expect(r.det.state.silence).toBe(0);
    expect(r.det.bodyLevelDb).toBe(body);
    // the sequence number keeps counting, so a consumer can tell a new drop from the old one
    const seq = r.det.state.dropSeq;
    const again = run([{ until: 60, gen: band() }, { until: 60.5, gen: silenceGen }, { until: 70, gen: dropBand() }], { det: r.det, from: 50 });
    expect(again.drops).toHaveLength(1);
    expect(again.det.state.dropSeq).toBe(seq + 1);
    r.det.reset();
    expect(Number.isNaN(r.det.bodyLevelDb)).toBe(true);
  });

  it('a one-beat hat roll in a steady beat is not a build', () => {
    // 16 hits / s for one beat every 4 s
    const trap: Gen = (t) => {
      const b = band()(t)!;
      return since(t, 4) > 3.5 ? { ...b, hit: tick(t, 1 / 16) } : b;
    };
    const r = run([{ until: 60, gen: trap }]);
    expect(r.buildPeak).toBe(0);
    expect(r.drops).toHaveLength(0);
  });
});
