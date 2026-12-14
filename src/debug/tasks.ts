// Main-thread task meter: what ran on the main thread, for how long — and, when frames went
// missing, whether the thread was busy at all.
//
// Why: a `hitch` record used to say `blocked` = the longest pause of a 10 ms timer inside the
// frame gap. That cannot tell a busy main thread from a page the system simply stopped driving
// (WKWebView pauses rAF *and* throttles timers through a fullscreen transition or a window
// resize; 10 Dec 2026: six "blocked 400–1000 ms" hitches were exactly that, not our code).
//   • time(label, fn)  wraps our own entry points (frame parts, track change, plan build, …):
//                      per-label count / mean / max, and the longest one inside a frame gap.
//   • beat()           is called for every heartbeat a WORKER posts (every 20 ms). A message
//                      from a worker is delivered as soon as the main thread is free, whatever
//                      rAF and timers are doing — so the longest pause between two deliveries
//                      is how long the main thread really was busy.
//   • `&tasks`         additionally wraps every timer and event listener of the page (labels
//                      `timer`, `interval`, `on:<event>`): finds work nobody wrapped by hand.
// Pure apart from installGlobal(); unit-tested.

export interface TaskStat { n: number; total: number; max: number }
export interface TaskNote { label: string; at: number; ms: number }

/** tasks at least this long are remembered individually (for the hitch record) */
const NOTE_MS = 2;
const NOTES = 64;

export class TaskMeter {
  private stats = new Map<string, TaskStat>();
  private notes: TaskNote[] = [];
  private beatAt = NaN;
  private beatMaxGap = 0;
  private beats = 0;
  private readonly clock: () => number;

  constructor(clock: () => number = () => performance.now()) {
    this.clock = clock;
  }

  /** Run `fn` and book its duration under `label`. */
  time<T>(label: string, fn: () => T): T {
    const t0 = this.clock();
    try {
      return fn();
    } finally {
      this.add(label, this.clock() - t0, t0);
    }
  }

  /** Book a duration measured elsewhere. `at` = when it started (clock ms). */
  add(label: string, ms: number, at = this.clock() - ms): void {
    let s = this.stats.get(label);
    if (!s) this.stats.set(label, (s = { n: 0, total: 0, max: 0 }));
    s.n++;
    s.total += ms;
    if (ms > s.max) s.max = ms;
    if (ms >= NOTE_MS) {
      this.notes.push({ label, at, ms });
      if (this.notes.length > NOTES) this.notes.shift();
    }
  }

  /** The longest booked task that ran (at least partly) after `since`, other than `except`. */
  longestSince(since: number, except: string | null = null): TaskNote | null {
    let best: TaskNote | null = null;
    for (const n of this.notes) {
      if (n.at + n.ms < since || n.label === except) continue;
      if (!best || n.ms > best.ms) best = n;
    }
    return best;
  }

  /** Per-label statistics since the last call: { label: [count, mean ms, max ms] }. */
  takeStats(): Record<string, [number, number, number]> {
    const out: Record<string, [number, number, number]> = {};
    const r = (v: number) => Math.round(v * 100) / 100;
    for (const [label, s] of [...this.stats].sort((a, b) => b[1].max - a[1].max)) out[label] = [s.n, r(s.total / s.n), r(s.max)];
    this.stats.clear();
    return out;
  }

  /** A worker heartbeat was delivered. */
  beat(now = this.clock()): void {
    if (!Number.isNaN(this.beatAt) && now - this.beatAt > this.beatMaxGap) this.beatMaxGap = now - this.beatAt;
    this.beatAt = now;
    this.beats++;
  }

  /**
   * Longest time the main thread could not take a worker message since the last call, ms
   * (≈ the heartbeat period when it was free); null without a heartbeat. Call once per frame.
   */
  takeBusy(now = this.clock()): number | null {
    if (!this.beats || Number.isNaN(this.beatAt)) return null;
    const gap = Math.max(this.beatMaxGap, now - this.beatAt);
    this.beatMaxGap = 0;
    return gap;
  }

  /**
   * `&tasks`: time every timer callback and event listener of the page. Debug only — it replaces
   * setTimeout / setInterval / addEventListener with wrapping versions.
   */
  installGlobal(target: Window & typeof globalThis = window): void {
    const meter = this;
    const wrapFn = (label: string, fn: unknown): unknown => (typeof fn === 'function'
      ? function (this: unknown, ...args: unknown[]) { return meter.time(label, () => (fn as (...a: unknown[]) => unknown).apply(this, args)); }
      : fn);
    const st = target.setTimeout;
    const si = target.setInterval;
    (target as unknown as { setTimeout: unknown }).setTimeout = (fn: unknown, ms?: number, ...rest: unknown[]) => (st as unknown as (...a: unknown[]) => number)(wrapFn('timer', fn), ms, ...rest);
    (target as unknown as { setInterval: unknown }).setInterval = (fn: unknown, ms?: number, ...rest: unknown[]) => (si as unknown as (...a: unknown[]) => number)(wrapFn('interval', fn), ms, ...rest);
    // listeners: the wrapped function is remembered per (listener, type, capture) so removeEventListener still finds it
    const wrapped = new WeakMap<object, Map<string, EventListener>>();
    const keyOf = (type: string, o: boolean | AddEventListenerOptions | undefined) => `${type}|${typeof o === 'boolean' ? o : !!o?.capture}`;
    const proto = target.EventTarget.prototype;
    const add = proto.addEventListener;
    const remove = proto.removeEventListener;
    proto.addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void {
      if (typeof listener !== 'function') { add.call(this, type, listener, options); return; }
      let byKey = wrapped.get(listener);
      if (!byKey) wrapped.set(listener, (byKey = new Map()));
      const key = keyOf(type, options);
      let w = byKey.get(key);
      if (!w) byKey.set(key, (w = wrapFn(`on:${type}`, listener) as EventListener));
      add.call(this, type, w, options);
    };
    proto.removeEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void {
      const w = typeof listener === 'function' ? wrapped.get(listener)?.get(keyOf(type, options)) : undefined;
      remove.call(this, type, w ?? listener, options);
    };
  }
}

/** the app's meter */
export const tasks = new TaskMeter();
