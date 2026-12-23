// Settings (⌘,): an in-app sheet with a macOS-style sidebar — General, Audio, Lyrics,
// Accessibility, About & Credits.
import pkg from '../../package.json';
import { styleStore } from '../style/store';
import { registerOverlay, type App, type Overlay } from './app';
import { audioPanel, type AudioPanel } from './audioPanel';
import { button, h, icon, segmented, setSwitch, setText, switchEl } from './dom';
import { EMOJI_CREDIT, FONT_CREDITS, ICON_CREDIT, LIB_CREDITS, STICKER_CREDITS, type Credit } from './credits';
import { SERIF } from './fontFaces';
import { APP_NAME, L, t, type StringKey } from './i18n';
import { packGroup, THEME_GROUPS } from '../style/packs';
import { dayIndex, fixedPicture, idlePackId } from '../shell/idle';
import { formatOffset, OFFSET_STEP_MS } from './logic';

type Tab = 'general' | 'audio' | 'lyrics' | 'access' | 'about';
const TABS: { id: Tab; label: StringKey; icon: string }[] = [
  { id: 'general', label: 'settings.general', icon: 'gear' },
  { id: 'audio', label: 'settings.audio', icon: 'speaker' },
  { id: 'lyrics', label: 'settings.lyrics', icon: 'note' },
  { id: 'access', label: 'settings.access', icon: 'eye' },
  { id: 'about', label: 'settings.about', icon: 'info' },
];

function setting(label: string, control: HTMLElement | null, hint?: string | HTMLElement): HTMLElement {
  return h('div', { class: 'ui-setting' },
    h('div', { class: 'ui-setting-text' }, h('div', { class: 'ui-setting-label' }, label), hint ? h('div', { class: 'ui-setting-hint' }, hint) : null),
    control,
  );
}

/** the idle picture's pack: Automatic or one fixed-look pack (with its picture) */
function idlePackPicker(value: string, onChange: (id: string) => void): HTMLElement {
  const packs = styleStore.packs().filter((p) => fixedPicture(p));
  const select = h('select', { class: 'ui-select', 'aria-label': t('settings.idlePack') }, h('option', { value: 'auto' }, t('settings.idlePack.auto')));
  let group: HTMLOptGroupElement | null = null;
  let groupId = '';
  for (const p of packs) {
    const g = packGroup(p);
    if (g !== groupId) {
      groupId = g;
      const label = (THEME_GROUPS as readonly string[]).includes(g) ? t(`gallery.group.${g}` as StringKey) : g === 'custom' ? t('gallery.yours') : g === 'family' ? t('gallery.families') : '';
      group = h('optgroup', { label });
      select.appendChild(group);
    }
    group!.appendChild(h('option', { value: p.id }, L(p.name) || p.id));
  }
  select.value = packs.some((p) => p.id === value) ? value : 'auto';
  const shot = h('img', { class: 'ui-idle-shot', alt: '', decoding: 'async', draggable: 'false' });
  const pic = () => {
    const id = select.value === 'auto' ? idlePackId('auto', styleStore.activePackId(), (x) => styleStore.pack(x), dayIndex(new Date())) : select.value;
    const base = styleStore.pack(id)?.builtIn ? id : null;
    shot.style.visibility = base ? '' : 'hidden';
    if (base) shot.src = `/previews/${base}-card.webp`;
  };
  select.addEventListener('change', () => { pic(); onChange(select.value); });
  pic();
  return h('div', { class: 'ui-idle-pick' }, shot, select);
}

