import { describe, expect, it } from 'vitest';
import { JitterBuffer, STARVED, starvedState } from './jitter';
import { TAP_HEADER_BYTES, TAP_MAGIC, TapLatency, nextPullQuery, parseTapBlock } from './protocol';

const RATE = 48_000;
const BLOCK = 512;
const QUANTUM = 128;

/** deterministic pseudo-random in [0, 1) */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface SimOptions {
  seconds: number;
  srcRate?: number;
  outRate?: number;
  /** extra delay of block k (ms); may return a long value to model a page stall */
  lateMs?: (k: number, tMs: number) => number;
  /** blocks whose delivery time has passed arrive together (the page hands responses over in order) */
  buffer?: JitterBuffer;
}

/**
 * Event simulation: the source produces block k (frames k·512 … of a ramp signal whose value is
 * the frame index) at its nominal time + lateMs; the consumer reads 128 frames every quantum.
 */
function simulate(opts: SimOptions) {
  const srcRate = opts.srcRate ?? RATE;
  const outRate = opts.outRate ?? RATE;
  const jb = opts.buffer ?? new JitterBuffer({ outRate });
  jb.reset(srcRate);
  const out = new Float32Array(QUANTUM);
  const played: number[] = [];
  let starvedFrames = 0;
  let nextBlock = 0;
  let lastArrival = 0;
  const arrival = (k: number) => {
    const nominal = ((k + 1) * BLOCK * 1000) / srcRate;
    // deliveries stay in order: a late block delays the ones behind it
    lastArrival = Math.max(lastArrival, nominal + (opts.lateMs?.(k, nominal) ?? 0));
    return lastArrival;
  };
  let pending = arrival(0);
  const quanta = Math.floor((opts.seconds * outRate) / QUANTUM);
  for (let q = 0; q < quanta; q++) {
    const tMs = (q * QUANTUM * 1000) / outRate;
    while (pending <= tMs) {
      const block = new Float32Array(BLOCK);
      // a 24-bit ramp keeps every sample exactly representable in float32
      for (let i = 0; i < BLOCK; i++) block[i] = ((nextBlock * BLOCK + i) % (1 << 24)) + 1;
      const capturedAt = ((nextBlock + 1) * BLOCK * 1000) / srcRate;
      jb.write(block, capturedAt);
      nextBlock++;
      pending = arrival(nextBlock);
    }
    jb.read(out, tMs);
    for (let i = 0; i < QUANTUM; i++) {
      if (out[i] === STARVED) starvedFrames++;
      else played.push(out[i]);
    }
  }
  return { jb, played, starvedFrames, stats: jb.stats };
}

/**
 * Jumps in the played ramp: places where the step between consecutive samples is not one frame
 * (± the 0.5 % the buffer may bend the rate by, and float32 rounding of the interpolated ramp). `exact` counts any deviation at all.
 */
function discontinuities(played: number[], exact = false): number {
  let n = 0;
  for (let i = 1; i < played.length; i++) {
    const d = played[i] - played[i - 1];
    if (exact ? d !== 1 : Math.abs(d - 1) > 0.6 /* leaving a correction snaps to a whole frame: ≤ half a sample */) n++;
  }
  return n;
}

