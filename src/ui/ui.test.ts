import { describe, expect, it } from 'vitest';
import { resolveLang, translate } from './i18n';
import {
  accentFromPalette, contrast, deriveNotices, filterPacks, fold, formatOffset, GLASS, matchShortcut, moveFocus, NEUTRAL_ACCENT,
  cleanPalette, type KeyLike, type NoticeInput, type RGB,
} from './logic';
import { BUILT_IN_PACKS } from '../style/packs';

describe('i18n', () => {
  it('resolves the system language', () => {
    expect(resolveLang('system', 'tr-TR')).toBe('tr');
    expect(resolveLang('system', 'en-US')).toBe('en');
    expect(resolveLang('system', 'de-DE')).toBe('en');
    expect(resolveLang('system', undefined)).toBe('en');
    expect(resolveLang('en', 'tr-TR')).toBe('en');
    expect(resolveLang('tr', 'en-US')).toBe('tr');
  });
  it('falls back to English, then to the key', () => {
    expect(translate('tr', 'stage.packs')).toBe('Paketler');
    expect(translate('en', 'stage.packs')).toBe('Packs');
    expect(translate('tr', 'no.such.key')).toBe('no.such.key');
    expect(translate('en', 'toast.offset', { ms: '+50 ms' })).toBe('Lyrics offset +50 ms');
    expect(translate('en', 'toast.offset')).toBe('Lyrics offset {ms}');
  });
});

describe('pack filter', () => {
  it('matches names in both languages, diacritic-insensitive', () => {
    expect(fold('Rüya Işık')).toBe('ruya isik');
    expect(filterPacks(BUILT_IN_PACKS, 'ruya').map((p) => p.id)).toContain('family-dreamy');
    expect(filterPacks(BUILT_IN_PACKS, 'dreamy').map((p) => p.id)).toContain('family-dreamy');
    expect(filterPacks(BUILT_IN_PACKS, '')).toHaveLength(BUILT_IN_PACKS.length);
    expect(filterPacks(BUILT_IN_PACKS, 'zzzz')).toHaveLength(0);
  });
  it('every query word must match; extra search text counts', () => {
    const r = filterPacks(BUILT_IN_PACKS, 'chrome light');
    expect(r.map((p) => p.id)).toEqual(['sig-chrome']);
    const byScene = filterPacks(BUILT_IN_PACKS, 'risograph', (p) => (Array.isArray(p.profile.scenes) && p.profile.scenes.includes('riso') ? 'Risograph' : ''));
    expect(byScene.length).toBeGreaterThan(0);
  });
});

describe('grid keyboard', () => {
  // two rows: [0 big][1][2] / [3][4][5]
  const boxes = [
    { x: 0, y: 0, w: 200, h: 100 }, { x: 210, y: 0, w: 100, h: 100 }, { x: 320, y: 0, w: 100, h: 100 },
    { x: 0, y: 120, w: 100, h: 100 }, { x: 110, y: 120, w: 100, h: 100 }, { x: 220, y: 120, w: 100, h: 100 },
  ];
  it('left / right walk the reading order and stop at the ends', () => {
    expect(moveFocus(boxes, 0, 'left')).toBe(0);
    expect(moveFocus(boxes, 2, 'right')).toBe(3);
    expect(moveFocus(boxes, 5, 'right')).toBe(5);
  });
  it('up / down pick the nearest column in the next row', () => {
    expect(moveFocus(boxes, 1, 'down')).toBe(5);
    expect(moveFocus(boxes, 0, 'down')).toBe(3);
    expect(moveFocus(boxes, 4, 'up')).toBe(0);
    expect(moveFocus(boxes, 0, 'up')).toBe(0);
    expect(moveFocus([], 0, 'down')).toBe(-1);
  });
});

