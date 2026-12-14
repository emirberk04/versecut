import { describe, expect, it } from 'vitest';
import { QualityController } from '../stage/QualityController';
import { LADDER } from '../stage/quality';
import { liveQuality } from '../stage/qualityState';
import type { DirectorFrame } from '../core/types';
import {
  DEFAULT_SHELL_SETTINGS, DESKTOP, WINDOW_STATE, coverBand, desktopCalm, parked, parseRenderMode, renderMode, wallpaperPresent,
  type CoverBand, type DesktopState,
} from './renderMode';

const wall = (over: Partial<DesktopState> = {}): DesktopState => ({ ...WINDOW_STATE, surface: 'wallpaper', shown: true, ...over });

describe('cover band', () => {
  it('rises at the enter thresholds and falls only below the leave thresholds', () => {
    expect(coverBand(0.3, 0)).toBe(0);
    expect(coverBand(DESKTOP.lowEnter - 0.01, 0)).toBe(0);
    expect(coverBand(DESKTOP.lowEnter, 0)).toBe(1);
    expect(coverBand(DESKTOP.lowLeave + 0.01, 1)).toBe(1);
    expect(coverBand(DESKTOP.lowLeave - 0.01, 1)).toBe(0);
    expect(coverBand(DESKTOP.stopEnter, 1)).toBe(2);
    expect(coverBand(DESKTOP.stopLeave + 0.01, 2)).toBe(2);
    expect(coverBand(DESKTOP.stopLeave - 0.01, 2)).toBe(1);
    expect(coverBand(0.1, 2)).toBe(0);
    expect(coverBand(NaN, 0)).toBe(0);
  });

  it('does not flap while a window is dragged around a threshold', () => {
    let band: CoverBand = 0;
    let changes = 0;
    for (let i = 0; i < 200; i++) {
      const c = 0.56 + 0.05 * Math.sin(i); // 0.51 … 0.61 around lowEnter
      const next = coverBand(c, band);
      if (next !== band) changes++;
      band = next;
    }
    expect(changes).toBeLessThanOrEqual(1);
  });
});

describe('render mode', () => {
  it('leaves the main window alone', () => {
    expect(renderMode(WINDOW_STATE, true, 0)).toBe('normal');
    expect(renderMode(WINDOW_STATE, false, 2)).toBe('normal');
  });
  it('draws nothing when there is no surface', () => {
    expect(renderMode({ ...WINDOW_STATE, surface: 'none' }, true, 0)).toBe('stop');
  });
  it('runs in sight, slows down when mostly covered, stops when covered', () => {
    expect(renderMode(wall(), true, 0)).toBe('run');
    expect(renderMode(wall(), true, 1)).toBe('low');
    expect(renderMode(wall(), true, 2)).toBe('stop');
  });
  it('stops under a fullscreen window, a locked screen, a sleeping display, a hidden wallpaper', () => {
    expect(renderMode(wall({ fullscreen: true }), true, 0)).toBe('stop');
    expect(renderMode(wall({ locked: true }), true, 0)).toBe('stop');
    expect(renderMode(wall({ asleep: true }), true, 0)).toBe('stop');
    expect(renderMode(wall({ shown: false }), true, 0)).toBe('stop');
  });
  it('holds a still frame while paused', () => {
    expect(renderMode(wall(), false, 0)).toBe('still');
    expect(renderMode(wall(), false, 1)).toBe('still');
    expect(parked('still') && parked('stop')).toBe(true);
    expect(parked('run') || parked('low') || parked('normal')).toBe(false);
  });
  it('parses the debug flag', () => {
    expect(parseRenderMode('low')).toBe('low');
    expect(parseRenderMode('fast')).toBeNull();
    expect(parseRenderMode(null)).toBeNull();
  });
});

describe('presence and calm', () => {
  it('is on the desktop while playing, for a while after a pause, briefly with no track', () => {
    expect(wallpaperPresent(true, true, 1e9)).toBe(true);
    expect(wallpaperPresent(true, false, DESKTOP.idleHideSec - 1)).toBe(true);
    expect(wallpaperPresent(true, false, DESKTOP.idleHideSec + 1)).toBe(false);
    expect(wallpaperPresent(false, false, DESKTOP.goneHideSec - 1)).toBe(true);
    expect(wallpaperPresent(false, false, DESKTOP.goneHideSec + 1)).toBe(false);
    // a song that never played in this launch shows nothing
    expect(wallpaperPresent(true, false, Infinity)).toBe(false);
  });
  it('forces calm only on the desktop and only while the setting is on (the default)', () => {
    expect(DEFAULT_SHELL_SETTINGS.calm).toBe(true);
    expect(desktopCalm(DEFAULT_SHELL_SETTINGS, wall())).toBe(true);
    expect(desktopCalm(DEFAULT_SHELL_SETTINGS, WINDOW_STATE)).toBe(false);
    expect(desktopCalm({ ...DEFAULT_SHELL_SETTINGS, calm: false }, wall())).toBe(false);
  });
});

describe('quality cap', () => {
  const frame = { lines: [{}], section: 'verse', jumped: false } as unknown as DirectorFrame;
  it('applies at the next frame, holds the governor, and lifts back to the governor level', () => {
    const q = new QualityController('auto');
    expect(liveQuality.level).toBe(0);
    q.setCap(DESKTOP.lowLevel);
    expect(q.frame(1000, frame)).toBe(true); // no wait for a breath
    expect(liveQuality.level).toBe(DESKTOP.lowLevel);
    expect(liveQuality.settings).toBe(LADDER[DESKTOP.lowLevel]);
    // slow frames while capped are not load: the governor's own level does not move, no probe is asked
    for (let i = 1; i <= 120; i++) q.frame(1000 + i * 83, frame);
    expect(q.state.level).toBe(0);
    expect(q.probing).toBe(false);
    q.setCap(null);
    expect(q.frame(20000, frame)).toBe(true);
    expect(liveQuality.level).toBe(0);
  });
  it('never raises the quality above the governor / a fixed tier', () => {
    const q = new QualityController('low');
    const fixed = liveQuality.level;
    q.setCap(2);
    q.frame(1000, frame);
    expect(liveQuality.level).toBe(fixed);
    q.setCap(null);
  });
});