describe('JitterBuffer', () => {
  it('emits the STARVED marker until one block + guard is buffered, then the audio bit-exact', () => {
    const r = simulate({ seconds: 1.4 }); // before the first control window ends: no correction yet
    expect(r.starvedFrames).toBeGreaterThan(0);
    expect(r.starvedFrames).toBeLessThan(RATE * 0.06); // primed within 60 ms
    // starts exactly one block + guard (12 ms) behind the newest frame
    expect(r.played[0]).toBe(3 * BLOCK - (BLOCK + 576) + 1);
    expect(discontinuities(r.played, true)).toBe(0);
    expect(r.stats.underruns + r.stats.stalls + r.stats.drops).toBe(0);
    expect(r.stats.adjust).toBe(0);
    // and over a longer run: corrections bend the rate, they never jump
    const long = simulate({ seconds: 20 });
    expect(discontinuities(long.played)).toBe(0);
  });

  it('rides out ordinary arrival jitter without a gap and settles the guard to it', () => {
    const rand = rng(7);
    // every block up to 9 ms late (a frame's worth of main-thread work in the way)
    const r = simulate({ seconds: 60, lateMs: () => rand() * 9 });
    expect(r.stats.underruns).toBe(0);
    expect(r.stats.stalls).toBe(0);
    expect(r.stats.drops).toBe(0);
    expect(r.stats.jitterMs).toBeGreaterThan(3);
    expect(r.stats.jitterMs).toBeLessThan(12);
    // guard ≈ 1.25 × jitter + 2, far below the cap
    expect(r.stats.guardMs).toBeGreaterThan(r.stats.jitterMs);
    expect(r.stats.guardMs).toBeLessThan(20);
    // delay = what is buffered: about one guard + half a block + the mean lateness
    expect(r.stats.ageMs).toBeGreaterThan(8);
    expect(r.stats.ageMs).toBeLessThan(35);
    expect(r.stats.troughMs).toBeGreaterThan(0);
  });

  it('lowers a guard that turned out larger than needed (slowly, by reading faster)', () => {
    const r = simulate({ seconds: 90 }); // perfectly regular arrivals, start guard 12 ms
    expect(r.stats.guardMs).toBeLessThan(6);
    expect(r.stats.fillMs).toBeLessThan(15);
    expect(r.stats.underruns).toBe(0);
    // the only discontinuities would be drops; speeding up interpolates instead
    expect(r.stats.drops).toBe(0);
  });

  it('a page stall: marks the gap, skips to the live edge, does not raise the guard', () => {
    // block 300 (t ≈ 3.2 s) is held back 200 ms together with everything behind it
    const r = simulate({ seconds: 8, lateMs: (k) => (k === 300 ? 200 : 0) });
    expect(r.stats.stalls).toBe(1);
    expect(r.stats.underruns).toBe(0);
    expect(r.stats.guardMs).toBeLessThanOrEqual(12);
    // about 200 ms minus what was buffered went out as the marker
    expect(r.starvedFrames).toBeGreaterThan(RATE * 0.15);
    expect(r.starvedFrames).toBeLessThan(RATE * 0.3);
    // one jump over the stalled audio, then contiguous again; the delay is back to normal
    expect(discontinuities(r.played)).toBe(1);
    expect(r.stats.ageMs).toBeLessThan(35);
    const last = r.played[r.played.length - 1];
    expect(8 * RATE - last).toBeLessThan(RATE * 0.05);
  });

  it('a block later than the guard allows: one short gap, and the guard grows', () => {
    const jb = new JitterBuffer({ outRate: RATE, startGuardMs: 4 });
    // regular, then one block 14 ms late: more than the 4 ms guard, far less than a stall
    const r = simulate({ seconds: 6, buffer: jb, lateMs: (k) => (k === 200 ? 14 : 0) });
    expect(r.stats.underruns).toBe(1);
    expect(r.stats.stalls).toBe(0);
    expect(r.stats.guardMs).toBeGreaterThan(4);
  });

  it('absorbs clock drift between the tap and the audio context without gaps', () => {
    for (const srcRate of [RATE * 1.0005, RATE * 0.9995]) {
      const r = simulate({ seconds: 120, srcRate });
      expect(r.stats.underruns).toBe(0);
      expect(r.stats.stalls).toBe(0);
      expect(r.stats.drops).toBe(0);
      expect(Math.abs(r.stats.adjust)).toBeLessThanOrEqual(0.005);
      expect(r.stats.fillMs).toBeLessThan(40);
    }
  });

  it('resamples a 44.1 kHz tap into a 48 kHz context', () => {
    const r = simulate({ seconds: 5, srcRate: 44_100 });
    expect(r.stats.underruns + r.stats.stalls + r.stats.drops).toBe(0);
    // the ramp advances by 44100/48000 per output sample
    const a = r.played.length - 4800;
    const slope = (r.played[a + 4000] - r.played[a]) / 4000;
    expect(slope).toBeCloseTo(44_100 / 48_000, 2);
  });

  it('does nothing before a stream was announced, and forgets on reset', () => {
    const jb = new JitterBuffer({ outRate: RATE });
    const out = new Float32Array(QUANTUM);
    jb.write(new Float32Array(BLOCK).fill(0.5)); // no sample rate yet: ignored
    jb.read(out);
    expect(starvedState(out)).toBe('all');
    jb.reset(RATE);
    for (let i = 0; i < 4; i++) jb.write(new Float32Array(BLOCK).fill(0.5));
    jb.read(out);
    expect(out[0]).toBe(0.5);
    jb.reset(RATE);
    jb.read(out);
    expect(starvedState(out)).toBe('all');
    expect(jb.stats.fill).toBe(0);
  });

  it('keeps only the tail of a chunk longer than the ring', () => {
    const jb = new JitterBuffer({ outRate: RATE, capacity: 4096 });
    jb.reset(RATE);
    jb.write(new Float32Array(BLOCK).fill(1));
    const big = new Float32Array(10_000);
    for (let i = 0; i < big.length; i++) big[i] = i;
    jb.write(big);
    const out = new Float32Array(QUANTUM);
    jb.read(out);
    expect(out[QUANTUM - 1]).toBeGreaterThan(10_000 - 4096);
    expect(out[1] - out[0]).toBe(1);
  });
});

