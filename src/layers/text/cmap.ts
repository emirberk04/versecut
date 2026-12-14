// Minimal OpenType / TrueType `cmap` reader: which Unicode code points does a font map to a
// real glyph? Used for font locking (CLAUDE.md §1 "Fontlar"). Pure, no DOM — runs in tests.
//
// Supported: sfnt containers (TrueType 0x00010000 / 'true', CFF 'OTTO'), the first font of a
// collection ('ttcf'), and WOFF 1 (its zlib-compressed tables are inflated asynchronously
// with the platform's DecompressionStream).
// Subtables: format 4 (BMP, segment mapping), 12 (full Unicode, groups) and the trivial
// formats 0 / 6 — together that is every Unicode cmap Google Fonts ships. Code points that
// map to glyph 0 (.notdef) do not count.

/** Sorted, non-overlapping, inclusive code point ranges. */
export class CodePointSet {
  private readonly starts: Uint32Array;
  private readonly ends: Uint32Array;

  private constructor(starts: Uint32Array, ends: Uint32Array) {
    this.starts = starts;
    this.ends = ends;
  }

  /** Build from ranges in any order (overlaps / adjacency are merged). */
  static fromRanges(ranges: Iterable<readonly [number, number]>): CodePointSet {
    const sorted = [...ranges].filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0]);
    const s: number[] = [];
    const e: number[] = [];
    for (const [a, b] of sorted) {
      const n = e.length;
      if (n && a <= e[n - 1] + 1) e[n - 1] = Math.max(e[n - 1], b);
      else { s.push(a); e.push(b); }
    }
    return new CodePointSet(Uint32Array.from(s), Uint32Array.from(e));
  }

  has(cp: number): boolean {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp < this.starts[mid]) hi = mid - 1;
      else if (cp > this.ends[mid]) lo = mid + 1;
      else return true;
    }
    return false;
  }

  /** number of code points */
  get size(): number {
    let n = 0;
    for (let i = 0; i < this.starts.length; i++) n += this.ends[i] - this.starts[i] + 1;
    return n;
  }

  ranges(): [number, number][] {
    return [...this.starts].map((s, i) => [s, this.ends[i]]);
  }
}

export class FontParseError extends Error {}

const tag = (v: DataView, o: number) =>
  String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

/** Where the `cmap` table is: raw bytes, or zlib data still to be inflated (WOFF). */
export type CmapLocation = { view: DataView } | { zlib: Uint8Array };

/** Find the `cmap` table of a font file (TTF / OTF / TTC / WOFF). */
export function findCmapTable(buf: ArrayBuffer): CmapLocation {
  const v = new DataView(buf);
  if (buf.byteLength < 12) throw new FontParseError('file too short');
  let sig = tag(v, 0);
  let base = 0;
  if (sig === 'ttcf') {
    base = v.getUint32(12); // first font of the collection
    sig = tag(v, base);
  }
  if (sig === 'wOFF') {
    const numTables = v.getUint16(12);
    for (let i = 0; i < numTables; i++) {
      const r = 44 + i * 20;
      if (tag(v, r) !== 'cmap') continue;
      const offset = v.getUint32(r + 4);
      const compLength = v.getUint32(r + 8);
      const origLength = v.getUint32(r + 12);
      if (compLength === origLength) return { view: new DataView(buf, offset, compLength) };
      return { zlib: new Uint8Array(buf, offset, compLength) };
    }
    throw new FontParseError('no cmap table');
  }
  if (sig === 'wOF2') throw new FontParseError('WOFF2 is not supported (troika cannot read it either)');
  if (sig !== 'OTTO' && sig !== 'true' && v.getUint32(base) !== 0x00010000) throw new FontParseError(`not a font (${sig})`);
  const numTables = v.getUint16(base + 4);
  for (let i = 0; i < numTables; i++) {
    const r = base + 12 + i * 16;
    if (tag(v, r) === 'cmap') return { view: new DataView(buf, v.getUint32(r + 8), v.getUint32(r + 12)) };
  }
  throw new FontParseError('no cmap table');
}

