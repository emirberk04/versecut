// Pure line / word timing for the Director. Everything is a function of the song time, the
// lyric timings and the beat length — no accumulated state — so seeking in any direction
// and pausing give the same picture as playing through.
import type { LyricLine, LyricWord, PlanLine } from '../core/types';
import { WORD_LEAD_MS } from '../core/timing/wordTiming';
import { lineSungEnd } from '../plan/PlanBuilder';

export const FALLBACK_BEAT_SEC = 0.5; // 120 BPM until the live tempo is known
/** a pause longer than this many beats between two lines is a breath (screen clears) */
export const BREATH_BEATS = 1;
/** line exit length in beats (clamped to EXIT_SEC) */
export const EXIT_BEATS = 0.5;
export const EXIT_SEC: [number, number] = [0.12, 0.45];
/** how long a line stays after its last word ended before it leaves into a breath, beats */
export const HOLD_BEATS = 0.5;
/**
 * Stage 3b: a camera-led line (track / journey) stays this long after its last word before it
 * leaves into a breath, so the reveal of the whole line has time to be read.
 */
export const REVEAL_HOLD_BEATS = 1.5;
/** entrance length clamp, seconds */
export const ENTER_SEC: [number, number] = [0.08, 0.8];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number) => clamp(v, 0, 1);

/** the minimum head start of an entrance before its word is sung (§4: 30–60 ms), seconds */
export const WORD_LEAD_SEC = WORD_LEAD_MS / 1000;

/**
 * Song time (s) a word starts to appear. `lead` = how long before the sung onset its entrance
 * starts (readLead); the default is the bare WORD_LEAD_MS head start.
 */
export function wordAppearTime(word: LyricWord, lead: number = WORD_LEAD_SEC): number {
  return word.start - lead;
}

/** Song time (s) a line's first word starts to appear (`lead`: see wordAppearTime). */
export function lineAppearTime(line: LyricLine, lead: number = WORD_LEAD_SEC): number {
  const first = line.words[0];
  return (first ? first.start : line.start) - lead;
}

// ---- readability lead ----------------------------------------------------------------------
// Viewers judge lyric timing by when a word becomes READABLE, not by its first motion. Every
// entrance knows the share of its length after which the word is legible
// (src/layers/text/entrances/readable.ts); the entrance starts that much before the onset so the
// word is readable as it is sung. The head start is capped (≤ 1 beat, ≤ READ_LEAD_MAX_SEC and the
// room the caller allows: previous word / line); when the cap bites the entrance is shortened so
// the readable point still lands on the onset.

/** longest head start of an entrance before its word is sung, seconds / beats */
export const READ_LEAD_MAX_SEC = 0.35;
export const READ_LEAD_MAX_BEATS = 1;

export interface ReadLead {
  /** seconds before the sung onset the entrance starts (≥ WORD_LEAD_SEC) */
  lead: number;
  /** entrance length, seconds (shortened when the head start was capped) */
  durSec: number;
}

/**
 * Head start and length of an entrance of `durSec` whose word is readable at `readable` (0..1)
 * of it. `room` (s) caps the head start further (the previous word / line needs the time).
 */
export function readLead(readable: number, durSec: number, beatSec: number, room = Infinity): ReadLead {
  const r = clamp01(readable);
  const cap = Math.max(WORD_LEAD_SEC, Math.min(READ_LEAD_MAX_SEC, READ_LEAD_MAX_BEATS * beatSec, room));
  let dur = durSec;
  if (r * dur > cap) dur = Math.max(Math.min(durSec, ENTER_SEC[0]), cap / r);
  return { lead: Math.max(WORD_LEAD_SEC, Math.min(cap, r * dur)), durSec: dur };
}

export function entranceSeconds(durationBeats: number, beatSec: number): number {
  return clamp(durationBeats * beatSec, ENTER_SEC[0], ENTER_SEC[1]);
}

