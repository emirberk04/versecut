// System audio capture + live analysis. Two sources feed the same Web Audio graph:
//   tap   — Core Audio process tap of the playing app (macOS 14.2+, tap/TapSource.ts): no virtual
//           device, no setup; PCM arrives through an AudioWorklet node
//   input — getUserMedia on a BlackHole device (or the default input): the older path, kept for
//           older macOS versions and when system audio recording is not allowed
//
// Analysis is in-house (AnalyserNode FFT → features.ts / tempo.ts) rather than Essentia.js:
// Essentia's beat trackers are whole-track/offline algorithms, the WASM bundle is ~2 MB and
// AGPL, and the pure-TS path is unit-testable on synthetic signals and has no load step.
import type { AudioFrame, BeatGrid, KeyEstimate } from '../types';
import { AudioAnalyzer, emptyFrame } from './features';
import { EMPTY_KEY, KEY_FFT_SIZE, KeyEstimator, type KeyEstimatorOptions } from './key';
import { FeltTempo, type TempoContext } from './feltTempo';
import { MusicEventDetector, NO_MUSIC_EVENTS, type LiveMusicEvents } from './musicEvents';
import { TempoEstimator, type TempoOptions } from './tempo';
import { STARVED, starvedState } from './tap/jitter';
import type { TapDiagnostics, TapSource } from './tap/TapSource';

/** where the analysed audio comes from */
export type AudioSourceKind = 'tap' | 'blackhole' | 'mic';
/** `deviceId` of the pseudo device that stands for the process tap */
export const TAP_DEVICE_ID = 'system-audio-tap';

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  isBlackHole: boolean;
}

export interface AudioEngineOptions {
  /** default 2048 (≈43 ms window, ≈23 Hz bins at 48 kHz) */
  fftSize?: number;
  /**
   * Age of the analysed audio when a frame is produced (half FFT window + capture buffering),
   * ms. Onset times and the beat grid are shifted back by this much. Default: half the FFT
   * window + 10 ms.
   */
  latencyMs?: number;
  minOnsetIntervalMs?: number;
  onsetSensitivity?: number;
  /** beats are only emitted above this grid confidence (default 0.2) */
  minBeatConfidence?: number;
  tempo?: TempoOptions;
  /** key / mode estimation (second, long-window analyser). Set `false` to switch it off. */
  key?: KeyEstimatorOptions | false;
  /** how often the key analyser is read, ms (its FFT is long, the key moves slowly). Default 120. */
  keyIntervalMs?: number;
}

export interface AudioStartResult {
  device: AudioInputDevice;
  /** true when no BlackHole device was found and the default input (microphone) is used */
  fallback: boolean;
  sampleRate: number;
  source: AudioSourceKind;
}

export interface OnsetEvent {
  /** performance.now() ms at which the onset happened (latency compensated) */
  time: number;
  strength: number;
}

export interface BeatEvent {
  /** performance.now() ms of the beat according to the grid */
  time: number;
  /** running beat counter since the last reset */
  index: number;
  bpm: number;
  confidence: number;
}

export type Unsubscribe = () => void;

const ONSET_HISTORY_MS = 60_000;
/** frames quieter than this (normalised RMS) do not count towards the key */
const KEY_MIN_RMS = 0.02;
/**
 * Tap path: while the analysis window holds the transport's "no audio arrived" marker next to
 * real audio (the page stalled and the stream ran dry), the last result is held instead of
 * analysing the gap — at most this long, ms.
 */
const STARVED_HOLD_MS = 150;

export function isBlackHoleLabel(label: string): boolean {
  return /blackhole/i.test(label);
}

export class AudioEngine {
  private readonly options: AudioEngineOptions;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: AudioNode | null = null;
  /** the process tap feeding the graph (null on the input path) */
  private tap: TapSource | null = null;
  /** counts start() calls: an older async start that finishes late must not win */
  private startSeq = 0;
  private analyser: AnalyserNode | null = null;
  private sink: GainNode | null = null;
  private analyzer: AudioAnalyzer | null = null;
  private readonly tempo: TempoEstimator;
  /** long-FFT analyser for chroma (the 2048 one cannot separate semitones below ~800 Hz) */
  private keyAnalyser: AnalyserNode | null = null;
  private readonly key: KeyEstimator | null;
  private keyFreq: Float32Array<ArrayBuffer> = new Float32Array(0);
  private lastKeyMs = NaN;
  private freq: Float32Array<ArrayBuffer> = new Float32Array(0);
  private time: Float32Array<ArrayBuffer> = new Float32Array(0);
  /** age of the analysed audio (ms) on the input path, and half the FFT window on its own */
  private latencyMs = 0;
  private halfWindowMs = 0;

