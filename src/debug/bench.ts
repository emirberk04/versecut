// Repeatable frame-cost benchmark (package 5). Runs on the demo track, in any shell (browser,
// `tauri dev`, the packaged app), and drives itself: one configuration per page load.
//   ?demo&bench=<suite>            suites: looks | scenes | mix | all | soak   (see SUITES)
//   ?demo&bench=<suite>&benchsize=3840x2160   every configuration at this drawing-buffer size
// Per configuration: 2 s warm-up (its longest frame is reported: shader compiles show up here),
// then the same demo segments twice —
//   pass A  free running: rAF intervals (what the display really got: p50 / p95 / max, late frames)
//   pass B  `sync`: the whole frame's cost with the GPU forced to finish (headroom; see perf.ts)
// plus renderer memory counters. Results: an overlay table, `window.__bench`, the console, and in
// the app `<app data>/test-logs/perf_<suite>_<stamp>.jsonl` (Rust test_log_append).
// `soak` stays on one page: N song changes with seeks in between, counters after each (leaks).
import type { WebGLRenderer } from 'three';
import { isTauri } from '../core/nowplaying/NowPlaying';
import { frameStats, perf, type FrameStats } from './perf';

export interface BenchHooks {
  renderer: WebGLRenderer;
  seek(sec: number, playing: boolean): void;
  /** load the demo again as "another song" (different seed → other kit / fonts / scene) */
  changeTrack(variant: number): void;
  /** one-line state of the quality governor */
  quality(): string;
}

interface Config { name: string; query: string; /** 'lock' = play from the song start for LOCK_SEC (the mood-lock hitch) */ mode?: 'lock' }
interface Result {
  name: string; query: string; buffer: string;
  warmMax: number;
  interval: FrameStats;
  /** frames later than 1.5× the median interval (dropped vsyncs) */
  late: number;
  cost: FrameStats;
  geometries: number; textures: number; programs: number; heapMB: number | null;
  quality: string;
  /** every frame later than HITCH_MS over the whole run: [ms since page load, phase, interval ms, what the frame before spent its time on] */
  hitches: [number, string, number, string][];
  /** console warnings / errors seen (first few) */
  warnings: string[];
}
interface State { suite: string; size: string | null; stamp: string; i: number; configs: Config[]; results: Result[]; extra: string }

const KEY = 'bench-state';
/** demo song seconds: first chorus (hook signature), concept showcase, build → drop into chorus 2, last chorus */
const SEGMENTS = [44, 86, 104, 146];
const SEGMENT_SEC = 3;
const WARM_MS = 2000;
const HITCH_MS = 30;
const LOCK_SEC = 24;
const KITS = ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'];

const SCENES = ['gradient', 'nebula', 'starfield', 'rain-glass', 'halftone', 'riso', 'cut-paper', 'op-art', 'type-wall', 'film-grit', 'dither', 'double-exposure', 'glow-lines', 'metaball',
  'void-light', 'tape-minimal', 'pulsar-ridges', 'charcoal-palimpsest', 'title-list', 'ink-water', 'musica-viva', 'glacier', 'word-map', 'cel-sky', 'wrapped-shapes', 'color-code',
  'stage-led', 'caustics', 'candlelit', 'eclipse-totality', 'chrome-relic'];
const LOOKS = ['sinema', 'neon-gece', 'ham', 'vhs', 'ruya', 'kagit', 'temiz', 'gumus', 'xerox', 'bleach', 'aerochrome', 'kirlian', 'capraz'];
/** the look that costs most (bloom + mist + leak); `looks` suite re-checks this */
const HEAVY_LOOK = 'ruya';

