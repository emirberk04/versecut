// cmap-based FontCoverage (CLAUDE.md §1 font locking): every font file is fetched once, its
// `cmap` parsed (./cmap.ts) and cached as a code point set. A font that cannot draw some
// character of a song's lyrics is locked out of that song's pool (fonts.ts availableFonts).
//
// A font whose file cannot be loaded or parsed is locked for every song (troika could not use
// it either). Typographic punctuation with an ASCII stand-in does not lock (see fonts.ts).
import { CodePointSet, readFontCoverage } from './cmap';
import { lyricScript, type Script } from '../../core/text/script';
import { FONTS, fontsFor, PUNCTUATION_SUBSTITUTES, setFontCoverage, type FontCoverage, type FontEntry } from './fonts';

export type FontFetcher = (url: string) => Promise<ArrayBuffer>;

const defaultFetch: FontFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.arrayBuffer();
};

/** Coverage from already parsed code point sets, by font id (missing / null = unreadable → locked). */
export function createCmapCoverage(sets: ReadonlyMap<string, CodePointSet | null>): FontCoverage {
  const hasChar = (font: FontEntry, ch: string): boolean => {
    const set = sets.get(font.id);
    const cp = ch.codePointAt(0);
    return !!set && cp !== undefined && set.has(cp);
  };
  return {
    hasChar,
    supports(font, text) {
      if (!sets.get(font.id)) return false;
      for (const ch of text) {
        if (/[\s\p{Cf}]/u.test(ch) || hasChar(font, ch)) continue; // joiners / direction marks draw nothing
        const sub = PUNCTUATION_SUBSTITUTES[ch];
        if (sub && [...sub].every((c) => hasChar(font, c))) continue;
        return false;
      }
      return true;
    },
  };
}

/** Fetch + parse the cmap of every font (in parallel) into `into`. */
async function readSets(fonts: readonly FontEntry[], fetchFont: FontFetcher, into: Map<string, CodePointSet | null>): Promise<void> {
  await Promise.all(fonts.filter((f) => !into.has(f.id)).map(async (f) => {
    try {
      into.set(f.id, await readFontCoverage(await fetchFont(f.url)));
    } catch (e) {
      console.warn(`[fonts] cannot read the cmap of "${f.id}" (${f.url}); the font is locked:`, (e as Error).message);
      into.set(f.id, null);
    }
  }));
}

export async function loadCmapCoverage(fonts: readonly FontEntry[] = FONTS, fetchFont: FontFetcher = defaultFetch): Promise<FontCoverage> {
  const sets = new Map<string, CodePointSet | null>();
  await readSets(fonts, fetchFont, sets);
  return createCmapCoverage(sets);
}

const loaded = new Map<string, CodePointSet | null>();
const installing = new Map<Script, Promise<void>>();

/**
 * Load the cmap coverage of the faces these lyrics may use and install it with
 * setFontCoverage(): the Latin set once, the (large) faces of another script only when a song
 * in that script comes. Safe to call many times; resolves when the lock is active (never rejects).
 */
export function ensureFontCoverage(lyricsText = ''): Promise<void> {
  const script = lyricScript(lyricsText);
  let p = installing.get(script);
  if (!p) {
    p = readSets(fontsFor(script), defaultFetch, loaded).then(() => setFontCoverage(createCmapCoverage(loaded)), (e) => {
      console.warn('[fonts] font coverage unavailable, fonts are not locked:', e);
    });
    installing.set(script, p);
  }
  return p;
}
