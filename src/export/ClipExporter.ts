// Clip export (package 10): record-then-render.
//
// The song's audio exists only while it plays (DRM), so a clip is made in two steps:
//   1. capture, in real time, while the user simply listens: the native recorder keeps the tap's
//      stereo (src-tauri/src/clip.rs) and the input tape keeps what drove the picture
//      (./tape.ts) — both for the last minutes, in memory. A part that was already heard is
//      "captured"; anything else is captured by playing it once ("waiting").
//   2. render, offline: the engine is run again over the range from the tape, at the clip's own
//      aspect, size and frame rate, on a virtual clock (src/core/clock.ts) — every frame is
//      finished (type set, assets loaded) before it is encoded, so the file has an exact frame
//      rate and none of the live hitches, whatever the machine or the window was doing.
// Frames go canvas → VideoEncoder (hardware H.264) → native → .mp4 with the audio range as AAC.
import { Matrix4 } from 'three';
import { Text } from 'troika-three-text';
import { releaseVirtualClock, setVirtualClock, wallNow } from '../core/clock';
import type { BeatGrid, LyricsResult, NowPlayingInfo, Plan, SongMood } from '../core/types';
import type { Director } from '../director/Director';
import type { SongMusicEvents } from '../director/musicState';
import { lineScreenBox } from '../layers/background/textBox';
import { getFocusRegistry } from '../layers/shared/focus';
import type { Stage } from '../stage/Stage';
import { ClipEncoder, encoderAvailable, packChunks } from './encoder';
import { drawOverlays, OVERLAY, tagAlpha, tagArea, type OverlayText } from './overlay';
import { CLIP, clampRange, clipFileName, fitBox, frameCount, outputSize, type ClipAspect, type ClipOptions, type ClipRange } from './spec';
import type { InputTape, TapeFrame, TapeSegment } from './tape';

export interface ExportHost {
  isDemo: boolean;
  isTauri: boolean;
  stage: Stage;
  director: Director;
  tape: InputTape;
  nowPlaying(): NowPlayingInfo | null;
  lyrics(): LyricsResult | null;
  plan(): Plan | null;
  /** the song identity of the last live frame */
  mood(): SongMood | null;
  comfort(): { calm: number; flashLimit: boolean };
  /** ink for the overlays (sRGB 0..1) and whether the song is on light paper */
  ink(): { color: [number, number, number]; paper: boolean };
  /** where the audio comes from now */
  audioSource(): 'tap' | 'blackhole' | 'mic' | null;
  /** demo: the synthetic inputs at a song time */
  demoInput?(songTime: number): { grid: BeatGrid | null; music: SongMusicEvents | null; bpm: number };
  /** stop / resume the live picture (the analysis keeps running) */
  setOffline(on: boolean): void;
  /** ask the player to play from `sec` (the user's "record this part") */
  playFrom(sec: number): Promise<void>;
}

export interface ClipJob {
  range: ClipRange;
  options: ClipOptions;
  /** texts of the overlays (the interface's language) */
  title: string;
  artist: string;
  creditText: string;
  titleFont: string;
  /** no audio track (the user chose to export without sound) */
  silent?: boolean;
  /** debug: a white square in the top right corner on every beat (A/V alignment check) */
  beatMark?: boolean;
}

export type ClipPhase = 'idle' | 'waiting' | 'preparing' | 'rendering' | 'saving' | 'done' | 'error';
export type ClipError = 'no-song' | 'no-encoder' | 'no-audio' | 'song-changed' | 'not-captured' | 'failed';

export interface ClipResult {
  path: string;
  bytes: number;
  frames: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  audio: 'tap' | 'synth' | 'none';
  audioRate: number;
  audioSpreadMs: number;
  /** timings of the run, ms */
  rehearseMs: number;
  renderMs: number;
  saveMs: number;
  /** frames that waited for type to be set / how long the longest waited */
  waitedFrames: number;
  waitedMaxMs: number;
  videoBytes: number;
}

export interface ClipStatus {
  phase: ClipPhase;
  /** 0..1 of the current phase (waiting: how much of the range is captured) */
  progress: number;
  error?: ClipError;
  detail?: string;
  job?: ClipJob;
  result?: ClipResult;
}