const SUITES: Record<string, () => Config[]> = {
  looks: () => [
    { name: 'nofx', query: 'scene=gradient&nofx' },
    ...LOOKS.map((l) => ({ name: `look ${l}`, query: `scene=gradient&look=${l}` })),
  ],
  scenes: () => SCENES.map((s) => ({ name: `scene ${s}`, query: `scene=${s}&look=${HEAVY_LOOK}` })),
  mix: () => [
    { name: 'auto (as shipped)', query: '' },
    { name: 'textmat glass', query: `scene=rain-glass&look=${HEAVY_LOOK}&textmat=glass` },
    { name: 'textmat neon', query: `scene=glow-lines&look=neon-gece&textmat=neon` },
    { name: 'textmat riso + misreg', query: `scene=riso&look=kagit&textmat=riso&imperfect=all` },
    { name: 'decor dense', query: `scene=nebula&look=${HEAVY_LOOK}&decor=dense` },
    { name: 'decor emoji-rain', query: `scene=nebula&look=${HEAVY_LOOK}&decor=emoji-rain` },
    { name: 'cover collage', query: `scene=halftone&look=${HEAVY_LOOK}&cover=collage` },
    { name: 'cover duotone', query: `scene=halftone&look=${HEAVY_LOOK}&cover=duotone` },
    { name: 'transition shatter', query: `scene=nebula&look=${HEAVY_LOOK}&transition=shatter` },
    { name: 'transition fly-through', query: `scene=nebula&look=${HEAVY_LOOK}&transition=fly-through` },
    { name: 'cam rack-focus', query: `scene=nebula&look=${HEAVY_LOOK}&cam=rack-focus` },
    { name: 'cammode journey', query: `scene=starfield&look=${HEAVY_LOOK}&cammode=journey` },
    { name: 'music all', query: `scene=nebula&look=${HEAVY_LOOK}&music=all&payoff=force` },
    { name: 'paper', query: `scene=riso&look=kagit&polarity=light` },
    { name: 'band on', query: `scene=gradient&look=${HEAVY_LOOK}&band=on` },
    { name: 'worst mix', query: `scene=op-art&look=${HEAVY_LOOK}&textmat=neon&decor=dense&cover=collage&music=all&transition=shatter` },
  ],
  /** what a real song start looks like: neutral → the mood locks → scene + look swap in */
  lock: () => KITS.map((k) => ({ name: `lock ${k}`, query: `plankit=${k}`, mode: 'lock' as const })),
  all: () => [...SUITES.looks(), ...SUITES.scenes(), ...SUITES.mix()],
  /** the short list re-run after every change */
  quick: () => [
    { name: 'auto (as shipped)', query: '' },
    { name: 'scene nebula', query: `scene=nebula&look=${HEAVY_LOOK}` },
    { name: 'scene op-art', query: `scene=op-art&look=${HEAVY_LOOK}` },
    { name: 'scene rain-glass', query: `scene=rain-glass&look=${HEAVY_LOOK}&textmat=glass` },
    { name: 'worst mix', query: `scene=op-art&look=${HEAVY_LOOK}&textmat=neon&decor=dense&cover=collage&music=all&transition=shatter` },
  ],
};

const SOAK_CYCLES = 12;
const SOAK_SEEKS = [2, 30, 60, 90, 124, 150];
const SOAK_SEEK_MS = 2500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function load(): State | null {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as State | null; } catch { return null; }
}
function save(s: State | null): void {
  try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

function urlFor(s: State): string {
  const c = s.configs[s.i];
  return `?demo&bench=${s.suite}${s.size ? `&benchsize=${s.size}&perfsize=${s.size}` : ''}${s.extra}${c.query ? `&${c.query}` : ''}`;
}

function memory(r: WebGLRenderer): { geometries: number; textures: number; programs: number; heapMB: number | null } {
  const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return {
    geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs?.length ?? 0,
    heapMB: heap ? Math.round(heap / 104857.6) / 10 : null,
  };
}

async function writeLog(file: string, lines: string[]): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string>('test_log_append', { file, lines });
  } catch (e) {
    console.warn('[bench] log write failed', e);
    return null;
  }
}

