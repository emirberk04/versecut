// Stage 3b camera: framing maths (fills the target height, never cropped, any aspect), focus
// moves (start at `from`, end exactly on the target), speed ramp, spring, local cue synthesis.
import { describe, expect, it } from 'vitest';
import type { CameraCueState, DirectorLine, LyricWord } from '../../core/types';
import { boxCorners, type FocusBox } from '../shared/focus';
import { getLayout } from '../text/layouts';
import {
  LINE_MARGIN, MAX_HEIGHT, MAX_WIDTH, WORD_FILL, frameBox, frameBoxes, lerpRig, project, restRig, type Lens, type Rig,
} from './framing';
import { getFocusMove, listFocusMoves, type TimedFocusMove } from './focus';
import { ORBIT_DEG } from './focus/moves';
import { RAMP_PEAK_VELOCITY, speedRamp, speedRampVelocity } from './focus/ramp';
import { rigToVec, stepSpring, vecToRig } from './focus/spring';
import { flightTime, letterCharIndex, revealWindow, synthFocusCues } from './focus/synth';

const ASPECTS = [9 / 16, 4 / 3, 16 / 9, 21 / 9];
const lensOf = (aspect: number): Lens => ({ aspect, fovDeg: 40 });
const box = (over: Partial<FocusBox> = {}): FocusBox => ({ x: 0, y: 0, z: 0, width: 400, height: 120, rotX: 0, rotY: 0, rotZ: 0, ...over });

function screenExtent(b: FocusBox | FocusBox[], rig: Rig, lens: Lens) {
  const pts = (Array.isArray(b) ? b : [b]).flatMap((x) => boxCorners(x)).map((p) => project(p, rig, lens)!);
  return {
    minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])), maxY: Math.max(...pts.map((p) => p[1])),
  };
}

