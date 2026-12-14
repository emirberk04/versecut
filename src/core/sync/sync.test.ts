import { describe, expect, it } from 'vitest';
import { fillWordlessLines } from '../lyrics/LyricsService';
import type { LyricLine } from '../types';
import { AUTO_SYNC, AutoSync, type AutoSyncEstimate } from './AutoSync';
import { SYNC_BIN_SEC, buildExpected } from './expected';
import { ObservedTrack, estimateLag, runLagJob, type LagJob, type LagJobResult } from './lag';
import { createLagHandler, type LagReply } from './lagProtocol';
import { WorkerLagEngine, type LagPort } from './WorkerLagEngine';
import { SR, addDrums, addPad, addSyllable, analyse, lcg, makeLyrics, singLyrics } from './synth';

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

describe('vocal activity (audio/vocal.ts)', () => {
  it('rates sung syllables far above drums and a held pad', () => {
    const sec = 8;
    const voice = new Float32Array(sec * SR);
    for (let t = 1; t < sec - 1; t += 0.4) addSyllable(voice, t, 0.3, 180 + 20 * Math.sin(t * 3));
    const drums = new Float32Array(sec * SR);
    addDrums(drums, 120);
    const pad = new Float32Array(sec * SR);
    addPad(pad, [220, 277.2, 329.6]);
    const level = (pcm: Float32Array) => mean(analyse(pcm).filter((s) => s.t > 2000).map((s) => s.v));
    const v = level(voice);
    expect(v).toBeGreaterThan(4 * level(drums));
    expect(v).toBeGreaterThan(10 * level(pad));
  });

  it('follows the syllables through drums and a pad', () => {
    const sec = 10;
    const pcm = new Float32Array(sec * SR);
    addDrums(pcm, 100, 0.4);
    addPad(pcm, [196, 246.9, 293.7], 0.08);
    const sung: [number, number][] = [];
    for (let t = 2; t < 9; t += 1.2) { addSyllable(pcm, t, 0.5, 220); sung.push([t, t + 0.5]); }
    const s = analyse(pcm).filter((x) => x.t > 1500);
    const inside = s.filter((x) => sung.some(([a, b]) => x.t / 1000 >= a + 0.05 && x.t / 1000 <= b)).map((x) => x.v);
    const outside = s.filter((x) => !sung.some(([a, b]) => x.t / 1000 >= a - 0.1 && x.t / 1000 <= b + 0.15)).map((x) => x.v);
    expect(mean(inside)).toBeGreaterThan(2.5 * mean(outside));
  });
});

/** Observed track straight from the lyric timing: a burst per word, `audioLate` s late, plus noise. */
function fakeHeard(lines: readonly LyricLine[], dur: number, audioLate: number, opts: { noise?: number; skip?: (i: number) => boolean; seed?: number } = {}): ObservedTrack {
  const rnd = lcg(opts.seed ?? 11);
  const track = new ObservedTrack(dur);
  const n = Math.floor(dur / SYNC_BIN_SEC);
  const level = new Float32Array(n);
  lines.forEach((l, li) => {
    if (opts.skip?.(li)) return;
    for (const w of l.words) {
      const a = Math.round((w.start + audioLate) / SYNC_BIN_SEC);
      const b = Math.round((w.end + audioLate) / SYNC_BIN_SEC);
      for (let k = a; k < b && k < n; k++) if (k >= 0) level[k] += k - a < 3 ? 2 : 1;
    }
  });
  for (let k = 0; k < n; k++) track.add(k * SYNC_BIN_SEC, level[k] + (opts.noise ?? 0.3) * rnd() + 0.05);
  return track;
}