function overlay(): HTMLPreElement {
  let el = document.querySelector<HTMLPreElement>('.bench-out');
  if (!el) {
    el = document.createElement('pre');
    el.className = 'bench-out';
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;margin:0;padding:8px 10px;z-index:6;max-height:70vh;overflow:auto;'
      + 'font:11px/1.35 ui-monospace,Menlo,monospace;color:#d8dbe6;background:rgba(8,9,12,.8);border-radius:6px;white-space:pre;';
    document.body.appendChild(el);
  }
  return el;
}

export function formatResults(results: Result[]): string {
  const f = (v: number) => v.toFixed(1).padStart(6);
  const head = `${'config'.padEnd(26)} ${'buffer'.padEnd(10)} | interval p50   p95   max late | cost p50    p95    max | warm max | geo tex prog`;
  return [head, ...results.map((r) =>
    `${r.name.padEnd(26).slice(0, 26)} ${r.buffer.padEnd(10)} | ${f(r.interval.p50)} ${f(r.interval.p95)} ${f(r.interval.max)} ${String(r.late).padStart(4)} | ${f(r.cost.p50)} ${f(r.cost.p95)} ${f(r.cost.max)} | ${f(r.warmMax)} | ${r.geometries} ${r.textures} ${r.programs}`)].join('\n');
}

async function measure(hooks: BenchHooks, sync: boolean): Promise<number[]> {
  const sink = { intervals: [] as number[], costs: [] as number[] };
  perf.sync = sync;
  for (const t of SEGMENTS) {
    hooks.seek(t, true);
    await sleep(250); // the jump itself (re-layout) is not what this pass measures
    perf.sink = sink;
    await sleep(SEGMENT_SEC * 1000);
    perf.sink = null;
  }
  perf.sync = false;
  return sync ? sink.costs : sink.intervals;
}

const warnings: string[] = [];
const phases: [number, string][] = [[0, 'load']];
function setPhase(p: string): void { phases.push([performance.now(), p]); }
function hitchList(): [number, string, number, string][] {
  return perf.hitches.map((h) => {
    let name = 'load';
    for (const [t, p] of phases) if (t <= h.at) name = p;
    return [h.at, name, h.ms, h.what];
  });
}

/** Log every hitch of the run (perf.ts) and collect console warnings. */
function watch(): void {
  perf.hitchMs = HITCH_MS;
  for (const k of ['warn', 'error'] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: unknown[]) => { if (warnings.length < 8) warnings.push(a.map(String).join(' ').slice(0, 200)); orig(...a); };
  }
  window.addEventListener('error', (e) => { if (warnings.length < 8) warnings.push(`error: ${e.message}`.slice(0, 200)); });
}

async function runConfig(hooks: BenchHooks, s: State): Promise<void> {
  const cfg = s.configs[s.i];
  const out = overlay();
  out.textContent = `bench ${s.suite} ${s.i + 1}/${s.configs.length}: ${cfg.name}\n` + formatResults(s.results);
  perf.layered = false;
  perf.setEnabled(true);
  const warm = { intervals: [] as number[], costs: [] as number[] };
  let intervals: number[] = [];
  let costs: number[] = [];
  if (cfg.mode === 'lock') {
    await sleep(300);
    hooks.seek(0, true);
    setPhase('play');
    const sink = { intervals: [] as number[], costs: [] as number[] };
    perf.sink = sink;
    await sleep(LOCK_SEC * 1000);
    perf.sink = null;
    intervals = sink.intervals;
  } else {
    // warm-up from the heaviest segment: first-use shader compiles land here
    await sleep(300);
    setPhase('warm');
    hooks.seek(SEGMENTS[SEGMENTS.length - 1], true);
    perf.sink = warm;
    await sleep(WARM_MS);
    perf.sink = null;
    setPhase('A');
    intervals = await measure(hooks, false);
    setPhase('B');
    costs = await measure(hooks, true);
  }
  const iv = frameStats(intervals);
  const size = hooks.renderer.getDrawingBufferSize(new (await import('three')).Vector2());
  const res: Result = {
    name: cfg.name, query: cfg.query, buffer: `${size.x}x${size.y}`,
    warmMax: Math.max(0, ...warm.intervals),
    interval: iv, late: intervals.filter((v) => v > iv.p50 * 1.5).length,
    cost: frameStats(costs), ...memory(hooks.renderer), quality: hooks.quality(),
    hitches: hitchList(), warnings: warnings.slice(),
  };
  s.results.push(res);
  await writeLog(`perf_${s.suite}_${s.stamp}`, [JSON.stringify(res)]);
  s.i++;
  save(s);
  if (s.i < s.configs.length) { location.search = urlFor(s); return; }
  finish(s);
}