export interface LineTimeline {
  /** first word starts to appear */
  appear: number;
  /** last word finished */
  sungEnd: number;
  exitStart: number;
  /** line is gone; always ≤ the next line's appear time */
  exitEnd: number;
  /** the pause after this line is a breath (> BREATH_BEATS) */
  breathAfter: boolean;
}

/**
 * When a line is on screen. `next` is the next line that has words (null for the last one).
 *  • pause after the line > 1 beat → hold a moment (`holdBeats`), exit, then the screen stays empty (breath);
 *  • otherwise the exit is squeezed in right before the next line appears.
 */
export function lineTimeline(
  line: LyricLine, next: LyricLine | null, beatSec: number, holdBeats: number = HOLD_BEATS,
  leads: { line?: number; next?: number } = {},
): LineTimeline {
  const appear = lineAppearTime(line, leads.line);
  const sungEnd = Math.max(appear, lineSungEnd(line));
  const nextAppear = next ? lineAppearTime(next, leads.next) : Infinity;
  const gap = nextAppear - sungEnd;
  const exitDur = clamp(EXIT_BEATS * beatSec, EXIT_SEC[0], EXIT_SEC[1]);
  const breathAfter = gap > BREATH_BEATS * beatSec;
  let exitStart: number;
  let exitEnd: number;
  if (breathAfter) {
    const hold = clamp(holdBeats * beatSec, 0, Math.max(0, gap - exitDur));
    exitStart = sungEnd + hold;
    exitEnd = Math.min(nextAppear, exitStart + exitDur);
  } else {
    exitEnd = nextAppear;
    // never start leaving before the last word had half of its remaining time on screen
    const last = line.words[line.words.length - 1];
    const lastAppear = last ? Math.max(appear, wordAppearTime(last)) : appear;
    exitStart = Math.max(exitEnd - exitDur, (lastAppear + exitEnd) / 2);
  }
  return { appear, sungEnd, exitStart, exitEnd, breathAfter };
}

/**
 * How long a line stays after its last word (beats), from its PLANNED camera mode — not the
 * live one, so the line's timeline never depends on the camera style.
 */
export function lineHoldBeats(pl: Pick<PlanLine, 'cameraMode' | 'posterHold'> | undefined, line: LyricLine): number {
  if (pl?.posterHold) return pl.posterHold; // package 12A: the last chorus line stands still
  return pl && (pl.cameraMode ?? 'static') !== 'static' && line.words.length >= 2 ? REVEAL_HOLD_BEATS : HOLD_BEATS;
}

export interface WordClock {
  appearTime: number;
  visible: boolean;
  enterProgress: number;
  sung: boolean;
  sungProgress: number;
}

export function wordClock(word: LyricWord, t: number, enterSec: number): WordClock {
  const appearTime = wordAppearTime(word);
  const span = word.end - word.start;
  return {
    appearTime,
    visible: t >= appearTime,
    enterProgress: enterSec > 0 ? clamp01((t - appearTime) / enterSec) : t >= appearTime ? 1 : 0,
    sung: t >= word.start,
    sungProgress: span > 0 ? clamp01((t - word.start) / span) : t >= word.start ? 1 : 0,
  };
}

/** a fast-sung line: words per second from the first word's start to the last word's end */
export const FAST_WORDS_PER_SEC = 3.2;
/** on fast lines an entrance never takes longer than this (the next words are already coming) */
export const FAST_ENTER_SEC = 0.16;

/**
 * Fast-sung lines (rap, patter): animating word by word cannot keep up — each entrance is still
 * running when the next word is sung and the line looks late. Editors reveal such lines by
 * PHRASE: every word of a phrase chunk (src/plan/phrases.ts) appears with the chunk's first
 * word, with a short entrance, and the sung highlight then runs through it word by word.
 * Returns per word the time it should appear, or null when the line is not fast.
 */
