// First run (settings().onboarded === false), over the live picture:
//   1 play something in Apple Music or Spotify (reacts when a track appears)
//   2 allow audio access (one button; the BlackHole guide only where the system path is missing)
//   3 photosensitivity notice + Calm mode, then go.
// Skippable; reopened from the menu / Settings.
import { styleStore } from '../style/store';
import { registerOverlay, type App, type Overlay } from './app';
import { audioPanel } from './audioPanel';
import { button, h, icon, setSwitch, setText, switchEl } from './dom';
import { SERIF } from './fontFaces';
import { APP_NAME, t } from './i18n';

function createOnboarding(app: App, arg?: string): Overlay {
  let step = Math.max(1, Math.min(3, Number(arg) || 1));
  const content = h('div', { class: 'ui-onb-content' });
  const dots = h('div', { class: 'ui-onb-dots' }, h('i'), h('i'), h('i'));
  const actions = h('div', { class: 'ui-onb-actions' });
  let ticker: (() => void) | null = null;

  const finish = () => {
    styleStore.updateSettings({ onboarded: true });
    app.close();
  };

  const go = (n: number) => {
    step = n;
    dots.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i === n - 1));
    content.textContent = '';
    actions.textContent = '';
    ticker = null;
    if (n === 1) one(); else if (n === 2) two(); else three();
  };

  const one = () => {
    const status = h('div', { class: 'ui-onb-track' });
    const cover = h('img', { class: 'ui-onb-cover', alt: '' });
    const text = h('div', { class: 'ui-onb-track-text' });
    status.append(h('div', { class: 'ui-onb-wait' }, h('i'), h('i'), h('i')), cover, text);
    const next = button(t('onb.next'), { kind: 'primary', onClick: () => go(2) });
    content.append(h('h2', null, t('onb.1.title')), h('p', null, t('onb.1.body')), status);
    actions.append(h('span', { class: 'ui-grow' }), next);
    let src: string | null = null;
    ticker = () => {
      const np = app.ctx.nowPlaying();
      status.classList.toggle('found', !!np);
      next.disabled = false;
      setText(text, np ? `${t('onb.1.found')} — ${np.title} · ${np.artist}` : t('onb.1.waiting'));
      const s = np?.artworkDataUrl ?? null;
      if (s !== src) { src = s; if (s) cover.src = s; else cover.removeAttribute('src'); }
    };
    ticker();
  };

  const two = () => {
    const p = audioPanel(app, { guideOpen: true });
    const legacy = app.ctx.audio().permission === 'unsupported';
    content.append(h('h2', null, t(legacy ? 'onb.2.legacyTitle' : 'onb.2.title')), h('p', null, t(legacy ? 'onb.2.legacyBody' : 'onb.2.body')), p.el);
    actions.append(button(t('onb.back'), { kind: 'plain', onClick: () => go(1) }), h('span', { class: 'ui-grow' }), button(t('onb.next'), { kind: 'primary', onClick: () => go(3) }));
    ticker = p.tick;
  };

  const three = () => {
    const sw = switchEl(styleStore.calm(), (v) => { styleStore.updateSettings({ calm: v ? 'on' : 'off' }); setSwitch(sw, v); }, t('onb.3.calm'));
    content.append(
      h('h2', null, t('onb.3.title')),
      h('p', null, t('onb.3.body')),
      h('div', { class: 'ui-setting' }, h('div', { class: 'ui-setting-text' }, h('div', { class: 'ui-setting-label' }, icon('calm', 15), ' ', t('onb.3.calm')), h('div', { class: 'ui-setting-hint' }, t('settings.calmHint'))), sw),
    );
    actions.append(button(t('onb.back'), { kind: 'plain', onClick: () => go(2) }), h('span', { class: 'ui-grow' }), button(t('onb.go'), { kind: 'primary', onClick: finish }));
  };

  const card = h('div', { class: 'ui-onb ui-glass-strong', role: 'dialog', 'aria-label': APP_NAME },
    h('div', { class: 'ui-onb-head' },
      h('span', { class: 'ui-onb-mark', style: `font-family:${SERIF}` }, APP_NAME),
      dots,
      h('button', { class: 'ui-link', onclick: finish }, t('onb.skip')),
    ),
    content,
    actions,
  );
  const el = h('div', { class: 'ui-overlay ui-modal ui-onb-wrap' }, card);
  go(step);
  return {
    el,
    tick: () => ticker?.(),
    arg: () => String(step),
    back: () => { finish(); return true; },
  };
}

registerOverlay('onboarding', createOnboarding);
