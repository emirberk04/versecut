// Word times measured from the song itself (pure). In: the lyric lines with the record's timing and
// what the lyrics model heard (letter probabilities + voicing, 50 frames per second, filed under the
// player position). Out: start and end of every word it is sure of.
//
// The model finds where a word BEGINS. Its letters are short peaks, so they say nothing about how
// long the word is held: the END is where the singing voice stops (the model's voicing output) or
// the next word begins. A word that was not clearly heard is never given an invented "measured"
// time: it is placed between its measured neighbours, or left as the record has it.
import type { LyricLine } from '../types';
import { forceAlign, type Emissions, type TokenSpec } from './ctc';
import { wordTokens, BLANK, SEPARATOR } from './tokens';

export const FRAME_SEC = 0.02;

export const MEASURE = {
  /** how far a line may sit from the record's timing while the song's offset is unknown, seconds */
  WIDE_SEC: 8,
  /** … and once it is known */
  NARROW_SEC: 2.5,
  /** mean letter score (natural log) from which a word counts as heard */
  WORD_SCORE: -2.2,
  /** share of a line's words that must be heard for the line to be trusted */
  LINE_SHARE: 0.5,
  /** words needed, and the most their distances from the record may scatter (median abs. deviation), to name the offset */
  OFFSET_WORDS: 10,
  /** the same for line-synced lyrics, where only a line's first word has a time */
  OFFSET_LINES: 4,
  OFFSET_MAD_SEC: 0.45,
  /** share of all aligned words that must be heard: below it these are not this song's lyrics */
  SONG_SHARE: 0.4,
  /** voicing logit from which a frame is sung, and the longest dip inside one held word, frames */
  VOICED: 3,
  DIP_FRAMES: 7,
  /** a word never ends earlier than this after its last letter, seconds */
  TAIL_SEC: 0.08,
  MIN_WORD_SEC: 0.06,
  /** a gap to the next word shorter than this is no gap */
  JOIN_SEC: 0.1,
} as const;

/** What was heard of a song so far: rows of 20 ms on the player's timeline. */
export class HeardTrack {
  readonly frames: number;
  readonly data: Float32Array;
  readonly voicing: Float32Array;
  readonly heard: Uint8Array;

  readonly durationSec: number;
  /** vocabulary id of every column */
  readonly cols: readonly number[];

  constructor(durationSec: number, cols: readonly number[]) {
    this.durationSec = durationSec;
    this.cols = cols;
    this.frames = Math.max(1, Math.ceil(durationSec / FRAME_SEC) + 100);
    this.data = new Float32Array(this.frames * cols.length);
    this.voicing = new Float32Array(this.frames);
    this.heard = new Uint8Array(this.frames);
  }

  /** `rows`: per frame the columns, then the voicing. Frames `keepFrom … keepTo` of it are filed from `startSec` on. */
  put(rows: Float32Array, startSec: number, keepFrom: number, keepTo: number): void {
    const C = this.cols.length;
    const w = C + 1;
    const n = Math.floor(rows.length / w);
    const base = Math.round(startSec / FRAME_SEC);
    for (let i = Math.max(0, keepFrom); i < Math.min(n, keepTo); i++) {
      const t = base + i;
      if (t < 0 || t >= this.frames) continue;
      this.data.set(rows.subarray(i * w, i * w + C), t * C);
      this.voicing[t] = rows[i * w + C];
      this.heard[t] = 1;
    }
  }

  /** uninterrupted stretches [from, to) of at least `minSec`; holes of up to 3 frames are bridged */
  stretches(minSec = 3): [number, number][] {
    const out: [number, number][] = [];
    let from = -1;
    let hole = 0;
    for (let t = 0; t <= this.frames; t++) {
      if (t < this.frames && this.heard[t]) { if (from < 0) from = t; hole = 0; continue; }
      if (from < 0) continue;
      if (++hole <= 3 && t < this.frames) continue;
      const to = t - hole + 1;
      if ((to - from) * FRAME_SEC >= minSec) out.push([from, to]);
      from = -1;
      hole = 0;
    }
    return out;
  }

