// Camera move library + composition: pure, rest at the cue edges, amplitudes capped, trauma² law.
import { describe, expect, it } from 'vitest';
import type { BeatState, CameraCueState } from '../../core/types';
import { CAMERA_CAPS, capCameraPose, composeCamera, type CameraComposeInput } from './compose';
import { forcedCue } from './forced';
import { getCameraMove, listCameraMoves, zeroPose, type CameraMoveMeta, type CameraPose } from './moves';
import { STYLE_FAMILIES } from '../../plan/styleKit';
import { ARC_MAX } from './moves/arc';
import { BOOM_MAX } from './moves/boom';
import { DOLLY_ZOOM_FOV_MAX, dollyCompensation } from './moves/dollyZoom';
import { DRIFT_MAX } from './moves/drift';
import { DUTCH_MAX, DUTCH_MIN } from './moves/dutchIn';
import { RACK_MAX } from './moves/rackFocus';
import { STEP_ZOOM_MAX, stepZoomShape } from './moves/stepZoom';
import { CRASH_ZOOM_MAX } from './moves/crashZoom';
import { ROLL_MAX, ROLL_MIN, rollShape } from './moves/roll';
import { ZOOM_PUNCH_MAX, ZOOM_PUNCH_MIN } from './moves/zoomPunch';
import { SHAKE_MAX_ROLL, SHAKE_MAX_XY, applyTraumaShake, shakeAmplitude } from './shake';

const beat: BeatState = { bpm: 120, beatSec: 0.5, confidence: 1, locked: true, phase: 0, index: 0, pulse: 0 };
const cue = (id: string, progress: number, over: Partial<CameraCueState> = {}): CameraCueState => ({
  id, start: 10, duration: 2, progress, intensity: 0.7, sign: 1, seed: 5, big: false, ...over,
});
const evalMove = (id: string, progress: number, over: Partial<CameraCueState> = {}, time = 11): CameraPose => {
  const p = zeroPose();
  getCameraMove(id)!.apply(p, cue(id, progress, over), { time, beat });
  return p;
};
const isRest = (p: CameraPose) => Object.values(p).every((v) => Math.abs(v) < 1e-9);
const ids = () => listCameraMoves().map((m) => m.id);

