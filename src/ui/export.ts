// Clip export sheet (package 10): pick a part of the playing song on its own lyric timeline,
// pick a format, get a video file. The stage itself is the preview: while the sheet is open it
// is shown in the clip's frame (9:16, 16:9, 1:1) left of the sheet, laid out for that aspect.
// The engine side is src/export/ClipExporter.ts; this file is only the interface.
import type { LyricLine } from '../core/types';
import type { ClipError, ClipStatus } from '../export/ClipExporter';
import {
  CLIP, DEFAULT_CLIP_OPTIONS, clampRange, clipPresets, formatClock, linesInRange, outputSize, rangeForLines, sungSpan,
  type ClipAspect, type ClipFps, type ClipOptions, type ClipQuality, type ClipRange, type PresetId,
} from '../export/spec';
import { registerOverlay, type App, type Overlay } from './app';
import { button, h, icon, segmented, setSwitch, setText, switchEl, toggleClass } from './dom';
import { SERIF } from './fontFaces';
import { APP_NAME, t, type StringKey } from './i18n';

const OPTIONS_KEY = 'clip:options';

export function loadClipOptions(raw: string | null): ClipOptions {
  const o: ClipOptions = { ...DEFAULT_CLIP_OPTIONS };
  if (!raw) return o;
  try {
    const p = JSON.parse(raw) as Partial<ClipOptions>;
    if (p.aspect === 'vertical' || p.aspect === 'horizontal' || p.aspect === 'square') o.aspect = p.aspect;
    if (p.quality === '1080' || p.quality === '720') o.quality = p.quality;
    if (p.fps === 30 || p.fps === 60) o.fps = p.fps;
    for (const k of ['titleTag', 'credit', 'fade'] as const) if (typeof p[k] === 'boolean') o[k] = p[k];
    if (typeof p.dir === 'string') o.dir = p.dir;
  } catch { /* defaults */ }
  return o;
}

const PRESET_LABEL: Record<PresetId, StringKey> = {
  hook: 'export.preset.hook', chorus: 'export.preset.chorus', last30: 'export.preset.last30',
  s15: 'export.preset.s15', s30: 'export.preset.s30', s60: 'export.preset.s60',
};
const ERROR_TEXT: Record<ClipError, StringKey> = {
  'no-song': 'export.err.noSong', 'no-encoder': 'export.err.noEncoder', 'no-audio': 'export.err.noAudio',
  'song-changed': 'export.err.songChanged', 'not-captured': 'export.err.notCaptured', failed: 'export.err.failed',
};

