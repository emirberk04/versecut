// Frame profiler (package 5). Off by default and free when off: every entry point is a single
// boolean check. `&perf` in the URL or the `p` key turns it on.
//   • CPU: performance.now() around each layer's update() and around each draw section.
//   • GPU: EXT_disjoint_timer_query_webgl2 when the browser exposes it (Chrome does, WKWebView
//     does not). Sections never nest (one TIME_ELAPSED query at a time).
//   • draw calls / triangles: renderer.info deltas per section.
//   • frame: rAF interval, and — with `sync` — the real cost of a frame: the time from the
//     start of the frame until a 1-pixel readPixels returns (forces the GPU to finish). This is
//     the fallback where timer queries do not exist; the benchmark (bench.ts) uses it.
// While profiling the Stage draws the scene one layer at a time (see Stage.ts): the picture is
// the same apart from depth-sorting across layers, which no layer relies on.
import type { WebGLRenderer } from 'three';

export interface PerfRow {
  name: string;
  /** layer.update() CPU ms (smoothed) */
  update: number;
  /** renderer CPU ms spent submitting this section's draws (smoothed) */
  draw: number;
  /** GPU ms (smoothed), null when timer queries are unavailable / no result yet */
  gpu: number | null;
  calls: number;
  triangles: number;
}

interface Section {
  update: number; draw: number; gpu: number | null; calls: number; triangles: number;
  t0: number; seen: number;
}

interface PendingQuery { q: WebGLQuery; name: string }

const SMOOTH = 0.1;
const WINDOW = 240;

/** p in 0..1 of an unsorted sample list (nearest rank); 0 for an empty list. Pure. */
export function percentile(samples: ArrayLike<number>, p: number): number {
  const n = samples.length;
  if (!n) return 0;
  const sorted = Array.from(samples).sort((a, b) => a - b);
  return sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))];
}

export interface FrameStats { n: number; p50: number; p95: number; p99: number; max: number; mean: number }

export function frameStats(samples: ArrayLike<number>): FrameStats {
  const n = samples.length;
  let sum = 0, max = 0;
  for (let i = 0; i < n; i++) { sum += samples[i]; if (samples[i] > max) max = samples[i]; }
  return { n, p50: percentile(samples, 0.5), p95: percentile(samples, 0.95), p99: percentile(samples, 0.99), max, mean: n ? sum / n : 0 };
}

export class FrameProfiler {
  enabled = false;
  /** draw the scene one layer at a time so each gets its own row (the panel table); off in benchmarks */
  layered = false;
  /** block on the GPU at the end of every frame and measure the whole frame (benchmark) */
  sync = false;
  /** layer ids not drawn at all (isolation runs: `&perfhide=text,decor`) */
  readonly hidden = new Set<string>();
  /** timer queries available on this context */
  gpuAvailable = false;
  /** rAF interval of the last frames, ms */
  readonly intervals: number[] = [];
  /** synchronous frame cost of the last frames, ms (only with `sync`) */
  readonly costs: number[] = [];
  /** bench.ts collects every frame here while it measures */
  sink: { intervals: number[]; costs: number[] } | null = null;
  /** > 0: frames later than this (ms) are logged with what the frame before them spent its time on */
  hitchMs = 0;
  readonly hitches: { at: number; ms: number; what: string }[] = [];
  private raw = new Map<string, number>();
  private prevWhat = '';
  private prevEnd = 0;
  /** main-thread heartbeat while hitches are logged: tells a blocked thread from frames that were simply not scheduled */
  private beat = 0;
  private beatLast = 0;
  private beatGap = 0;

  private sections = new Map<string, Section>();
  private order: string[] = [];
  private renderer: WebGLRenderer | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private active: PendingQuery | null = null;
  private pending: PendingQuery[] = [];
  private frameT0 = 0;
  private lastFrameT0 = 0;
  private calls0 = 0;
  private tris0 = 0;
  private drawName: string | null = null;
  private drawT0 = 0;
  private frameNo = 0;
  private autoReset = true;