describe('lag estimation (sync/lag.ts)', () => {
  const lines = makeLyrics(5, 4, 120);
  const exp = buildExpected(lines, true, 120);

  it.each([0, 0.3, -0.45, 1.2, -2.0])('finds an offset of %f s', (offset) => {
    const track = fakeHeard(lines, 120, -offset, { noise: 0.8 });
    const r = estimateLag(track, exp, { from: 30, to: 54, centre: 0, range: 2.5, onsetWeight: 0.6 })!;
    expect(r.offset).toBeCloseTo(offset, 1);
    expect(Math.abs(r.offset - offset)).toBeLessThan(0.03);
    expect(r.z).toBeGreaterThan(4);
    expect(r.score).toBeGreaterThan(1.5 * r.second);
  });

  it('survives heavy noise and lines that were not sung', () => {
    const track = fakeHeard(lines, 120, -0.4, { noise: 3, skip: (i) => i % 3 === 0 });
    const r = estimateLag(track, exp, { from: 30, to: 54, centre: 0, range: 2.5, onsetWeight: 0.6 })!;
    expect(Math.abs(r.offset - 0.4)).toBeLessThan(0.05);
  });

  it('reports what the window holds', () => {
    const track = fakeHeard(lines, 60, 0);
    const r = estimateLag(track, exp, { from: 36, to: 80, centre: 0, range: 1, onsetWeight: 0.6 })!;
    expect(r.heardSec).toBeGreaterThan(22);
    expect(r.heardSec).toBeLessThan(25);
    expect(estimateLag(new ObservedTrack(60), exp, { from: 0, to: 20, centre: 0, range: 1, onsetWeight: 0.6 })).toBeNull();
  });

  it('line-synced lyrics: only line starts are expected', () => {
    const e = buildExpected(lines, false, 120);
    expect(e.onsetTimes.length).toBe(lines.length);
    expect(buildExpected(lines, true, 120).onsetTimes.length).toBe(lines.reduce((s, l) => s + l.words.length, 0));
  });
});

/** Play `track` to the controller like the app does (60 fps). */
function run(sync: AutoSync, lines: readonly LyricLine[], from: number, to: number, feed: (pos: number) => number | null, o: { user?: number; trace?: (pos: number, applied: number) => void } = {}): void {
  const user = o.user ?? 0;
  const dt = 1 / 60;
  for (let pos = from; pos < to; pos += dt) {
    const v = feed(pos);
    if (v !== null) sync.observe(pos, v);
    const lyricT = pos + user + sync.state.applied;
    const breath = !lines.some((l) => lyricT >= l.start && lyricT < l.words[l.words.length - 1].end + 0.3);
    const applied = sync.update({ position: pos, playing: true, userOffset: user, breath, dt });
    o.trace?.(pos, applied);
  }
}

const reader = (track: ObservedTrack) => (pos: number) => {
  const v = track.level[Math.floor(pos / SYNC_BIN_SEC)];
  return Number.isNaN(v) ? null : v;
};

