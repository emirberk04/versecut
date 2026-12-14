// Messages between the main thread and the lag worker (lagWorker.ts), and the worker's side of
// them as a plain function — so the same code runs in the worker and, in unit tests, in-process.
import type { ExpectedCurves } from './expected';
import { runLagJob, type LagJob, type LagJobResult } from './lag';

export type LagRequest =
  /** new song: the curves every later job is compared with (null = none) */
  | { t: 'load'; expected: ExpectedCurves | null }
  /** one estimate over a window of the observed track (`level[i]` = track bin `base + i`) */
  | { t: 'job'; id: number; level: Float32Array; base: number; job: LagJob }
  /** post a `beat` every `everyMs` (0 = stop): the main thread's busy detector (debug/tasks.ts) */
  | { t: 'beat'; everyMs: number };

export type LagReply =
  | { t: 'done'; id: number; res: LagJobResult | null }
  | { t: 'beat' };

/** The worker's message handler. `post` sends a reply back; `clock` times a job (ms). */
export function createLagHandler(post: (reply: LagReply) => void, clock: () => number = () => 0): (m: LagRequest) => void {
  let expected: ExpectedCurves | null = null;
  let beat: ReturnType<typeof setInterval> | null = null;
  return (m) => {
    if (m.t === 'load') {
      expected = m.expected;
    } else if (m.t === 'job') {
      post({ t: 'done', id: m.id, res: expected ? runLagJob({ level: m.level, base: m.base }, expected, m.job, clock) : null });
    } else if (m.t === 'beat') {
      if (beat !== null) clearInterval(beat);
      beat = m.everyMs > 0 ? setInterval(() => post({ t: 'beat' }), m.everyMs) : null;
    }
  };
}
