// Pulls the process tap's PCM from the Rust side (`audiotap://localhost/pull`, long-polled: one
// response per Core Audio block) and hands it to the AudioWorklet over a MessagePort. Runs in a
// Worker so audio keeps flowing while the main thread is busy with a frame; the main thread only
// sees a statistics message once a second.
import { nextPullQuery, parseTapBlock } from './protocol';
import type { TapPcmMessage } from './tapWorklet';

export type TapWorkerCommand =
  | { t: 'start'; url: string; port: MessagePort; minFrames?: number }
  /** the worklet did not receive anything over the port: send the blocks to the main thread instead */
  | { t: 'relay' }
  | { t: 'stop' };

export interface TapWorkerStats {
  t: 'stats';
  /** responses with audio / total pulls in the last second */
  blocks: number;
  pulls: number;
  errors: number;
  frames: number;
  /** capture → arrival in this worker, ms (mean / max of the last second) */
  transportMs: number;
  transportMaxMs: number;
  generation: number;
  sampleRate: number;
  lastError: string | null;
}

const scope = self as unknown as { postMessage(m: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let running = false;
let relay = false;
let port: MessagePort | null = null;

async function loop(url: string, minFrames: number): Promise<void> {
  /** query of the next pull: where the last block ended (its buffer is transferred away below) */
  let query = nextPullQuery(null, minFrames);
  let generation = 0;
  let sampleRate = 0;
  let stats = { blocks: 0, pulls: 0, errors: 0, frames: 0, sum: 0, max: 0 };
  let lastError: string | null = null;
  let statsAt = performance.now();
  while (running) {
    try {
      const res = await fetch(`${url}/pull?${query}`, { cache: 'no-store' });
      const buf = await res.arrayBuffer();
      const arrival = performance.timeOrigin + performance.now();
      stats.pulls++;
      const block = parseTapBlock(buf);
      if (!block) throw new Error(`bad tap response (${res.status}, ${buf.byteLength} bytes)`);
      query = nextPullQuery(block, minFrames);
      generation = block.generation;
      sampleRate = block.sampleRate;
      if (block.generation === 0) {
        await sleep(150); // no tap running (yet)
      } else {
        if (block.samples.length > 0) {
          stats.blocks++;
          stats.frames += block.samples.length;
          const transport = arrival - block.endEpochMs;
          stats.sum += transport;
          if (transport > stats.max) stats.max = transport;
          const msg: TapPcmMessage = {
            t: 'pcm', generation: block.generation, sampleRate: block.sampleRate, firstFrame: block.firstFrame,
            endEpochMs: block.endEpochMs, samples: block.samples,
          };
          if (relay || !port) scope.postMessage(msg, [buf]);
          else port.postMessage(msg, [buf]);
        }
      }
    } catch (err) {
      stats.errors++;
      lastError = String((err as Error)?.message ?? err);
      await sleep(500);
    }
    const now = performance.now();
    if (now - statsAt >= 1000) {
      const out: TapWorkerStats = {
        t: 'stats', blocks: stats.blocks, pulls: stats.pulls, errors: stats.errors, frames: stats.frames,
        transportMs: stats.blocks ? stats.sum / stats.blocks : NaN, transportMaxMs: stats.max,
        generation, sampleRate, lastError,
      };
      scope.postMessage(out);
      stats = { blocks: 0, pulls: 0, errors: 0, frames: 0, sum: 0, max: 0 };
      statsAt = now;
    }
  }
}

scope.onmessage = (e: MessageEvent) => {
  const m = e.data as TapWorkerCommand;
  if (m.t === 'start') {
    port = m.port;
    if (!running) {
      running = true;
      void loop(m.url, m.minFrames ?? 1);
    }
  } else if (m.t === 'relay') {
    relay = true;
  } else if (m.t === 'stop') {
    running = false;
    port?.close();
    port = null;
  }
};