function createSettings(app: App, arg?: string): Overlay {
  let tab: Tab = (TABS.find((x) => x.id === arg)?.id) ?? 'general';
  const nav = h('nav', { class: 'ui-settings-nav' });
  const pane = h('div', { class: 'ui-settings-pane' });
  let ticker: (() => void) | null = null;

  const show = (id: Tab) => {
    tab = id;
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
    pane.textContent = '';
    ticker = null;
    pane.appendChild(h('h2', null, t(TABS.find((x) => x.id === id)!.label)));
    if (id === 'general') general();
    else if (id === 'audio') audio();
    else if (id === 'lyrics') lyrics();
    else if (id === 'access') access();
    else about();
    pane.scrollTop = 0;
  };
  for (const x of TABS) nav.appendChild(h('button', { dataset: { tab: x.id }, onclick: () => show(x.id) }, icon(x.icon, 15), t(x.label)));

  const s = () => styleStore.settings();

  const general = () => {
    pane.append(
      setting(t('settings.language'), segmented([
        { id: 'system', label: t('settings.lang.system') }, { id: 'en', label: 'English' }, { id: 'tr', label: 'Türkçe' },
      ], s().language, (v) => styleStore.updateSettings({ language: v }))),
      setting(t('settings.startFullscreen'), switchEl(s().startFullscreen, (v) => { styleStore.updateSettings({ startFullscreen: v }); show('general'); })),
      setting(t('settings.debug'), (() => {
        const sw = switchEl(app.ctx.debugPanelVisible(), (v) => { app.ctx.setDebugPanel(v); setSwitch(sw, v); });
        return sw;
      })(), t('settings.debugHint')),
      setting(t('settings.guide'), button(t('settings.guideOpen'), { onClick: () => app.open('onboarding') })),
    );
    // package 9: desktop wallpaper + run mode (the app shell owns and persists them)
    const shell = app.ctx.shell;
    if (shell) {
      const sh = shell.settings();
      pane.append(
        setting(t('settings.wallpaper'), switchEl(sh.wallpaper, (v) => { shell.update({ wallpaper: v }); show('general'); }), t('settings.wallpaperHint')),
        setting(t('settings.runMode'), segmented([
          { id: 'open', label: t('settings.run.open') }, { id: 'always', label: t('settings.run.always') }, { id: 'stopped', label: t('settings.run.stopped') },
        ], sh.runMode, (v) => shell.update({ runMode: v })), t('settings.runModeHint')),
      );
      if (sh.wallpaper) {
        const only = sh.startHidden && sh.runMode === 'always';
        pane.append(
          setting(t('settings.wallpaperOnly'), switchEl(only, (v) => { shell.update({ startHidden: v, ...(v ? { wallpaper: true, runMode: 'always' } : {}) }); show('general'); }), t('settings.wallpaperOnlyHint', { app: APP_NAME })),
          setting(t('settings.idle'), segmented([
            { id: 'animate', label: t('settings.idle.animate') }, { id: 'still', label: t('settings.idle.still') }, { id: 'off', label: t('settings.idle.off') },
          ], sh.idle, (v) => { shell.update({ idle: v }); show('general'); }), t('settings.idleHint')),
        );
        if (sh.idle !== 'off') pane.append(setting(t('settings.idlePack'), idlePackPicker(sh.idlePack, (v) => shell.update({ idlePack: v })), t('settings.idlePackHint')));
        pane.append(setting(t('settings.wallpaperCalm'), switchEl(sh.calm, (v) => { shell.update({ calm: v }); show('general'); }), t('settings.wallpaperCalmHint')));
      }
      const login = shell.loginItem?.() ?? 'unsupported';
      if (login !== 'unsupported' && shell.setLoginItem) {
        pane.append(setting(t('settings.login'), switchEl(login !== 'off', (v) => shell.setLoginItem!(v)),
          login === 'approval' ? t('settings.loginApproval', { app: APP_NAME }) : t('settings.loginHint', { app: APP_NAME })));
      }
      shellKey = JSON.stringify([sh, login]);
    }
  };
  // the menu-bar item can change the same settings while the sheet is open
  let shellKey = '';
  const unsubShell = app.ctx.shell?.subscribe(() => {
    if (tab === 'general' && JSON.stringify([app.ctx.shell!.settings(), app.ctx.shell!.loginItem?.() ?? 'unsupported']) !== shellKey) show('general');
  });

  const audio = () => {
    const p: AudioPanel = audioPanel(app, { guideOpen: !app.ctx.audio().blackHole });
    pane.appendChild(p.el);
    ticker = p.tick;
  };

  const lyrics = () => {
    const readout = h('div', { class: 'ui-offset-value' });
    const songLine = h('div', { class: 'ui-setting-hint' });
    const status = h('div', { class: 'ui-setting-hint' });
    const step = (d: number, reset = false) => { app.nudgeOffset(d, reset); upd(); };
    const ctl = h('div', { class: 'ui-offset' },
      button('− ' + t('settings.earlier'), { onClick: () => step(-OFFSET_STEP_MS) }),
      readout,
      button(t('settings.later') + ' +', { onClick: () => step(OFFSET_STEP_MS) }),
      button(t('settings.reset'), { kind: 'plain', onClick: () => step(0, true) }),
    );
    const upd = () => {
      const np = app.ctx.nowPlaying();
      setText(readout, np ? formatOffset(app.ctx.offsetMs()) : '—');
      setText(songLine, np ? `${np.title} — ${np.artist}` : t('settings.offsetNone'));
      ctl.classList.toggle('disabled', !np);
      const n = app.notices.lyricsKey;
      setText(status, `${t('settings.lyricsStatus')}: ${n ? t(n) : app.ctx.lyrics().text || '—'}`);
    };
    pane.append(
      h('div', { class: 'ui-setting ui-setting-col' },
        h('div', { class: 'ui-setting-label' }, t('settings.offset')), songLine, ctl,
        h('div', { class: 'ui-setting-hint' }, t('settings.offsetHint'))),
      h('div', { class: 'ui-setting ui-setting-col' }, status, h('div', { class: 'ui-setting-hint' }, t('settings.lyricsSource'))),
    );
    const ws = app.ctx.wordSync;
    if (ws && ws.status().state !== 'unsupported' && ws.status().state !== 'unknown') {
      const hint = h('div', { class: 'ui-setting-hint' });
      const slot = h('div', { class: 'ui-setting-action' });
      let shown = '';
      const draw = () => {
        const s = ws.status();
        const pct = Math.floor(s.progress * 100);
        setText(hint, s.state === 'downloading' ? `${t('settings.wordSync.downloading')} ${pct}%`
          : s.state === 'preparing' ? t('settings.wordSync.preparing')
          : s.state === 'error' ? t('settings.wordSync.error')
          : t('settings.wordSyncHint'));
        const key = `${s.state}|${ws.enabled()}`;
        if (key === shown) return;
        shown = key;
        slot.replaceChildren();
        if (s.state === 'absent' || s.state === 'error') slot.append(button(t('settings.wordSync.get'), { onClick: () => void ws.install() }));
        if (s.state === 'ready') {
          const sw = switchEl(ws.enabled(), (v) => ws.setEnabled(v), t('settings.wordSync'));
          slot.append(button(t('settings.wordSync.remove'), { kind: 'plain', onClick: () => void ws.remove() }), sw);
        }
      };
      pane.append(h('div', { class: 'ui-setting' }, h('div', { class: 'ui-setting-text' }, h('div', { class: 'ui-setting-label' }, t('settings.wordSync')), hint), slot));
      draw();
      ticker = () => { upd(); draw(); };
      upd();
      return;
    }
    upd();
    ticker = upd;
  };

  const access = () => {
    const calmNote = h('span');
    const updNote = () => {
      let sys = false;
      try { sys = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* ignore */ }
      setText(calmNote, s().calm === 'system' ? t('settings.calmSystemNote', { state: t(sys ? 'settings.calmSystemOn' : 'settings.calmSystemOff') }) : '');
    };
    updNote();
    const calm = segmented([
      { id: 'system', label: t('settings.calm.system') }, { id: 'on', label: t('settings.calm.on') }, { id: 'off', label: t('settings.calm.off') },
    ], s().calm, (v) => { styleStore.updateSettings({ calm: v }); updNote(); });

    const flashWrap = h('div', { class: 'ui-flash' });
    const flash = () => {
      flashWrap.textContent = '';
      const sw = switchEl(s().flashLimit, (v) => {
        if (v) { styleStore.updateSettings({ flashLimit: true }); flash(); return; }
        // turning protection off needs a clear warning and an explicit confirm
        flashWrap.textContent = '';
        flashWrap.append(
          h('div', { class: 'ui-warn' }, icon('info', 16), h('span', null, t('settings.flashWarn'))),
          h('div', { class: 'ui-row' }, h('span', { class: 'ui-grow' }),
            button(t('custom.cancel'), { onClick: flash }),
            button(t('settings.flashOff'), { kind: 'danger', onClick: () => { styleStore.updateSettings({ flashLimit: false }); flash(); } })),
        );
      });
      flashWrap.appendChild(setting(t('settings.flash'), sw, t('settings.flashHint')));
    };
    flash();

    const val = h('span', { class: 'ui-mono ui-range-value' });
    const range = h('input', { type: 'range', class: 'ui-range', min: '0.8', max: '1.3', step: '0.05', value: String(s().textScale), 'aria-label': t('settings.textSize') });
    const showVal = () => setText(val, `${Math.round(Number(range.value) * 100)} %`);
    showVal();
    range.addEventListener('input', showVal);
    range.addEventListener('change', () => styleStore.updateSettings({ textScale: Number(range.value) }));

    pane.append(
      setting(t('settings.calm'), calm, h('span', null, t('settings.calmHint'), ' ', calmNote)),
      flashWrap,
      setting(t('settings.textSize'), h('div', { class: 'ui-range-wrap' }, h('span', { class: 'ui-range-a small' }, 'A'), range, h('span', { class: 'ui-range-a' }, 'A'), val)),
    );
  };

  const creditList = (items: Credit[]) => h('ul', { class: 'ui-credits' }, items.map((c) => h('li', null, h('b', null, c.name), h('span', null, c.detail))));

  const about = () => {
    pane.append(
      h('div', { class: 'ui-about' },
        h('div', { class: 'ui-about-mark', style: `font-family:${SERIF}` }, APP_NAME),
        h('div', { class: 'ui-mono ui-about-ver' }, t('settings.version', { v: pkg.version })),
        h('p', null, t('settings.free')),
      ),
      h('h3', null, t('settings.credits')),
      h('h4', null, t('credits.lyrics')), h('p', { class: 'ui-setting-hint' }, t('credits.lrclib')),
      h('h4', null, t('credits.emoji')), creditList([EMOJI_CREDIT, ...STICKER_CREDITS]),
      h('h4', null, t('credits.icons')), creditList([ICON_CREDIT]),
      h('h4', null, t('credits.fonts')), creditList(FONT_CREDITS),
      h('h4', null, t('credits.libs')), creditList(LIB_CREDITS),
    );
  };

  const sheet = h('div', { class: 'ui-settings ui-glass-strong', role: 'dialog', 'aria-label': t('settings.title') },
    h('aside', { class: 'ui-settings-side' }, h('div', { class: 'ui-settings-title' }, t('settings.title')), nav),
    h('div', { class: 'ui-settings-main' },
      h('button', { class: 'ui-icon-btn ui-settings-close', 'aria-label': t('common.close'), title: t('common.close') + ' (Esc)', onclick: () => app.close() }, icon('close', 14)),
      pane),
  );
  const el = h('div', { class: 'ui-overlay ui-modal' }, sheet);
  el.addEventListener('mousedown', (e) => { if (e.target === el) app.close(); });
  show(tab);

  return {
    el,
    tick: () => ticker?.(),
    dispose: () => unsubShell?.(),
    arg: () => tab,
    onKey(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement) return false;
        const i = TABS.findIndex((x) => x.id === tab);
        const j = Math.max(0, Math.min(TABS.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        if (j !== i) show(TABS[j].id);
        e.preventDefault();
        return true;
      }
      return false;
    },
  };
}

registerOverlay('settings', createSettings);