describe('AutoSync', () => {
  const lines = makeLyrics(9, 6, 200);

  it.each([0.8, -0.6, 0.3])('corrects a lyric error of %f s and stays there', (err) => {
    // the lyrics run `err` late: lyric time must be position + err
    const heard = fakeHeard(lines, 200, -err, { noise: 0.8 });
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200);
    let lockedAt = NaN;
    let maxAfter = 0;
    run(sync, lines, 0, 150, reader(heard), {
      trace: (pos, applied) => {
        if (Number.isNaN(lockedAt) && Math.abs(applied - err) < 0.05) lockedAt = pos;
        if (!Number.isNaN(lockedAt) && pos > lockedAt + 1) maxAfter = Math.max(maxAfter, Math.abs(applied - err));
      },
    });
    expect(lockedAt).toBeLessThan(45); // 6 s of intro + a window + a run of agreeing estimates
    expect(maxAfter).toBeLessThan(0.06);
    expect(sync.state.status).toBe('locked');
    expect(sync.state.confidence).toBeGreaterThan(0.7);
  });

  it('a large move needs a second agreement on later music; a small one does not', () => {
    const firstMove = (err: number) => {
      const sync = new AutoSync();
      sync.setLyrics(lines, true, 200);
      let confirming = NaN;
      let movedAt = NaN;
      run(sync, lines, 0, 150, reader(fakeHeard(lines, 200, -err, { noise: 0.8 })), {
        trace: (pos) => {
          if (Number.isNaN(confirming) && sync.state.status === 'confirming') confirming = pos;
          if (Number.isNaN(movedAt) && sync.state.goal !== 0) movedAt = pos;
        },
      });
      return { confirming, movedAt };
    };
    const large = firstMove(0.8);
    expect(large.confirming).toBeLessThan(large.movedAt);
    expect(large.movedAt - large.confirming).toBeGreaterThanOrEqual(AUTO_SYNC.WINDOW_SEC.word - 0.1);
    const small = firstMove(0.3);
    expect(small.confirming).toBeNaN();
    expect(small.movedAt).toBeLessThan(large.movedAt);
  });

  it('leaves a record alone that is already right', () => {
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200);
    let moved = 0;
    run(sync, lines, 0, 150, reader(fakeHeard(lines, 200, 0.03, { noise: 0.8 })), { trace: (_p, a) => { moved = Math.max(moved, Math.abs(a)); } });
    expect(moved).toBe(0);
    expect(sync.state.agreed).not.toBeNull();
  });

  it('slews small corrections and jumps large ones only in a breath', () => {
    const steps = (err: number) => {
      const sync = new AutoSync();
      sync.setLyrics(lines, true, 200);
      let prev = 0;
      let biggest = 0;
      let jumpInLine = false;
      run(sync, lines, 0, 120, reader(fakeHeard(lines, 200, -err, { noise: 0.5 })), {
        trace: (pos, a) => {
          const d = Math.abs(a - prev);
          if (d > biggest) biggest = d;
          if (d > 0.1) {
            const lt = pos + prev;
            if (lines.some((l) => lt >= l.start && lt < l.words[l.words.length - 1].end)) jumpInLine = true;
          }
          prev = a;
        },
      });
      return { biggest, jumpInLine, applied: sync.state.applied };
    };
    const small = steps(0.3);
    expect(small.applied).toBeCloseTo(0.3, 1);
    expect(small.biggest).toBeLessThanOrEqual(AUTO_SYNC.SLEW_PER_SEC / 60 + 1e-6);
    const large = steps(1.4);
    expect(large.applied).toBeCloseTo(1.4, 1);
    expect(large.biggest).toBeGreaterThan(1);
    expect(large.jumpInLine).toBe(false);
  });

  it('does nothing on music that has nothing to do with the lyrics', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const other = makeLyrics(100 + seed, 3, 200); // "an instrumental": bursts unrelated to the words
      const sync = new AutoSync();
      sync.setLyrics(lines, true, 200);
      run(sync, lines, 0, 190, reader(fakeHeard(other, 200, 0, { noise: 1, seed })));
      expect(sync.state.applied).toBe(0);
      expect(sync.state.agreed).toBeNull();
    }
  });

  it('does nothing on steady noise or silence', () => {
    const rnd = lcg(4);
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200);
    run(sync, lines, 0, 120, () => rnd());
    run(sync, lines, 120, 190, () => 0);
    expect(sync.state.applied).toBe(0);
  });

  it('finds a record timed to another cut (far offset) but not an alias of a repeating song', () => {
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200);
    run(sync, lines, 0, 150, reader(fakeHeard(lines, 200, 5.2, { noise: 0.8 })));
    expect(sync.state.applied).toBeCloseTo(-5.2, 1);

    // a metronomic "song": every shift by one period looks the same — nothing may be applied
    const periodic = makeLyrics(3, 4, 200, { periodic: 0.5 });
    const s2 = new AutoSync();
    s2.setLyrics(periodic, true, 200);
    run(s2, periodic, 0, 190, reader(fakeHeard(periodic, 200, 0, { noise: 0.8 })));
    expect(Math.abs(s2.state.applied)).toBeLessThan(0.05);
  });

  it('yields to the user, and `off` never applies anything', () => {
    const heard = fakeHeard(lines, 200, -0.8, { noise: 0.8 });
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200);
    sync.userAdjusted();
    run(sync, lines, 0, 120, reader(heard));
    expect(sync.state.applied).toBe(0);
    expect(sync.state.status).toBe('manual');
    const off = new AutoSync('off');
    off.setLyrics(lines, true, 200, 0.4);
    run(off, lines, 0, 120, reader(heard));
    expect(off.state.applied).toBe(0);
  });

  it('starts from the correction the song had last time, and survives a seek', () => {
    const heard = fakeHeard(lines, 200, -0.5, { noise: 0.8 });
    const sync = new AutoSync();
    sync.setLyrics(lines, true, 200, 0.5);
    expect(sync.state.applied).toBe(0.5);
    run(sync, lines, 0, 60, reader(heard));
    run(sync, lines, 120, 180, reader(heard)); // seek forward
    expect(sync.state.applied).toBeCloseTo(0.5, 1);
  });

  it('too few lines → no sync', () => {
    const sync = new AutoSync();
    sync.setLyrics(lines.slice(0, 2), true, 200);
    expect(sync.state.status).toBe('no-lyrics');
  });
});

