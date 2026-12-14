// Instrumental stretches (package 2A) — pure: where the song has no lyric for long enough that a
// good editor would fill the screen with a designed moment instead of leaving it empty.
//
// The Director will fill `frame.music.instrumental` (plan-based, src/core/types.ts
// MusicEventState) in parallel work; until then (and as the precomputed schedule the moments
// are chosen from) the windows are derived here from the plan:
//
//   • a gap between two text lines of ≥ INSTR.minGap seconds (last word sung → next word
//     appears), or ≥ INSTR.sectionGap when an 'instrumental' section was planned in between;
//   • the intro, after the opening title card (package 1B owns the intro: nothing before the
//     card has ended), when the first line is ≥ INSTR.minGap away.
//   The tail after the last line belongs to the end card + the emblem's resolve: never here.
//
// Timing rules of a window (the moment is played inside it):
//   start ≥ the previous line has LEFT (Director lineTimeline exitEnd, live tempo) + 1 beat
//   end   ≤ the next line's first word starts to appear − INSTR.leadSec
//   shorter than INSTR.minSec after that → no moment (the gap stays a breath, unchanged).
//
// At runtime (`activeWindow`): frame.music, when the Director provides it, is preferred — no
// instrumental there means no moment, and the moment is clipped to its window. Shots inside a
// moment are counted in beats from the window start (seek-safe); a live drop inside the window
// cuts to the next shot hard on it, a sudden silence (> 0.5) freezes the picture (`momentClock`).
import type { DirectorFrame, LyricLine, MusicEventState, Plan } from '../../core/types';
import { FALLBACK_BEAT_SEC, lineAppearTime, lineHoldBeats, lineTimeline } from '../../director/timeline';
import { lineSungEnd } from '../../plan/PlanBuilder';
import { openWindow } from '../text/titleCard/card';

export const INSTR = {
  /** lyric gap (sung end → next appear) that counts as instrumental, seconds */
  minGap: 6,
  /** …when the plan has an 'instrumental' section in the gap */
  sectionGap: 4,
  /** the moment ends this long before the next line starts to appear, seconds */
  leadSec: 1,
  /** the moment starts this many beats after the previous line has left */
  afterBeats: 1,
  /** a window shorter than this after the rules plays no moment (stays a breath) */
  minSec: 2.5,
  /** intro: start this long after the opening card has ended (or after the song start) */
  afterCard: 0.5,
  /** silence level (MusicEventState.silence) that freezes the moment */
  freezeAt: 0.5,
};

export interface InstrumentalWindow {
  /** stable id of the window: the plan line index of the next text line */
  key: number;
  /** previous text line (plan line index), −1 = intro */
  prevLine: number;
  nextLine: number;
  /** song seconds the moment may play in */
  start: number;
  end: number;
  intro: boolean;
}

const hasWords = (l: LyricLine | undefined) => !!l && l.words.length > 0;

/** The song's instrumental windows at a tempo (beatSec). Pure; ascending, never overlapping. */
export function instrumentalWindows(plan: Plan | null, beatSec = FALLBACK_BEAT_SEC): InstrumentalWindow[] {
  if (!plan || !plan.lines.length) return [];
  const lyr = plan.lyrics.lines;
  const text = plan.lines.filter((pl) => hasWords(lyr[pl.lineIndex])).map((pl) => pl.lineIndex);
  if (!text.length) return [];
  const out: InstrumentalWindow[] = [];
  const bs = beatSec > 0 ? beatSec : FALLBACK_BEAT_SEC;

  // intro: after the opening title card
  const first = lyr[text[0]];
  const firstAppear = lineAppearTime(first);
  if (firstAppear >= INSTR.minGap) {
    const card = openWindow(lyr);
    const start = (card ? card.end : 0) + INSTR.afterCard;
    const end = firstAppear - INSTR.leadSec;
    if (end - start >= INSTR.minSec) out.push({ key: text[0], prevLine: -1, nextLine: text[0], start, end, intro: true });
  }

  for (let k = 0; k + 1 < text.length; k++) {
    const a = text[k];
    const b = text[k + 1];
    const la = lyr[a];
    const lb = lyr[b];
    const appear = lineAppearTime(lb);
    const gap = appear - lineSungEnd(la);
    let section = false;
    for (let i = a + 1; i < b; i++) if (plan.lines[i]?.section === 'instrumental') section = true;
    if (gap < INSTR.minGap && !(section && gap >= INSTR.sectionGap)) continue;
    const tl = lineTimeline(la, lb, bs, lineHoldBeats(plan.lines[a], la));
    const start = tl.exitEnd + INSTR.afterBeats * bs;
    const end = appear - INSTR.leadSec;
    if (end - start >= INSTR.minSec) out.push({ key: b, prevLine: a, nextLine: b, start, end, intro: false });
  }
  return out;
}

