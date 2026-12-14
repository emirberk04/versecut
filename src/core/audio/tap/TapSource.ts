// Main-thread handle of the process tap (macOS 14.2+, src-tauri/src/audio_tap.rs): permission /
// status commands, and the AudioWorklet node that plays the tap's PCM into the analysis graph.
import { IS_WINDOWS } from '../../platform';
import { TapLatency } from './protocol';
import type { TapWorkerCommand, TapWorkerStats } from './tapWorker';
import type { TapPcmMessage, TapWorkletStats } from './tapWorklet';
// bundled as its own script; AudioWorklet modules are loaded by URL
import workletUrl from './tapWorklet.ts?worker&url';

export type TapPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

/** Rust `TapStatus` (audio_tap.rs). */
export interface TapStatus {
  supported: boolean;
  permission: TapPermission;
  /** false when the system could not be asked and the state is inferred from the samples */
  permissionKnown: boolean;
  /** the prompt was requested in this launch but the system could not show it */
  promptUnavailable: boolean;
  wanted: boolean;
  running: boolean;
  target: 'process' | 'global' | null;
  targetBundles: string[];
  targetPids: number[];
  sampleRate: number;
  blockFrames: number;
  generation: number;
  restarts: number;
  restartReason: string | null;
  peak: number;
  error: string | null;
}

export const TAP_STATUS_EVENT = 'audio-tap-status';
// custom schemes are served as http://<scheme>.localhost by WebView2 (Windows)
const TAP_URL = IS_WINDOWS ? 'http://audiotap.localhost' : 'audiotap://localhost';
/** blocks sent but none received by the worklet after this long → relay through the main thread */
const PORT_CHECK_MS = 1500;

export function tapAvailable(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

/** Current tap status; null outside the Tauri app. */
export async function tapStatus(): Promise<TapStatus | null> {
  if (!tapAvailable()) return null;
  try { return await invoke<TapStatus>('audio_tap_status'); } catch { return null; }
}

/**
 * Ask the Rust side to run the tap. `prompt`: the system permission dialog may be shown (once
 * per launch) when the state is still undetermined.
 */
export async function tapRequest(prompt: boolean): Promise<TapStatus | null> {
  if (!tapAvailable()) return null;
  try { return await invoke<TapStatus>('audio_tap_start', { prompt }); } catch { return null; }
}

export async function tapRelease(): Promise<void> {
  if (!tapAvailable()) return;
  try { await invoke('audio_tap_stop'); } catch { /* app is closing */ }
}

/**
 * Is a BlackHole input device installed? Asked from Core Audio: the page's own device list has
 * no labels until microphone access was granted. False outside the Tauri app.
 */
export async function blackHolePresent(): Promise<boolean> {
  if (!tapAvailable()) return false;
  try { return await invoke<boolean>('audio_blackhole_present'); } catch { return false; }
}

/** System Settings → Privacy & Security → Screen & System Audio Recording. */
export async function tapOpenSettings(): Promise<void> {
  if (!tapAvailable()) return;
  try { await invoke('audio_tap_open_settings'); } catch { /* nothing to do */ }
}

/** Status changes pushed by the Rust supervisor. Returns the unsubscribe function. */
export async function onTapStatus(cb: (s: TapStatus) => void): Promise<() => void> {
  if (!tapAvailable()) return () => undefined;
  const { listen } = await import('@tauri-apps/api/event');
  return listen<TapStatus>(TAP_STATUS_EVENT, (e) => cb(e.payload));
}

export interface TapDiagnostics {
  worklet: TapWorkletStats | null;
  worker: TapWorkerStats | null;
  /** blocks reach the worklet without passing the main thread */
  direct: boolean;
  /** capture → analyser, ms (smoothed) */
  latencyMs: number;
  latencyMeasured: boolean;
}

/**
 * Frames per pull. Default 1 = one response per Core Audio block (512 frames, ~94 requests/s):
 * lowest delay. `&tapmin=1024` (debug) asks for two blocks per response.
 */
function pullMinFrames(): number {
  try {
    const v = Number(new URLSearchParams(location.search).get('tapmin'));
    return Number.isFinite(v) && v > 1 ? Math.min(12_000, Math.round(v)) : 1;
  } catch { return 1; }
}

export class TapSource {
  readonly node: AudioWorkletNode;
  private readonly worker: Worker;
  private readonly latency: TapLatency;
  private workletStats: TapWorkletStats | null = null;
  private workerStats: TapWorkerStats | null = null;
  private relaying = false;
  private sentBlocks = 0;
  private firstBlockAt = 0;
  private disposed = false;

  private constructor(ctx: AudioContext) {
    this.latency = new TapLatency(ctx.sampleRate);
    this.node = new AudioWorkletNode(ctx, 'sg-tap', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    this.worker = new Worker(new URL('./tapWorker.ts', import.meta.url), { type: 'module' });
    const channel = new MessageChannel();
    this.node.port.onmessage = (e: MessageEvent) => {
      const m = e.data as TapWorkletStats;
      if (m.t !== 'stats') return;
      const restarted = this.workletStats !== null && m.generation !== this.workletStats.generation;
      this.workletStats = m;
      if (restarted) this.latency.reset();
      this.latency.push(m.ageMs);
    };
    this.worker.onmessage = (e: MessageEvent) => {
      const m = e.data as TapWorkerStats | TapPcmMessage;
      if (m.t === 'pcm') {
        // relay mode only: the worklet could not be reached directly
        this.node.port.postMessage(m, [m.samples.buffer as ArrayBuffer]);
        return;
      }
      this.workerStats = m;
      this.sentBlocks += m.blocks;
      if (m.blocks > 0 && !this.firstBlockAt) this.firstBlockAt = performance.now();
      const got = (this.workletStats?.viaPort ?? 0) + (this.workletStats?.viaMain ?? 0);
      if (!this.relaying && this.firstBlockAt && performance.now() - this.firstBlockAt > PORT_CHECK_MS && this.sentBlocks > 20 && got === 0) {
        this.relaying = true;
        this.send({ t: 'relay' });
        console.warn('[tap] worklet port unreachable from the worker, relaying PCM through the main thread');
      }
    };
    this.node.port.postMessage({ t: 'port', port: channel.port2 }, [channel.port2]);
    this.worker.postMessage({ t: 'start', url: TAP_URL, port: channel.port1, minFrames: pullMinFrames() } satisfies TapWorkerCommand, [channel.port1]);
  }

  private send(cmd: TapWorkerCommand): void {
    this.worker.postMessage(cmd);
  }

  /** Load the worklet into `ctx` and create the tap source node (not connected yet). */
  static async create(ctx: AudioContext): Promise<TapSource> {
    await ctx.audioWorklet.addModule(workletUrl);
    return new TapSource(ctx);
  }

  /** Age of the audio at the analyser (capture → analyser), ms. */
  get latencyMs(): number {
    return this.latency.ms;
  }

  get diagnostics(): TapDiagnostics {
    return {
      worklet: this.workletStats, worker: this.workerStats, direct: !this.relaying,
      latencyMs: this.latency.ms, latencyMeasured: this.latency.measured,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.send({ t: 'stop' });
    // let the stop message be handled before the worker goes away
    setTimeout(() => this.worker.terminate(), 50);
    this.node.port.onmessage = null;
    try { this.node.disconnect(); } catch { /* already gone */ }
  }
}