describe('end to end on synthesized audio', () => {
  it('recovers the offset of a sung melody over drums and a pad within 60 ms', () => {
    const dur = 40;
    const lines = makeLyrics(21, 3, dur);
    const pcm = new Float32Array(dur * SR);
    addDrums(pcm, 96, 0.35);
    addPad(pcm, [196, 246.9, 293.7], 0.06);
    singLyrics(pcm, lines, 0.4); // sung 0.4 s after the record says → offset −0.4
    const track = new ObservedTrack(dur);
    for (const s of analyse(pcm)) track.add(s.t / 1000, s.v);
    const r = estimateLag(track, buildExpected(lines, true, dur), { from: 10, to: 34, centre: 0, range: 2.5, onsetWeight: 0.6 })!;
    expect(Math.abs(r.offset + 0.4)).toBeLessThan(0.06);
    expect(r.z).toBeGreaterThan(3);
  }, 60_000);

  it('drums and pad alone give no usable peak', () => {
    const dur = 40;
    const lines = makeLyrics(21, 3, dur);
    const pcm = new Float32Array(dur * SR);
    addDrums(pcm, 96, 0.35);
    addPad(pcm, [196, 246.9, 293.7], 0.06);
    const track = new ObservedTrack(dur);
    for (const s of analyse(pcm)) track.add(s.t / 1000, s.v);
    const r = estimateLag(track, buildExpected(lines, true, dur), { from: 10, to: 34, centre: 0, range: 2.5, onsetWeight: 0.6 })!;
    expect(r.score < AUTO_SYNC.MIN_SCORE.word || r.score < AUTO_SYNC.STRONG_RATIO * r.second).toBe(true);
  }, 60_000);
});

describe('word-less lines of a word-synced record', () => {
  it('get a syllable split instead of never being shown', () => {
    const lines = [
      { text: 'one two', start: 1, end: 3, words: [{ text: 'one', start: 1, end: 1.5 }, { text: 'two', start: 1.5, end: 2 }] },
      { text: 'three four five', start: 3, end: 6, words: [] },
      { text: '', start: 6, end: 8, words: [] },
    ] as unknown as LyricLine[];
    expect(fillWordlessLines(lines)).toBe(1);
    expect(lines[1].words.map((w) => w.text)).toEqual(['three', 'four', 'five']);
    expect(lines[1].words[0].start).toBe(3);
    expect(lines[1].words[2].end).toBeLessThanOrEqual(6);
    expect(lines[2].words.length).toBe(0);
  });
});

