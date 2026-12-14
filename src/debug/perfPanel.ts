// Profiler overlay (package 5): a small table in the top-right corner — layer, update CPU ms,
// draw CPU ms, GPU ms, draw calls, triangles — plus frame interval / cost percentiles, memory
// counters (leak watch) and the quality governor's state. `p` toggles it (and the profiler);
// `&perf` starts with it on. Nothing runs while it is off.
import { Vector2, type WebGLRenderer } from 'three';
import { frameStats, getPerfFlags, perf } from './perf';

const REFRESH_MS = 250;

export class PerfPanel {
  private el: HTMLPreElement | null = null;
  private last = 0;
  /** extra lines under the table (quality governor state) */
  extra: () => string = () => '';
  private renderer: WebGLRenderer;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    if (getPerfFlags().on) this.show(true);
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'p' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const on = !this.el;
      perf.layered = on;
      perf.setEnabled(on || perf.sync || perf.hidden.size > 0);
      this.show(on);
    });
  }

  private show(on: boolean): void {
    if (on && !this.el) {
      const el = document.createElement('pre');
      el.className = 'dbg-perf';
      el.style.cssText = 'position:fixed;top:8px;right:8px;margin:0;padding:8px 10px;z-index:5;pointer-events:none;'
        + 'font:11px/1.35 ui-monospace,Menlo,monospace;color:#d8dbe6;background:rgba(8,9,12,.72);border-radius:6px;white-space:pre;';
      document.body.appendChild(el);
      this.el = el;
    } else if (!on && this.el) {
      this.el.remove();
      this.el = null;
    }
  }

  update(now: number): void {
    const el = this.el;
    if (!el || now - this.last < REFRESH_MS) return;
    this.last = now;
    const f = (v: number | null, w = 6) => (v === null ? '–' : v.toFixed(2)).padStart(w);
    const lines = [`${'layer'.padEnd(16)}${'upd ms'.padStart(7)}${'draw ms'.padStart(8)}${'gpu ms'.padStart(7)}${'calls'.padStart(6)}${'tris'.padStart(8)}`];
    let upd = 0, draw = 0, gpu = 0, calls = 0, tris = 0;
    for (const r of perf.rows()) {
      lines.push(`${r.name.padEnd(16)}${f(r.update, 7)}${f(r.draw, 8)}${f(r.gpu, 7)}${String(r.calls).padStart(6)}${String(r.triangles).padStart(8)}`);
      upd += r.update; draw += r.draw; gpu += r.gpu ?? 0; calls += r.calls; tris += r.triangles;
    }
    lines.push(`${'total'.padEnd(16)}${f(upd, 7)}${f(draw, 8)}${f(perf.gpuAvailable ? gpu : null, 7)}${String(calls).padStart(6)}${String(tris).padStart(8)}`);
    const iv = frameStats(perf.intervals);
    lines.push('', `frame interval  p50 ${iv.p50.toFixed(1)}  p95 ${iv.p95.toFixed(1)}  max ${iv.max.toFixed(1)} ms  (${iv.p50 ? (1000 / iv.p50).toFixed(0) : '–'} fps)`);
    if (perf.sync) {
      const c = frameStats(perf.costs);
      lines.push(`frame cost      p50 ${c.p50.toFixed(1)}  p95 ${c.p95.toFixed(1)}  max ${c.max.toFixed(1)} ms  (sync)`);
    }
    const info = this.renderer.info;
    const size = this.renderer.getDrawingBufferSize(SIZE);
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    lines.push(`buffer ${size.x}×${size.y} · geo ${info.memory.geometries} · tex ${info.memory.textures} · prog ${info.programs?.length ?? 0}${heap ? ` · heap ${(heap / 1048576).toFixed(0)} MB` : ''}`);
    if (!perf.gpuAvailable) lines.push('gpu ms: no timer queries here (use &perfsync / &perfhide=…)');
    const extra = this.extra();
    if (extra) lines.push(extra);
    el.textContent = lines.join('\n');
  }
}

const SIZE = new Vector2();
