// cmap parser against the real bundled fonts + the cmap-based font lock.
import { describe, expect, it } from 'vitest';
import { rng } from '../../plan/seed';
import { STYLE_FAMILIES } from '../../plan/styleKit';
import { CodePointSet, FontParseError, findCmapTable, parseCmapTable, readFontCoverage } from './cmap';
import { createCmapCoverage, loadCmapCoverage } from './fontCoverage';
import { TYPE_SYSTEMS, resolveSystem, systemAvailable } from './typeSystem';
import { FONTS, availableFonts, getFontForSong, renderableText, setFontCoverage } from './fonts';

// the real font files from public/fonts/, inlined by Vite as data URLs
const FILES = import.meta.glob('../../../public/fonts/*.{ttf,otf}', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;
const file = (url: string): ArrayBuffer => {
  const dataUrl = FILES[`../../../public${url}`];
  if (!dataUrl) throw new Error(`no bundled font file ${url}`);
  return Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer;
};
const cp = (s: string) => s.codePointAt(0)!;

/** cmap format 4 subtable builder (one segment per [start, end, delta] + the 0xFFFF end segment). */
function format4(segs: [number, number, number][], rangeGlyphs?: { seg: number; glyphs: number[] }): DataView {
  const all = [...segs, [0xffff, 0xffff, 1] as [number, number, number]];
  const n = all.length;
  const glyphArr = rangeGlyphs?.glyphs ?? [];
  const subLen = 16 + n * 8 + glyphArr.length * 2;
  const buf = new ArrayBuffer(4 + 8 + subLen);
  const v = new DataView(buf);
  v.setUint16(2, 1); // one encoding record
  v.setUint16(4, 3); v.setUint16(6, 1); v.setUint32(8, 12); // (3,1) at offset 12
  const b = 12;
  v.setUint16(b, 4); v.setUint16(b + 2, subLen); v.setUint16(b + 6, n * 2);
  const endO = b + 14, startO = endO + n * 2 + 2, deltaO = startO + n * 2, rangeO = deltaO + n * 2, glyphO = rangeO + n * 2;
  all.forEach(([s, e, d], i) => {
    v.setUint16(endO + i * 2, e);
    v.setUint16(startO + i * 2, s);
    v.setInt16(deltaO + i * 2, d);
    if (rangeGlyphs?.seg === i) v.setUint16(rangeO + i * 2, glyphO - (rangeO + i * 2));
  });
  glyphArr.forEach((g, i) => v.setUint16(glyphO + i * 2, g));
  return v;
}

describe('cmap parser', () => {
  it('reads the bundled Anton: ASCII, Latin-1, Turkish letters, typographic punctuation', async () => {
    const set = await readFontCoverage(file('/fonts/Anton-Regular.ttf'));
    for (const ch of 'AZaz09!?\'"éÉüÜçÇğĞşŞıİ’“”…—') expect(set.has(cp(ch)), ch).toBe(true);
    expect(set.has(0x4e00)).toBe(false); // CJK
    expect(set.has(0x1f525)).toBe(false); // 🔥
    expect(set.size).toBeGreaterThan(500);
    // same as fontconfig's charset for the file (fc-query): 20-7e a0-181 186-18a …
    expect(set.ranges().slice(1, 4)).toEqual([[13, 13], [32, 126], [160, 385]]);
  });

  it('every bundled font parses and covers basic Latin + the Latin-1 letters (renderableText safe set)', async () => {
    for (const f of FONTS) {
      const set = await readFontCoverage(file(f.url));
      // % × ÷ are not in the safe set (Covered By Your Grace has no %, UnifrakturMaguntia no ÷)
      for (let c = 0x20; c <= 0x7e; c++) if (c !== 0x25) expect(set.has(c), `${f.id} U+${c.toString(16)}`).toBe(true);
      for (let c = 0xc0; c <= 0xff; c++) if (c !== 0xd7 && c !== 0xf7) expect(set.has(c), `${f.id} U+${c.toString(16)}`).toBe(true);
      for (let c = 0x41; c <= 0x5a; c++) expect(set.has(c), `${f.id} ${String.fromCharCode(c)}`).toBe(true);
      expect(set.has(cp("'"))).toBe(true);
    }
  });

  it('Titan One has no capital dotted İ (so it locks for Turkish lyrics)', async () => {
    const set = await readFontCoverage(file('/fonts/TitanOne-Regular.ttf'));
    expect(set.has(cp('İ'))).toBe(false);
    expect(set.has(cp('ı'))).toBe(true);
  });

  it('format 4: delta and idRangeOffset segments, glyph 0 does not count', () => {
    // 'A'..'C' → glyphs 1..3 via delta; 'a'..'c' via the glyph array, 'b' → .notdef
    const t = format4([[0x41, 0x43, 1 - 0x41], [0x61, 0x63, 0]], { seg: 1, glyphs: [4, 0, 6] });
    const set = parseCmapTable(t);
    expect(set.ranges()).toEqual([[0x41, 0x43], [0x61, 0x61], [0x63, 0x63]]);
  });

  it('format 12 groups (full Unicode), preferred over format 4', () => {
    const buf = new ArrayBuffer(4 + 16 + 16 + 2 * 12);
    const v = new DataView(buf);
    v.setUint16(2, 2);
    v.setUint16(4, 3); v.setUint16(6, 1); v.setUint32(8, 36); // (3,1) → points into the groups: reads as format 1, ignored
    v.setUint16(12, 3); v.setUint16(14, 10); v.setUint32(16, 20); // (3,10) → format 12
    v.setUint16(20, 12); v.setUint32(24, 16 + 2 * 12); v.setUint32(32, 2);
    v.setUint32(36, 0x1f600); v.setUint32(40, 0x1f64f); v.setUint32(44, 10); // group 1
    v.setUint32(48, 0x20); v.setUint32(52, 0x22); v.setUint32(56, 0); // group 2: 0x20 → .notdef
    const set = parseCmapTable(v);
    expect(set.has(0x1f600)).toBe(true);
    expect(set.has(0x1f64f)).toBe(true);
    expect(set.has(0x20)).toBe(false);
    expect(set.has(0x21)).toBe(true);
  });

  it('rejects non-fonts and WOFF2', () => {
    expect(() => findCmapTable(new TextEncoder().encode('hello world, not a font').buffer as ArrayBuffer)).toThrow(FontParseError);
    const w2 = new Uint8Array(48);
    w2.set([0x77, 0x4f, 0x46, 0x32]);
    expect(() => findCmapTable(w2.buffer)).toThrow(/WOFF2/);
  });

  it('CodePointSet merges ranges', () => {
    const s = CodePointSet.fromRanges([[10, 12], [1, 3], [4, 5], [11, 20]]);
    expect(s.ranges()).toEqual([[1, 5], [10, 20]]);
    expect(s.size).toBe(16);
    expect(s.has(0)).toBe(false);
    expect(s.has(5)).toBe(true);
    expect(s.has(9)).toBe(false);
  });
});

describe('font lock (cmap coverage)', () => {
  const load = () => loadCmapCoverage(FONTS, async (url) => file(url));

  it('locks a font that lacks a character of the lyrics, keeps the rest', async () => {
    const cov = await load();
    setFontCoverage(cov);
    try {
      const all = FONTS.map((f) => f.id);
      expect(availableFonts('We are burning through the night').map((f) => f.id)).toEqual(all);
      // Titan One has no İ; the others here no İ / ğ / ş
      const noTurkish = ['mr-dafoe', 'unifraktur', 'italiana', 'permanent-marker', 'sixtyfour', 'rye', 'rock-salt', 'homemade-apple', 'fredericka', 'yuji-boku', 'train-one'];
      expect(availableFonts('İstanbul geceleri').map((f) => f.id)).toEqual(all.filter((id) => id !== 'titan-one' && (!noTurkish.includes(id) || ['rock-salt', 'homemade-apple'].includes(id)))); // lowercase faces: the text has no other Turkish letter
      expect(availableFonts('güneş').map((f) => f.id)).toEqual(all.filter((id) => !noTurkish.includes(id)));
      for (let s = 0; s < 20; s++) expect(getFontForSong('İstanbul', rng(s)).id).not.toBe('titan-one');
      // nobody has CJK / emoji → everything locked → getFontForSong falls back to the first font
      expect(availableFonts('夜 night')).toEqual([]);
      expect(getFontForSong('夜 night', rng(1)).id).toBe(FONTS[0].id);
    } finally {
      setFontCoverage(null);
    }
  });

  it('Paket 12D: Turkish lyrics keep at least two type systems in every edit family', async () => {
    setFontCoverage(await load());
    try {
      const text = 'ğ ş ı İ ç ö ü Ğ Ş Ç Ö Ü';
      const left = TYPE_SYSTEMS.filter((s) => systemAvailable(resolveSystem(s)!, text));
      for (const fam of STYLE_FAMILIES) expect(left.filter((s) => s.families.includes(fam)).length, fam).toBeGreaterThanOrEqual(4);
      console.info(`Turkish: ${availableFonts(text).length}/${FONTS.length} faces, ${left.length}/${TYPE_SYSTEMS.length} systems;`, STYLE_FAMILIES.map((f) => `${f} ${left.filter((s) => s.families.includes(f)).length}`).join(', '), '| locked:', TYPE_SYSTEMS.filter((s) => !left.includes(s)).map((s) => s.id).join(' '));
    } finally {
      setFontCoverage(null);
    }
  });

  it('typographic punctuation does not lock; it is substituted only when missing', () => {
    const font = FONTS[0];
    const cov = createCmapCoverage(new Map([[font.id, CodePointSet.fromRanges([[0x20, 0x7e]])]]));
    expect(cov.supports(font, 'DON’T…')).toBe(true);
    expect(cov.supports(font, 'GÜNEŞ')).toBe(false);
    expect(renderableText(font, 'DON’T STOP… “NOW” — GÜNEŞ 夜!', cov)).toBe('DON\'T STOP... "NOW" - GUNES !');
    expect(renderableText(font, 'ışık', cov)).toBe('isik');
  });

  it('an unreadable font is locked, and text is untouched without coverage', async () => {
    const cov = await loadCmapCoverage(FONTS.slice(0, 1), async () => new ArrayBuffer(4));
    expect(cov.supports(FONTS[0], 'A')).toBe(false);
    // without per-character coverage only the safe Latin range passes (no troika CDN fallback)
    expect(renderableText(FONTS[0], 'DON’T 夜 ÇA', { supports: () => true })).toBe("DON'T  ÇA");
  });
});