describe('shortcuts', () => {
  const k = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
  it('⌘K / ⌘, even while typing', () => {
    expect(matchShortcut(k('k', { metaKey: true }), false)).toBe('packs');
    expect(matchShortcut(k('k', { metaKey: true }), true)).toBe('packs');
    expect(matchShortcut(k(',', { metaKey: true }), false)).toBe('settings');
  });
  it('⌥ offset keys, not while typing', () => {
    expect(matchShortcut(k('ArrowLeft', { altKey: true }), false)).toBe('offset-earlier');
    expect(matchShortcut(k('ArrowRight', { altKey: true }), false)).toBe('offset-later');
    expect(matchShortcut(k('º', { altKey: true, code: 'Digit0' }), false)).toBe('offset-reset');
    expect(matchShortcut(k('ArrowLeft', { altKey: true }), true)).toBeNull();
  });
  it('never steals the bare keys used elsewhere', () => {
    for (const key of ['d', 'p', 'k', 'i', 'f', 'F', 'Escape', ' ', 'ArrowLeft', 'ArrowRight', 'r', 'R', '0']) {
      expect(matchShortcut(k(key), false), key).toBeNull();
    }
  });
  it('formats the offset in ms', () => {
    expect(formatOffset(0)).toBe('±0 ms');
    expect(formatOffset(50)).toBe('+50 ms');
    expect(formatOffset(-150)).toBe('−150 ms');
  });
});

describe('accent', () => {
  it('stays readable on the dark glass', () => {
    const dark: Record<string, RGB> = { hero: [0.25, 0.05, 0.08], accent: [0.2, 0.1, 0.4], glow: [0.1, 0.1, 0.1] };
    const a = accentFromPalette(dark);
    expect(contrast(a, GLASS)).toBeGreaterThanOrEqual(4.5);
    expect(a[0]).toBeGreaterThan(a[1]); // keeps its hue (red-ish)
  });
  it('a colourless palette gives the neutral accent, never an invented colour', () => {
    expect(accentFromPalette({ hero: [0.8, 0.8, 0.8], accent: [0.5, 0.5, 0.5] })).toEqual(NEUTRAL_ACCENT);
    expect(accentFromPalette(null)).toEqual(NEUTRAL_ACCENT);
  });
});

describe('notices', () => {
  const base: NoticeInput = { isDemo: false, hasTrack: true, playing: true, lyrics: 'synced', silentPlaySec: 0, lyricsAgeSec: 10 };
  it('nothing playing', () => {
    expect(deriveNotices({ ...base, hasTrack: false }).nothingPlaying).toBe(true);
    expect(deriveNotices({ ...base, hasTrack: false }).lyricsKey).toBeNull();
  });
  it('no signal only after ~6 s of silent playback, never in the demo or paused', () => {
    expect(deriveNotices({ ...base, silentPlaySec: 3 }).noSignal).toBe(false);
    expect(deriveNotices({ ...base, silentPlaySec: 7 }).noSignal).toBe(true);
    expect(deriveNotices({ ...base, silentPlaySec: 7, isDemo: true }).noSignal).toBe(false);
    expect(deriveNotices({ ...base, silentPlaySec: 7, playing: false }).noSignal).toBe(false);
  });
  it('lyrics states speak quietly; short lookups stay silent', () => {
    expect(deriveNotices({ ...base, lyrics: 'not-found' }).lyricsKey).toBe('state.lyrics.notFound');
    expect(deriveNotices({ ...base, lyrics: 'error' }).lyricsKey).toBe('state.lyrics.error');
    expect(deriveNotices({ ...base, lyrics: 'instrumental' }).lyricsKey).toBe('state.lyrics.instrumental');
    expect(deriveNotices({ ...base, lyrics: 'loading', lyricsAgeSec: 0.5 }).lyricsKey).toBeNull();
    expect(deriveNotices({ ...base, lyrics: 'loading', lyricsAgeSec: 3 }).lyricsKey).toBe('state.lyrics.loading');
    expect(deriveNotices(base).lyricsKey).toBeNull();
  });
});

describe('own colours', () => {
  it('custom palettes keep up to 3 valid hex colours', () => {
    expect(cleanPalette(['#FF0000', 'nope', '#00ff00', '#0000ff', '#ffffff'])).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    expect(cleanPalette([])).toBeNull();
  });
});