/** Memo of the windows per (plan, tempo bucket): the frame tempo moves a little every frame. */
export class WindowCache {
  private plan: Plan | null = null;
  private bucket = NaN;
  private windows: InstrumentalWindow[] = [];

  get(plan: Plan | null, beatSec: number): InstrumentalWindow[] {
    const b = Math.round((beatSec > 0 ? beatSec : FALLBACK_BEAT_SEC) * 100);
    if (plan !== this.plan || b !== this.bucket) {
      this.plan = plan;
      this.bucket = b;
      this.windows = instrumentalWindows(plan, b / 100);
    }
    return this.windows;
  }
}

export interface ActiveWindow {
  window: InstrumentalWindow;
  /** effective span (clipped to frame.music.instrumental when present) */
  start: number;
  end: number;
}

/**
 * The window the frame is in (null: none). `music` (the Director's live state) wins when present:
 * no instrumental there → no moment; else the plan window it overlaps, clipped to both.
 */
export function activeWindow(windows: readonly InstrumentalWindow[], time: number, music?: MusicEventState | null): ActiveWindow | null {
  if (music) {
    const m = music.instrumental;
    if (!m) return null;
    for (const w of windows) {
      const start = Math.max(w.start, m.start);
      const end = Math.min(w.end, m.end);
      if (end - start >= 0.5 && time >= start && time < end) return { window: w, start, end };
    }
    return null;
  }
  for (const w of windows) if (time >= w.start && time < w.end) return { window: w, start: w.start, end: w.end };
  return null;
}

export interface MomentClock {
  /** song time the picture shows (frozen during a silence) */
  t: number;
  /** seconds since the effective start (of the shown time) and the window length */
  since: number;
  dur: number;
  /** 0..1 through the window */
  progress: number;
  /** shot index (0-based) and 0..1 through the shot */
  shot: number;
  shotT: number;
  /** shot length, seconds; the current shot is the last one of the window */
  shotSec: number;
  last: boolean;
  /** a live drop moved the shots on (debug) */
  dropped: boolean;
  frozen: boolean;
}

/**
 * Seek-safe clock of a moment: shots of `shotBeats` from the window start; a drop inside the
 * window (music.dropAt) cuts to the next shot exactly on it and counts on from there; a sudden
 * silence freezes the picture at the moment it began. Pure.
 */
export function momentClock(
  win: { start: number; end: number }, time: number, beatSec: number, shotBeats: number, music?: MusicEventState | null,
): MomentClock {
  const bs = beatSec > 0 ? beatSec : FALLBACK_BEAT_SEC;
  const shotSec = Math.max(0.2, shotBeats * bs);
  let t = time;
  let frozen = false;
  if (music && music.silence > INSTR.freezeAt && music.silenceAt !== null && music.silenceAt >= win.start && music.silenceAt <= time) {
    t = music.silenceAt;
    frozen = true;
  }
  const dur = Math.max(1e-3, win.end - win.start);
  const since = Math.max(0, t - win.start);
  let shot = Math.floor(since / shotSec);
  let shotT = (since - shot * shotSec) / shotSec;
  let dropped = false;
  const drop = music?.dropAt;
  if (drop !== null && drop !== undefined && drop > win.start && drop < win.end && t >= drop) {
    const before = Math.floor((drop - win.start) / shotSec);
    const after = t - drop;
    const k = Math.floor(after / shotSec);
    shot = before + 1 + k;
    shotT = (after - k * shotSec) / shotSec;
    dropped = true;
  }
  const last = since + (1 - shotT) * shotSec >= dur - 1e-6;
  return { t, since, dur, progress: Math.min(1, since / dur), shot, shotT, shotSec, last, dropped, frozen };
}

/** Beat-length of the frame (the live grid, else the fallback). */
export function frameBeatSec(frame: Pick<DirectorFrame, 'beat'>): number {
  return frame.beat?.beatSec > 0 ? frame.beat.beatSec : FALLBACK_BEAT_SEC;
}
