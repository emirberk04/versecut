// Font manager:
//   • FONTS            — entries from src/data/fonts.json (files live in public/fonts/, TTF/OTF/WOFF;
//                        troika cannot read WOFF2);
//   • getFontForSong() — seeded pick among the fonts that can render every character of the lyrics;
//   • FontCoverage     — "can this font render this text?" (CLAUDE.md §1 font locking). The real
//                        implementation reads each font's `cmap` (fontCoverage.ts); TextLayer
//                        installs it with ensureFontCoverage() before it picks a song's font.
//   • renderableText() — what is handed to troika: characters the font lacks are replaced
//                        (’ → ', é → e …) or dropped, so troika never falls back to its CDN
//                        font (unicode-font-resolver) — the cmap lock is the only font choice.
//
// Typographic punctuation (’ “ ” … – —) does not lock a font when its ASCII stand-in exists:
// it is substituted at render time. Letters (ğ ş ı İ é …) always lock.
import data from '../../data/fonts.json';
import intl from '../../data/fonts.intl.json';
import { songLower, songUpper } from '../../core/text/language';
import type { Script } from '../../core/text/script';
import type { StyleFamily } from '../../plan/styleKit';

export type FontTransform = 'uppercase' | 'lowercase' | 'none';
export type FontRole = 'primary' | 'accent' | 'detail';

export interface FontEntry {
  id: string;
  family: string;
  /** URL of a TTF / OTF / WOFF file (served from public/fonts/) */
  url: string;
  license: string;
  licenseFile?: string;
  /** mood / style tags for the later "look → font family" choice */
  tags: string[];
  /** how lyrics are cased in this font (a type system role may override it) */
  transform?: FontTransform;
  /** selection weight, default 1 */
  weight?: number;
  /** Stage 6: edit families (src/plan/styleKit.ts) the face belongs to */
  families?: StyleFamily[];
  /** Stage 6: roles the face is approved for in a type system (./typeSystem.ts) */
  roles?: FontRole[];
  /**
   * Stage 6: optical size correction when mixed with other faces (× the normalised size,
   * default 1). Tuned by eye on a specimen sheet: light scripts and blackletters get > 1 (which
   * also lifts the ascent limit), wide black faces < 1. Kept within 0.9 … 1.2.
   */
  optical?: number;
  /** glyph texture size for faces with hairlines or hatching (default 64; a power of two) */
  sdf?: number;
  /** fonts.intl.json: the scripts the face is for (never used, nor loaded, for a Latin song) */
  script?: Script[];
}

export interface FontCoverage {
  /** true when `font` has a glyph for every character of `text` (whitespace excluded) */
  supports(font: FontEntry, text: string): boolean;
  /** per character, when known (enables substitution in renderableText) */
  hasChar?(font: FontEntry, char: string): boolean;
}

