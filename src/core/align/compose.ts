// Measured word times → the lines the app shows (pure), and what is remembered of them.
import type { LyricLine, LyricWord } from '../types';
import type { MeasuredWord, Measurement } from './measure';

/** [start, end, heard 0/1] per word, player position in seconds; null = line not measured */
export type LineTimes = [number, number, 0 | 1][] | null;

export interface SavedTimes {
  v: 1;
  /** fingerprint of the lyric text the times belong to */
  text: string;
  /** player position − record time, seconds */
  shift: number;
  /** the user's own offset at the time of measuring, ms: already contained in the result */
  user: number;
  lines: LineTimes[];
}

export function textPrint(lines: readonly LyricLine[]): string {
  let h = 0x811c9dc5;
  const s = lines.map((l) => l.words.map((w) => w.text).join(' ')).join('\n');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${lines.length}-${s.length}-${(h >>> 0).toString(16)}`;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pack = (ws: MeasuredWord[]): LineTimes => ws.map((w) => [r2(w.start), r2(w.end), w.heard ? 1 : 0]);
const heardShare = (l: LineTimes) => (l?.length ? l.reduce((n, w) => n + w[2], 0) / l.length : 0);

/** New measurement over what was known: a line is replaced when it is heard at least about as well. */
export function mergeTimes(old: SavedTimes | null, m: Measurement, text: string, user: number): SavedTimes | null {
  if (m.shift === null) return old;
  const same = old && old.text === text && old.lines.length === m.lines.length ? old : null;
  return {
    v: 1, text, shift: r2(m.shift), user,
    lines: m.lines.map((l, i) => {
      const before = same?.lines[i] ?? null;
      if (!l) return before;
      const now = pack(l);
      return before && heardShare(before) > heardShare(now) + 0.15 ? before : now;
    }),
  };
}

export function parseSaved(json: string | null, lines: readonly LyricLine[]): SavedTimes | null {
  if (!json) return null;
  try {
    const s = JSON.parse(json) as SavedTimes;
    if (s.v !== 1 || s.text !== textPrint(lines) || s.lines.length !== lines.length || !Number.isFinite(s.shift)) return null;
    const ok = s.lines.every((l, i) => l === null || (l.length === lines[i].words.length && l.every((w) => w[1] >= w[0])));
    return ok ? s : null;
  } catch {
    return null;
  }
}

/** share of the lines with words that are measured */
export function measuredShare(s: SavedTimes | null): number {
  if (!s) return 0;
  const n = s.lines.length;
  return n ? s.lines.filter(Boolean).length / n : 0;
}

/**
 * How far a repeat heard now sits from the remembered times, seconds (median over lines), or null.
 * Players do not always report the same position for the same sound; this corrects a whole song.
 */
export function replayShift(saved: SavedTimes, m: Measurement): number | null {
  const d: number[] = [];
  m.lines.forEach((l, i) => {
    const s = saved.lines[i];
    if (!l || !s) return;
    l.forEach((w, k) => { if (w.heard && s[k]?.[2]) d.push(w.start - s[k][0]); });
  });
  if (d.length < 10) return null;
  d.sort((a, b) => a - b);
  const mid = d[d.length >> 1];
  const mad = d.map((x) => Math.abs(x - mid)).sort((a, b) => a - b)[d.length >> 1];
  return mad <= 0.08 ? mid : null;
}

function retime(w: LyricWord, start: number, end: number): LyricWord {
  const span = w.end - w.start;
  const k = span > 0 ? (end - start) / span : 1;
  const out: LyricWord = { ...w, start, end, quantizeShiftMs: 0, held: false, measured: true };
  delete out.endImplied;
  if (w.syllableTimes) out.syllableTimes = w.syllableTimes.map((s) => ({ ...s, start: start + (s.start - w.start) * k, end: start + (s.end - w.start) * k }));
  return out;
}

const moved = (w: LyricWord, by: number): LyricWord => ({
  ...w, start: w.start + by, end: w.end + by,
  ...(w.syllableTimes ? { syllableTimes: w.syllableTimes.map((s) => ({ ...s, start: s.start + by, end: s.end + by })) } : {}),
});

export interface Composed {
  words: LyricWord[][];
  starts: number[];
  ends: number[];
  /** share of lines whose word times come from the sound (measured here or in the same line sung before) */
  share: number;
}

/** seconds per syllable this song is sung at (median of the lines measured so far); null = too few */
export function sungPace(base: readonly LyricLine[], saved: SavedTimes): number | null {
  const v: number[] = [];
  base.forEach((l, i) => {
    const s = saved.lines[i];
    if (!s || l.words.length < 3 || heardShare(s) < 0.8) return;
    const syllables = l.words.slice(0, -1).reduce((a, w) => a + w.syllables, 0);
    v.push((s[s.length - 1][0] - s[0][0]) / syllables);
  });
  if (v.length < 3) return null;
  v.sort((a, b) => a - b);
  return Math.min(1.2, Math.max(0.08, v[v.length >> 1]));
}

/**
 * The song's lines on the player's timeline. A line not heard yet borrows the rhythm of the same
 * line heard before (a repeated chorus), set at its own start; otherwise the record's times, moved
 * by the song's shift.
 */
export function compose(base: readonly LyricLine[], saved: SavedTimes, wordSynced = true): Composed {
  const pace = wordSynced ? null : sungPace(base, saved);
  const donors = new Map<string, number>();
  const keyOf = (l: LyricLine) => l.words.map((w) => w.text.toLowerCase()).join(' ');
  base.forEach((l, i) => {
    const s = saved.lines[i];
    if (!s || heardShare(s) < 0.8) return;
    const k = keyOf(l);
    const d = donors.get(k);
    if (d === undefined || heardShare(saved.lines[d]) <= heardShare(s)) donors.set(k, i);
  });
  let timed = 0;
  let sung = 0;
  const words = base.map((l, i) => {
    if (!l.words.length) return l.words;
    sung++;
    const own = saved.lines[i];
    if (own) { timed++; return l.words.map((w, k) => retime(w, own[k][0], own[k][1])); }
    const d = donors.get(keyOf(l));
    const from = d === undefined ? null : saved.lines[d]!;
    if (from) {
      const at = l.words[0].start + saved.shift;
      const length = from[from.length - 1][0] - from[0][0];
      const room = (base[i + 1]?.words[0]?.start ?? Infinity) + saved.shift - at;
      if (length < room) {
        timed++;
        return l.words.map((w, k) => retime(w, at + from[k][0] - from[0][0], Math.min(at + from[k][1] - from[0][0], at + room)));
      }
    }
    if (pace !== null && l.words.length > 1) {
      // line times only: the words follow at the pace this singer has kept so far
      const at = l.words[0].start + saved.shift;
      const room = l.end - l.start;
      const total = l.words.reduce((a, w) => a + w.syllables, 0);
      const step = Math.min(pace, room / total);
      let t = at;
      return l.words.map((w, k) => {
        const start = t;
        t += w.syllables * step;
        return { ...w, start, end: k + 1 < l.words.length ? t : Math.max(t, w.end + saved.shift), syllableTimes: undefined };
      });
    }
    return l.words.map((w) => moved(w, saved.shift));
  });
  const starts = base.map((l, i) => Math.min(l.start + saved.shift, words[i][0]?.start ?? Infinity));
  for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i], starts[i - 1] + 0.01);
  const ends = base.map((l, i) => (i + 1 < base.length ? starts[i + 1] : Math.max(l.end + saved.shift, words[i][words[i].length - 1]?.end ?? 0)));
  // a word never sounds into the next line's first word
  words.forEach((ws, i) => {
    const last = ws[ws.length - 1];
    const next = words.slice(i + 1).find((x) => x.length)?.[0].start;
    if (last && next !== undefined && last.end > next && next > last.start) ws[ws.length - 1] = { ...last, end: next };
  });
  return { words, starts, ends, share: sung ? timed / sung : 0 };
}

export interface ApplyClock {
  /** how far the shown position moves when the measured clock replaces the old one, seconds */
  by: number;
  /** the shown position on the new clock */
  at: number;
  /** nothing is on screen yet: every line may change */
  all: boolean;
}

/**
 * Writes measured times into the playing song's lines (in place) and their unquantised words
 * (`base`). A line on screen, or about to be, keeps its words where the eye has them: it is only
 * carried over to the new clock. Line starts stay in order.
 */
export function applyTimes(lines: LyricLine[], base: LyricWord[][], c: Composed, k: ApplyClock): void {
  const move = (w: LyricWord): LyricWord => ({ ...w, start: w.start + k.by, end: w.end + k.by, syllableTimes: w.syllableTimes?.map((s) => ({ ...s, start: s.start + k.by, end: s.end + k.by })) });
  const kept = lines.map((l) => {
    const last = l.words[l.words.length - 1];
    return !k.all && !!last && l.start + k.by < k.at + 1.2 && Math.max(l.end, last.end) + k.by > k.at - 0.2;
  });
  lines.forEach((l, i) => {
    if (kept[i]) {
      if (k.by) {
        const b = (base[i] ?? l.words).map(move);
        l.start += k.by;
        l.end += k.by;
        l.words = l.words.map(move);
        base[i] = b;
      }
      return;
    }
    base[i] = c.words[i];
    l.words = c.words[i];
    l.start = c.starts[i];
    l.end = c.ends[i];
  });
  for (let i = 1; i < lines.length; i++) {
    if (kept[i] && !kept[i - 1]) lines[i - 1].start = Math.min(lines[i - 1].start, lines[i].start - 0.01);
    lines[i].start = Math.max(lines[i].start, lines[i - 1].start + 0.01);
    lines[i - 1].end = Math.min(lines[i - 1].end, lines[i].start);
  }
}
