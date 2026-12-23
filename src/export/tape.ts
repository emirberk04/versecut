// Clip export (package 10): the input tape. While a song plays, every live frame's inputs to the
// Director are kept with the wall clock they were drawn at — beat grid, audio features, mood,
// musical events. A clip is rendered later from this tape, frame by frame at its own rate, and
// the same wall clock finds the audio that was playing (the native recorder, src-tauri/src/clip.rs).
// Pure: no DOM, no engine imports beyond types.
import type { AudioFrame, BeatGrid, SongMood } from '../core/types';
import type { SongMusicEvents } from '../director/musicState';
import type { ClipRange } from './spec';

export interface TapeFrame {
  /** wall clock, ms since the epoch */
  epochMs: number;
  /** song time on the lyric clock, seconds (what the frame was drawn for) */
  songTime: number;
  /** beat grid on the song timeline */
  grid: BeatGrid | null;
  audio: AudioFrame | null;
  mood: SongMood | null;
  music: SongMusicEvents | null;
  lyricsTrusted: boolean;
}

/** a stretch of uninterrupted playback: frames[from .. to) */
export interface TapeSegment { from: number; to: number; start: number; end: number }

export const TAPE = {
  /** seconds of playback kept (the native audio recorder keeps the same) */
  keepSec: 360,
  /** song time and wall clock may disagree by this much between two frames before it counts as a seek, seconds */
  slipSec: 0.2,
  /** a gap between two frames longer than this ends the segment (parked frame loop, sleep), seconds */
  gapSec: 1.5,
  /** a range counts as captured when a segment covers it up to this slack at either end, seconds */
  edgeSec: 0.05,
} as const;

export class InputTape {
  private frames: TapeFrame[] = [];
  /** indices where a new segment starts (always includes 0 when there are frames) */
  private starts: number[] = [];

  reset(): void {
    this.frames = [];
    this.starts = [];
  }

  get length(): number { return this.frames.length; }

  /** The next frame does not continue the last one (pause, seek, song change inside the same tape). */
  cut(): void {
    this.cutNext = true;
  }
  private cutNext = false;

  push(f: TapeFrame): void {
    const prev = this.frames[this.frames.length - 1];
    let fresh = !prev || this.cutNext;
    if (prev && !fresh) {
      const dWall = (f.epochMs - prev.epochMs) / 1000;
      const dSong = f.songTime - prev.songTime;
      // the lyric clock may glide a little against the player (automatic sync: ≤ 0.12 s/s)
      if (dWall <= 0 || dWall > TAPE.gapSec || dSong < 0 || Math.abs(dSong - dWall) > Math.max(TAPE.slipSec, dWall * 0.2)) fresh = true;
    }
    this.cutNext = false;
    if (fresh) this.starts.push(this.frames.length);
    this.frames.push(f);
    this.prune(f.epochMs);
  }

  private prune(nowEpochMs: number): void {
    const limit = nowEpochMs - TAPE.keepSec * 1000;
    if (!this.frames.length || this.frames[0].epochMs >= limit) return;
    // drop in blocks (not every frame): find the first frame to keep
    let n = 0;
    while (n < this.frames.length && this.frames[n].epochMs < limit) n++;
    if (n < 600 && n < this.frames.length) return;
    this.frames.splice(0, n);
    // the stretch that was cut into now starts at 0; later stretches shift
    const tail = this.starts.map((x) => x - n).filter((x) => x > 0);
    this.starts = this.frames.length ? [0, ...tail] : [];
  }

  /** every uninterrupted stretch, oldest first */
  segments(): TapeSegment[] {
    const out: TapeSegment[] = [];
    for (let i = 0; i < this.starts.length; i++) {
      const from = this.starts[i];
      const to = i + 1 < this.starts.length ? this.starts[i + 1] : this.frames.length;
      if (to - from < 2) continue;
      out.push({ from, to, start: this.frames[from].songTime, end: this.frames[to - 1].songTime });
    }
    return out;
  }

  /** the most recent stretch that covers the whole range (null: not captured in one piece) */
  find(range: ClipRange): TapeSegment | null {
    const segs = this.segments();
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      if (s.start <= range.start + TAPE.edgeSec && s.end >= range.end - TAPE.edgeSec) return s;
    }
    return null;
  }

  /** how much of the range the best single stretch holds, 0..1 (progress while the part is being played) */
  coverage(range: ClipRange): number {
    const len = Math.max(1e-6, range.end - range.start);
    let best = 0;
    for (const s of this.segments()) {
      // a clip must start at its start: only stretches that reach back to it count
      if (s.start > range.start + TAPE.edgeSec) continue;
      best = Math.max(best, (Math.min(s.end, range.end) - range.start) / len);
    }
    return Math.max(0, Math.min(1, best));
  }

  /** index of the last frame of the segment with songTime ≤ t (clamped into the segment) */
  private indexAt(seg: TapeSegment, t: number): number {
    let lo = seg.from;
    let hi = seg.to - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.frames[mid].songTime <= t) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /** wall clock (ms since the epoch) at which song time `t` was on screen */
  epochAt(seg: TapeSegment, t: number): number {
    const i = this.indexAt(seg, t);
    const a = this.frames[i];
    const b = this.frames[Math.min(seg.to - 1, i + 1)];
    if (b === a || b.songTime <= a.songTime) return a.epochMs + (t - a.songTime) * 1000;
    return a.epochMs + ((t - a.songTime) / (b.songTime - a.songTime)) * (b.epochMs - a.epochMs);
  }

  /**
   * The inputs of an output frame that shows song time `t`, the previous output frame having
   * shown `prev`: the continuous values of the last live frame at or before `t`; an onset / hit
   * anywhere in (prev, t] counts (a 30 fps clip must not lose every other onset of a 60 Hz tape).
   */
  inputAt(seg: TapeSegment, prev: number, t: number): TapeFrame {
    const i = this.indexAt(seg, t);
    const f = this.frames[i];
    if (!f.audio) return f;
    let onset = f.audio.onset;
    let strength = f.audio.onsetStrength;
    let hit = !!f.audio.timbre?.hit;
    let rise = f.audio.timbre?.rise ?? 0;
    let riseLow = f.audio.timbre?.riseLow ?? 0;
    for (let k = i - 1; k >= seg.from && this.frames[k].songTime > prev; k--) {
      const a = this.frames[k].audio;
      if (!a) continue;
      if (a.onset) { onset = true; strength = Math.max(strength, a.onsetStrength); }
      if (a.timbre?.hit) hit = true;
      if (a.timbre) { rise = Math.max(rise, a.timbre.rise); riseLow = Math.max(riseLow, a.timbre.riseLow); }
    }
    if (onset === f.audio.onset && strength === f.audio.onsetStrength && hit === !!f.audio.timbre?.hit
      && rise === (f.audio.timbre?.rise ?? 0) && riseLow === (f.audio.timbre?.riseLow ?? 0)) return f;
    return { ...f, audio: { ...f.audio, onset, onsetStrength: strength, timbre: f.audio.timbre ? { ...f.audio.timbre, hit, rise, riseLow } : f.audio.timbre } };
  }
}
