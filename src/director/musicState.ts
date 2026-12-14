// Package 2B — the music's events on the song timeline, and what the Director does with them.
//
// Sources of DirectorFrame.music:
//   • live:      AudioEngine.getMusicEvents() (src/core/audio/musicEvents.ts), moved onto the song
//                timeline by main.ts. Cannot be reconstructed after a seek: the Director clears the
//                drop / silence on a jump and waits for new ones.
//   • scripted:  a pure function of the song time (demo track, debug `&music=`): seek-safe.
//   • instrumental stretches come from the PLAN (known ahead): the intro before the first line,
//     gaps between two text lines and the outro, when the gap (last word's end → next line's
//     appearance) lasts INSTRUMENTAL.minSec (or INSTRUMENTAL.minBeats = 4 bars with a locked grid,
//     clamped to 5–10 s). The window starts INSTRUMENTAL.afterLineSec after the line before (it
//     has left) and ends INSTRUMENTAL.leadSec before the next line appears ("none due soon").
//
// Reactions decided here (all bounded, "one big thing at a time"):
//
//   event    | camera                                   | trauma                    | flash
//   ---------+------------------------------------------+---------------------------+--------------------
//   build    | slow push-in following the build value   | floor ≤ BUILD_TRAUMA_MAX  | –
//            | (≤ 5 %, the existing 'push-in' move)     |  × build^1.5 (a tremble)  |
//   silence  | freeze frame: the whole picture stops    | × (1 − silence), shake 0  | –
//            | (frame.time, ./moments.ts PictureClock)  |                           |
//   drop     | crash zoom (big: needs block budget,     | kick dropKick(strength),  | one FLASH_SEC flash
//            | free owner, no cooldown, strength ≥      |  decays like every other  |  ≤ DROP.flashMax
//            | DROP.crashFrom, an arc that unlocks      |  kick                     |
//            | bigCamera, not the ballad style);        |                           |
//            | otherwise a zoom punch; nothing extra    |                           |
//            | when a scheduled big camera cue or a big |                           |
//            | text move is running (that IS the hit)   |                           |
//
//   Arc 'open' (before the first chorus) and the ballad style still get the modest reaction: a
//   punch at ≤ DROP.modest strength, no crash — a song that drops before its first chorus must
//   not pass unnoticed, but the arc's "open small" holds.
import type { CameraCueState, MusicEventState, Plan } from '../core/types';
import { lineSungEnd } from '../plan/PlanBuilder';
import { lineAppearTime } from './timeline';

/** Tuning table. */
export const MUSIC_REACTION = {
  INSTRUMENTAL: { minSec: 6, minBeats: 16, minBeatsSec: [5, 10] as [number, number], leadSec: 1, afterLineSec: 0.8, minWindowSec: 3 },
  /** trauma floor at build 1 (amplitude = trauma² ≈ 0.05: a tremble, never a shake) */
  BUILD_TRAUMA_MAX: 0.22,
  BUILD_PUSH_INTENSITY: 1,
  DROP: {
    crashFrom: 0.6, crashBeats: 2, crashSec: [0.7, 1.2] as [number, number],
    punchBeats: 1, punchSec: [0.25, 0.5] as [number, number],
    /** a scheduled big camera cue this close to the drop is the hit: add nothing */
    nearBigSec: 0.4,
    kick: [0.2, 0.55] as [number, number],
    flashMax: 0.8,
    /** strength cap in the arc's open / resolve and for the ballad style */
    modest: 0.6,
    /** a live drop older than this when first seen is ignored (clock mapping glitch) */
    maxAgeSec: 1,
  },
} as const;

/** Music events on the SONG timeline (seconds), as the Director takes them. */
export interface SongMusicEvents {
  build: number;
  /** song time the build began to register, null when none */
  buildSince?: number | null;
  silence: number;
  silenceAt: number | null;
  dropAt: number | null;
  dropStrength: number;
  /** changes with every new drop (live path); absent for scripted events */
  dropSeq?: number;
  /** a pure function of the song time (demo / debug): not cleared on seeks */
  scripted?: boolean;
}

export interface InstrumentalWindow { start: number; end: number; kind: 'intro' | 'gap' | 'outro' }

/** Instrumental stretches of a plan (pure). `beatSec` null = tempo unknown. */
export function instrumentalWindows(plan: Plan | null, textLines: readonly number[], beatSec: number | null): InstrumentalWindow[] {
  const I = MUSIC_REACTION.INSTRUMENTAL;
  if (!plan || textLines.length === 0) return [];
  const min = beatSec ? Math.min(I.minBeatsSec[1], Math.max(I.minBeatsSec[0], I.minBeats * beatSec)) : I.minSec;
  const lines = plan.lyrics.lines;
  const out: InstrumentalWindow[] = [];
  // the RAW gap (line end → next line start) decides; the window itself is trimmed at both ends
  const add = (rawStart: number, rawEnd: number, start: number, end: number, kind: InstrumentalWindow['kind']) => {
    if (rawEnd - rawStart >= min && end - start >= I.minWindowSec) out.push({ start, end, kind });
  };
  const first = lineAppearTime(lines[textLines[0]]);
  add(0, first, 0, first - I.leadSec, 'intro');
  for (let k = 0; k + 1 < textLines.length; k++) {
    const from = lineSungEnd(lines[textLines[k]]);
    const to = lineAppearTime(lines[textLines[k + 1]]);
    add(from, to, from + I.afterLineSec, to - I.leadSec, 'gap');
  }
  const last = lineSungEnd(lines[textLines[textLines.length - 1]]);
  const songEnd = lines[lines.length - 1].end;
  add(last, songEnd, last + I.afterLineSec, songEnd, 'outro');
  return out;
}