  private frame: AudioFrame = emptyFrame(0);
  private grid: BeatGrid = { bpm: null, confidence: 0, phaseMs: null };
  /** the estimator's own grid (before the felt-tempo octave decision) */
  private rawGrid: BeatGrid = { bpm: null, confidence: 0, phaseMs: null };
  private readonly felt = new FeltTempo();
  private tempoContext: TempoContext | null = null;
  /** build-up / sudden silence / drop (musicEvents.ts), on the audio clock in seconds */
  private readonly events = new MusicEventDetector();
  /** grid confidence from which drops are snapped to the beat */
  private static readonly EVENT_GRID_CONFIDENCE = 0.35;
  /** seconds of timbre statistics before the song energy is trusted by the event detector */
  private static readonly EVENT_ENERGY_AFTER_SEC = 4;
  private onsets: OnsetEvent[] = [];
  private lastBeatTime = -Infinity;
  private beatIndex = 0;
  private current: AudioStartResult | null = null;
  private starvedSince = NaN;
  /** peak |sample| of the last analysed window (raw, before any gain; the tap's idle marker is not signal) */
  private peak = 0;

  private readonly onsetListeners = new Set<(e: OnsetEvent) => void>();
  private readonly beatListeners = new Set<(e: BeatEvent) => void>();

  constructor(options: AudioEngineOptions = {}) {
    this.options = options;
    this.tempo = new TempoEstimator(options.tempo);
    this.key = options.key === false ? null : new KeyEstimator(options.key);
  }

  get running(): boolean {
    return this.analyser !== null;
  }

  /** Device in use (null when stopped). */
  get device(): AudioStartResult | null {
    return this.current;
  }

  /** Source in use (null when stopped). */
  get sourceKind(): AudioSourceKind | null {
    return this.current?.source ?? null;
  }

  /**
   * Peak |sample| of the window analysed by the last update(), 0..1 raw. 0 means digital silence:
   * nothing reaches the graph (tap not delivering, device not in the output path).
   */
  get signalPeak(): number {
    return this.analyser ? this.peak : 0;
  }

  /**
   * The spectrum analysed by the last update(): dB per bin (`fftSize / 2` bins of
   * `sampleRate / fftSize` Hz), a live view that the next update overwrites. null while stopped.
   */
  get spectrumDb(): Float32Array | null {
    return this.analyser ? this.freq : null;
  }

  /** Hz per bin of `spectrumDb` (0 while stopped). */
  get binHz(): number {
    return this.analyser && this.ctx ? this.ctx.sampleRate / this.analyser.fftSize : 0;
  }

  /** Jitter buffer / transport statistics of the tap path (null on the input path). */
  get tapDiagnostics(): TapDiagnostics | null {
    return this.tap?.diagnostics ?? null;
  }

  /**
   * Age of the analysed audio when a frame is produced, ms (capture → analyser + half the FFT
   * window). Measured live on the tap path, assumed on the input path.
   */
  get analysisLatencyMs(): number {
    if (this.options.latencyMs !== undefined) return this.options.latencyMs;
    return this.tap ? this.halfWindowMs + this.tap.latencyMs : this.latencyMs;
  }

  /** Extra analyser on the running source (debug: comparing the two capture paths). */
  createDebugAnalyser(fftSize: number): AnalyserNode | null {
    if (!this.ctx || !this.source || !this.sink) return null;
    const a = this.ctx.createAnalyser();
    a.fftSize = fftSize;
    a.smoothingTimeConstant = 0;
    this.source.connect(a);
    a.connect(this.sink);
    return a;
  }