  /** share of [a, b] seconds that was heard */
  coverage(a: number, b: number): number {
    const i0 = Math.max(0, Math.round(a / FRAME_SEC));
    const i1 = Math.min(this.frames, Math.round(b / FRAME_SEC));
    if (i1 <= i0) return 0;
    let n = 0;
    for (let i = i0; i < i1; i++) n += this.heard[i];
    return n / (i1 - i0);
  }
}

export interface MeasuredWord {
  start: number;
  end: number;
  /** false: placed between heard neighbours, not heard itself */
  heard: boolean;
  score: number;
}

export interface Measurement {
  /** per lyric line: its words on the player's timeline, or null when the line was not (clearly) heard */
  lines: (MeasuredWord[] | null)[];
  /** player position − record time, seconds (median); null while undecided */
  shift: number | null;
  /** share of the aligned words that were heard */
  share: number;
  aligned: number;
}

interface Hit { line: number; word: number; start: number; tail: number; score: number }

function alignStretch(lines: readonly LyricLine[], track: HeardTrack, from: number, to: number, shift: number, band: number, colOf: Map<number, number>): Hit[] {
  const col: number[] = [];
  const boundary: number[] = [];
  const lo: number[] = [];
  const hi: number[] = [];
  const owner: { line: number; word: number }[] = [];
  const push = (c: number, b: number, l: number, h: number, line: number, word: number) => {
    col.push(c); boundary.push(b); lo.push(l); hi.push(h); owner.push({ line, word });
  };
  const sep = colOf.get(SEPARATOR)!;
  const T = to - from;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const a = Math.round((l.start + shift - band) / FRAME_SEC) - from;
    const lastWord = l.words[l.words.length - 1];
    const b = Math.round((Math.max(l.end, lastWord?.end ?? 0) + shift + band) / FRAME_SEC) - from;
    if (b < 0 || a > T) continue;
    if (!col.length) push(sep, 1, a, b, -1, -1);
    for (let w = 0; w < l.words.length; w++) {
      const ids = wordTokens(l.words[w].text);
      if (!ids.length || ids.some((id) => !colOf.has(id))) continue;
      for (const id of ids) push(colOf.get(id)!, 0, a, b, i, w);
      push(sep, 1, a, b, -1, -1);
    }
  }
  if (col.length < 3) return [];
  for (let i = 1; i < hi.length; i++) hi[i] = Math.max(hi[i], hi[i - 1]);
  for (let i = lo.length - 2; i >= 0; i--) lo[i] = Math.min(lo[i], lo[i + 1]);
  const C = track.cols.length;
  const em: Emissions = { data: track.data.subarray(from * C, to * C), frames: T, cols: C };
  const tok: TokenSpec = { col: Int16Array.from(col), boundary: Uint8Array.from(boundary), lo: Int32Array.from(lo), hi: Int32Array.from(hi) };
  const r = forceAlign(em, tok, colOf.get(BLANK)!);
  if (!r) return [];
  const hits: Hit[] = [];
  for (let s = 0; s < col.length;) {
    if (owner[s].line < 0) { s++; continue; }
    let e = s;
    let sum = 0;
    while (e < col.length && owner[e].line === owner[s].line && owner[e].word === owner[s].word) sum += r.score[e++];
    if (r.first[s] >= 0 && r.last[e - 1] >= 0) {
      hits.push({ ...owner[s], start: r.first[s] + from, tail: r.last[e - 1] + from, score: sum / (e - s) });
    }
    s = e;
  }
  return hits;
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

/** the frame the held sound of a word stops at: voiced frames from its last letter on, over short dips */
function voiceEnd(track: HeardTrack, tail: number, limit: number): number {
  let end = tail;
  for (let t = tail, dip = 0; t < Math.min(limit, track.frames); t++) {
    if (track.heard[t] && track.voicing[t] >= MEASURE.VOICED) { end = t + 1; dip = 0; } else if (++dip > MEASURE.DIP_FRAMES) break;
  }
  return end;
}

/**
 * @param lines the record's own lines and word times (never the corrected ones)
 * @param wordSynced the record times words, not only lines
 * @param known the shift found earlier for this song, if any
 */