  attach(renderer: WebGLRenderer): void {
    this.renderer = renderer;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.gl = gl;
    this.ext = typeof gl.createQuery === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    this.gpuAvailable = !!this.ext;
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    const r = this.renderer;
    if (r) {
      // sections add their draws up over the frame: no reset inside renderer.render()
      if (on) { this.autoReset = r.info.autoReset; r.info.autoReset = false; } else r.info.autoReset = this.autoReset;
    }
    if (!on) {
      this.flushQueries();
      this.sections.clear();
      this.order = [];
      this.intervals.length = this.costs.length = 0;
      this.lastFrameT0 = 0;
      if (this.beat) { clearInterval(this.beat); this.beat = 0; }
    }
  }

  // ---- frame ------------------------------------------------------------------------------

  frameBegin(): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (this.lastFrameT0) {
      const iv = now - this.lastFrameT0;
      push(this.intervals, iv);
      this.sink?.intervals.push(iv);
      if (this.hitchMs > 0 && iv > this.hitchMs && this.hitches.length < 80) {
        // time between the end of the last frame's work and this callback = other tasks (async work, GC, compositor)
        const idle = Math.round(now - this.prevEnd);
        // timers kept firing through the gap → the thread was free and no frame was scheduled
        // (window occluded, compositor); the heartbeat stalled too → a long task blocked it
        const why = idle > 60 && this.beat ? (this.beatGap > idle * 0.6 ? ' (main thread blocked)' : ' (thread idle: no frame scheduled)') : '';
        this.hitches.push({ at: Math.round(now), ms: Math.round(iv), what: `${this.prevWhat}${idle > 8 ? ` | between frames ${idle}${why}` : ''}` });
      }
      this.beatGap = 0;
      if (this.hitchMs > 0 && !this.beat && typeof setInterval === 'function') {
        this.beatLast = now;
        this.beat = setInterval(() => {
          const t = performance.now();
          this.beatGap = Math.max(this.beatGap, t - this.beatLast);
          this.beatLast = t;
        }, 20) as unknown as number;
      }
    }
    this.raw.clear();
    this.lastFrameT0 = this.frameT0 = now;
    this.frameNo++;
    this.renderer?.info.reset();
    this.calls0 = this.tris0 = 0;
    for (const s of this.sections.values()) { s.calls = 0; s.triangles = 0; }
    this.collectQueries();
  }

  frameEnd(): void {
    if (!this.enabled) return;
    this.gpuEnd();
    if (this.sync && this.gl) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PIXEL);
      this.renderer?.resetState();
      const cost = performance.now() - this.frameT0;
      push(this.costs, cost);
      this.sink?.costs.push(cost);
    }
    if (this.hitchMs > 0) {
      const end = performance.now();
      const parts = [...this.raw].filter(([, ms]) => ms >= 4).sort((a, b) => b[1] - a[1]).map(([n, ms]) => `${n} ${Math.round(ms)}`);
      this.prevWhat = `frame ${Math.round(end - this.frameT0)}${parts.length ? ` (${parts.join(', ')})` : ''}`;
      this.prevEnd = end;
    }
    // sections that stopped reporting (a layer went away) fade out of the table
    for (const [name, s] of this.sections) {
      if (this.frameNo - s.seen > 120) { this.sections.delete(name); this.order = this.order.filter((n) => n !== name); }
    }
  }

  // ---- CPU --------------------------------------------------------------------------------

  updateBegin(name: string): void {
    if (!this.enabled) return;
    this.section(name).t0 = performance.now();
  }

  updateEnd(name: string): void {
    if (!this.enabled) return;
    const s = this.section(name);
    const ms = performance.now() - s.t0;
    s.update += (ms - s.update) * SMOOTH;
    if (this.hitchMs > 0) this.raw.set(`${name} update`, ms);
  }

  /** Start a draw section: CPU submit time, draw calls, triangles and (when available) GPU time. */
  drawBegin(name: string): void {
    if (!this.enabled) return;
    this.drawEnd();
    this.section(name);
    this.drawName = name;
    const info = this.renderer?.info.render;
    this.calls0 = info?.calls ?? 0;
    this.tris0 = info?.triangles ?? 0;
    this.gpuBegin(name);
    this.drawT0 = performance.now();
  }

  drawEnd(): void {
    if (!this.enabled || !this.drawName) return;
    const s = this.section(this.drawName);
    const ms = performance.now() - this.drawT0;
    this.gpuEnd();
    if (this.hitchMs > 0) this.raw.set(this.drawName, (this.raw.get(this.drawName) ?? 0) + ms);
    const info = this.renderer?.info.render;
    // a section may run more than once per frame (two scene instances while crossfading)
    if (s.calls === 0) s.draw += (ms - s.draw) * SMOOTH; else s.draw += ms * SMOOTH;
    s.calls += (info?.calls ?? 0) - this.calls0;
    s.triangles += (info?.triangles ?? 0) - this.tris0;
    this.drawName = null;
  }

  // ---- GPU --------------------------------------------------------------------------------

  private gpuBegin(name: string): void {
    const gl = this.gl, ext = this.ext;
    if (!gl || !ext || this.active || this.pending.length > 64) return;
    const q = gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.active = { q, name };
  }

  private gpuEnd(): void {
    const gl = this.gl, ext = this.ext;
    if (!gl || !ext || !this.active) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  private collectQueries(): void {
    const gl = this.gl, ext = this.ext;
    if (!gl || !ext || !this.pending.length) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    const perFrame = new Map<string, number>();
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) perFrame.set(p.name, (perFrame.get(p.name) ?? 0) + (gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number) / 1e6);
      gl.deleteQuery(p.q);
      this.pending.shift();
    }
    for (const [name, ms] of perFrame) {
      const s = this.sections.get(name);
      if (s) s.gpu = s.gpu === null ? ms : s.gpu + (ms - s.gpu) * SMOOTH;
    }
  }

  private flushQueries(): void {
    const gl = this.gl;
    if (!gl) return;
    this.gpuEnd();
    for (const p of this.pending) gl.deleteQuery(p.q);
    this.pending = [];
  }

  // ---- report -----------------------------------------------------------------------------

  rows(): PerfRow[] {
    return this.order.map((name) => {
      const s = this.sections.get(name)!;
      return { name, update: s.update, draw: s.draw, gpu: s.gpu, calls: s.calls, triangles: s.triangles };
    });
  }

  private section(name: string): Section {
    let s = this.sections.get(name);
    if (!s) {
      s = { update: 0, draw: 0, gpu: null, calls: 0, triangles: 0, t0: 0, seen: 0 };
      this.sections.set(name, s);
      this.order.push(name);
    }
    s.seen = this.frameNo;
    return s;
  }
}