function createExport(app: App): Overlay {
  const clip = app.ctx.clip;
  if (!clip) return { el: h('div') };
  const ex = clip.exporter;
  let options = loadClipOptions((() => { try { return localStorage.getItem(OPTIONS_KEY); } catch { return null; } })());
  const save = () => { try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(options)); } catch { /* ignore */ } };

  const np0 = app.ctx.nowPlaying();
  const songKey = np0 ? `${np0.artist}|${np0.title}` : '';
  const duration = () => Math.max(0, (app.ctx.nowPlaying()?.duration ?? 0) - 0.25);
  let lines: LyricLine[] = clip.lines();
  const sung = (l: LyricLine) => l.text.trim().length > 0;

  // ---- the range ----
  const pos0 = app.ctx.position();
  let range: ClipRange = clampRange({ start: Math.max(0, pos0 - 20), end: Math.max(CLIP.minSec, pos0) }, duration());
  /** the line a next click extends from (null: the next click starts a new range) */
  let anchor: number | null = null;
  let silent = false;
  let fineKey = false;
  {
    const presets = clipPresets(lines, clip.hookLines(), pos0, duration());
    const first = presets.find((p) => p.id === 'hook') ?? presets.find((p) => p.id === 'chorus') ?? presets.find((p) => p.id === 's15');
    if (first) range = first.range;
  }

  const rangeText = h('div', { class: 'ui-clip-range' });
  const rangeLen = h('span', { class: 'ui-clip-len' });
  const heardNote = h('p', { class: 'ui-hint-line' });
  const presetRow = h('div', { class: 'ui-clip-presets' });
  const list = h('div', { class: 'ui-clip-lines', role: 'listbox', 'aria-label': t('export.part') });
  let rows: { el: HTMLElement; index: number }[] = [];

  const setRange = (r: ClipRange, keepAnchor = false) => {
    range = clampRange(r, duration());
    if (!keepAnchor) anchor = null;
    paintRange();
  };

  const nudge = (edge: 'start' | 'end', by: number) => {
    const r = { ...range };
    // without lyric lines the edges are set by hand: whole seconds, ⌥ for the fine step
    r[edge] += rows.length || fineKey ? by : Math.sign(by);
    if (r.end - r.start < CLIP.minSec) { if (edge === 'start') r.start = r.end - CLIP.minSec; else r.end = r.start + CLIP.minSec; }
    setRange(r);
  };
  const nudgeBtn = (label: string, edge: 'start' | 'end', by: number, title: string) =>
    h('button', { class: 'ui-clip-nudge', title, 'aria-label': title, onclick: (e: MouseEvent) => { fineKey = e.altKey; nudge(edge, by); } }, label);
  const startTime = h('b');
  const endTime = h('b');
  rangeText.append(
    h('span', { class: 'ui-clip-edge' }, nudgeBtn('−', 'start', -CLIP.nudgeSec, t('export.nudge.startEarlier')), startTime, nudgeBtn('+', 'start', CLIP.nudgeSec, t('export.nudge.startLater'))),
    h('span', { class: 'ui-clip-dash' }, '–'),
    h('span', { class: 'ui-clip-edge' }, nudgeBtn('−', 'end', -CLIP.nudgeSec, t('export.nudge.endEarlier')), endTime, nudgeBtn('+', 'end', CLIP.nudgeSec, t('export.nudge.endLater'))),
    rangeLen,
  );

  const fine = (sec: number) => `${formatClock(Math.floor(sec))}.${String(Math.floor((sec % 1) * 10))}`;

  function paintRange(): void {
    setText(startTime, fine(range.start));
    setText(endTime, fine(range.end));
    setText(rangeLen, t('export.seconds', { n: (range.end - range.start).toFixed(1) }));
    const [a, b] = linesInRange(lines, range);
    for (const r of rows) toggleClass(r.el, 'on', a >= 0 && r.index >= a && r.index <= b);
    paintHeard();
    paintAction();
  }

  function paintHeard(): void {
    const heard = ex.heard();
    for (const r of rows) {
      const s = sungSpan(lines[r.index]);
      toggleClass(r.el, 'heard', heard.some((x) => x.start <= s.start + 0.3 && x.end >= s.end - 0.3));
    }
  }

  function buildPresets(): void {
    presetRow.replaceChildren();
    for (const p of clipPresets(lines, clip!.hookLines(), app.ctx.position(), duration())) {
      presetRow.append(h('button', { class: 'ui-chipbtn', onclick: () => { setRange(p.range); scrollToRange(); } }, t(PRESET_LABEL[p.id])));
    }
  }

  function buildLines(): void {
    list.replaceChildren();
    rows = [];
    lines.forEach((l, i) => {
      if (!sung(l)) return;
      const el = h('button', { class: 'ui-clip-line', role: 'option', onclick: () => pickLine(i) },
        h('span', { class: 'ui-clip-time' }, formatClock(sungSpan(l).start)),
        h('span', { class: 'ui-clip-text' }, l.text),
        h('i', { class: 'ui-clip-heard', title: t('export.heardDot') }),
      );
      rows.push({ el, index: i });
      list.append(el);
    });
    toggleClass(list, 'empty', rows.length === 0);
    if (!rows.length) list.append(h('p', { class: 'ui-muted' }, t('export.noLyrics')));
  }

  /** tap a line: the clip is that line; tap another: the clip runs from the first to it */
  function pickLine(i: number): void {
    if (busy()) return;
    const from = anchor !== null && anchor !== i ? anchor : i;
    const r = rangeForLines(lines, from, i, duration());
    if (!r) return;
    const next = anchor === null || anchor === i ? i : null;
    setRange(r, true);
    anchor = next;
  }

  function scrollToRange(): void {
    const [a] = linesInRange(lines, range);
    const row = rows.find((r) => r.index === a);
    if (row) list.scrollTop = Math.max(0, row.el.offsetTop - list.clientHeight / 3);
  }

  // ---- format ----
  const sizeNote = h('p', { class: 'ui-hint-line' });
  const paintSize = () => {
    const s = outputSize(options.aspect, options.quality);
    setText(sizeNote, `${s.width} × ${s.height} · ${options.fps} fps · H.264 + AAC · .mp4`);
  };
  const setOpt = (patch: Partial<ClipOptions>) => {
    options = { ...options, ...patch };
    save();
    paintSize();
    if (patch.aspect) layoutPreview(true);
  };
  const aspectSeg = segmented<ClipAspect>([
    { id: 'vertical', label: t('export.aspect.vertical') }, { id: 'horizontal', label: t('export.aspect.horizontal') }, { id: 'square', label: t('export.aspect.square') },
  ], options.aspect, (v) => setOpt({ aspect: v }));
  const qualitySeg = segmented<ClipQuality>([{ id: '1080', label: '1080p' }, { id: '720', label: '720p' }], options.quality, (v) => setOpt({ quality: v }));
  const fpsSeg = segmented<'30' | '60'>([{ id: '60', label: '60 fps' }, { id: '30', label: '30 fps' }], String(options.fps) as '30' | '60', (v) => setOpt({ fps: Number(v) as ClipFps }));
  const toggleRow = (label: StringKey, key: 'titleTag' | 'credit' | 'fade', hint?: StringKey) => {
    const sw = switchEl(options[key], (v) => { setSwitch(sw, v); setOpt({ [key]: v }); }, t(label));
    return h('div', { class: 'ui-clip-toggle' }, h('div', null, h('span', null, t(label)), hint ? h('small', null, t(hint)) : null), sw);
  };
  const dirInput = h('input', { class: 'ui-text-input ui-clip-dir', type: 'text', spellcheck: false, 'aria-label': t('export.folder') });
  dirInput.value = options.dir;
  dirInput.addEventListener('change', () => setOpt({ dir: dirInput.value.trim() }));
  void ex.defaultDir().then((d) => { dirInput.placeholder = d; });
  const keepSw = switchEl(ex.keeping, (v) => { setSwitch(keepSw, v); clip.setKeep(v); }, t('export.keep'));

  // ---- action area ----
  const status = h('p', { class: 'ui-clip-status' });
  const bar = h('i');
  const progress = h('div', { class: 'ui-clip-progress' }, bar);
  const primary = button('', { kind: 'primary', onClick: () => onPrimary() });
  const secondary = button('', { kind: 'secondary', onClick: () => onSecondary() });
  const tertiary = button('', { kind: 'plain', onClick: () => onTertiary() });
  const pathLine = h('p', { class: 'ui-clip-path' });
  const actions = h('div', { class: 'ui-sheet-actions ui-stack ui-clip-actions' }, status, progress, pathLine, h('div', { class: 'ui-row' }, tertiary, h('span', { class: 'ui-grow' }), secondary), primary);

  const busy = () => ex.busy || ex.status.phase === 'waiting';
  const job = () => {
    const np = app.ctx.nowPlaying();
    return {
      range, options, title: np?.title ?? '', artist: np?.artist ?? '', creditText: t('export.credit', { app: APP_NAME }), titleFont: SERIF, silent,
    };
  };

  function onPrimary(): void {
    const s = ex.status;
    if (s.phase === 'done' || s.phase === 'error') { ex.dismiss(); silent = false; paintAction(); return; }
    if (busy()) return;
    const captured = ex.captured(range) >= 1;
    ex.start(job());
    // not heard yet: the user's click plays that part once
    if (!captured && ex.status.phase === 'waiting') void ex.record().then((ok) => { if (!ok) app.toast(t('export.playIt')); });
  }
  function onSecondary(): void {
    const s = ex.status;
    if (s.phase === 'done' && s.result) { void ex.reveal(s.result.path); return; }
    if (s.phase === 'error' && s.error === 'no-audio') { ex.dismiss(); silent = true; ex.start(job()); return; }
    if (busy()) ex.cancel();
  }
  function onTertiary(): void {
    const s = ex.status;
    if (s.phase === 'done' && s.result) {
      void navigator.clipboard?.writeText(s.result.path).then(() => app.toast(t('export.copied')), () => undefined);
    }
  }

  function paintAction(): void {
    const s: ClipStatus = ex.status;
    const show = (el: HTMLElement, on: boolean) => { el.style.display = on ? '' : 'none'; };
    const running = s.phase === 'waiting' || s.phase === 'preparing' || s.phase === 'rendering' || s.phase === 'saving';
    toggleClass(sheet, 'busy', running);
    show(progress, running);
    show(pathLine, s.phase === 'done');
    show(tertiary, s.phase === 'done');
    show(secondary, running || s.phase === 'done' || (s.phase === 'error' && s.error === 'no-audio'));
    primary.disabled = running;
    let pct = Math.round(s.progress * 100);
    switch (s.phase) {
      case 'idle': {
        const cap = ex.captured(range);
        const noAudio = !app.ctx.isDemo && app.ctx.audio().source !== 'tap';
        setText(status, noAudio ? t('export.status.noTap') : cap >= 1 ? t('export.status.ready') : t('export.status.notHeard'));
        setText(primary, cap >= 1 ? t('export.go') : t('export.record'));
        break;
      }
      case 'waiting': {
        const lead = (s.job?.range.start ?? 0) - app.ctx.position();
        const playing = !!app.ctx.nowPlaying()?.playing;
        setText(status, !playing ? t('export.status.paused')
          : s.progress > 0 ? t('export.status.recording', { pct })
            : lead > 0 && lead < 30 ? t('export.status.countdown', { n: Math.ceil(lead) }) : t('export.status.waiting'));
        setText(primary, t('export.record'));
        setText(secondary, t('export.cancel'));
        break;
      }
      case 'preparing': setText(status, t('export.status.preparing')); setText(secondary, t('export.cancel')); pct = Math.round(s.progress * 12); break;
      case 'rendering': setText(status, t('export.status.rendering', { pct })); setText(secondary, t('export.cancel')); pct = 12 + Math.round(s.progress * 83); break;
      case 'saving': setText(status, t('export.status.saving')); setText(secondary, t('export.cancel')); pct = 95 + Math.round(s.progress * 5); break;
      case 'done': {
        const r = s.result!;
        setText(status, t('export.status.done', { mb: (r.bytes / 1e6).toFixed(1), sec: r.durationSec.toFixed(1) }));
        setText(pathLine, r.path);
        setText(primary, t('export.again'));
        setText(secondary, t('export.reveal'));
        setText(tertiary, t('export.copyPath'));
        break;
      }
      case 'error':
        setText(status, t(ERROR_TEXT[s.error ?? 'failed']) + (s.error === 'failed' && s.detail ? ` (${s.detail})` : ''));
        setText(primary, t('export.back'));
        setText(secondary, t('export.silent'));
        break;
    }
    toggleClass(status, 'err', s.phase === 'error');
    bar.style.width = `${Math.max(2, Math.min(100, pct))}%`;
  }

  // ---- layout ----
  const frame = h('div', { class: 'ui-clip-frame' });
  const sheet = h('aside', { class: 'ui-sheet ui-sheet-wide ui-glass-strong ui-clip' },
    h('div', { class: 'ui-sheet-top' },
      h('h1', { class: 'ui-sheet-title', style: `font-family:${SERIF}` }, t('export.title')),
      h('button', { class: 'ui-icon-btn', 'aria-label': t('common.close'), onclick: () => app.back() }, icon('close', 14)),
    ),
    h('div', { class: 'ui-sheet-scroll' },
      h('section', { class: 'ui-field' }, h('h3', null, t('export.part')), presetRow, list, rangeText, heardNote),
      h('section', { class: 'ui-field' }, h('h3', null, t('export.format')),
        h('div', { class: 'ui-clip-segs' }, aspectSeg, h('div', { class: 'ui-row' }, qualitySeg, fpsSeg)), sizeNote),
      h('section', { class: 'ui-field' }, h('h3', null, t('export.extras')),
        toggleRow('export.titleTag', 'titleTag', 'export.titleTag.hint'), toggleRow('export.creditOn', 'credit'), toggleRow('export.fade', 'fade', 'export.fade.hint')),
      h('section', { class: 'ui-field' }, h('h3', null, t('export.folder')), dirInput,
        h('div', { class: 'ui-clip-toggle' }, h('div', null, h('span', null, t('export.keep')), h('small', null, t('export.keep.hint'))), keepSw)),
    ),
    actions,
  );
  const el = h('div', { class: 'ui-overlay ui-side ui-clip-overlay', role: 'dialog', 'aria-label': t('export.title') }, frame, sheet);

  let lastBox = '';
  function layoutPreview(force = false): void {
    const r = frame.getBoundingClientRect();
    const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)},${options.aspect}`;
    if (!force && key === lastBox) return;
    if (r.width < 40 || r.height < 40) return;
    lastBox = key;
    ex.preview(options.aspect, { left: r.left, top: r.top, width: r.width, height: r.height });
  }

  buildLines();
  buildPresets();
  paintSize();
  paintRange();
  setText(heardNote, t('export.heardNote'));
  const unsub = ex.subscribe(paintAction);
  requestAnimationFrame(() => { layoutPreview(true); scrollToRange(); });
  let ticks = 0;

  return {
    el,
    tick() {
      layoutPreview();
      const np = app.ctx.nowPlaying();
      // another song: the sheet belonged to the old one
      if (!ex.busy && (np ? `${np.artist}|${np.title}` : '') !== songKey && ex.status.phase !== 'error' && ex.status.phase !== 'done') { app.close(); return; }
      // the lyrics may arrive (or be re-timed) while the sheet is open
      const now = clip.lines();
      if (now !== lines && (now.length !== lines.length || !rows.length)) { lines = now; buildLines(); buildPresets(); paintRange(); }
      if (++ticks % 5 === 0) { paintHeard(); if (ticks % 50 === 0 && !busy()) buildPresets(); }
      if (ex.status.phase === 'idle' || ex.status.phase === 'waiting') paintAction();
    },
    back() {
      if (busy()) { ex.cancel(); return true; }
      return false;
    },
    onKey(e) {
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON' && document.activeElement?.tagName !== 'INPUT') { primary.click(); return true; }
      return false;
    },
    dispose() {
      unsub();
      // the sheet is the clip's monitor: leaving it stops a take or a render in progress
      if (ex.status.phase === 'waiting' || ex.busy) ex.cancel();
      else ex.dismiss();
      ex.preview(null);
    },
  };
}

registerOverlay('export', createExport);