describe('camera move library', () => {
  it('has the Stage 3, Stage 6 and package 11C moves, each tagged with edit families', () => {
    expect(ids()).toEqual([
      'handheld', 'zoom-punch', 'push-in', 'pull-back', 'crash-zoom', 'whip-pan', 'roll',
      'arc', 'drift', 'boom', 'dolly-zoom', 'step-zoom', 'dutch-in', 'rack-focus',
      'snap-zoom', 'fisheye-push', 'wide-reveal', 'ascension', 'carousel', 'split-diopter', 'overhead', 'oner',
    ]);
    for (const m of listCameraMoves()) {
      const fam = (m.meta as CameraMoveMeta).families;
      expect(fam.length, m.id).toBeGreaterThan(0);
      for (const f of fam) expect(STYLE_FAMILIES).toContain(f);
    }
  });

  it('every move is pure and at rest at progress 0 and 1', () => {
    for (const id of ids()) {
      for (const p of [0.05, 0.13, 0.37, 0.5, 0.51, 0.8, 0.97]) {
        expect(evalMove(id, p, { intensity: 0.9, sign: -1 })).toEqual(evalMove(id, p, { intensity: 0.9, sign: -1 }));
      }
      expect(isRest(evalMove(id, 0)), `${id} @0`).toBe(true);
      expect(isRest(evalMove(id, 1)), `${id} @1`).toBe(true);
    }
  });

  it('moves are continuous (no pops) except the whip-pan cut at 0.5', () => {
    for (const id of ids()) {
      const step = 1 / 400;
      for (let p = 0; p < 1; p += step) {
        if (id === 'whip-pan' && Math.abs(p - 0.5) < step * 1.5) continue;
        const a = evalMove(id, p, { intensity: 1 }, 11);
        const b = evalMove(id, p + step, { intensity: 1 }, 11);
        // the crash-zoom slam is meant to be violent (~0.2 zoom in ~120 ms), still without a jump
        // step-zoom snaps each step in ~12 % of a beat (a deliberate cut-like zoom)
        expect(Math.abs(a.zoom - b.zoom), `${id} zoom @${p}`).toBeLessThan(id === 'crash-zoom' || id === 'step-zoom' ? 0.04 : 0.02);
        expect(Math.abs(a.orbitYaw - b.orbitYaw), `${id} orbitYaw @${p}`).toBeLessThan(0.01);
        expect(Math.abs(a.orbitPitch - b.orbitPitch), `${id} orbitPitch @${p}`).toBeLessThan(0.01);
        expect(Math.abs(a.defocus - b.defocus), `${id} defocus @${p}`).toBeLessThan(0.03);
        expect(Math.abs(a.roll - b.roll), `${id} roll @${p}`).toBeLessThan(0.02);
        expect(Math.abs(a.x - b.x), `${id} x @${p}`).toBeLessThan(40);
      }
    }
  });

  it('zoom punch peaks between 3 and 8 % depending on intensity', () => {
    const peak = (i: number) => Math.max(...Array.from({ length: 200 }, (_, k) => evalMove('zoom-punch', k / 200, { intensity: i }).zoom));
    expect(peak(0)).toBeCloseTo(ZOOM_PUNCH_MIN, 2);
    expect(peak(1)).toBeCloseTo(ZOOM_PUNCH_MAX, 2);
    expect(peak(1)).toBeLessThanOrEqual(ZOOM_PUNCH_MAX + 1e-9);
  });

  it('crash zoom anticipates (pulls back first), then slams in with overshoot', () => {
    expect(evalMove('crash-zoom', 0.08, { intensity: 1 }).zoom).toBeLessThan(0);
    const peak = Math.max(...Array.from({ length: 400 }, (_, k) => evalMove('crash-zoom', k / 400, { intensity: 1 }).zoom));
    expect(peak).toBeGreaterThan(CRASH_ZOOM_MAX); // overshoot
    expect(peak).toBeLessThan(CRASH_ZOOM_MAX * 1.35);
    expect(evalMove('crash-zoom', 0.18, { intensity: 1 }).blurZoom).toBeGreaterThan(0);
  });

  it('roll tilts 10–20°, overshoots past 0 and settles', () => {
    expect(rollShape(0.3)).toBeCloseTo(1, 5);
    expect(Math.min(...Array.from({ length: 100 }, (_, k) => rollShape(0.3 + (0.7 * k) / 100)))).toBeLessThan(0);
    expect(evalMove('roll', 0.3, { intensity: 0 }).roll).toBeCloseTo(ROLL_MIN, 5);
    expect(evalMove('roll', 0.3, { intensity: 1, sign: -1 }).roll).toBeCloseTo(-ROLL_MAX, 5);
  });

  it('whip pan streaks in its direction, blur peaks around the cut', () => {
    const before = evalMove('whip-pan', 0.49, { sign: 1 });
    const after = evalMove('whip-pan', 0.51, { sign: 1 });
    expect(before.x).toBeGreaterThan(0);
    expect(after.x).toBeLessThan(0);
    expect(before.blurX).toBeGreaterThan(0.5);
    expect(evalMove('whip-pan', 0.49, { sign: -1 }).blurX).toBeLessThan(-0.5);
    expect(Math.abs(evalMove('whip-pan', 0.1).blurX)).toBeLessThan(0.1);
  });

  it('handheld is subtle and fades in at the cue start', () => {
    for (let t = 0; t < 30; t += 0.37) {
      const p = evalMove('handheld', 0.5, { intensity: 1, duration: 100 }, t);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(9);
      expect(Math.abs(p.roll)).toBeLessThan(0.011);
    }
    expect(isRest(evalMove('handheld', 0, { intensity: 1, duration: 100 }))).toBe(true);
  });
});

describe('trauma shake', () => {
  it('amplitude = trauma²', () => {
    expect(shakeAmplitude(0)).toBe(0);
    expect(shakeAmplitude(0.5)).toBeCloseTo(0.25);
    expect(shakeAmplitude(1)).toBe(1);
    expect(shakeAmplitude(2)).toBe(1);
    // the offset itself scales with trauma² (same noise sample)
    const at = (tr: number) => { const p = zeroPose(); applyTraumaShake(p, tr, 3.21, 7); return p; };
    const full = at(1);
    const half = at(0.5);
    expect(half.x).toBeCloseTo(full.x * 0.25, 9);
    expect(half.roll).toBeCloseTo(full.roll * 0.25, 9);
  });

  it('is capped and smooth (noise, not jitter)', () => {
    let prev = at(0);
    function at(t: number) { const p = zeroPose(); applyTraumaShake(p, 1, t, 3); return p; }
    for (let t = 0; t < 5; t += 1 / 240) {
      const p = at(t);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(SHAKE_MAX_XY);
      expect(Math.abs(p.roll)).toBeLessThanOrEqual(SHAKE_MAX_ROLL);
      expect(Math.abs(p.x - prev.x)).toBeLessThan(SHAKE_MAX_XY * 0.5);
      prev = p;
    }
  });
});