const PIXEL = new Uint8Array(4);

function push(list: number[], v: number): void {
  list.push(v);
  if (list.length > WINDOW) list.shift();
}

export const perf = new FrameProfiler();

export interface PerfFlags {
  /** `&perf`: profiler on from the first frame */
  on: boolean;
  /** `&perfsize=3840x2160`: drawing buffer forced to this size (device pixels), whatever the window */
  size: [number, number] | null;
  /** `&perfhide=text,decor`: layers left out of the draw (isolation runs) */
  hide: string[];
  /** `&perfsync`: block on the GPU every frame (true frame cost) */
  sync: boolean;
}

let flags: PerfFlags | null = null;

export function getPerfFlags(): PerfFlags {
  if (flags) return flags;
  const out: PerfFlags = { on: false, size: null, hide: [], sync: false };
  try {
    const q = new URLSearchParams(location.search);
    out.on = q.has('perf') || q.has('bench');
    out.sync = q.has('perfsync');
    const m = /^(\d{3,5})x(\d{3,5})$/.exec(q.get('perfsize') ?? '');
    if (m) out.size = [parseInt(m[1], 10), parseInt(m[2], 10)];
    out.hide = (q.get('perfhide') ?? '').split(',').filter(Boolean);
  } catch {
    // not in a browser (tests)
  }
  flags = out;
  return out;
}
