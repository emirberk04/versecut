import { describe, expect, it } from 'vitest';
import { BUILT_IN_PACKS } from '../style/packs';
import { IDLE_AUTO, dayIndex, fixedPicture, idlePackId } from './idle';
import { DESKTOP, idleWanted, renderMode, wallpaperPresent, WINDOW_STATE } from './renderMode';

const find = (id: string) => BUILT_IN_PACKS.find((p) => p.id === id);

describe('idle pack', () => {
  it('every automatic choice is a built-in single picture', () => {
    for (const id of IDLE_AUTO) expect(fixedPicture(find(id)), id).toBe(true);
  });
  it('a chosen single-picture pack wins, else the songs pack, else the day decides', () => {
    expect(idlePackId('sig-marquee', 'auto', find, 0)).toBe('sig-marquee');
    expect(idlePackId('auto', 'sig-printshop', find, 0)).toBe('sig-printshop');
    // Auto (no fixed picture) and an unknown choice fall back to the daily rotation
    expect(idlePackId('auto', 'auto', find, 0)).toBe(IDLE_AUTO[0]);
    expect(idlePackId('nope', 'auto', find, 1)).toBe(IDLE_AUTO[1]);
    expect(idlePackId('auto', 'auto', find, IDLE_AUTO.length)).toBe(IDLE_AUTO[0]);
    expect(idlePackId('auto', 'auto', find, -1)).toBe(IDLE_AUTO[IDLE_AUTO.length - 1]);
  });
  it('the day changes at local midnight', () => {
    const a = dayIndex(new Date(2026, 11, 13, 0, 1));
    expect(dayIndex(new Date(2026, 11, 13, 23, 59))).toBe(a);
    expect(dayIndex(new Date(2026, 11, 14, 0, 1))).toBe(a + 1);
  });
});

describe('idle picture rules', () => {
  const wall = { ...WINDOW_STATE, surface: 'wallpaper' as const, shown: true };
  it('only on the desktop, without a playing song, and not when off', () => {
    expect(idleWanted('animate', true, false, false, 0)).toBe(true);
    expect(idleWanted('animate', false, false, false, 0)).toBe(false);
    expect(idleWanted('animate', true, true, true, 99)).toBe(false);
    expect(idleWanted('off', true, false, false, 99)).toBe(false);
    // a paused song keeps its frame a moment first
    expect(idleWanted('still', true, true, false, DESKTOP.idleAfterPauseSec - 1)).toBe(false);
    expect(idleWanted('still', true, true, false, DESKTOP.idleAfterPauseSec)).toBe(true);
  });
  it('moves at the idle rate, slows when covered, holds when paused, stops like the song does', () => {
    expect(renderMode(wall, false, 0, 'animate')).toBe('idle');
    expect(renderMode(wall, false, 1, 'animate')).toBe('low');
    expect(renderMode(wall, false, 2, 'animate')).toBe('stop');
    expect(renderMode({ ...wall, fullscreen: true }, false, 0, 'animate')).toBe('stop');
    expect(renderMode(wall, false, 0, 'still')).toBe('still');
    expect(renderMode(wall, false, 0, null)).toBe('still');
  });
  it('with an idle picture the wallpaper never leaves', () => {
    expect(wallpaperPresent(false, false, 999, 'animate')).toBe(true);
    expect(wallpaperPresent(false, false, 999, 'still')).toBe(true);
    expect(wallpaperPresent(false, false, 999, 'off')).toBe(false);
  });
});