describe('composeCamera', () => {
  const input = (over: Partial<CameraComposeInput> = {}): CameraComposeInput => ({
    cues: [], time: 12.3, beat, trauma: 0, seed: 42, handheld: 0, viewWidth: 1778, viewHeight: 1000, ...over,
  });

  it('is the rest pose with nothing going on', () => {
    expect(isRest(composeCamera(input()))).toBe(true);
  });

  it('sums cues additively and is deterministic', () => {
    const a = composeCamera(input({ cues: [cue('zoom-punch', 0.1), cue('push-in', 0.5)] }));
    const punch = evalMove('zoom-punch', 0.1).zoom;
    const push = evalMove('push-in', 0.5).zoom;
    expect(a.zoom).toBeCloseTo(punch + push, 9);
    expect(composeCamera(input({ cues: [cue('zoom-punch', 0.1), cue('push-in', 0.5)], handheld: 0.6, trauma: 0.8 })))
      .toEqual(composeCamera(input({ cues: [cue('zoom-punch', 0.1), cue('push-in', 0.5)], handheld: 0.6, trauma: 0.8 })));
  });

  it('caps everything, whatever the cues pile up to', () => {
    const many = ['crash-zoom', 'zoom-punch', 'push-in', 'roll', 'roll'].map((id) => cue(id, 0.3, { intensity: 1 }));
    for (let t = 0; t < 4; t += 0.05) {
      const p = composeCamera(input({ cues: many, trauma: 1, handheld: 1, time: t }));
      expect(p.zoom).toBeLessThanOrEqual(CAMERA_CAPS.zoomIn);
      expect(Math.abs(p.roll)).toBeLessThanOrEqual(CAMERA_CAPS.roll);
      // drift limited to the safe margin (no blur here)
      expect(Math.abs(p.x)).toBeLessThanOrEqual(CAMERA_CAPS.drift * 1000 + 1e-9);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(CAMERA_CAPS.drift * 1000 + 1e-9);
    }
    const nan = capCameraPose({ ...zeroPose(), x: NaN, zoom: Infinity }, 1778, 1000);
    expect(nan.x).toBe(0);
    expect(nan.zoom).toBe(0);
  });

  it('lets a smeared whip travel far, but not a sharp frame', () => {
    const whip = composeCamera(input({ cues: [cue('whip-pan', 0.45, { intensity: 1 })] }));
    expect(Math.abs(whip.x)).toBeGreaterThan(CAMERA_CAPS.drift * 1000);
  });

  it('adds the implicit handheld only without a handheld cue', () => {
    const implicit = composeCamera(input({ handheld: 0.8 }));
    expect(isRest(implicit)).toBe(false);
    const explicit = composeCamera(input({ handheld: 0.8, cues: [cue('handheld', 0.5, { intensity: 0, duration: 100 })] }));
    expect(isRest(explicit)).toBe(true);
  });
});

describe('debug forced cue', () => {
  it('repeats on the beat grid and alternates direction', () => {
    const a = forcedCue('whip-pan', 0.1, { ...beat, index: 0, phase: 0.2 })!;
    expect(a.id).toBe('whip-pan');
    expect(a.progress).toBeGreaterThanOrEqual(0);
    expect(forcedCue('nope', 1, beat)).toBeNull();
    const punch = forcedCue('zoom-punch', 5.25, { ...beat, index: 10, phase: 0.5 })!;
    expect(punch.progress).toBeCloseTo(0.5, 5);
  });
});