  /**
   * Audio inputs. Labels are empty until microphone permission was granted, so this asks
   * for it once when needed (`requestPermission`, default true).
   */
  async listInputDevices(requestPermission = true): Promise<AudioInputDevice[]> {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.enumerateDevices) return [];
    let devices = await media.enumerateDevices();
    const inputs = () => devices.filter((d) => d.kind === 'audioinput');
    if (requestPermission && inputs().length > 0 && inputs().every((d) => !d.label) && !this.stream) {
      try {
        const probe = await media.getUserMedia({ audio: true });
        for (const track of probe.getTracks()) track.stop();
        devices = await media.enumerateDevices();
      } catch {
        /* permission denied: return what we have */
      }
    }
    return inputs().map((d) => ({
      deviceId: d.deviceId,
      label: d.label,
      isBlackHole: isBlackHoleLabel(d.label),
    }));
  }

  /**
   * Start analysing the process tap (the Rust side must have been asked to run it:
   * tap/TapSource.ts `tapRequest`). The graph is silent until the tap delivers — while the
   * permission is undetermined, or nothing plays.
   */
  async startTap(): Promise<AudioStartResult> {
    this.stop();
    const seq = ++this.startSeq;
    const { TapSource } = await import('./tap/TapSource');
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    let tap: TapSource;
    try {
      tap = await TapSource.create(ctx);
    } catch (err) {
      void ctx.close().catch(() => undefined);
      throw err;
    }
    if (seq !== this.startSeq) {
      tap.dispose();
      void ctx.close().catch(() => undefined);
      throw new Error('superseded by another start');
    }
    this.tap = tap;
    const device: AudioInputDevice = { deviceId: TAP_DEVICE_ID, label: 'System audio', isBlackHole: false };
    return this.buildGraph(ctx, tap.node, null, { device, fallback: false, sampleRate: ctx.sampleRate, source: 'tap' });
  }

  /** Same as startInput() (the name from before the tap existed). */
  start(deviceId?: string): Promise<AudioStartResult> {
    return this.startInput(deviceId);
  }

  /**
   * Start capturing an input device. Without `deviceId` the first device whose label contains
   * "BlackHole" is used, otherwise the default input (result.fallback = true). Throws when
   * permission is denied or no input exists.
   */
  async startInput(deviceId?: string): Promise<AudioStartResult> {
    this.stop();
    const seq = ++this.startSeq;
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.getUserMedia) throw new Error('getUserMedia is not available');

    let chosen: AudioInputDevice | undefined;
    let fallback = false;
    if (deviceId === undefined) {
      const devices = await this.listInputDevices();
      chosen = devices.find((d) => d.isBlackHole);
      fallback = !chosen;
    }
    const wantId = deviceId ?? chosen?.deviceId;
    const constraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
    };
    if (wantId) constraints.deviceId = { exact: wantId };
    const stream = await media.getUserMedia({ audio: constraints, video: false });
    if (seq !== this.startSeq) {
      for (const track of stream.getTracks()) track.stop();
      throw new Error('superseded by another start');
    }

    const track = stream.getAudioTracks()[0];
    const settings = track?.getSettings?.() ?? {};
    const label = track?.label ?? chosen?.label ?? '';
    const device: AudioInputDevice = {
      deviceId: settings.deviceId ?? wantId ?? '',
      label,
      isBlackHole: isBlackHoleLabel(label),
    };
    if (deviceId !== undefined) fallback = false;

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const source = ctx.createMediaStreamSource(stream);
    const result: AudioStartResult = {
      device, fallback, sampleRate: ctx.sampleRate, source: device.isBlackHole ? 'blackhole' : 'mic',
    };
    return this.buildGraph(ctx, source, stream, result);
  }

  /** source → analyser (+ long key analyser) → muted sink → destination; shared by both sources. */
  private async buildGraph(ctx: AudioContext, source: AudioNode, stream: MediaStream | null, result: AudioStartResult): Promise<AudioStartResult> {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = this.options.fftSize ?? 2048;
    analyser.smoothingTimeConstant = 0;
    analyser.minDecibels = -120;
    analyser.maxDecibels = 0;
    // WebKit only pulls nodes that reach the destination; a muted gain keeps the graph
    // running without playing the capture back (which would feed back into BlackHole).
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(analyser);
    analyser.connect(sink);
    let keyAnalyser: AnalyserNode | null = null;
    if (this.key) {
      keyAnalyser = ctx.createAnalyser();
      keyAnalyser.fftSize = KEY_FFT_SIZE;
      keyAnalyser.smoothingTimeConstant = 0;
      keyAnalyser.minDecibels = -120;
      keyAnalyser.maxDecibels = 0;
      source.connect(keyAnalyser);
      keyAnalyser.connect(sink);
    }
    sink.connect(ctx.destination);
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        /* resumed later by resume() after a user gesture */
      }
    }

    this.ctx = ctx;
    this.stream = stream;
    this.source = source;
    this.analyser = analyser;
    this.keyAnalyser = keyAnalyser;
    this.keyFreq = new Float32Array(keyAnalyser ? keyAnalyser.frequencyBinCount : 0);
    this.sink = sink;
    this.freq = new Float32Array(analyser.frequencyBinCount);
    this.time = new Float32Array(analyser.fftSize);
    this.analyzer = new AudioAnalyzer({
      sampleRate: ctx.sampleRate,
      fftSize: analyser.fftSize,
      minOnsetIntervalMs: this.options.minOnsetIntervalMs,
      onsetSensitivity: this.options.onsetSensitivity,
    });
    this.halfWindowMs = (analyser.fftSize / 2 / ctx.sampleRate) * 1000;
    this.latencyMs = this.options.latencyMs ?? this.halfWindowMs + 10;
    this.reset();
    this.current = result;
    return this.current;
  }

  /** AudioContext state ('suspended' means a user gesture + resume() is needed). */
  get contextState(): AudioContextState | 'closed' {
    return this.ctx?.state ?? 'closed';
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
  }

  stop(): void {
    this.startSeq++;
    this.tap?.dispose();
    this.tap = null;
    try { this.source?.disconnect(); } catch { /* the tap node was disconnected by dispose() */ }
    this.analyser?.disconnect();
    this.keyAnalyser?.disconnect();
    this.sink?.disconnect();
    if (this.stream) for (const track of this.stream.getTracks()) track.stop();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.keyAnalyser = null;
    this.sink = null;
    this.analyzer = null;
    this.current = null;
    this.peak = 0;
    this.frame = emptyFrame(0);
  }

  /**
   * Forget tempo, beat grid, onsets, gains and the key (call on track change). After a seek
   * within the same song pass `{ keepKey: true, keepTempo: true }`: key and tempo are properties
   * of the whole song — the key keeps accumulating, the tempo stays and only the beat phase is
   * found again (≈2 s instead of the full warm-up).
   */
  reset(options: { keepKey?: boolean; keepTempo?: boolean } = {}): void {
    if (!options.keepKey) this.key?.reset();
    this.lastKeyMs = NaN;
    this.analyzer?.reset();
    this.tempo.reset({ keepTempo: options.keepTempo });
    // the octave decision is a property of the song: a seek keeps it, a track change does not
    if (!options.keepTempo) {
      this.felt.reset();
      this.tempoContext = null;
    }
    this.rawGrid = this.tempo.getGrid();
    this.grid = this.felt.map(this.rawGrid, this.tempo.getHalfPhase());
    this.onsets = [];
    this.lastBeatTime = -Infinity;
    this.beatIndex = 0;
    // a seek keeps the song's own level reference, the events themselves cannot be carried over
    this.events.reset({ keepLevel: options.keepTempo });
  }

  /**
   * Analyse the current audio; call once per animation frame. Fires onset / beat callbacks
   * and returns the new frame. A no-op (silent frame) while stopped.
   */
  update(now: number = performance.now()): AudioFrame {
    const analyser = this.analyser;
    const analyzer = this.analyzer;
    if (!analyser || !analyzer) {
      this.frame = emptyFrame(now);
      return this.frame;
    }
    analyser.getFloatFrequencyData(this.freq);
    analyser.getFloatTimeDomainData(this.time);
    let peak = 0;
    for (let i = this.time.length - 512; i < this.time.length; i++) {
      const v = Math.abs(this.time[i]);
      if (v > peak && v !== STARVED) peak = v;
    }
    this.peak = peak;
    const audioTime = now - this.analysisLatencyMs;
    if (this.tap && this.windowStarved(now)) {
      // hold: same levels, no onset, nothing for the tempo / timbre statistics; the grid runs on
      this.frame = { ...this.frame, onset: false, onsetStrength: 0, timbre: null };
      this.rawGrid = this.tempo.estimate(audioTime);
      this.grid = this.felt.update(this.rawGrid, this.tempo.getHalfPhase(), this.tempoContext, now);
      this.emitBeats(now);
      return this.frame;
    }
    const frame = analyzer.process(this.freq, this.time, now);
    this.frame = frame;

    this.tempo.push(audioTime, analyzer.flux);
    this.rawGrid = this.tempo.estimate(audioTime);
    this.grid = this.felt.update(this.rawGrid, this.tempo.getHalfPhase(), this.tempoContext, now);
    if (frame.time === now) {
      const g = this.grid;
      const useGrid = g.bpm !== null && g.phaseMs !== null && g.confidence >= AudioEngine.EVENT_GRID_CONFIDENCE;
      this.events.push({ t: audioTime / 1000, timbre: frame.timbre ?? null }, useGrid ? { beatSec: 60 / g.bpm!, phaseSec: g.phaseMs! / 1000 } : null);
    }

    if (frame.onset && frame.time === now) {
      const event: OnsetEvent = { time: audioTime, strength: frame.onsetStrength };
      this.onsets.push(event);
      while (this.onsets.length > 0 && now - this.onsets[0].time > ONSET_HISTORY_MS) this.onsets.shift();
      for (const cb of [...this.onsetListeners]) cb(event);
    }

    this.updateKey(now, frame);
    this.emitBeats(now);
    return frame;
  }

  /**
   * Does the analysis window mix real audio with the jitter buffer's STARVED marker (tap/jitter.ts)?
   * A window that is all marker is simply "nothing is playing" and is analysed as silence.
   */
  private windowStarved(now: number): boolean {
    if (starvedState(this.time) !== 'partial') {
      this.starvedSince = NaN;
      return false;
    }
    if (Number.isNaN(this.starvedSince)) this.starvedSince = now;
    return now - this.starvedSince <= STARVED_HOLD_MS;
  }

  /** Read the long analyser every keyIntervalMs and add its chroma to the key estimate. */
  private updateKey(now: number, frame: AudioFrame): void {
    const keyAnalyser = this.keyAnalyser;
    const key = this.key;
    if (!keyAnalyser || !key) return;
    const interval = this.options.keyIntervalMs ?? 120;
    if (Number.isNaN(this.lastKeyMs)) {
      this.lastKeyMs = now;
      return;
    }
    const dtMs = now - this.lastKeyMs;
    if (dtMs < interval) return;
    this.lastKeyMs = now;
    if (frame.rms < KEY_MIN_RMS) return; // silence / pause
    keyAnalyser.getFloatFrequencyData(this.keyFreq);
    // a long stall (hidden window) is one observation, not minutes of evidence
    key.pushSpectrum(this.keyFreq, keyAnalyser.context.sampleRate, keyAnalyser.fftSize, Math.min(dtMs, 4 * interval) / 1000);
  }

  private emitBeats(now: number): void {
    const { bpm, phaseMs, confidence } = this.grid;
    if (bpm === null || phaseMs === null) return;
    if (confidence < (this.options.minBeatConfidence ?? 0.2)) return;
    const period = 60000 / bpm;
    // The grid lives on the "heard" timeline, so beats are emitted on time, not late.
    const beatTime = phaseMs + Math.floor((now - phaseMs) / period) * period;
    if (beatTime - this.lastBeatTime < 0.6 * period) return; // grid nudged: no double beat
    this.lastBeatTime = beatTime;
    const event: BeatEvent = { time: beatTime, index: this.beatIndex++, bpm, confidence };
    for (const cb of [...this.beatListeners]) cb(event);
  }

  /** Frame produced by the last update(). */
  getFrame(): AudioFrame {
    return this.frame;
  }

  /** Live grid; phaseMs is performance.now()-based (bpm / phaseMs null until ~4 s of audio). */
  getBeatGrid(): BeatGrid {
    return this.grid;
  }

  /**
   * The tempo estimator's own grid. getBeatGrid() is the *felt* grid: half of this for slow songs
   * without drums (feltTempo.ts), otherwise the same.
   */
  getRawBeatGrid(): BeatGrid {
    return this.rawGrid;
  }

  /** true while getBeatGrid() reports half of the estimated tempo */
  get tempoHalved(): boolean {
    return this.felt.halved;
  }

  /**
   * What the estimator cannot hear: the song's timbre energy and how fast the words go. Call
   * whenever it changes (every frame is fine); it decides the octave of slow songs.
   */
  setTempoContext(ctx: TempoContext | null): void {
    this.tempoContext = ctx;
    this.events.setContext(ctx && ctx.seconds >= AudioEngine.EVENT_ENERGY_AFTER_SEC ? { energy: ctx.energy } : null);
  }

  /**
   * Live musical events (build-up tension, sudden silence, last drop). Times are SECONDS on the
   * latency-compensated performance.now() clock (÷ 1000); nothing while stopped.
   */
  getMusicEvents(): LiveMusicEvents {
    return this.analyser ? this.events.state : NO_MUSIC_EVENTS;
  }

  /** Live key + mode (tonic / mode null until some audio was heard; confidence grows over ~8 s). */
  getKey(): KeyEstimate {
    return this.key ? this.key.estimate() : EMPTY_KEY;
  }

  /** Accumulated chroma (12 pitch classes from C, sum 1) for the debug panel. */
  getChroma(): number[] {
    return this.key ? this.key.getChroma() : new Array<number>(12).fill(0);
  }

  /** Onset times (performance.now() ms, latency compensated) of the last 60 s, oldest first. */
  getOnsetTimes(sinceMs = -Infinity): number[] {
    const out: number[] = [];
    for (const o of this.onsets) if (o.time >= sinceMs) out.push(o.time);
    return out;
  }

  onOnset(cb: (e: OnsetEvent) => void): Unsubscribe {
    this.onsetListeners.add(cb);
    return () => this.onsetListeners.delete(cb);
  }

  onBeat(cb: (e: BeatEvent) => void): Unsubscribe {
    this.beatListeners.add(cb);
    return () => this.beatListeners.delete(cb);
  }
}