// ---- pending type-setting --------------------------------------------------------------------
// troika sets type in a worker; live, a word appears a frame or two after it was asked for. An
// offline frame must not be encoded before its type is set: count the syncs in flight.
let pendingSyncs = 0;
let syncCounterInstalled = false;
function installSyncCounter(): void {
  if (syncCounterInstalled) return;
  syncCounterInstalled = true;
  type SyncText = { _needsSync?: boolean; _isSyncing?: boolean; sync(cb?: () => void): void };
  const proto = Text.prototype as unknown as SyncText;
  const original = proto.sync;
  proto.sync = function sync(this: SyncText, cb?: () => void) {
    // troika calls the callback only for a sync it really starts (or queues behind a running one)
    if (!this._needsSync) { original.call(this, cb); return; }
    pendingSyncs++;
    let counted = true;
    original.call(this, () => { if (counted) { counted = false; pendingSyncs--; } cb?.(); });
  };
}

// ---- yielding without timers (a hidden page's timers are throttled to seconds) ------------------
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const waiters: (() => void)[] = [];
if (channel) channel.port1.onmessage = () => waiters.shift()?.();
function breathe(): Promise<void> {
  if (!channel) return new Promise((r) => setTimeout(r, 0));
  return new Promise((r) => { waiters.push(r); channel.port2.postMessage(0); });
}
async function idle(ms: number): Promise<void> {
  const until = performance.now() + ms;
  while (performance.now() < until) await breathe();
}

async function invoke<T>(cmd: string, args?: unknown): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args as never);
}

const CANCELLED = Symbol('cancelled');

export class ClipExporter {
  private host: ExportHost;
  private listeners = new Set<() => void>();
  status: ClipStatus = { phase: 'idle', progress: 0 };
  private cancelFlag = false;
  private running = false;
  private songChanged = false;
  private previewAspect: ClipAspect | null = null;
  private previewArea: { left: number; top: number; width: number; height: number } | null = null;
  private keepOn = false;

