// Runs the word aligner while a song plays: every few seconds the part just heard goes through the
// lyrics model (native side), the worker finds the words in it, and the measured times are handed
// to the app — and remembered, so the next time the song plays every word is known from the start.
// The sound itself is never stored.
import type { LyricLine } from '../types';
import { compose, measuredShare, mergeTimes, parseSaved, replayShift, textPrint, type Composed, type SavedTimes } from './compose';
import { FRAME_SEC, type Measurement } from './measure';
import type { AlignReply, AlignRequest } from './session';
import { columnsFor } from './tokens';

export const ALIGNER = {
  /** the model hears at most this much at once, seconds (its fixed input is 800 frames = 16 s) */
  WINDOW_SEC: 15.8,
  /** context around the part that is kept (edges are heard badly), seconds */
  CONTEXT_SEC: 2,
  /** a new part is analysed when this much new sound is there … */
  STEP_SEC: 10,
  /** … and at first already after this much, to find the song's offset early */
  FIRST_SEC: 14,
  /** the newest sound may still be on its way into the recorder, seconds */
  LAG_SEC: 0.4,
  /** position and wall clock may disagree by this much before it counts as a seek, seconds */
  SLIP_SEC: 0.25,
  /** a song known this completely is only checked, with this many parts, not measured again */
  KNOWN_SHARE: 0.9,
  CHECK_PARTS: 2,
  /** a remembered song is moved as a whole when it is heard this far off, seconds */
  REPLAY_MIN_SEC: 0.04,
  /** give up on this song after so many failed analyses in a row */
  MAX_FAILS: 4,
} as const;

export interface AlignBackend {
  /** rows of `cols` log probabilities + voicing, 50 per second, for the sound heard from that wall clock on */
  emit(startEpochMs: number, secs: number, cols: number[]): Promise<Float32Array>;
}

export interface AlignPort {
  postMessage(m: AlignRequest, transfer?: Transferable[]): void;
  onmessage: ((e: { data: AlignReply }) => void) | null;
}

export interface AlignerStatus { state: 'off' | 'listening' | 'measuring' | 'known'; share: number; shift: number | null; fails: number; lastMs: number }

interface Song {
  wordSynced: boolean;
  id: number;
  lines: LyricLine[];
  text: string;
  cols: number[];
  key: string;
  user: number;
  saved: SavedTimes | null;
  known: boolean;
  parts: number;
  fails: number;
  replay: number;
}