describe('framing', () => {
  it('a word fills the target share of the height (or is width-limited) and is never cropped, at every aspect', () => {
    const words = [
      box({ width: 60, height: 130 }), // "I"
      box({ width: 420, height: 130, x: 900, y: -300, z: -500 }),
      box({ width: 2400, height: 130 }), // very long word → width-limited
      box({ width: 500, height: 140, rotZ: 0.35, rotY: 0.2, rotX: -0.1, z: -1200 }),
    ];
    for (const aspect of ASPECTS) {
      const lens = lensOf(aspect);
      for (const fill of [WORD_FILL[0], WORD_FILL[1]]) {
        for (const b of words) {
          const rig = frameBox(b, lens, { fill });
          const e = screenExtent(b, rig, lens);
          // never cropped
          for (const v of [e.minX, e.maxX, e.minY, e.maxY]) expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-6);
          const h = (e.maxY - e.minY) / 2;
          const w = (e.maxX - e.minX) / 2;
          expect(w).toBeLessThanOrEqual(MAX_WIDTH + 1e-6);
          // fills the target height unless the width limit had to win
          if (w < MAX_WIDTH - 1e-3) expect(h).toBeCloseTo(fill, 3);
          else expect(h).toBeLessThanOrEqual(fill + 1e-6);
          // centred
          expect(Math.abs(e.maxX + e.minX)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('with a cap height the fill is measured on the capitals, the full box still fits', () => {
    for (const aspect of ASPECTS) {
      const lens = lensOf(aspect);
      const b = box({ width: 300, height: 135, capHeight: 72 });
      const rig = frameBox(b, lens, { fill: 0.42 });
      const e = screenExtent(b, rig, lens);
      const capFill = (72 / 135) * (e.maxY - e.minY) / 2;
      const w = (e.maxX - e.minX) / 2;
      if (w < MAX_WIDTH - 1e-3) expect(capFill).toBeCloseTo(0.42, 3);
      expect((e.maxY - e.minY) / 2).toBeLessThanOrEqual(MAX_HEIGHT + 1e-6);
    }
  });

  it('a rotated / turned word is framed head-on and level (camera rolls with it)', () => {
    const b = box({ rotZ: 0.4, rotY: 0.25, rotX: 0.1, x: 300, y: 200, z: -700 });
    const rig = frameBox(b, lensOf(16 / 9), { fill: 0.36 });
    expect(rig.roll).toBeCloseTo(0.4, 1);
    expect(rig.yaw).toBeCloseTo(0.25, 1);
    expect(frameBox(box({ rotZ: 0.4 }), lensOf(16 / 9), { fill: 0.36 }).roll).toBe(0.4);
    const c = boxCorners(b).map((p) => project(p, rig, lensOf(16 / 9))!);
    // baseline corners at the same screen height → reads level
    expect(c[0][1]).toBeCloseTo(c[1][1], 6);
    expect(c[2][1]).toBeCloseTo(c[3][1], 6);
    // head-on: left and right edges equally tall (no perspective keystone)
    expect(c[3][1] - c[0][1]).toBeCloseTo(c[2][1] - c[1][1], 6);
  });

  it('a whole line (incl. a 3D scatter) fits inside the margins at every aspect', () => {
    const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
    const texts = ['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'];
    for (const aspect of ASPECTS) {
      const lens = lensOf(aspect);
      for (const id of ['scatter-3d', 'trail']) {
        for (const seed of [1, 2, 3]) {
          const { words } = getLayout(id)!.place({
            words: texts.map((text, index) => ({ index, text, isHero: index === 2, emWidth: 0.6 * text.length })),
            heroIndex: 2, viewport: { width: 1000 * aspect, height: 1000 }, font, intensity: 0.8, section: 'chorus', seed,
            cameraMode: id === 'trail' ? 'track' : 'journey',
          });
          const boxes = words.map((p, i) => box({
            x: p.x, y: p.y, z: p.z ?? 0, rotZ: p.rotation ?? 0, rotY: p.rotY ?? 0, rotX: p.rotX ?? 0,
            width: 0.6 * texts[i].length * p.fontSize, height: 1.35 * p.fontSize,
          }));
          const rig = frameBoxes(boxes, lens);
          const e = screenExtent(boxes, rig, lens);
          expect(e.maxX).toBeLessThanOrEqual(LINE_MARGIN[0] + 1e-6);
          expect(e.minX).toBeGreaterThanOrEqual(-LINE_MARGIN[0] - 1e-6);
          expect(e.maxY).toBeLessThanOrEqual(LINE_MARGIN[1] + 1e-6);
          expect(e.minY).toBeGreaterThanOrEqual(-LINE_MARGIN[1] - 1e-6);
          // and actually uses the frame (tight on at least one axis)
          expect(Math.max(e.maxX, -e.minX) / LINE_MARGIN[0] > 0.99 || Math.max(e.maxY, -e.minY) / LINE_MARGIN[1] > 0.99).toBe(true);
        }
      }
    }
  });
});

describe('speed ramp ("velocity edit")', () => {
  it('starts at 0, ends at 1, monotonic and continuous, fast early, long slow tail', () => {
    expect(speedRamp(0)).toBe(0);
    expect(speedRamp(1)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 1000; i++) {
      const v = speedRamp(i / 1000);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v - prev).toBeLessThan(0.006);
      prev = v;
    }
    expect(speedRamp(0.5)).toBeGreaterThan(0.85); // most of the way by the middle…
    expect(speedRamp(0.8)).toBeLessThan(0.999); // …and still gliding in at the end
    // peak velocity right after the acceleration, small at the end
    expect(speedRampVelocity(0.22)).toBeCloseTo(RAMP_PEAK_VELOCITY, 1);
    expect(speedRampVelocity(0.95)).toBeLessThan(0.1 * RAMP_PEAK_VELOCITY);
  });
});

const lens = lensOf(16 / 9);
const FROM: Rig = { ...restRig(1374), cx: -600, cy: 200, cz: 0, dist: 500, roll: 0.2 };
const TO: Rig = { ...restRig(1374), cx: 900, cy: -300, cz: -800, dist: 420, yaw: 0.15, roll: -0.3 };
const cue = (id: string, progress: number, over: Partial<CameraCueState> = {}): CameraCueState => ({
  id, start: 10, duration: 1, progress, intensity: 0.8, sign: 1, seed: 7, big: false,
  focus: { mode: 'word', lineIndex: 0, wordIndex: 1 }, ...over,
});
function run(id: string, progress: number, over: Partial<CameraCueState> = {}, since = 10): Rig {
  const out = restRig(1);
  (getFocusMove(id) as TimedFocusMove).apply(FROM, TO, cue(id, progress, over), { time: 10 + progress, since, lens }, out);
  return out;
}
const rigClose = (a: Rig, b: Rig, eps = 1e-6) => {
  for (const k of ['cx', 'cy', 'cz', 'dist', 'yaw', 'pitch', 'roll', 'fov'] as const) expect(Math.abs(a[k] - b[k]), k).toBeLessThan(eps);
};

describe('focus moves', () => {
  const timed = listFocusMoves().filter((m) => getFocusMove(m.id)!.type === 'timed').map((m) => m.id);

  it('registers the six Stage 3b moves', () => {
    expect(listFocusMoves().map((m) => m.id)).toEqual(['track', 'fly-to', 'reveal', 'hold-push', 'hold-orbit', 'letter-snap']);
    expect(timed).toEqual(['fly-to', 'reveal', 'hold-push', 'hold-orbit', 'letter-snap']);
  });

  it('timed moves start exactly at `from`, end exactly on the target with no blur, and are pure', () => {
    for (const id of timed) {
      rigClose(run(id, 0, { rollDeg: 90 }), FROM);
      const end = run(id, 1, { rollDeg: 90 });
      rigClose(end, TO);
      expect([end.blurX, end.blurY, end.blurZoom]).toEqual([0, 0, 0]);
      expect(run(id, 0.4)).toEqual(run(id, 0.4));
    }
  });

  it('timed moves are continuous (letter-snap is a deliberate near-cut)', () => {
    for (const id of timed.filter((m) => m !== 'letter-snap')) {
      for (let p = 0; p < 1; p += 1 / 500) {
        const a = run(id, p, { rollDeg: 180 });
        const b = run(id, p + 1 / 500, { rollDeg: 180 });
        expect(Math.abs(a.roll - b.roll), `${id} roll @${p}`).toBeLessThan(0.08);
        expect(Math.abs(Math.log(a.dist / b.dist)), `${id} dist @${p}`).toBeLessThan(0.08);
        expect(Math.hypot(a.cx - b.cx, a.cy - b.cy), `${id} xy @${p}`).toBeLessThan(40);
      }
    }
  });

  it('fly-to arrives on time: fast in the middle, gliding in at the end, banks and blurs on the way', () => {
    const mid = run('fly-to', 0.3);
    const travel = Math.hypot(TO.cx - FROM.cx, TO.cy - FROM.cy);
    expect(Math.hypot(mid.cx - FROM.cx, mid.cy - FROM.cy) / travel).toBeGreaterThan(0.45);
    expect(mid.dist).toBeGreaterThan(lerpRig(FROM, TO, speedRamp(0.3)).dist); // pulls out mid-flight
    expect(Math.abs(mid.roll - lerpRig(FROM, TO, speedRamp(0.3)).roll)).toBeGreaterThan(0.05); // banks
    expect(Math.hypot(mid.blurX, mid.blurY)).toBeGreaterThan(0.1);
    const late = run('fly-to', 0.97);
    expect(Math.hypot(late.cx - TO.cx, late.cy - TO.cy) / travel).toBeLessThan(0.01);
  });

  it('reveal with a world turn rolls by rollDeg and comes back level', () => {
    const rolls = Array.from({ length: 101 }, (_, i) => run('reveal', i / 100, { rollDeg: 90 }).roll - lerpRig(FROM, TO, speedRamp(i / 100)).roll);
    expect(Math.max(...rolls)).toBeGreaterThan(80 * (Math.PI / 180));
    expect(rolls[100]).toBeCloseTo(0, 9);
  });

  it('hold-push dollies in over the hold (dolly zoom at high intensity) and releases', () => {
    const p = run('hold-push', 0.8, { intensity: 1 });
    expect(p.dist).toBeLessThan(TO.dist * 0.8);
    expect(p.fov).toBeGreaterThan(0);
    expect(run('hold-push', 0.8, { intensity: 0.3 }).fov).toBe(0);
  });

  it('hold-orbit stays readable: orbit capped at ORBIT_DEG[1]', () => {
    const max = Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(run('hold-orbit', i / 200, { intensity: 1 }).yaw - TO.yaw)));
    expect(max).toBeGreaterThan(20 * (Math.PI / 180));
    expect(max).toBeLessThanOrEqual(ORBIT_DEG[1] * (Math.PI / 180) + 1e-9);
  });

  it('letter-snap lands on the letter within ~90 ms of its unit time', () => {
    const out = restRig(1);
    (getFocusMove('letter-snap') as TimedFocusMove).apply(FROM, TO, cue('letter-snap', 0.5, { duration: 0.5 }), { time: 10.12, since: 10, lens }, out);
    expect(Math.hypot(out.cx - TO.cx, out.cy - TO.cy)).toBeLessThan(40); // only the micro shake left
  });

  it('track spring follows with a little overshoot and settles', () => {
    const x = rigToVec(FROM);
    const v = new Array(8).fill(0);
    const tv = rigToVec(TO);
    const params = (getFocusMove('track') as { spring: (c: CameraCueState, e: number) => { omega: number; zeta: number } }).spring(cue('track', 0.5), 0.5);
    let maxCx = -Infinity;
    for (let i = 0; i < 180; i++) { stepSpring(x, v, tv, params, 1 / 60); maxCx = Math.max(maxCx, x[0]); }
    const r = vecToRig(x, restRig(1));
    rigClose(r, TO, 1e-2);
    expect(maxCx).toBeGreaterThan(TO.cx); // lead-in overshoot
    expect(maxCx - TO.cx).toBeLessThan(0.08 * (TO.cx - FROM.cx));
  });
});

describe('local focus cue synthesis', () => {
  const words: LyricWord[] = [
    { text: 'WE', start: 10, end: 10.4, syllables: 1, quantizeShiftMs: 0, held: false },
    { text: 'ARE', start: 10.5, end: 11, syllables: 1, quantizeShiftMs: 0, held: false },
    { text: 'BURNING', start: 11.5, end: 13, syllables: 2, quantizeShiftMs: 0, held: true },
  ];
  const line = {
    lineIndex: 4, heroWordIndex: 2, phase: 'in', exitProgress: 0,
    line: { index: 4, text: 'WE ARE BURNING', start: 10, end: 14, words, groupId: 1, section: 'chorus' },
    plan: { variantSeed: 99, intensity: 0.8 },
    words: words.map((w, i) => ({ index: i, text: w.text, isHero: i === 2, appearTime: w.start - 0.045 })),
  } as unknown as DirectorLine;
  const at = (time: number, mode: 'track' | 'journey' | 'static', vocal: (i: number) => never | null = () => null) =>
    synthFocusCues({ line, mode, time, beatSec: 0.5, vocal });

  it('static: nothing', () => {
    expect(at(10.6, 'static')).toEqual([]);
  });

  it('track: follows the sung word, reveals the line at the end', () => {
    expect(at(10.2, 'track')[0]).toMatchObject({ id: 'track', focus: { mode: 'word', wordIndex: 0 } });
    expect(at(10.6, 'track')[0]).toMatchObject({ id: 'track', focus: { wordIndex: 1, prevWordIndex: 0 } });
    const rw = revealWindow(line, 0.5)!;
    expect(rw.start + rw.duration).toBeCloseTo(13.25, 9);
    expect(at(rw.start + 0.1, 'track')[0]).toMatchObject({ id: 'reveal', focus: { mode: 'line', lineIndex: 4 } });
    expect(at(rw.start + rw.duration + 0.1, 'track')).toEqual([]);
  });

  it('journey: flies into each word and arrives exactly when it is sung', () => {
    const fly = flightTime(words, 1, 0.5);
    const c = at(10.5 - fly / 2, 'journey')[0];
    expect(c).toMatchObject({ id: 'fly-to', focus: { wordIndex: 1, prevWordIndex: 0 } });
    expect(c.start + c.duration).toBeCloseTo(10.5, 9);
    expect(c.progress).toBeCloseTo(0.5, 6);
    expect(at(10.52, 'journey')[0]).toMatchObject({ id: 'track', focus: { wordIndex: 1 } });
  });

  it('vocal words get hold / letter cues', () => {
    const held = { style: 'held', strength: 0.4, progress: 0.3, unitIndex: 0, units: [{ text: 'BURNING', start: 11.5, end: 13 }], stretchRange: [1, 2], start: 11.5, end: 13 };
    const c = at(12, 'track', ((i: number) => (i === 2 ? held : null)) as never)[0];
    expect(c).toMatchObject({ id: 'hold-push', start: 11.5, duration: 1.5 });
    expect(letterCharIndex('L-O-V-E', 2, 4)).toBe(4);
    expect(letterCharIndex('LOVE', 1, 2)).toBe(3);
  });
});
