// AudioWorklet side of the process tap: PCM blocks in (from the pull worker over a transferred
// MessagePort, or relayed by the main thread), mono audio out through the jitter buffer. This
// node is the source of the analysis graph in AudioEngine, in place of the MediaStream source.
import { JitterBuffer } from './jitter';

// the AudioWorkletGlobalScope is not part of lib.dom
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export interface TapPcmMessage {
  t: 'pcm';
  generation: number;
  sampleRate: number;
  firstFrame: number;
  endEpochMs: number;
  samples: Float32Array;
}

export interface TapWorkletStats {
  t: 'stats';
  generation: number;
  /** blocks received over the direct port / relayed by the main thread */
  viaPort: number;
  viaMain: number;
  /** discontinuities in the frame index (blocks lost between tap and worklet) */
  gaps: number;
  written: number;
  read: number;
  fillMs: number;
  troughMs: number;
  ageMs: number;
  jitterMs: number;
  guardMs: number;
  adjust: number;
  /** ran dry on ordinary lateness / on a long stall of the page (or an idle tap) */
  underruns: number;
  stalls: number;
  drops: number;
  primed: boolean;
  srcRate: number;
  block: number;
}

const STATS_EVERY_FRAMES = 0.25;

class TapProcessor extends AudioWorkletProcessor {
  private readonly jitter = new JitterBuffer({ outRate: sampleRate });
  private generation = 0;
  private nextFrame = -1;
  private viaPort = 0;
  private viaMain = 0;
  private gaps = 0;
  private lastStatsFrame = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data as TapPcmMessage | { t: 'port'; port: MessagePort };
      if (m.t === 'port') {
        m.port.onmessage = (ev: MessageEvent) => this.accept(ev.data as TapPcmMessage, true);
      } else if (m.t === 'pcm') {
        this.accept(m, false);
      }
    };
  }

  private accept(m: TapPcmMessage, direct: boolean): void {
    if (m.t !== 'pcm') return;
    if (direct) this.viaPort++; else this.viaMain++;
    if (m.generation !== this.generation || m.sampleRate !== this.jitter.stats.srcRate) {
      this.generation = m.generation;
      this.jitter.reset(m.sampleRate);
    } else if (this.nextFrame >= 0 && m.firstFrame !== this.nextFrame) {
      this.gaps++;
    }
    this.nextFrame = m.firstFrame + m.samples.length;
    this.jitter.write(m.samples, m.endEpochMs);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]?.[0];
    if (!out) return true;
    this.jitter.read(out, Date.now());
    if (currentFrame - this.lastStatsFrame >= STATS_EVERY_FRAMES * sampleRate) {
      this.lastStatsFrame = currentFrame;
      const s = this.jitter.stats;
      const msg: TapWorkletStats = {
        t: 'stats', generation: this.generation, viaPort: this.viaPort, viaMain: this.viaMain, gaps: this.gaps,
        written: s.written, read: s.read, fillMs: s.fillMs, troughMs: s.troughMs, ageMs: s.ageMs, jitterMs: s.jitterMs,
        guardMs: s.guardMs, adjust: s.adjust, underruns: s.underruns, stalls: s.stalls, drops: s.drops, primed: s.primed,
        srcRate: s.srcRate, block: s.block,
      };
      this.port.postMessage(msg);
    }
    return true;
  }
}

registerProcessor('sg-tap', TapProcessor as unknown as new () => AudioWorkletProcessor);