function finish(s: State): void {
  const text = formatResults(s.results);
  overlay().textContent = `bench ${s.suite} done\n${text}`;
  console.info(`[bench] ${s.suite}\n${text}`);
  (window as unknown as Record<string, unknown>).__bench = s.results;
  void writeLog(`perf_${s.suite}_${s.stamp}`, [JSON.stringify({ done: true, suite: s.suite, n: s.results.length })]);
  save(null);
}

async function soak(hooks: BenchHooks, stamp: string): Promise<void> {
  const out = overlay();
  const rows: string[] = [];
  const samples: Record<string, unknown>[] = [];
  perf.layered = false;
  perf.setEnabled(true);
  for (let c = 0; c <= SOAK_CYCLES; c++) {
    hooks.changeTrack(c);
    for (const t of SOAK_SEEKS) { hooks.seek(t, true); await sleep(SOAK_SEEK_MS); }
    const m = memory(hooks.renderer);
    const iv = frameStats(perf.intervals);
    const rec = { cycle: c, ...m, intervalP95: Math.round(iv.p95 * 10) / 10, intervalMax: Math.round(iv.max * 10) / 10, hitches: perf.hitches.splice(0).map((h) => [h.at, h.ms, h.what]) };
    samples.push(rec);
    rows.push(`cycle ${String(c).padStart(2)}  geo ${String(m.geometries).padStart(4)}  tex ${String(m.textures).padStart(4)}  prog ${String(m.programs).padStart(3)}  heap ${m.heapMB ?? '–'} MB  interval p95 ${rec.intervalP95} max ${rec.intervalMax}`);
    out.textContent = `soak ${c}/${SOAK_CYCLES}\n${rows.join('\n')}`;
    await writeLog(`perf_soak_${stamp}`, [JSON.stringify(rec)]);
  }
  out.textContent = `soak done\n${rows.join('\n')}`;
  console.info(`[bench] soak\n${rows.join('\n')}`);
  (window as unknown as Record<string, unknown>).__bench = samples;
  await writeLog(`perf_soak_${stamp}`, [JSON.stringify({ done: true, suite: 'soak' })]);
}

/** Start (or continue) the benchmark the URL asks for; no-op without `&bench=`. */
export function startBench(hooks: BenchHooks): void {
  let q: URLSearchParams;
  try { q = new URLSearchParams(location.search); } catch { return; }
  const suite = q.get('bench');
  if (!suite) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  watch();
  if (suite === 'soak') { void soak(hooks, stamp); return; }
  let s = load();
  // continue a run only when this page is the configuration it expects next
  if (!s || s.suite !== suite || location.search !== urlFor(s)) {
    const make = SUITES[suite];
    if (!make) { overlay().textContent = `bench: unknown suite "${suite}" (${Object.keys(SUITES).join(' | ')} | soak)`; return; }
    // flags that apply to every configuration of the run (e.g. &quality=high) ride along
    const keep = ['quality'].map((k) => (q.get(k) ? `&${k}=${q.get(k)}` : '')).join('');
    s = { suite, size: q.get('benchsize'), stamp, i: 0, configs: make(), results: [], extra: keep };
    save(s);
    // the first configuration's own flags are not in the URL yet
    if (urlFor(s) !== location.search) { location.search = urlFor(s); return; }
  }
  void runConfig(hooks, s);
}