export function instrumentalAt(windows: readonly InstrumentalWindow[], t: number): MusicEventState['instrumental'] {
  for (const w of windows) {
    if (t < w.start) break;
    if (t < w.end) return { start: w.start, end: w.end, progress: (t - w.start) / (w.end - w.start), kind: w.kind };
  }
  return null;
}

/** One scripted build → gap → drop (any part optional), on the song timeline. */
export interface MusicScriptEvent {
  /** build ramps 0 → 1 from here to the gap (or the drop) */
  buildStart?: number;
  /** silence from here to the drop */
  silenceStart?: number;
  dropAt?: number;
  strength?: number;
  /** when the scripted passage is over (default: drop / silence start + 4 s) */
  end?: number;
}

/** Scripted events at song time `t` (pure; the newest drop at or before t is reported). */
export function scriptedMusicAt(script: readonly MusicScriptEvent[], t: number): SongMusicEvents {
  const out: SongMusicEvents = { build: 0, buildSince: null, silence: 0, silenceAt: null, dropAt: null, dropStrength: 0, scripted: true };
  for (const e of script) {
    const buildEnd = e.silenceStart ?? e.dropAt ?? e.end ?? Infinity;
    const stop = e.dropAt ?? e.end ?? (e.silenceStart !== undefined ? e.silenceStart + 0.5 : Infinity);
    if (e.buildStart !== undefined && t >= e.buildStart && t < stop) {
      const p = Math.min(1, (t - e.buildStart) / Math.max(0.01, buildEnd - e.buildStart));
      const v = p * p * (3 - 2 * p);
      if (v > out.build) { out.build = v; out.buildSince = e.buildStart; }
    }
    if (e.silenceStart !== undefined && t >= e.silenceStart + 0.12 && t < stop) {
      out.silence = Math.min(1, (t - e.silenceStart - 0.12) / 0.05);
      out.silenceAt = e.silenceStart;
    }
    if (e.dropAt !== undefined && t >= e.dropAt && (out.dropAt === null || e.dropAt > out.dropAt)) {
      out.dropAt = e.dropAt;
      out.dropStrength = e.strength ?? 0.9;
    }
  }
  return out;
}

/** debug `&music=build|silence|drop|all`: a repeating script (every 8 s of song time), pure */
export function debugMusicAt(kind: string | undefined, t: number): SongMusicEvents | null {
  if (kind !== 'build' && kind !== 'silence' && kind !== 'drop' && kind !== 'all') return null;
  const base = Math.floor(t / 8) * 8;
  const cycle = (b: number): MusicScriptEvent =>
    kind === 'build' ? { buildStart: b + 1, end: b + 7 }
      : kind === 'silence' ? { silenceStart: b + 4, end: b + 4.6 }
        : kind === 'drop' ? { dropAt: b + 4, strength: 0.9 }
          : { buildStart: b, silenceStart: b + 5.5, dropAt: b + 6, strength: 0.9 };
  return scriptedMusicAt([cycle(base - 8), cycle(base)], t);
}

/** trauma kick of a drop for its strength */
export function dropKick(strength: number): number {
  const [lo, hi] = MUSIC_REACTION.DROP.kick;
  return lo + (hi - lo) * Math.min(1, Math.max(0, strength));
}

/** trauma floor of a build (0..BUILD_TRAUMA_MAX) */
export function buildTrauma(build: number): number {
  return MUSIC_REACTION.BUILD_TRAUMA_MAX * Math.min(1, Math.max(0, build)) ** 1.5;
}

/**
 * The build's camera cue: the existing 'push-in' move, driven so its zoom FOLLOWS the build
 * value (progress is the inverse of the move's sine ease), so a build that collapses lets go
 * smoothly and nothing depends on knowing how long the build will last.
 */
export function buildPushCue(build: number, since: number, t: number, seed: number): CameraCueState {
  const b = Math.min(1, Math.max(0, build));
  return {
    id: 'push-in', reason: 'build', start: since, duration: Math.max(0.1, t - since),
    progress: (0.85 * Math.acos(1 - 2 * b)) / Math.PI,
    intensity: MUSIC_REACTION.BUILD_PUSH_INTENSITY, sign: 1, seed, big: false,
  };
}

export type DropReaction = 'crash' | 'punch' | 'none';

/** The drop's camera cue at song time `t` (null once it is over / for 'none'). */
export function dropCue(kind: DropReaction, dropAt: number, strength: number, beatSec: number, t: number, seed: number): CameraCueState | null {
  const D = MUSIC_REACTION.DROP;
  if (kind === 'none') return null;
  const clampTo = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));
  if (kind === 'crash') {
    const duration = clampTo(D.crashBeats * beatSec, D.crashSec);
    // the move's slam starts 12 % in (after its anticipation): put the slam on the drop
    const start = dropAt - 0.12 * duration;
    if (t < start || t >= start + duration) return null;
    return { id: 'crash-zoom', reason: 'drop', start, duration, progress: (t - start) / duration, intensity: 0.5 + 0.5 * strength, sign: 1, seed, big: true };
  }
  const duration = clampTo(D.punchBeats * beatSec, D.punchSec);
  if (t < dropAt || t >= dropAt + duration) return null;
  return { id: 'zoom-punch', reason: 'drop', start: dropAt, duration, progress: (t - dropAt) / duration, intensity: Math.min(1, 0.4 + 0.6 * strength), sign: 1, seed, big: false };
}