export function measureWords(lines: readonly LyricLine[], track: HeardTrack, wordSynced: boolean, known: number | null = null): Measurement {
  const M = MEASURE;
  const colOf = new Map(track.cols.map((id, i) => [id, i]));
  const none: Measurement = { lines: lines.map(() => null), shift: null, share: 0, aligned: 0 };
  const parts = track.stretches();
  const run = (shift: number, band: number) => parts.flatMap(([a, b]) => alignStretch(lines, track, a, b, shift, band, colOf));
  const offsets = (hits: Hit[]) => hits
    .filter((h) => h.score >= M.WORD_SCORE && (wordSynced || h.word === 0))
    .map((h) => h.start * FRAME_SEC - lines[h.line].words[h.word].start);

  const enough = wordSynced ? M.OFFSET_WORDS : M.OFFSET_LINES;
  let shift = known;
  if (shift === null) {
    const d = offsets(run(0, M.WIDE_SEC));
    if (d.length < enough) return none;
    const m = median(d);
    if (median(d.map((x) => Math.abs(x - m))) > M.OFFSET_MAD_SEC) return none;
    shift = m;
  }
  const hits = run(shift, M.NARROW_SEC);
  const good = hits.filter((h) => h.score >= M.WORD_SCORE);
  const share = hits.length ? good.length / hits.length : 0;
  if (share < M.SONG_SHARE) return { ...none, share, aligned: hits.length };
  const d = offsets(hits);
  if (d.length >= enough) shift = median(d);

  const byLine = new Map<number, Hit[]>();
  for (const h of hits) (byLine.get(h.line) ?? byLine.set(h.line, []).get(h.line)!).push(h);
  const order = good.map((h) => h.start).sort((x, y) => x - y);
  const nextStart = (t: number) => { let i = 0; let j = order.length; while (i < j) { const m = (i + j) >> 1; if (order[m] <= t) i = m + 1; else j = m; } return order[i] ?? Infinity; };

  const out = lines.map((l, i): MeasuredWord[] | null => {
    const hs = byLine.get(i);
    if (!hs || !l.words.length) return null;
    const heard = new Map(hs.filter((h) => h.score >= M.WORD_SCORE).map((h) => [h.word, h]));
    const spoken = l.words.filter((w) => wordTokens(w.text).length).length;
    if (!heard.size || heard.size < M.LINE_SHARE * spoken) return null;
    const idx = [...heard.keys()].sort((x, y) => x - y);
    const at = (w: number) => heard.get(w)!.start * FRAME_SEC;
    const words = l.words.map((w, k): MeasuredWord => {
      const h = heard.get(k);
      if (h) {
        const end = voiceEnd(track, h.tail, nextStart(h.start)) * FRAME_SEC;
        return { start: at(k), end: Math.max(end, h.tail * FRAME_SEC + M.TAIL_SEC), heard: true, score: h.score };
      }
      // not heard: keep the record's proportions between the heard neighbours
      const before = idx.filter((x) => x < k).pop();
      const after = idx.find((x) => x > k);
      let start: number;
      if (before !== undefined && after !== undefined) {
        const a = l.words[before].start;
        const b = l.words[after].start;
        const f = b > a ? (w.start - a) / (b - a) : (k - before) / (after - before);
        start = at(before) + Math.min(0.95, Math.max(0.05, f)) * (at(after) - at(before));
      } else {
        const near = before ?? after!;
        start = at(near) + (w.start - l.words[near].start);
      }
      return { start, end: start + Math.max(M.MIN_WORD_SEC, w.end - w.start), heard: false, score: hs.find((x) => x.word === k)?.score ?? -Infinity };
    });
    // in order, and no word into the next
    for (let k = 1; k < words.length; k++) words[k].start = Math.max(words[k].start, words[k - 1].start + 0.02);
    for (let k = 0; k < words.length; k++) {
      const next = words[k + 1]?.start ?? Infinity;
      if (next - words[k].end < M.JOIN_SEC) words[k].end = next;
      words[k].end = Math.max(words[k].start + 0.02, Math.min(next, words[k].end));
    }
    return words;
  });
  return { lines: out, shift, share, aligned: hits.length };
}
