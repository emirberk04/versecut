// Packaged-app self check (package 5): `SARKI_QUERY=selfcheck <binary>` (or `?selfcheck` in a
// browser). After SETTLE_MS of normal running it writes one JSON report of what works inside the
// bundle — now-playing adapter, audio capture, lyrics, bundled fonts / emoji / icons, the lyrics
// cache and the log directory, WebGL capabilities — to <app data>/test-logs/selfcheck_<stamp>.jsonl
// and `window.__selfcheck`. `selfcheck=fs` also enters and leaves fullscreen (about two seconds).
// No lyric text is written, only counts and statuses.
import type { WebGLRenderer } from 'three';
import { isTauri } from '../core/nowplaying/NowPlaying';
import concepts from '../data/concepts.en.json';
import fonts from '../data/fonts.json';
import intlFonts from '../data/fonts.intl.json';
import icons from '../data/icons.tabler.json';
import { emojiUrl } from '../layers/decor/emoji';

const SETTLE_MS = 12_000;

export interface SelfCheckHooks {
  renderer: WebGLRenderer;
  /** live state lines of the app (now playing, audio, lyrics) */
  state(): Record<string, unknown>;
}

async function head(url: string): Promise<{ ok: boolean; bytes: number }> {
  try {
    const r = await fetch(url);
    return { ok: r.ok, bytes: r.ok ? (await r.arrayBuffer()).byteLength : 0 };
  } catch {
    return { ok: false, bytes: 0 };
  }
}

export function startSelfCheck(hooks: SelfCheckHooks): void {
  let q: URLSearchParams;
  try { q = new URLSearchParams(location.search); } catch { return; }
  if (!q.has('selfcheck')) return;
  const fullscreen = q.get('selfcheck') === 'fs';
  setTimeout(() => { void run(hooks, fullscreen); }, SETTLE_MS);
}

async function run(hooks: SelfCheckHooks, fullscreen: boolean): Promise<void> {
  const report: Record<string, unknown> = { t: 'selfcheck', tauri: isTauri(), url: location.origin, ...hooks.state() };

  // bundled assets, fetched from the app's own origin
  const fontList: { id: string; url: string }[] = [...fonts.fonts, ...intlFonts.fonts];
  const fontRes = await Promise.all(fontList.map((f) => head(f.url)));
  report.fonts = { total: fontList.length, ok: fontRes.filter((r) => r.ok && r.bytes > 1000).length, missing: fontList.filter((_, i) => !fontRes[i].ok).map((f) => f.id) };
  const cps = [...new Set((concepts as { concepts: { emoji?: string }[] }).concepts.map((c) => c.emoji).filter((e): e is string => typeof e === 'string'))];
  const emojiRes = await Promise.all(cps.map((cp) => head(emojiUrl(cp))));
  report.emoji = { total: cps.length, ok: emojiRes.filter((r) => r.ok && r.bytes > 100).length, missing: cps.filter((_, i) => !emojiRes[i].ok).slice(0, 10) };
  report.icons = Object.keys((icons as { icons: object }).icons).length;

  // WebGL
  const gl = hooks.renderer.getContext() as WebGL2RenderingContext;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const size = hooks.renderer.getDrawingBufferSize(new (await import('three')).Vector2());
  report.gl = {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
    halfFloat: !!gl.getExtension('EXT_color_buffer_half_float') || !!gl.getExtension('EXT_color_buffer_float'),
    maxSamples: gl.getParameter(gl.MAX_SAMPLES), buffer: `${size.x}x${size.y}`, dpr: window.devicePixelRatio,
    window: `${window.innerWidth}x${window.innerHeight}`, programs: hooks.renderer.info.programs?.length ?? 0,
  };

  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    report.adapter = await invoke('now_playing_status').catch((e) => `error: ${String(e)}`);
    // lyrics cache round trip (its own key, no lyric text)
    const key = 'selfcheck|probe';
    const stamp = String(Date.now());
    const put = await invoke('lyrics_cache_put', { key, value: stamp }).then(() => true).catch((e) => `error: ${String(e)}`);
    const got = await invoke<string | null>('lyrics_cache_get', { key }).catch((e) => `error: ${String(e)}`);
    report.lyricsCache = { put, roundTrip: got === stamp };
    if (fullscreen) {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        await win.setFullscreen(true);
        await new Promise((r) => setTimeout(r, 2200));
        const fsSize = hooks.renderer.getDrawingBufferSize(new (await import('three')).Vector2());
        report.fullscreen = { entered: await win.isFullscreen(), window: `${window.innerWidth}x${window.innerHeight}`, buffer: `${fsSize.x}x${fsSize.y}` };
        await win.setFullscreen(false);
        await new Promise((r) => setTimeout(r, 1200));
        (report.fullscreen as Record<string, unknown>).left = !(await win.isFullscreen());
      } catch (e) {
        report.fullscreen = `error: ${String(e)}`;
      }
    }
    Object.assign(report, hooks.state()); // the live state again, after everything had time to settle
    const stampName = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    report.logFile = await invoke<string>('test_log_append', { file: `selfcheck_${stampName}`, lines: [JSON.stringify(report)] }).catch((e) => `error: ${String(e)}`);
  }
  (window as unknown as Record<string, unknown>).__selfcheck = report;
  console.info('[selfcheck]', report);
}