describe('Stage 6 camera moves', () => {
  const peak = (id: string, key: keyof CameraPose, over: Partial<CameraCueState> = {}) =>
    Math.max(...Array.from({ length: 400 }, (_, k) => Math.abs(evalMove(id, k / 400, { intensity: 1, ...over })[key])));

  it('arc and boom orbit the position (not the lens) within their amplitudes, both directions', () => {
    expect(peak('arc', 'orbitYaw')).toBeCloseTo(ARC_MAX, 3);
    expect(evalMove('arc', 0.5, { sign: -1 }).orbitYaw).toBeLessThan(0);
    expect(peak('boom', 'orbitPitch')).toBeCloseTo(BOOM_MAX, 3);
    // sign +1 = crane down onto the line: the camera starts ABOVE (negative orbit pitch)
    expect(evalMove('boom', 0.35, { sign: 1 }).orbitPitch).toBeLessThan(0);
    expect(evalMove('boom', 0.35, { sign: -1 }).orbitPitch).toBeGreaterThan(0);
    for (const id of ['arc', 'boom']) { expect(peak(id, 'rotX')).toBe(0); expect(peak(id, 'rotY')).toBe(0); }
  });

  it('drift slides one way and stays inside the lateral drift cap', () => {
    expect(peak('drift', 'x')).toBeLessThanOrEqual(DRIFT_MAX + 1e-9);
    expect(DRIFT_MAX).toBeLessThanOrEqual(CAMERA_CAPS.drift * 1000);
    expect(evalMove('drift', 0.6, { sign: 1 }).x).toBeGreaterThan(0);
    expect(evalMove('drift', 0.6, { sign: -1 }).x).toBeLessThan(0);
  });

  it('dolly zoom: the lens swings while the dolly holds the text size (± a small felt growth)', () => {
    for (const sign of [1, -1]) {
      const p = evalMove('dolly-zoom', 0.8 - 1e-6, { intensity: 1, sign });
      expect(Math.abs(p.fov)).toBeGreaterThan(3);
      expect(Math.abs(p.fov)).toBeLessThanOrEqual(DOLLY_ZOOM_FOV_MAX + 1e-9);
      // net magnification of the text plane: dolly × lens
      const t0 = Math.tan((40 * Math.PI) / 360);
      const t1 = Math.tan(((40 + p.fov) * Math.PI) / 360);
      const net = (1 + p.zoom) * (t0 / t1);
      expect(net).toBeGreaterThan(1);
      expect(net).toBeLessThan(1.04);
      // the summed pose stays inside the caps
      const capped = capCameraPose({ ...p }, 1778, 1000);
      expect(capped.fov).toBeCloseTo(p.fov, 9);
    }
    expect(dollyCompensation(40, 0)).toBe(0);
    expect(dollyCompensation(40, 6)).toBeGreaterThan(0.15);
  });

  it('step zoom climbs one step per beat, holds between steps and releases at the end', () => {
    const n = 4;
    const at = (beat: number) => stepZoomShape(((beat / n) * 0.85), n);
    expect(at(0.9)).toBeCloseTo(0.25, 2);
    expect(at(1.9)).toBeCloseTo(0.5, 2);
    expect(at(2.9)).toBeCloseTo(0.75, 2);
    expect(at(3.9)).toBeCloseTo(1, 2);
    expect(at(1.5)).toBeCloseTo(at(1.9), 2); // a hold, not a ramp
    expect(stepZoomShape(0.999, n)).toBeLessThan(0.05); // snaps back right at the end (expo in)
    expect(peak('step-zoom', 'zoom')).toBeLessThanOrEqual(STEP_ZOOM_MAX + 1e-9);
  });

  it('dutch-in snaps to a held cant of 4–8° and levels out', () => {
    expect(evalMove('dutch-in', 0.5, { intensity: 0 }).roll).toBeCloseTo(DUTCH_MIN, 6);
    expect(evalMove('dutch-in', 0.5, { intensity: 1, sign: -1 }).roll).toBeCloseTo(-DUTCH_MAX, 6);
    expect(evalMove('dutch-in', 0.3).roll).toBeCloseTo(evalMove('dutch-in', 0.7).roll, 9);
  });

  it('rack focus defocuses only around the middle of the cue (the line change)', () => {
    expect(peak('rack-focus', 'defocus')).toBeCloseTo(RACK_MAX, 2);
    expect(evalMove('rack-focus', 0.05, { intensity: 1 }).defocus).toBeLessThan(0.05);
    expect(evalMove('rack-focus', 0.97, { intensity: 1 }).defocus).toBeLessThan(0.01);
  });

  it('the new channels are capped in compose', () => {
    const p = capCameraPose({ ...zeroPose(), orbitYaw: 1, orbitPitch: -1, defocus: 3, fov: 30 }, 1778, 1000);
    expect(p.orbitYaw).toBe(CAMERA_CAPS.orbitYaw);
    expect(p.orbitPitch).toBe(-CAMERA_CAPS.orbitPitch);
    expect(p.defocus).toBe(1);
    expect(p.fov).toBe(CAMERA_CAPS.fov);
  });

  it('&cam= forces every new move as a repeating cue', () => {
    for (const id of ['arc', 'drift', 'boom', 'dolly-zoom', 'step-zoom', 'dutch-in', 'rack-focus']) {
      const c = forcedCue(id, 3.1, beat);
      expect(c, id).not.toBeNull();
    }
  });
});
