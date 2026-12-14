// Audio setup block shared by Settings → Audio and the first-run guide: status rows
// (green / yellow / red, like Audio Hijack), the one permission button of the system-audio
// path, live meter, Test; the input picker and the BlackHole steps are the fallback, folded
// into an "advanced" section wherever the system-audio path exists.
import { IS_WINDOWS } from '../core/platform';
import type { App } from './app';
import { button, h, setText, toggleClass } from './dom';
import { t } from './i18n';

export interface AudioPanel { el: HTMLElement; tick(): void }

type Tone = 'ok' | 'warn' | 'bad' | 'idle';

function row(label: string): { el: HTMLElement; set(tone: Tone, text: string): void } {
  const dot = h('i', { class: 'ui-status-dot' });
  const value = h('span', { class: 'ui-status-value' });
  const el = h('div', { class: 'ui-status-row' }, dot, h('span', { class: 'ui-status-label' }, label), value);
  return {
    el,
    set(tone, text) {
      if (dot.dataset.tone !== tone) dot.dataset.tone = tone;
      setText(value, text);
    },
  };
}

export function audioPanel(app: App, opts: { guideOpen?: boolean } = {}): AudioPanel {
  const ctx = app.ctx;
  const capture = row(t('audio.capture'));
  const access = row(t('audio.access'));
  const device = row(t('audio.device'));
  /** this Mac can capture the playing app directly (process tap); else only input devices exist */
  const direct = () => ctx.audio().permission !== 'unsupported';
  const signal = row(t('audio.signal'));

  const select = h('select', { class: 'ui-select', 'aria-label': t('audio.pick') }, h('option', { value: '' }, t('audio.deviceNone')));
  const refresh = async () => {
    try {
      const devs = await ctx.listAudioDevices();
      const cur = ctx.audio().deviceId;
      select.textContent = '';
      if (direct()) select.appendChild(h('option', { value: '', selected: ctx.audio().source === 'tap' || !cur }, t('audio.deviceSystem')));
      else if (!devs.length) select.appendChild(h('option', { value: '' }, t('audio.deviceNone')));
      for (const d of devs) select.appendChild(h('option', { value: d.id, selected: d.id === cur }, d.label || d.id));
    } catch { /* permission not granted yet */ }
  };
  select.addEventListener('change', () => { void ctx.startAudio(select.value || undefined).then(refresh); });
  void refresh();

  const fill = h('i');
  const meter = h('div', { class: 'ui-meter', role: 'meter', 'aria-label': t('audio.signal') }, fill);
  const testMsg = h('span', { class: 'ui-test-msg' });
  let testing = 0;
  const test = button(t('audio.test'), {
    kind: 'secondary',
    onClick: async () => {
      testing = performance.now();
      if (!ctx.audio().running) { try { await ctx.startAudio(select.value || undefined); } catch { /* shown in the rows */ } await refresh(); }
    },
  });

  // the one action of the system-audio path: ask (never answered) or open System Settings (denied)
  const allow = button(t('audio.allow'), { kind: 'primary', onClick: () => {
    const a = ctx.audio();
    if (a.permission === 'denied') void ctx.openAudioPermissionSettings();
    else void ctx.requestAudioPermission().then(refresh);
  } });
  const allowHint = h('span', { class: 'ui-test-msg' });
  const allowRow = h('div', { class: 'ui-audio-ctl ui-audio-allow' }, allow, allowHint);

  const legacy = !direct();
  const guide = h('details', { class: 'ui-guide', open: legacy ? !!opts.guideOpen : ctx.audio().source === 'blackhole' || ctx.audio().source === 'mic' },
    h('summary', null, legacy ? t('audio.guide') : t('audio.advanced')),
    legacy ? null : h('p', { class: 'ui-setting-hint' }, t('audio.advancedBody')),
    legacy ? null : h('div', { class: 'ui-audio-ctl' }, select),
    h('ol', null, h('li', null, t('audio.step1')), h('li', null, t('audio.step2')), h('li', null, t('audio.step3')), h('li', null, t('audio.step4'))),
  );

  const el = h('div', { class: 'ui-audio' },
    h('div', { class: 'ui-status' }, capture.el, legacy ? device.el : access.el, signal.el),
    legacy ? null : allowRow,
    h('div', { class: 'ui-audio-ctl' }, legacy ? select : null, test),
    h('div', { class: 'ui-meter-row' }, meter, testMsg),
    // BlackHole is a Mac device; Windows captures the output directly
    IS_WINDOWS ? null : guide,
  );

  let lastLevel = -1;
  const tick = () => {
    const a = ctx.audio();
    const np = ctx.nowPlaying();
    const hearing = app.hearing();
    const label = select.selectedOptions[0]?.textContent?.replace(/\s*★$/, '') ?? '';
    const on = a.source === 'tap' ? (a.waiting ? t('audio.captureWait') : t('audio.captureSystem'))
      : a.source === 'blackhole' ? t('audio.captureBH') : a.source === 'mic' && !legacy ? t('audio.deviceOther', { name: label || '?' }) : t('audio.captureOn');
    capture.set(a.error ? 'bad' : a.running && !a.waiting ? (a.source === 'mic' && !legacy ? 'warn' : 'ok') : 'warn', a.error ? t('audio.captureErr', { e: a.error }) : a.running ? on : t('audio.captureOff'));
    if (!legacy) {
      const p = a.permission;
      access.set(p === 'granted' ? 'ok' : p === 'denied' ? 'bad' : 'warn', t(p === 'granted' ? 'audio.accessOk' : p === 'denied' ? 'audio.accessDenied' : 'audio.accessAsk'));
      toggleClass(allowRow, 'ui-hidden', p === 'granted');
      setText(allow, p === 'denied' ? t('audio.openSettings') : t('audio.allow'));
      setText(allowHint, p === 'denied' ? t('audio.deniedHint') : t('audio.allowHint'));
    }
    device.set(!a.running ? 'idle' : a.blackHole ? 'ok' : 'warn', !a.running ? t('audio.deviceNone') : a.blackHole ? t('audio.deviceBH') : t('audio.deviceOther', { name: label || '?' }));
    signal.set(hearing ? 'ok' : np?.playing && a.running ? 'bad' : 'idle', hearing ? t('audio.signalOk') : np?.playing && a.running ? t('audio.signalNone') : t('audio.signalIdle'));
    const lv = Math.round(Math.min(1, Math.sqrt(Math.max(0, ctx.fakeNoSignal ? 0 : a.level)) * 1.8) * 50) / 50;
    if (lv !== lastLevel) { lastLevel = lv; fill.style.transform = `scaleX(${lv})`; }
    toggleClass(meter, 'ok', hearing);
    const testAge = testing ? (performance.now() - testing) / 1000 : Infinity;
    setText(testMsg, testAge < 20 ? (hearing ? t('audio.testOk') : t('audio.testing')) : '');
    toggleClass(testMsg, 'ok', hearing && testAge < 20);
  };
  tick();
  return { el, tick };
}