describe('estimates computed off the main thread (WorkerLagEngine + lagProtocol)', () => {
  const lines = makeLyrics(9, 6, 200);

  /** An engine wired straight to the worker's handler; replies are held back until `deliver()`. */
  function inProcessWorker() {
    const queue: LagReply[] = [];
    const port: LagPort = {
      onmessage: null,
      // what postMessage does to a message: a structured clone
      postMessage: (m) => handle(structuredClone(m)),
    };
    const handle = createLagHandler((reply) => queue.push(structuredClone(reply)));
    const engine = new WorkerLagEngine(port);
    return { engine, port, deliver: () => { for (const r of queue.splice(0)) port.onmessage?.({ data: r }); } };
  }

  it('a job through the worker protocol gives exactly the synchronous result', () => {
    const exp = buildExpected(lines, true, 200);
    const track = fakeHeard(lines, 200, -0.44, { noise: 0.8 });
    const job: LagJob = {
      from: 60, to: 76, centre: 0, range: 2.5, onsetWeight: 0.6, nearCentre: 0.3,
      wide: { centre: 0, range: 8, minHeardSec: 12.8 },
    };
    const direct = runLagJob(track.window(job.from, job.to), exp, job);
    expect(direct.r!.offset).toBeCloseTo(0.44, 1);
    expect(direct.wideRan).toBe(true);
    // the window cut from the track reads the same as the whole track
    expect(estimateLag(track, exp, job)).toEqual(direct.r);

    const w = inProcessWorker();
    w.engine.load(exp);
    let got: LagJobResult | null = null;
    w.engine.run(track.window(job.from, job.to), job, (res) => { got = res; });
    expect(got).toBeNull(); // not before the reply is delivered
    w.deliver();
    expect(got).toEqual(direct);
  });

  it.each([
    ['a small error', -0.3, 0],
    ['a large error (second agreement)', 0.8, 0],
    ['a record timed to another cut (wide looks, alias checks)', -5.2, 0],
    ['music that has nothing to do with the lyrics', NaN, 0],
  ])('AutoSync decides the same with the worker as without: %s', (_name, err) => {
    const heard = Number.isNaN(err) ? fakeHeard(makeLyrics(77, 6, 200), 200, 0, { noise: 0.8 }) : fakeHeard(lines, 200, -err, { noise: 0.8 });
    const read = reader(heard);
    const plain = new AutoSync();
    plain.setLyrics(lines, true, 200);
    const w = inProcessWorker();
    const off = new AutoSync();
    off.setEngine(w.engine);
    off.setLyrics(lines, true, 200);
    expect(off.offThread).toBe(true);

    const estPlain: AutoSyncEstimate[] = [];
    const estOff: AutoSyncEstimate[] = [];
    const goalsPlain: number[] = [];
    const goalsOff: number[] = [];
    const dt = 1 / 30;
    let maxApart = 0;
    for (let pos = 0; pos < 170; pos += dt) {
      const v = read(pos);
      const u = { position: pos, playing: true, userOffset: 0, breath: true, dt };
      for (const s of [plain, off]) if (v !== null) s.observe(pos, v);
      plain.update(u);
      w.deliver(); // the reply to the job asked in the frame before arrives between two frames
      off.update(u);
      estPlain.push(...plain.takeEstimates());
      estOff.push(...off.takeEstimates());
      if (goalsPlain[goalsPlain.length - 1] !== plain.state.goal) goalsPlain.push(plain.state.goal);
      if (goalsOff[goalsOff.length - 1] !== off.state.goal) goalsOff.push(off.state.goal);
      maxApart = Math.max(maxApart, Math.abs(plain.state.applied - off.state.applied));
    }
    expect(estPlain.length).toBeGreaterThan(60);
    // every estimate, and every decision made from them, is identical …
    expect(estOff).toEqual(estPlain);
    expect(goalsOff).toEqual(goalsPlain);
    expect(off.state.agreed).toBe(plain.state.agreed);
    expect(off.state.status).toBe(plain.state.status);
    // … only one frame later (a breath jump may be a whole step apart for that frame)
    expect(off.state.applied).toBeCloseTo(plain.state.applied, 6);
    if (Number.isNaN(err)) expect(maxApart).toBe(0);
  });

  it('a seek, a new song or the user\'s hand drop an estimate still being computed', () => {
    const heard = reader(fakeHeard(lines, 200, -0.8, { noise: 0.8 }));
    const w = inProcessWorker();
    const sync = new AutoSync();
    sync.setEngine(w.engine);
    sync.setLyrics(lines, true, 200);
    const step = (pos: number) => {
      const v = heard(pos);
      if (v !== null) sync.observe(pos, v);
      sync.update({ position: pos, playing: true, userOffset: 0, breath: true, dt: 0.05 });
    };
    for (let pos = 0; pos < 30; pos += 0.05) { step(pos); if (pos < 29.9) w.deliver(); }
    sync.takeEstimates();
    // one estimate is in flight (asked at ≈ 28–30 s, not delivered): the user moves the offset
    sync.userAdjusted();
    w.deliver();
    step(30.05);
    expect(sync.takeEstimates()).toEqual([]);
    expect(sync.state.status).toBe('manual');
    expect(sync.state.applied).toBe(0);
  });

  it('falls back to the main thread when the worker is missing, dies or stays silent', async () => {
    const exp = buildExpected(lines, true, 200);
    const track = fakeHeard(lines, 200, -0.44, { noise: 0.8 });
    const job: LagJob = { from: 60, to: 76, centre: 0, range: 2.5, onsetWeight: 0.6, nearCentre: null, wide: null };
    const direct = runLagJob(track.window(job.from, job.to), exp, job);
    const same = (res: LagJobResult | null) => expect({ ...res!, ms: 0 }).toEqual(direct);

    // no worker at all
    const none = new WorkerLagEngine(null);
    none.load(exp);
    let got: LagJobResult | null = null;
    none.run(track.window(job.from, job.to), job, (res) => { got = res; });
    same(got);
    expect(none.remote).toBe(false);

    // a worker that never answers
    const silent = new WorkerLagEngine({ onmessage: null, postMessage: () => {} }, 20);
    silent.load(exp);
    got = null;
    silent.run(track.window(job.from, job.to), job, (res) => { got = res; });
    expect(got).toBeNull();
    await new Promise((r) => setTimeout(r, 60));
    same(got);
    expect(silent.remote).toBe(false);
    expect(silent.failed).toBe('no answer');

    // a worker that throws
    const dead: LagPort = { onmessage: null, onerror: null, postMessage: () => {} };
    const broken = new WorkerLagEngine(dead);
    broken.load(exp);
    got = null;
    broken.run(track.window(job.from, job.to), job, (res) => { got = res; });
    dead.onerror?.(new Error('boom'));
    same(got);
    expect(broken.failed).toBe('worker error');
  });
});
