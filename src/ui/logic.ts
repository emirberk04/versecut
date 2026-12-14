// Pure parts of the interface (unit-tested in ui.test.ts): pack filtering, grid keyboard
// movement, the song-driven accent colour, empty / error state derivation, shortcut matching,
// pool editing.
import { PLATFORM, type Platform } from '../core/platform';
import type { Pack } from '../style/profile';
import type { Lang } from './i18n';

// ---- text matching -------------------------------------------------------------------------

/** lower-case, strip diacritics, dotless ı → i (so "ruya" finds "Rüya", "isik" finds "Işık") */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('en')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/**
 * Packs whose name / tagline (both languages) or extra search words contain every query word.
 * Empty query = all, order kept.
 */
export function filterPacks(packs: Pack[], query: string, extra: (p: Pack) => string = () => ''): Pack[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return packs;
  return packs.filter((p) => {
    const hay = fold([p.name.en, p.name.tr, p.tagline.en, p.tagline.tr, extra(p)].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

// ---- grid keyboard -------------------------------------------------------------------------

export interface Box { x: number; y: number; w: number; h: number }
export type Dir = 'left' | 'right' | 'up' | 'down';

/**
 * Next focused item in a visual grid of boxes (any sizes, reading order).
 * left/right walk the reading order; up/down jump to the nearest row above / below and pick
 * the box whose horizontal centre is closest. Stays put at the edges.
 */
export function moveFocus(boxes: Box[], index: number, dir: Dir): number {
  const n = boxes.length;
  if (!n) return -1;
  if (index < 0 || index >= n) return 0;
  if (dir === 'left') return Math.max(0, index - 1);
  if (dir === 'right') return Math.min(n - 1, index + 1);
  const cur = boxes[index];
  const cx = cur.x + cur.w / 2;
  const cy = cur.y + cur.h / 2;
  let best = index;
  let bestScore = Infinity;
  for (let i = 0; i < n; i++) {
    if (i === index) continue;
    const b = boxes[i];
    const by = b.y + b.h / 2;
    const ok = dir === 'down' ? b.y >= cur.y + cur.h - 1 || by > cy + cur.h / 2 : b.y + b.h <= cur.y + 1 || by < cy - cur.h / 2;
    if (!ok) continue;
    const dy = Math.abs(by - cy);
    const dx = Math.abs(b.x + b.w / 2 - cx);
    const score = dy * 4 + dx; // nearest row first, then nearest column
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

// ---- colour ---------------------------------------------------------------------------------

export type RGB = [number, number, number];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function saturation([r, g, b]: RGB): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx <= 0 ? 0 : (mx - mn) / mx;
}

/** the glass the accent sits on: #0B0B0C under a 70 % dark frosted panel ≈ this */
export const GLASS: RGB = [0.09, 0.09, 0.1];
export const NEUTRAL_ACCENT: RGB = [0.92, 0.9, 0.86];

/**
 * The interface accent from the song's live palette: the most saturated of hero / accent /
 * glow, lifted towards white until it reads (≥ 4.5:1) on the dark glass. A colourless palette
 * gives a warm off-white (no colour is invented).
 */
export function accentFromPalette(roles: Partial<Record<string, RGB>> | null | undefined, bg: RGB = GLASS): RGB {
  const cands = (['hero', 'accent', 'glow'] as const).map((k) => roles?.[k]).filter((c): c is RGB => !!c && c.every(Number.isFinite));
  if (!cands.length) return NEUTRAL_ACCENT;
  const pick = cands.reduce((a, b) => (saturation(b) > saturation(a) + 0.05 ? b : a));
  if (saturation(pick) < 0.12) return NEUTRAL_ACCENT;
  let c: RGB = [...pick] as RGB;
  for (let i = 0; i < 24 && contrast(c, bg) < 4.5; i++) c = c.map((v) => v + (1 - v) * 0.12) as RGB;
  return c.map((v) => Math.min(1, Math.max(0, v))) as RGB;
}

/** ease a colour towards a target (k = share per step) */
export function easeColor(from: RGB, to: RGB, k: number): RGB {
  return from.map((v, i) => v + (to[i] - v) * k) as RGB;
}

export const toCss = (c: RGB, a = 1): string =>
  a >= 1 ? `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})` : `rgb(${c.map((v) => Math.round(v * 255)).join(' ')} / ${a})`;

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** black or white ink, whichever reads better on a background */
export function inkOn(bg: RGB): RGB {
  return contrast([1, 1, 1], bg) >= contrast([0.06, 0.06, 0.06], bg) ? [1, 1, 1] : [0.06, 0.06, 0.06];
}

// ---- empty / error states -----------------------------------------------------------------

export type LyricsStatus = 'none' | 'loading' | 'synced' | 'unsynced' | 'instrumental' | 'not-found' | 'error';

export interface NoticeInput {
  isDemo: boolean;
  hasTrack: boolean;
  playing: boolean;
  lyrics: LyricsStatus;
  /** seconds the track has been playing without any audio signal (0 when signal is present) */
  silentPlaySec: number;
  /** seconds since the lyrics status last changed */
  lyricsAgeSec: number;
}

export interface Notices {
  /** the big centred "play something" message */
  nothingPlaying: boolean;
  /** the gentle audio-setup hint */
  noSignal: boolean;
  /** a quiet line about the lyrics (string key), null = nothing to say */
  lyricsKey: 'state.lyrics.loading' | 'state.lyrics.notFound' | 'state.lyrics.unsynced' | 'state.lyrics.instrumental' | 'state.lyrics.error' | null;
}

export const NO_SIGNAL_SEC = 6;
/** lyrics lookups shorter than this don't flash a "finding lyrics" line */
export const LOADING_QUIET_SEC = 1.5;

export function deriveNotices(s: NoticeInput): Notices {
  const nothingPlaying = !s.hasTrack;
  const noSignal = !s.isDemo && s.hasTrack && s.playing && s.silentPlaySec >= NO_SIGNAL_SEC;
  let lyricsKey: Notices['lyricsKey'] = null;
  if (s.hasTrack) {
    switch (s.lyrics) {
      case 'loading': lyricsKey = s.lyricsAgeSec >= LOADING_QUIET_SEC ? 'state.lyrics.loading' : null; break;
      case 'not-found': lyricsKey = 'state.lyrics.notFound'; break;
      case 'unsynced': lyricsKey = 'state.lyrics.unsynced'; break;
      case 'instrumental': lyricsKey = 'state.lyrics.instrumental'; break;
      case 'error': lyricsKey = 'state.lyrics.error'; break;
      default: lyricsKey = null;
    }
  }
  return { nothingPlaying, noSignal, lyricsKey };
}

// ---- shortcuts ------------------------------------------------------------------------------

export type ShortcutAction = 'packs' | 'settings' | 'export' | 'offset-earlier' | 'offset-later' | 'offset-reset';

export interface KeyLike { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }

/**
 * App shortcuts the interface owns. Bare keys used elsewhere (d, p, k, i, f, Esc, Space, ←/→, R)
 * are never matched here. ⌥ shortcuts use `code` (⌥0 types "º" on a Mac keyboard).
 */
export function matchShortcut(e: KeyLike, typing: boolean, platform: Platform = PLATFORM): ShortcutAction | null {
  // the app's command key: ⌘ on the Mac, Ctrl on Windows
  const command = platform === 'windows' ? e.ctrlKey && !e.metaKey : e.metaKey && !e.ctrlKey;
  if (command && !e.altKey) {
    if (e.key === 'k' || e.key === 'K' || e.code === 'KeyK') return 'packs';
    if (e.key === ',' || e.code === 'Comma') return 'settings';
    if (!e.shiftKey && (e.key === 'e' || e.key === 'E' || e.code === 'KeyE')) return 'export';
    return null;
  }
  if (typing) return null;
  if (e.altKey && !e.metaKey && !e.ctrlKey) {
    if (e.key === 'ArrowLeft') return 'offset-earlier';
    if (e.key === 'ArrowRight') return 'offset-later';
    if (e.code === 'Digit0' || e.key === '0') return 'offset-reset';
  }
  return null;
}

export const OFFSET_STEP_MS = 50;

export function formatOffset(ms: number): string {
  if (!ms) return '±0 ms';
  return `${ms > 0 ? '+' : '−'}${Math.abs(Math.round(ms))} ms`;
}

// ---- colours ----------------------------------------------------------------------------------

/** up to 3 custom colours; null when the list is not a valid palette */
export function cleanPalette(colors: string[]): string[] | null {
  const ok = colors.map((c) => c.trim().toLowerCase()).filter((c) => /^#[0-9a-f]{6}$/.test(c)).slice(0, 3);
  return ok.length ? ok : null;
}

export function songTitle(lang: Lang, title: string | undefined): string {
  return title && title.trim() ? title : lang === 'tr' ? 'Adsız' : 'Untitled';
}
