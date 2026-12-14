// The main-thread side of the lag worker: a LagEngine for AutoSync. If the worker cannot be
// started, dies, or does not answer in time, the estimate is computed here instead (and from
// then on always) — the sync never stops because of it.
import type { LagEngine } from './AutoSync';
import type { ExpectedCurves } from './expected';
import { runLagJob, type LagJob, type LagJobResult, type LevelWindow } from './lag';
import type { LagReply, LagRequest } from './lagProtocol';

/** what the engine needs of a Worker (tests connect it to the handler directly) */
export interface LagPort {
  postMessage(m: LagRequest): void;
  onmessage: ((e: { data: LagReply }) => void) | null;
  onerror?: ((e: unknown) => void) | null;
}

/** a job not answered after this long is computed on the main thread, and the worker is given up */
const ANSWER_TIMEOUT_MS = 1500;

interface Pending { win: LevelWindow; job: LagJob; done: (res: LagJobResult) => void; timer: ReturnType<typeof setTimeout> | null }

export class WorkerLagEngine implements LagEngine {
  private port: LagPort | null;
  private expected: ExpectedCurves | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  /** called for every `beat` of the worker (see LagRequest) */
  onBeat: (() => void) | null = null;
  /** why the worker is not used any more (null = it is) */
  failed: string | null = null;

  private readonly timeoutMs: number;

  constructor(port: LagPort | null, timeoutMs = ANSWER_TIMEOUT_MS) {
    this.port = port;
    this.timeoutMs = timeoutMs;
    if (!port) { this.failed = 'no worker'; return; }
    port.onmessage = (e) => {
      const m = e.data;
      if (m.t === 'beat') { this.onBeat?.(); return; }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (p.timer !== null) clearTimeout(p.timer);
      p.done(m.res ?? this.local(p));
    };
    port.onerror = () => this.giveUp('worker error');
  }

  /** the worker computes the estimates (false = the main thread does) */
  get remote(): boolean {
    return this.port !== null;
  }

  /** Ask the worker for a heartbeat every `everyMs` (0 = stop). */
  beat(everyMs: number): void {
    this.port?.postMessage({ t: 'beat', everyMs });
  }

  load(expected: ExpectedCurves | null): void {
    this.expected = expected;
    try {
      this.port?.postMessage({ t: 'load', expected });
    } catch {
      this.giveUp('load failed');
    }
  }

  run(win: LevelWindow, job: LagJob, done: (res: LagJobResult) => void): void {
    const p: Pending = { win, job, done, timer: null };
    if (!this.port) { done(this.local(p)); return; }
    const id = this.nextId++;
    this.pending.set(id, p);
    p.timer = setTimeout(() => this.giveUp('no answer'), this.timeoutMs);
    try {
      // a copy is posted: the window stays here for the fallback
      this.port.postMessage({ t: 'job', id, level: win.level, base: win.base, job });
    } catch {
      this.giveUp('post failed');
    }
  }

  private local(p: Pending): LagJobResult {
    const empty: LagJobResult = { r: null, near: null, wideRan: false, wide: null, ms: 0 };
    return this.expected ? runLagJob(p.win, this.expected, p.job, () => globalThis.performance?.now() ?? 0) : empty;
  }

  /** The worker is unusable: answer what is waiting here, and compute here from now on. */
  private giveUp(why: string): void {
    if (!this.port) return;
    this.failed = why;
    this.port.onmessage = null;
    this.port = null;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) {
      if (p.timer !== null) clearTimeout(p.timer);
      p.done(this.local(p));
    }
  }
}

/** The engine on a real worker; without Worker support it computes on the main thread. */
export function createWorkerLagEngine(): WorkerLagEngine {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./lagWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  return new WorkerLagEngine(worker as unknown as LagPort | null);
}
