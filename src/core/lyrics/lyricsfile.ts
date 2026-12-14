// LRCLIB "lyricsfile" (YAML) with real word timings. Tokens without a trailing
// space are syllable fragments and are merged into the following token; the fragments are
// kept on the word as `syllableTimes` (melisma / spelled / held detection, src/plan/vocal.ts).

import { parse } from 'yaml';
import type { LyricWord } from '../types';
import { segmentToken } from '../text/script';

interface LfWord { text: string; start_ms: number; end_ms?: number }
type NormToken = Required<LfWord> & { implied: boolean };
interface LfLine { text: string; start_ms: number; end_ms: number; words?: LfWord[] }

/** A sung token never rings on longer than this past its start when the file gives no end. */
const MAX_IMPLIED_TOKEN_MS = 4000;

/**
 * Many LRCLIB lyricsfiles give only `start_ms` per word. Fill missing / broken ends:
 * end = next token's start (capped, so a pause before the next word isn't sung), and the
 * last token runs to the line's end.
 */
export function normalizeTokens(tokens: LfWord[], lineEndMs: number): NormToken[] {
  const valid = tokens.filter((t) => Number.isFinite(Number(t.start_ms)));
  return valid.map((t, i) => {
    const start = Number(t.start_ms);
    const next = i + 1 < valid.length ? Number(valid[i + 1].start_ms) : null;
    let end = Number(t.end_ms);
    const implied = !Number.isFinite(end) || end <= start;
    if (implied) {
      if (next !== null) end = Math.min(next, start + MAX_IMPLIED_TOKEN_MS);
      else end = Number.isFinite(lineEndMs) && lineEndMs > start ? lineEndMs : start + 400;
    }
    return { text: String(t.text ?? ''), start_ms: start, end_ms: Math.max(end, start + 1), implied };
  });
}
interface LyricsFile { version?: string; lines?: LfLine[] }

export interface WordSyncedLine {
  text: string;
  start: number;
  end: number;
  words: LyricWord[];
}

function mergeFragments(tokens: NormToken[]): LyricWord[] {
  const out: LyricWord[] = [];
  let cur: { text: string; start: number; end: number; syl: number; implied: boolean; frags: NonNullable<LyricWord['syllableTimes']> } | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const raw = String(t.text ?? '');
    if (!cur) cur = { text: '', start: t.start_ms / 1000, end: t.end_ms / 1000, syl: 0, implied: false, frags: [] };
    cur.text += raw;
    cur.end = t.end_ms / 1000;
    cur.implied = t.implied; // the word's end is its last token's end
    cur.syl++;
    if (raw.trim()) cur.frags.push({ text: raw.trim(), start: t.start_ms / 1000, end: t.end_ms / 1000 });
    const last = i === tokens.length - 1;
    if (/\s$/.test(raw) || last) {
      const text = cur.text.trim();
      if (text) {
        out.push({
          text,
          start: cur.start,
          end: cur.end,
          syllables: cur.syl,
          quantizeShiftMs: 0,
          held: false,
          syllableTimes: cur.frags,
          ...(cur.implied ? { endImplied: true } : {}),
        });
      }
      cur = null;
    }
  }
  return out;
}

/**
 * Japanese, Chinese and Thai lines have no spaces, so a whole line arrives as one "word" made
 * of timed fragments: cut it into words, each starting with the fragment its first sign is in.
 */
export function segmentWord(w: LyricWord): LyricWord[] {
  const parts = segmentToken(w.text);
  if (parts.length < 2) return [w];
  // time at every character border, linear inside a fragment
  const frags = w.syllableTimes?.length ? w.syllableTimes : [{ text: w.text, start: w.start, end: w.end }];
  const total = frags.reduce((n, f) => n + Math.max(1, f.text.length), 0);
  const len = w.text.replace(/\s+/g, '').length;
  const timeAt = (pos: number): number => {
    let left = (pos / Math.max(1, len)) * total;
    for (const f of frags) {
      const n = Math.max(1, f.text.length);
      if (left < n) return f.start + (f.end - f.start) * (left / n);
      left -= n;
    }
    return w.end;
  };
  const out: LyricWord[] = [];
  let at = 0;
  parts.forEach((text, i) => {
    const start = i === 0 ? w.start : timeAt(at);
    at += text.length;
    const last = i === parts.length - 1;
    const end = last ? w.end : Math.max(start + 0.02, timeAt(at));
    const own = frags.filter((f) => f.start >= start - 1e-6 && f.start < end - 1e-6);
    out.push({
      text, start, end, syllables: Math.max(1, own.length), quantizeShiftMs: 0, held: false,
      ...(own.length ? { syllableTimes: own } : {}),
      ...(last && w.endImplied ? { endImplied: true } : {}),
    });
  });
  return out;
}

/** Returns null if the file can't be parsed or has no word timings. */
export function parseLyricsFile(src: string): WordSyncedLine[] | null {
  let doc: LyricsFile;
  try {
    doc = parse(src) as LyricsFile;
  } catch {
    return null;
  }
  if (!doc?.lines?.length) return null;
  const lines: WordSyncedLine[] = doc.lines.map((l) => ({
    text: String(l.text ?? '').replace(/\s+/g, ' ').trim(),
    start: l.start_ms / 1000,
    end: l.end_ms / 1000,
    words: l.words?.length ? mergeFragments(normalizeTokens(l.words, Number(l.end_ms))).flatMap(segmentWord) : [],
  }));
  if (!lines.some((l) => l.words.length)) return null;
  // Mark a held last word: notably longer than the line's average word.
  for (const l of lines) {
    const w = l.words;
    if (w.length < 2) continue;
    const avg = (w[w.length - 1].start - w[0].start) / (w.length - 1);
    const lastDur = w[w.length - 1].end - w[w.length - 1].start;
    if (lastDur > Math.max(0.6, avg * 2.2)) w[w.length - 1].held = true;
  }
  return lines;
}

const normLine = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Does the word-synced lyricsfile agree with the same record's line-synced LRC? Some LRCLIB
 * records carry a lyricsfile timed against another cut of the song (seen: Arctic Monkeys
 * "Do I Wanna Know?" — lyricsfile 9 s early and compressed while syncedLyrics is right).
 * Lines are paired in order by text; the word sync is rejected when the paired line starts
 * differ by more than `tolSec` for the median or for more than a quarter of the pairs.
 * No LRC (or too few pairs to judge) → trusted.
 */
export function wordSyncAgreesWithLrc(
  word: { text: string; start: number }[],
  lrc: { text: string; time: number }[],
  tolSec = 0.6,
): boolean {
  const deltas: number[] = [];
  let j = 0;
  for (const w of word) {
    const key = normLine(w.text);
    if (!key) continue;
    // look a few LRC lines ahead for the same text (either side may have extra lines)
    for (let k = j; k < Math.min(lrc.length, j + 4); k++) {
      if (normLine(lrc[k].text) === key) {
        deltas.push(Math.abs(w.start - lrc[k].time));
        j = k + 1;
        break;
      }
    }
  }
  if (deltas.length < 3) return true;
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const off = deltas.filter((d) => d > tolSec * 2).length;
  return median <= tolSec && off <= deltas.length / 4;
}