describe('starvedState', () => {
  it('tells a gap in the stream from silence and from audio', () => {
    const w = new Float32Array(2048);
    expect(starvedState(w)).toBe('none'); // digital silence is real audio
    w.fill(STARVED, 100, 400);
    expect(starvedState(w)).toBe('partial');
    w.fill(STARVED);
    expect(starvedState(w)).toBe('all');
    // the marker survives a float32 round trip and is far below anything audible
    expect(new Float32Array([STARVED])[0]).toBe(STARVED);
    expect(STARVED).toBeLessThan(1e-25);
  });
});

/** the Rust side's encode_block (src-tauri/src/audio_tap.rs) */
function encode(generation: number, rate: number, first: number, endEpochMs: number, samples: number[]): ArrayBuffer {
  const buf = new ArrayBuffer(TAP_HEADER_BYTES + samples.length * 4);
  const v = new DataView(buf);
  v.setUint32(0, TAP_MAGIC, true);
  v.setUint32(4, generation, true);
  v.setFloat64(8, rate, true);
  v.setFloat64(16, first, true);
  v.setFloat64(24, endEpochMs, true);
  v.setUint32(32, samples.length, true);
  samples.forEach((s, i) => v.setFloat32(TAP_HEADER_BYTES + i * 4, s, true));
  return buf;
}

describe('tap wire format', () => {
  it('parses a block and derives the next pull', () => {
    const b = parseTapBlock(encode(3, 48_000, 96_000, 1_796_838_000_123.5, [0.25, -0.5, 1]))!;
    expect(b.generation).toBe(3);
    expect(b.sampleRate).toBe(48_000);
    expect(b.firstFrame).toBe(96_000);
    expect(b.endEpochMs).toBe(1_796_838_000_123.5);
    expect(Array.from(b.samples)).toEqual([0.25, -0.5, 1]);
    expect(nextPullQuery(b)).toBe('gen=3&after=96003');
  });

  it('handles "no tap running", empty and malformed responses', () => {
    const idle = parseTapBlock(encode(0, 0, 0, 0, []))!;
    expect(idle.generation).toBe(0);
    expect(nextPullQuery(idle)).toBe('gen=0&after=0');
    expect(nextPullQuery(null)).toBe('gen=0&after=0');
    const empty = parseTapBlock(encode(2, 44_100, 500, 1, []))!;
    expect(nextPullQuery(empty)).toBe('gen=2&after=500');
    expect(parseTapBlock(new ArrayBuffer(8))).toBeNull();
    const bad = encode(1, 48_000, 0, 0, [1, 2]);
    new DataView(bad).setUint32(0, 0xdeadbeef, true);
    expect(parseTapBlock(bad)).toBeNull();
    // header promises more frames than the body holds
    const short = encode(1, 48_000, 0, 0, [1, 2]);
    new DataView(short).setUint32(32, 100, true);
    expect(parseTapBlock(short)).toBeNull();
  });
});

describe('TapLatency', () => {
  it('reports the measured age plus one render quantum, smoothed', () => {
    const l = new TapLatency(48_000);
    const quantum = (128 / 48_000) * 1000;
    expect(l.measured).toBe(false);
    expect(l.ms).toBeCloseTo(15 + quantum, 6); // assumption until measured
    l.push(30);
    expect(l.measured).toBe(true);
    expect(l.ms).toBeCloseTo(30 + quantum, 6);
    // a wobble of a millisecond moves it by a fraction
    l.push(31);
    expect(l.ms - quantum).toBeCloseTo(30.25, 6);
    // a real step is followed within a few updates (0.25 s each)
    for (let i = 0; i < 12; i++) l.push(45);
    expect(l.ms - quantum).toBeGreaterThan(44);
  });

  it('ignores impossible measurements and starts over on reset', () => {
    const l = new TapLatency(48_000);
    l.push(NaN);
    l.push(-40);
    l.push(5000); // wall clock stepped
    expect(l.measured).toBe(false);
    l.push(22);
    l.push(9999);
    expect(l.ms).toBeCloseTo(22 + (128 / 48_000) * 1000, 6);
    l.reset();
    expect(l.measured).toBe(false);
  });
});