export class WordAligner {
  private readonly backend: AlignBackend;
  private readonly port: AlignPort;
  private readonly store: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> };
  private song: Song | null = null;
  private nextId = 1;
  /** current uninterrupted stretch: wall clock and position of its first and last tick */
  private from: { epoch: number; pos: number } | null = null;
  private last: { epoch: number; pos: number } | null = null;
  /** position up to which this stretch was analysed */
  private doneTo = 0;
  private busy = false;
  private lastMs = 0;
  /** new word times for the current song (positions of the player) */
  onTimes: ((c: Composed, info: { shift: number; user: number; fromMemory: boolean }) => void) | null = null;
  onPart: ((e: { from: number; to: number; ms: number; share: number; aligned: number; shift: number | null; known: number }) => void) | null = null;
  onError: ((message: string) => void) | null = null;

  constructor(backend: AlignBackend, port: AlignPort, store: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> }) {
    this.backend = backend;
    this.port = port;
    this.store = store;
    port.onmessage = (e) => this.measured(e.data);
  }

  get status(): AlignerStatus {
    const s = this.song;
    return {
      state: !s || s.fails >= ALIGNER.MAX_FAILS ? 'off' : this.finished(s) ? 'known' : s.saved ? 'measuring' : 'listening',
      share: measuredShare(s?.saved ?? null), shift: s?.saved?.shift ?? null, fails: s?.fails ?? 0, lastMs: this.lastMs,
    };
  }

  /** `lines`: the record's own lines with their words (copied; never the corrected ones). Null = none. */
  setSong(key: string, lines: readonly LyricLine[] | null, wordSynced: boolean, durationSec: number, userOffsetMs: number): void {
    this.song = null;
    if (!lines || !lines.some((l) => l.words.length)) return;
    const own = structuredClone(lines) as LyricLine[];
    const cols = columnsFor(own.flatMap((l) => l.words.map((w) => w.text)));
    const s: Song = { id: this.nextId++, lines: own, text: textPrint(own), cols, wordSynced, key: `words:${key}`, user: userOffsetMs, saved: null, known: false, parts: 0, fails: 0, replay: 0 };
    this.song = s;
    this.port.postMessage({ t: 'load', song: s.id, lines: own, wordSynced, durationSec, cols });
    this.cut();
    void this.store.get(s.key).then((json) => {
      if (this.song !== s || s.saved) return;
      const saved = parseSaved(json, own);
      if (!saved) return;
      s.saved = saved;
      s.user = saved.user;
      s.known = measuredShare(saved) >= ALIGNER.KNOWN_SHARE;
      this.onTimes?.(compose(own, saved, wordSynced), { shift: saved.shift, user: saved.user, fromMemory: true });
    }).catch(() => { /* measured again */ });
  }

  /** pause, seek: what comes next does not continue what was heard */
  cut(): void {
    this.from = this.last = null;
  }

  /** every frame: the wall clock and the player position (without any lyric offset) */
  tick(epochMs: number, position: number, playing: boolean): void {
    if (!playing) { this.cut(); return; }
    const l = this.last;
    if (l && Math.abs((position - l.pos) - (epochMs - l.epoch) / 1000) > ALIGNER.SLIP_SEC) this.cut();
    if (!this.from) { this.from = { epoch: epochMs, pos: position }; this.doneTo = position; }
    this.last = { epoch: epochMs, pos: position };
    this.maybeRun();
  }

  private finished(s: Song): boolean {
    return s.known && s.parts >= ALIGNER.CHECK_PARTS;
  }

  private maybeRun(): void {
    const s = this.song;
    if (!s || this.busy || !this.from || !this.last || s.fails >= ALIGNER.MAX_FAILS || this.finished(s)) return;
    const A = ALIGNER;
    const end = this.last.pos - A.LAG_SEC;
    const fresh = end - A.CONTEXT_SEC - this.doneTo;
    if (fresh < (s.parts === 0 ? A.FIRST_SEC - A.CONTEXT_SEC : A.STEP_SEC)) return;
    const start = Math.max(this.from.pos, this.doneTo - A.CONTEXT_SEC, end - A.WINDOW_SEC);
    const keepFrom = Math.max(this.doneTo, start);
    const keepTo = end - A.CONTEXT_SEC;
    const startEpoch = this.last.epoch - (this.last.pos - start) * 1000;
    const stretch = this.from;
    this.busy = true;
    const t0 = performance.now();
    this.backend.emit(startEpoch, end - start, s.cols).then((rows) => {
      this.busy = false;
      this.lastMs = performance.now() - t0;
      if (this.song !== s) return;
      s.fails = 0;
      s.parts++;
      if (this.from === stretch) this.doneTo = keepTo;
      this.port.postMessage({
        t: 'rows', song: s.id, rows, startSec: start,
        keepFrom: Math.round((keepFrom - start) / FRAME_SEC), keepTo: Math.round((keepTo - start) / FRAME_SEC),
      }, [rows.buffer as ArrayBuffer]);
    }).catch((e) => {
      this.busy = false;
      if (this.song !== s) return;
      s.fails++;
      if (this.from === stretch) this.doneTo = keepTo; // that part is lost, go on with the next
      this.onError?.(String((e as Error)?.message ?? e));
    });
  }

  private measured(r: AlignReply): void {
    const s = this.song;
    if (!s || r.song !== s.id) return;
    const m: Measurement = r.m;
    this.onPart?.({ from: this.from?.pos ?? 0, to: this.doneTo, ms: Math.round(this.lastMs + r.ms), share: m.share, aligned: m.aligned, shift: m.shift, known: measuredShare(s.saved) });
    if (s.saved) {
      // heard before: is the player's clock where it was then?
      const by = replayShift(s.saved, m);
      if (by !== null && Math.abs(by) >= ALIGNER.REPLAY_MIN_SEC) {
        s.saved = { ...s.saved, shift: s.saved.shift + by, lines: s.saved.lines.map((l) => l && l.map(([a, b, h]) => [a + by, b + by, h])) };
        s.replay += by;
      } else if (s.known) return;
    }
    const next = s.known ? s.saved : mergeTimes(s.saved, m, s.text, s.user);
    if (!next) return;
    s.saved = next;
    void this.store.put(s.key, JSON.stringify(next)).catch(() => { /* measured again next time */ });
    this.onTimes?.(compose(s.lines, next, s.wordSynced), { shift: next.shift, user: next.user, fromMemory: false });
  }
}

export function createAlignWorker(): AlignPort {
  return new Worker(new URL('./alignWorker.ts', import.meta.url), { type: 'module' }) as unknown as AlignPort;
}