/** Rank of an encoding record — higher is better; 0 = not a Unicode subtable. */
function rank(platform: number, encoding: number, format: number): number {
  const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
  if (!unicode) return 0;
  if (format === 12) return 3;
  if (format === 4) return 2;
  if (format === 0 || format === 6) return 1;
  return 0;
}

/** Parse a `cmap` table into the set of code points that map to a real glyph. */
export function parseCmapTable(t: DataView): CodePointSet {
  const n = t.getUint16(2);
  let best = -1;
  let bestRank = 0;
  for (let i = 0; i < n; i++) {
    const r = 4 + i * 8;
    const offset = t.getUint32(r + 4);
    if (offset + 2 > t.byteLength) continue;
    const k = rank(t.getUint16(r), t.getUint16(r + 2), t.getUint16(offset));
    if (k > bestRank) { bestRank = k; best = offset; }
  }
  if (best < 0) throw new FontParseError('no Unicode cmap subtable (format 0 / 4 / 6 / 12)');
  const format = t.getUint16(best);
  const ranges: [number, number][] = [];
  // collapse single code points into runs while scanning
  let runStart = -1;
  let runEnd = -2;
  const add = (cp: number) => {
    if (cp === runEnd + 1) { runEnd = cp; return; }
    if (runStart >= 0) ranges.push([runStart, runEnd]);
    runStart = runEnd = cp;
  };

  if (format === 0) {
    for (let c = 0; c < 256; c++) if (t.getUint8(best + 6 + c) !== 0) add(c);
  } else if (format === 6) {
    const first = t.getUint16(best + 6);
    const count = t.getUint16(best + 8);
    for (let i = 0; i < count; i++) if (t.getUint16(best + 10 + i * 2) !== 0) add(first + i);
  } else if (format === 4) {
    const segCount = t.getUint16(best + 6) / 2;
    const endO = best + 14;
    const startO = endO + segCount * 2 + 2;
    const deltaO = startO + segCount * 2;
    const rangeO = deltaO + segCount * 2;
    for (let s = 0; s < segCount; s++) {
      const end = t.getUint16(endO + s * 2);
      const start = t.getUint16(startO + s * 2);
      const delta = t.getInt16(deltaO + s * 2);
      const ro = t.getUint16(rangeO + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let glyph: number;
        if (ro === 0) glyph = (c + delta) & 0xffff;
        else {
          // idRangeOffset is relative to its own position in the idRangeOffset array
          const at = rangeO + s * 2 + ro + (c - start) * 2;
          if (at + 2 > t.byteLength) break;
          glyph = t.getUint16(at);
          if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
        }
        if (glyph !== 0) add(c);
      }
    }
  } else if (format === 12) {
    const groups = t.getUint32(best + 12);
    for (let g = 0; g < groups; g++) {
      const o = best + 16 + g * 12;
      let start = t.getUint32(o);
      const end = t.getUint32(o + 4);
      const glyph = t.getUint32(o + 8);
      if (glyph === 0) start++; // the first code point maps to .notdef
      if (end >= start) {
        if (runStart >= 0) ranges.push([runStart, runEnd]);
        runStart = -1; runEnd = -2;
        ranges.push([start, end]);
      }
    }
  }
  if (runStart >= 0) ranges.push([runStart, runEnd]);
  return CodePointSet.fromRanges(ranges);
}

/** Code points a font file can render. */
export async function readFontCoverage(buf: ArrayBuffer): Promise<CodePointSet> {
  const loc = findCmapTable(buf);
  if ('view' in loc) return parseCmapTable(loc.view);
  const stream = new Blob([loc.zlib as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'));
  return parseCmapTable(new DataView(await new Response(stream).arrayBuffer()));
}
