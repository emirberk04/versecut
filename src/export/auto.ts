// Clip export (package 10), debug: `?demo&clip=<aspect>,<quality>,<fps>,<start>,<end>[,opts]`
// exports that range by itself once the song's identity has locked and writes the result to
// test-logs/clip_auto.jsonl. opts (letters): m = beat mark (A/V check), t = no title tag,
// c = no credit, f = no fade, s = silent. Used by the headless measurements; no UI involved.
import { APP_NAME } from '../ui/i18n';
import { SERIF } from '../ui/fontFaces';
import type { ClipExporter } from './ClipExporter';
import { DEFAULT_CLIP_OPTIONS, type ClipAspect, type ClipFps, type ClipQuality } from './spec';

/** the pump's channel must stay referenced (WebKit collects an unreferenced port pair) */
const keep: MessageChannel[] = [];

export function startClipAuto(clip: ClipExporter, ready: () => boolean): void {
  if (typeof location === 'undefined') return;
  const raw = new URLSearchParams(location.search).get('clip');
  if (!raw) return;
  const [aspect = 'vertical', quality = '1080', fps = '60', start = '44', end = '52', opts = ''] = raw.split(',');
  const dir = new URLSearchParams(location.search).get('clipdir') ?? '';
  const log = (rec: Record<string, unknown>) => {
    return import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('test_log_append', { file: 'clip_auto', lines: [JSON.stringify({ at: new Date().toISOString(), spec: raw, ...rec })] }))
      .catch(() => undefined);
  };
  const began = performance.now();
  log({ phase: 'armed' });
  // headless runs: the page is in no window and would be suspended before the export starts
  void import('@tauri-apps/api/core').then(({ invoke }) => invoke('clip_hold', { on: true })).catch(() => undefined);
  window.addEventListener('unhandledrejection', (e) => log({ rejection: String((e as PromiseRejectionEvent).reason) }));
  window.addEventListener('error', (e) => log({ error: String(e.message) }));
  let started = false;
  let beat = 0;
  let lastPhase = '';
  let lastLog = 0;
  clip.subscribe(() => {
    const s = clip.status;
    if (s.phase === lastPhase && performance.now() - lastLog < 1000) return;
    lastLog = performance.now();
    lastPhase = s.phase;
    log({ phase: s.phase, p: Math.round(s.progress * 1000) / 1000, ms: Math.round(performance.now() - began) });
    if (s.phase === 'done') log({ ok: true, result: s.result });
    else if (s.phase === 'error') log({ ok: false, error: s.error, detail: s.detail });
  });
  // a message loop, not a timer: the page may be hidden (timers throttle)
  const ch = new MessageChannel();
  keep.push(ch);
  ch.port1.onmessage = () => {
    if (started) return;
    const waited = performance.now() - began;
    if (waited > beat) { beat += 3000; log({ pump: Math.round(waited), ready: ready() }); }
    if ((ready() && waited > 3000) || waited > 8000) {
      started = true;
      void log({ starting: true, available: clip.available() }).then(() => { try { clip.start({
        range: { start: Number(start), end: Number(end) },
        options: {
          ...DEFAULT_CLIP_OPTIONS, aspect: aspect as ClipAspect, quality: quality as ClipQuality, fps: Number(fps) as ClipFps,
          titleTag: !opts.includes('t'), credit: !opts.includes('c'), fade: !opts.includes('f'), dir,
        },
        title: 'Demo Song', artist: 'Synthetic', creditText: `Made with ${APP_NAME}`, titleFont: SERIF,
        silent: opts.includes('s'), beatMark: opts.includes('m'),
      }); } catch (e) { void log({ threw: String(e) }); }
      void log({ started: clip.status.phase }); });
      return;
    }
    // a native round trip between polls: not a timer (throttled when hidden), not a busy loop
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('clip_clock')).catch(() => undefined).then(() => ch.port2.postMessage(0));
  };
  ch.port2.postMessage(0);
}