/** ASCII stand-ins for typographic punctuation: used at render time, and they keep a font unlocked. */
export const PUNCTUATION_SUBSTITUTES: Readonly<Record<string, string>> = {
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u2032': "'", '\u00b4': "'", '`': "'",
  '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2033': '"', '\u00ab': '"', '\u00bb': '"',
  '\u2026': '...', '\u2013': '-', '\u2014': '-', '\u2012': '-', '\u2010': '-', '\u2011': '-', '\u2212': '-',
};

/** Characters every bundled face draws (checked in stage6.test.ts against the real cmaps). */
const SAFE_CHAR = /^[\x20-\x24\x26-\x7e\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff]$/u; // no % × ÷

export const FONTS: readonly FontEntry[] = (data as unknown as { fonts: FontEntry[] }).fonts;

/** Faces for lyrics in other scripts: loaded and offered only for a song written in them. */
export const INTL_FONTS: readonly FontEntry[] = (intl as unknown as { fonts: FontEntry[] }).fonts;

/** Every face a song in `script` may use. */
export function fontsFor(script: Script): readonly FontEntry[] {
  return script === 'latin' ? FONTS : [...FONTS, ...INTL_FONTS.filter((f) => f.script?.includes(script))];
}

const SUPPORT_ALL: FontCoverage = { supports: () => true };
let coverage: FontCoverage = SUPPORT_ALL;

/** Install a coverage implementation; null restores "every font supports everything". */
export function setFontCoverage(impl: FontCoverage | null): void {
  coverage = impl ?? SUPPORT_ALL;
}

export function getFontCoverage(): FontCoverage {
  return coverage;
}

/**
 * `text` (already display-cased) with every character the font cannot draw replaced by a
 * stand-in it can draw (punctuation substitutes, then the base letter without accents), or
 * dropped. While coverage is unknown only SAFE_CHAR characters pass.
 */
export function renderableText(font: FontEntry, text: string, cov: FontCoverage = coverage): string {
  // Without per-character coverage (cmap not read / unreadable) only the basic Latin + Latin-1
  // range every bundled face covers may reach troika: a missing glyph would make troika fetch a
  // fallback font from its CDN, and the runtime makes no network calls but LRCLIB.
  const has = cov.hasChar?.bind(cov) ?? ((_f: FontEntry, ch: string) => SAFE_CHAR.test(ch));
  let out = '';
  for (const ch of text) {
    if (/\s/.test(ch) || has(font, ch)) { out += ch; continue; }
    const sub = PUNCTUATION_SUBSTITUTES[ch];
    if (sub && [...sub].every((c) => has(font, c))) { out += sub; continue; }
    const base = ch === '\u0131' ? 'i' : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base && base !== ch && [...base].every((c) => has(font, c))) { out += base; continue; }
    // dropped: the font has nothing close enough
  }
  return out;
}

/** `text` in a case transform ("İ" lowercases to a plain "i", not to i + a combining dot few faces carry). */
export function applyCase(text: string, transform: FontTransform | undefined): string {
  return transform === 'uppercase' ? songUpper(text) : transform === 'lowercase' ? songLower(text) : text;
}

/** Text as it will be drawn with `font` (its own case transform applied). */
export function displayText(font: FontEntry, text: string): string {
  return applyCase(text, font.transform);
}

export function getFont(id: string, fonts: readonly FontEntry[] = FONTS): FontEntry | undefined {
  return fonts.find((f) => f.id === id);
}

/** Distinct non-space characters of a text, sorted (for preloading and coverage checks). */
export function uniqueChars(text: string): string {
  return [...new Set(text.replace(/\s+/g, ''))].sort().join('');
}

/**
 * Fonts that are NOT locked for these lyrics. The check covers both cases when the font may
 * be drawn in another case by a type system role (an uppercase face used lowercase…).
 */
export function availableFonts(lyricsText: string, fonts: readonly FontEntry[] = FONTS, transforms?: readonly FontTransform[]): FontEntry[] {
  return fonts.filter((f) => isFontAvailable(f, lyricsText, transforms));
}

/** One font's cmap lock for these lyrics, in its own case (and `transforms` when given). */
export function isFontAvailable(font: FontEntry, lyricsText: string, transforms?: readonly FontTransform[]): boolean {
  const cases = transforms?.length ? transforms : [font.transform];
  return cases.every((t) => coverage.supports(font, uniqueChars(applyCase(lyricsText, t))));
}

/**
 * The font of a song: weighted, seeded pick among the fonts not locked for its lyrics.
 * Falls back to the first font when every font is locked (better some fallback glyphs than no text).
 */
export function getFontForSong(lyricsText: string, random: () => number, fonts: readonly FontEntry[] = FONTS): FontEntry {
  if (fonts.length === 0) throw new Error('no fonts configured');
  const pool = availableFonts(lyricsText, fonts);
  if (pool.length === 0) return fonts[0];
  let total = 0;
  for (const f of pool) total += f.weight ?? 1;
  let r = random() * total;
  for (const f of pool) {
    r -= f.weight ?? 1;
    if (r < 0) return f;
  }
  return pool[pool.length - 1];
}