export function fastLineAppear(
  words: readonly LyricWord[],
  chunks: readonly { from: number; to: number }[],
  fast: boolean,
  leads?: readonly number[],
): number[] | null {
  if (!isFastReveal(words, fast)) return null;
  const at = (i: number) => wordAppearTime(words[i], leads?.[i]);
  const out = words.map((_, i) => at(i));
  for (const c of chunks) for (let i = c.from; i <= c.to && i < words.length; i++) out[i] = Math.min(out[i], at(c.from));
  return out;
}

/** the line is revealed by phrase (fastLineAppear): fast-sung, ≥ 3 words */
export function isFastReveal(words: readonly LyricWord[], fast: boolean): boolean {
  if (words.length < 3) return false;
  const span = words[words.length - 1].end - words[0].start;
  const wps = span > 0 ? words.length / span : 0;
  return fast || wps >= FAST_WORDS_PER_SEC;
}

/** wordClock with an explicit appear time (fast lines appear by phrase) */
export function wordClockAt(word: LyricWord, t: number, enterSec: number, appearTime: number): WordClock {
  const c = wordClock(word, t, enterSec);
  return {
    ...c,
    appearTime,
    visible: t >= appearTime,
    enterProgress: enterSec > 0 ? clamp01((t - appearTime) / enterSec) : t >= appearTime ? 1 : 0,
  };
}

// ---- Stage 6D: line-to-line transitions -----------------------------------------------------

/** transition window length clamp, seconds */
export const TRANSITION_SEC: [number, number] = [0.3, 1.6];

export interface TransitionSpan {
  /** song seconds of the window */
  start: number;
  end: number;
  /** both lines are on screen in the window (false: across a breath — the out-line left before) */
  overlap: boolean;
}

/**
 * The window of the transition INTO `line` (from `prev`, the text line before it). Pure in
 * (timings, beat length). The window sits around the in-line's first appearance (`lead` of it
 * before) and always inside [midpoint(prev's last word, line), midpoint(line's last word, next)],
 * so consecutive windows never overlap and the out-line's last word stays readable. Across a
 * breath (pause > BREATH_BEATS) only transitions with `acrossBreath` run, without overlap.
 */
export function transitionSpan(
  prev: LyricLine,
  prevPlan: Pick<PlanLine, 'cameraMode' | 'posterHold'> | undefined,
  line: LyricLine,
  next: LyricLine | null,
  tr: { durationBeats: number; lead: number; acrossBreath?: boolean; id?: string },
  beatSec: number,
  leads: { prev?: number; line?: number; next?: number; readable?: number } = {},
): TransitionSpan | null {
  if (!line.words.length || !prev.words.length) return null;
  const appear = lineAppearTime(line, leads.line);
  const prevTl = lineTimeline(prev, line, beatSec, lineHoldBeats(prevPlan, prev), { line: leads.prev, next: leads.line });
  const overlap = !prevTl.breathAfter;
  if (!overlap && !tr.acrossBreath) return null;
  const dur = clamp(tr.durationBeats * beatSec, TRANSITION_SEC[0], TRANSITION_SEC[1]);
  const lead = clamp01(tr.lead);
  // readability: the in-line's first word must be readable when it is sung (`readable` = window
  // share at which the transition shows it legibly) — the window starts early enough for that
  const onset = line.words[0].start;
  const r = clamp01(leads.readable ?? 0);
  let start = Math.min(appear - dur * lead, onset - r * dur);
  let end = start + dur;
  const prevLast = wordAppearTime(prev.words[prev.words.length - 1]);
  start = Math.max(start, overlap ? (prevLast + appear) / 2 : prevTl.exitEnd);
  // no room before: a shorter window keeps the readable point on the onset where it can
  if (r > 0 && start + r * (end - start) > onset && onset > start) end = Math.min(end, start + (onset - start) / r);
  const last = wordAppearTime(line.words[line.words.length - 1]);
  const nextAppear = next && next.words.length ? lineAppearTime(next, leads.next) : Infinity;
  end = Math.min(end, Math.max(appear + 0.05, (Math.max(last, appear) + nextAppear) / 2));
  if (!(end > start + 0.05)) return null;
  return { start, end, overlap };
}