  constructor(host: ExportHost) {
    this.host = host;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(s: ClipStatus): void {
    this.status = s;
    for (const fn of this.listeners) fn();
  }

  /** rendering or saving: the live picture is suspended */
  get busy(): boolean { return this.running; }

  available(): boolean {
    return this.host.isTauri && encoderAvailable();
  }

  // ---- capture ------------------------------------------------------------------------------

  /** Keep the playing song's audio in memory for instant export (on by default; the export sheet's switch). */
  async keepAudio(on: boolean): Promise<void> {
    this.keepOn = on;
    if (!this.host.isTauri) return;
    try { await invoke('clip_keep', { on }); } catch { /* older shell */ }
  }
  get keeping(): boolean { return this.keepOn; }

  /** 0..1: how much of the range could be exported right now (1 = all of it, in one piece) */
  captured(range: ClipRange): number {
    if (this.host.isDemo) return 1;
    return this.host.tape.find(range) ? 1 : this.host.tape.coverage(range);
  }

  /** song-time stretches held on the tape (the sheet marks the lines inside them) */
  heard(): { start: number; end: number }[] {
    return this.host.isDemo ? [] : this.host.tape.segments().map((s) => ({ start: s.start, end: s.end }));
  }

  // ---- preview ------------------------------------------------------------------------------

  /** Show the stage in the export frame, letterboxed into `area` (css px); null = the whole window. */
  preview(aspect: ClipAspect | null, area?: { left: number; top: number; width: number; height: number }): void {
    this.previewAspect = aspect;
    this.previewArea = aspect && area ? area : null;
    this.applyPreview();
  }

  private applyPreview(): void {
    const a = this.previewAspect;
    const area = this.previewArea;
    if (!a || !area) { this.host.stage.setBox(null); return; }
    this.host.stage.setBox(fitBox(area, outputSize(a, '1080').aspect));
  }

  // ---- the job ------------------------------------------------------------------------------

  /** The song changed (main.ts, before the engine drops the old plan). */
  trackChanged(): void {
    if (this.running) { this.songChanged = true; this.cancelFlag = true; return; }
    if (this.status.phase === 'waiting') this.fail('song-changed');
    else if (this.status.phase !== 'idle') this.set({ phase: 'idle', progress: 0 });
  }

  cancel(): void {
    if (this.running) { this.cancelFlag = true; return; }
    if (this.status.phase !== 'idle') this.set({ phase: 'idle', progress: 0 });
  }

  /** back to idle from done / error */
  dismiss(): void {
    if (!this.running && this.status.phase !== 'waiting') this.set({ phase: 'idle', progress: 0 });
  }

  private fail(error: ClipError, detail?: string): void {
    this.set({ phase: 'error', progress: 0, error, detail, job: this.status.job });
  }

  /**
   * Export `job`. A range that is already captured renders at once; otherwise the exporter waits
   * for it to be played ("waiting", `record()` asks the player to play it) and renders as soon as
   * the last frame of the range has gone by.
   */
  start(job: ClipJob): void {
    if (this.running) return;
    const np = this.host.nowPlaying();
    if (!np || !this.host.plan()) { this.set({ phase: 'error', progress: 0, error: 'no-song', job }); return; }
    if (!encoderAvailable() || !this.host.isTauri) { this.set({ phase: 'error', progress: 0, error: 'no-encoder', job }); return; }
    job = { ...job, range: clampRange(job.range, np.duration) };
    if (!this.host.isDemo && !job.silent && this.host.audioSource() !== 'tap') { this.set({ phase: 'error', progress: 0, error: 'no-audio', job }); return; }
    if (this.host.isDemo || this.host.tape.find(job.range)) { void this.run(job); return; }
    this.set({ phase: 'waiting', progress: this.host.tape.coverage(job.range), job });
  }

  /** "Record this part": play the song from just before the range (the user's click). */
  async record(): Promise<boolean> {
    const job = this.status.job;
    if (this.status.phase !== 'waiting' || !job) return false;
    try {
      await this.host.playFrom(Math.max(0, job.range.start - CLIP.preRollSec - 0.5));
      return true;
    } catch {
      return false;
    }
  }

  /** Called by the live loop (a few times a second is enough): a waiting job starts when its range is on the tape. */
  tick(): void {
    const s = this.status;
    if (s.phase !== 'waiting' || !s.job || this.running) return;
    if (this.host.tape.find(s.job.range)) { void this.run(s.job); return; }
    const p = this.host.tape.coverage(s.job.range);
    if (Math.abs(p - s.progress) > 0.004) this.set({ ...s, progress: p });
  }

  private check(): void {
    if (this.cancelFlag) throw CANCELLED;
  }

  private async run(job: ClipJob): Promise<void> {
    this.running = true;
    this.cancelFlag = false;
    this.set({ phase: 'preparing', progress: 0, job });
    const host = this.host;
    const size = outputSize(job.options.aspect, job.options.quality);
    const fps = job.options.fps;
    let encoder: ClipEncoder | null = null;
    let began = false;
    // the render goes on when the window is hidden or closed meanwhile
    void invoke('clip_hold', { on: true }).catch(() => undefined);
    try {
      installSyncCounter();
      const np = host.nowPlaying();
      if (!np) throw new Error('no-song');
      // where the range is on the tape, and the audio that was playing then
      const seg = host.isDemo ? null : host.tape.find(job.range);
      if (!host.isDemo && !seg) throw new Error('not-captured');
      let audio: Record<string, unknown> = { kind: 'none' };
      let audioKind: ClipResult['audio'] = 'none';
      if (host.isDemo) {
        if (!job.silent) { audio = { kind: 'synth', startSec: job.range.start, bpm: host.demoInput?.(job.range.start).bpm ?? 120 }; audioKind = 'synth'; }
      } else if (!job.silent) {
        const skew = await clockSkewMs();
        audio = { kind: 'tap', startEpochMs: host.tape.epochAt(seg!, job.range.start) + skew };
        audioKind = 'tap';
        const info = await invoke<{ fromEpochMs: number; toEpochMs: number }>('clip_audio_info');
        const from = audio.startEpochMs as number;
        if (!(info.fromEpochMs <= from && info.toEpochMs >= from + (job.range.end - job.range.start) * 1000 - 300)) throw new Error('no-audio');
      }
      try { await document.fonts.load(`40px ${job.titleFont}`); } catch { /* falls back to the system serif */ }
      encoder = await ClipEncoder.create(size, fps);
      this.check();

      // ---- the engine, offline ----
      host.setOffline(true);
      host.stage.setOutput({ width: size.width, height: size.height, pixelRatio: size.pixelRatio });
      const frames = frameCount(job.range, fps);
      const input = (prev: number, t: number): TapeFrame => {
        if (seg) return host.tape.inputAt(seg, prev, t);
        const d = host.demoInput?.(t);
        return { epochMs: 0, songTime: t, grid: d?.grid ?? null, audio: null, mood: host.mood(), music: d?.music ?? null, lyricsTrusted: true };
      };
      let clock = wallNow();
      const draw = (prev: number, t: number, stepSec: number) => {
        clock += stepSec * 1000;
        setVirtualClock(clock);
        this.drawFrame(seg, input(prev, t), t);
      };

      // 1. rehearsal: walk the range coarsely so fonts, glyphs, emoji, textures and shaders it
      //    needs are loaded before any frame counts
      const t0 = performance.now();
      const first = job.range.start - CLIP.preRollSec;
      for (let t = first; t <= job.range.end; t += CLIP.rehearseStepSec) {
        this.check();
        draw(t - CLIP.rehearseStepSec, t, CLIP.rehearseStepSec);
        await breathe();
        this.set({ phase: 'preparing', progress: (t - first) / (job.range.end - first), job });
      }
      await this.settle(600);
      await idle(150);
      await this.settle(600);
      const rehearseMs = performance.now() - t0;

      // 2. the real pass: a pre-roll that is drawn but not kept, then every frame of the clip
      const t1 = performance.now();
      const composite = document.createElement('canvas');
      composite.width = size.width;
      composite.height = size.height;
      const g2 = composite.getContext('2d', { alpha: false });
      if (!g2) throw new Error('no 2d canvas');
      const ink = host.ink();
      const overlay: OverlayText = {
        title: job.options.titleTag ? job.title : null, artist: job.options.titleTag ? job.artist : null,
        credit: job.options.credit ? job.creditText : null, titleFont: job.titleFont, ink: ink.color, paper: ink.paper,
      };
      const needsComposite = !!(overlay.title || overlay.credit || job.options.fade || job.beatMark);
      const step = 1 / fps;
      const pre = Math.round(CLIP.preRollSec * fps);
      let waitedFrames = 0;
      let waitedMaxMs = 0;
      let tagGate = 1;
      const viewProj = new Matrix4();
      for (let k = -pre; k < frames; k++) {
        this.check();
        const t = job.range.start + k * step;
        draw(t - step, t, step);
        // type asked for by this frame is set before the frame is kept
        if (pendingSyncs > 0) {
          const w0 = performance.now();
          await this.settle(1500);
          this.check();
          draw(t, t, 0);
          waitedFrames++;
          waitedMaxMs = Math.max(waitedMaxMs, performance.now() - w0);
        }
        if (k < 0) { if (k % 8 === 0) await breathe(); continue; }
        if (encoder.error) throw new Error(`encoder: ${encoder.error}`);
        const sec = k * step;
        if (needsComposite) {
          g2.drawImage(host.stage.canvas, 0, 0, size.width, size.height);
          // the title tag steps aside while lyric type reaches into its corner
          if (overlay.title && tagAlpha(sec) > 0) {
            const cam = host.stage.camera;
            viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
            const box = lineScreenBox(getFocusRegistry(host.stage.scene).all(), viewProj.elements, size.aspect, 'line');
            const area = tagArea(size.aspect);
            const pad = OVERLAY.tagAvoidPad;
            const hit = !!box && box[0] - box[2] < area[2] + pad && box[0] + box[2] > area[0] - pad && box[1] - box[3] < area[3] + pad && box[1] + box[3] > area[1] - pad;
            tagGate += ((hit ? 0 : 1) - tagGate) * Math.min(1, step * (hit ? 9 : 4));
          }
          drawOverlays(g2, size.width, size.height, sec, job.range, overlay, tagGate, job.options.fade);
          if (job.beatMark) {
            const beat = 60 / (host.demoInput?.(t).bpm ?? 120);
            const phase = ((t % beat) + beat) % beat;
            g2.fillStyle = phase < 0.1 ? '#fff' : '#000';
            const m = Math.round(size.width * 0.08);
            g2.fillRect(size.width - m, 0, m, m);
          }
          encoder.encode(composite, k);
        } else {
          encoder.encode(host.stage.canvas, k);
        }
        while (encoder.backlog > 8) { await breathe(); this.check(); }
        if (k % 2 === 0) {
          await breathe();
          this.set({ phase: 'rendering', progress: (k + 1) / frames, job });
        }
      }
      const video = await encoder.finish();
      encoder = null;
      const renderMs = performance.now() - t1;
      this.check();
      // the live picture comes back while the file is written
      this.restoreLive();

      // ---- the file ----
      this.set({ phase: 'saving', progress: 0, job });
      const t2 = performance.now();
      const path = await invoke<string>('clip_begin', {
        spec: {
          dir: job.options.dir, name: clipFileName(np.artist, np.title, job.range), width: size.width, height: size.height, fps,
          avcc: Array.from(video.avcc), fullRange: video.fullRange, durationSec: frames / fps, audio,
          fadeInSec: job.options.fade ? CLIP.audioInSec : 0, fadeOutSec: job.options.fade ? CLIP.audioOutSec : 0,
        },
      });
      began = true;
      const bodies = packChunks(video.chunks);
      for (let i = 0; i < bodies.length; i++) {
        this.check();
        await invoke('clip_video', bodies[i]);
        this.set({ phase: 'saving', progress: ((i + 1) / bodies.length) * 0.8, job });
      }
      const res = await invoke<{ path: string; bytes: number; frames: number; durationSec: number; audioRate: number; audioSpreadMs: number }>('clip_finish');
      began = false;
      this.set({
        phase: 'done', progress: 1, job,
        result: {
          path: res.path || path, bytes: res.bytes, frames: res.frames, durationSec: res.durationSec, width: size.width, height: size.height, fps,
          audio: audioKind, audioRate: res.audioRate, audioSpreadMs: res.audioSpreadMs,
          rehearseMs, renderMs, saveMs: performance.now() - t2, waitedFrames, waitedMaxMs, videoBytes: video.bytes,
        },
      });
    } catch (e) {
      encoder?.abort();
      if (began) void invoke('clip_cancel').catch(() => undefined);
      const msg = e === CANCELLED ? '' : String((e as Error)?.message ?? e);
      if (e === CANCELLED) {
        // a song change already reported itself; a plain cancel returns to the sheet
        if (this.songChanged) this.fail('song-changed');
        else this.set({ phase: 'idle', progress: 0 });
      } else if (msg === 'no-song' || msg === 'no-encoder' || msg === 'no-audio' || msg === 'not-captured') {
        this.fail(msg);
      } else {
        console.error('[clip]', e);
        this.fail('failed', msg);
      }
    } finally {
      this.restoreLive();
      void invoke('clip_hold', { on: false }).catch(() => undefined);
      this.running = false;
      this.cancelFlag = false;
      this.songChanged = false;
    }
  }

  private restoreLive(): void {
    releaseVirtualClock();
    this.host.stage.setOutput(null);
    this.applyPreview();
    this.host.setOffline(false);
  }

  /** One engine frame at song time `t` from recorded (or synthetic) inputs. */
  private drawFrame(_seg: TapeSegment | null, f: TapeFrame, t: number): void {
    const host = this.host;
    const df = host.director.update({
      songTime: t, playing: true, grid: f.grid, audio: f.audio, mood: f.mood ?? host.mood(), music: f.music,
      lyricsTrusted: f.lyricsTrusted, comfort: host.comfort(),
    });
    host.stage.render(df);
  }

  /** Wait (≤ `maxMs`) until no type-setting is in flight. */
  private async settle(maxMs: number): Promise<void> {
    const until = performance.now() + maxMs;
    while (pendingSyncs > 0 && performance.now() < until) await breathe();
  }

  // ---- shell helpers --------------------------------------------------------------------------

  async defaultDir(): Promise<string> {
    if (!this.host.isTauri) return '';
    try { return await invoke<string>('clip_default_dir'); } catch { return ''; }
  }

  async reveal(path: string): Promise<void> {
    try { await invoke('clip_reveal', { path }); } catch { /* the file was moved */ }
  }
}

/** native wall clock − Date.now(), ms (both are the system's wall clock; this only removes a possible constant) */
async function clockSkewMs(): Promise<number> {
  let best = { rtt: Infinity, skew: 0 };
  for (let i = 0; i < 5; i++) {
    const a = Date.now();
    const p0 = performance.now();
    const native = await invoke<number>('clip_clock');
    const rtt = performance.now() - p0;
    if (rtt < best.rtt) best = { rtt, skew: native - (a + rtt / 2) };
  }
  // Date.now() has 1 ms steps: a skew inside that is noise
  return Math.abs(best.skew) < 2 ? 0 : best.skew;
}
