// The stage layer: now-playing chip (bottom left), dock (bottom right: Packs, Full Screen, ⋯),
// the ⋯ menu, the "play something" empty state and the "can't hear the music" hint.
// Everything here fades with the idle timer except the two notices.
import { keyLabel } from '../core/platform';
import { styleStore } from '../style/store';
import type { App } from './app';
import { button, h, icon, setText, toggleClass } from './dom';
import { SERIF } from './fontFaces';
import { APP_NAME, L, lang, t } from './i18n';
import { songTitle } from './logic';

export class StageView {
  readonly el: HTMLDivElement;
  menuOpen = false;
  private app: App;
  private chip: HTMLDivElement;
  private cover: HTMLImageElement;
  private coverSrc: string | null = null;
  private title: HTMLDivElement;
  private artist: HTMLDivElement;
  private packName: HTMLSpanElement;
  private pin: HTMLSpanElement;
  private fav: HTMLSpanElement;
  private status: HTMLDivElement;
  private fsBtn: HTMLButtonElement;
  private menu: HTMLDivElement;
  private nothing: HTMLDivElement;
  private hint: HTMLDivElement;
  private hintTitle: HTMLElement;
  private hintBody: HTMLElement;
  private hintAction: HTMLButtonElement;
  private menuItems: { calm: HTMLElement; fav: HTMLElement; unpin: HTMLElement; debug: HTMLElement; favLabel: HTMLElement };

  constructor(app: App) {
    this.app = app;
    this.cover = h('img', { class: 'ui-chip-cover', alt: '', draggable: false });
    this.title = h('div', { class: 'ui-chip-title' });
    this.artist = h('div', { class: 'ui-chip-artist' });
    this.packName = h('span', { class: 'ui-chip-pack', style: `font-family:${SERIF}` });
    this.pin = h('span', { class: 'ui-chip-pin', title: t('stage.pinned') }, icon('pin', 12));
    this.fav = h('span', { class: 'ui-chip-fav' }, icon('heartFill', 12));
    this.status = h('div', { class: 'ui-chip-status' });
    this.chip = h('div', { class: 'ui-chip ui-glass ui-fade' },
      h('div', { class: 'ui-chip-art' }, this.cover),
      h('div', { class: 'ui-chip-meta' },
        this.title, this.artist,
        h('button', { class: 'ui-chip-packrow', title: t('stage.packs') + ' ' + keyLabel('⌘K'), onclick: () => app.open('gallery') },
          h('i', { class: 'ui-dot' }), this.packName, this.pin, this.fav),
        this.status,
      ),
    );

    this.fsBtn = h('button', { class: 'ui-dock-btn', onclick: () => app.action('fullscreen') });
    const moreBtn = h('button', { class: 'ui-dock-btn', title: t('stage.more'), 'aria-label': t('stage.more'), onclick: (e: Event) => { e.stopPropagation(); this.toggleMenu(); } }, icon('more', 18));
    const dock = h('div', { class: 'ui-dock ui-glass ui-fade' },
      h('button', { class: 'ui-dock-btn ui-dock-packs', onclick: () => app.open('gallery') }, icon('packs', 16), h('span', null, t('stage.packs')), h('kbd', null, keyLabel('⌘K'))),
      h('i', { class: 'ui-dock-sep' }),
      this.fsBtn,
      moreBtn,
    );

    // ⋯ menu
    const item = (label: string, onClick: () => void, opts: { check?: boolean; key?: string; iconName?: string } = {}) => {
      const el = h('button', { class: 'ui-menu-item', role: 'menuitem', onclick: () => { this.closeMenu(); onClick(); } },
        h('span', { class: 'ui-menu-check' }, opts.check ? icon('check', 12) : null),
        h('span', { class: 'ui-menu-label' }, label),
        opts.key ? h('span', { class: 'ui-menu-key' }, opts.key) : null,
      );
      return el;
    };
    const calm = item(t('menu.calm'), () => app.action('calm'), { check: true });
    const favLabel = h('span', { class: 'ui-menu-label' }, t('menu.favorite'));
    const fav = h('button', { class: 'ui-menu-item', role: 'menuitem', onclick: () => { this.closeMenu(); app.action('favorite'); } },
      h('span', { class: 'ui-menu-check' }, (() => { const i = icon('heart', 12); i.setAttribute('data-always', ''); return i; })()), favLabel);
    const unpin = item(t('menu.unpin'), () => { styleStore.pinPack(null); });
    const debug = item(t('menu.debug'), () => app.action('debug'), { check: true, key: 'D' });
    this.menuItems = { calm, fav, unpin, debug, favLabel };
    this.menu = h('div', { class: 'ui-menu ui-glass', role: 'menu' },
      item(t('menu.customize'), () => app.open('customize')),
      item(t('menu.export'), () => app.action('export'), { key: keyLabel('⌘E') }),
      item(t('menu.settings'), () => app.open('settings'), { key: keyLabel('⌘,') }),
      h('div', { class: 'ui-menu-sep' }),
      calm, fav, unpin,
      h('div', { class: 'ui-menu-sep' }),
      debug,
      item(t('menu.onboarding'), () => app.open('onboarding')),
    );
    document.addEventListener('mousedown', (e) => {
      if (this.menuOpen && !this.menu.contains(e.target as Node) && !moreBtn.contains(e.target as Node)) this.closeMenu();
    });

    // empty state: nothing playing
    this.nothing = h('div', { class: 'ui-nothing' },
      h('div', { class: 'ui-wordmark', style: `font-family:${SERIF}` }, APP_NAME),
      h('div', { class: 'ui-nothing-title' }, t('state.nothing.title')),
      h('div', { class: 'ui-nothing-body' }, t('state.nothing.body')),
      h('div', { class: 'ui-listening' }, h('i'), h('i'), h('i')),
    );

    // can't hear the music
    this.hintTitle = h('b', null, t('state.nosignal.title'));
    this.hintBody = h('span', null, t('state.nosignal.body'));
    this.hintAction = button(t('state.nosignal.action'), { kind: 'primary', onClick: () => {
      // the cause is the missing permission: ask / open System Settings right here
      const cause = this.hintCause();
      if (cause === 'ask' || cause === 'pending') void app.ctx.requestAudioPermission();
      else if (cause === 'denied') void app.ctx.openAudioPermissionSettings();
      else app.open('settings', 'audio');
    } });
    this.hint = h('div', { class: 'ui-hint ui-glass', role: 'alert' },
      h('div', { class: 'ui-hint-ico' }, icon('speaker', 18)),
      h('div', { class: 'ui-hint-text' }, this.hintTitle, this.hintBody),
      this.hintAction,
      h('button', { class: 'ui-hint-x', 'aria-label': t('common.close'), onclick: () => { app.noSignalDismissed = this.songKey(); } }, icon('close', 12)),
    );

    this.el = h('div', { class: 'ui-stage' }, this.nothing, this.hint, this.chip, dock, this.menu);
    this.update(true);
  }

  /** why nothing is heard: the system-audio permission (never asked / denied), or something else */
  private hintCause(): 'ask' | 'denied' | 'unavailable' | 'pending' | 'other' {
    const a = this.app.ctx.audio();
    if (a.source === 'blackhole' || a.source === 'mic') {
      // on the automatic fallback because access is missing, and the input device is silent too
      return a.fallback && a.permission === 'undetermined' ? (a.promptUnavailable ? 'unavailable' : 'pending') : 'other';
    }
    if (a.permission === 'undetermined') return a.promptUnavailable ? 'unavailable' : 'ask';
    return a.permission === 'denied' ? 'denied' : 'other';
  }

  private songKey(): string | null {
    const np = this.app.ctx.nowPlaying();
    return np ? `${np.artist}|${np.title}` : null;
  }

  toggleMenu(): void { if (this.menuOpen) this.closeMenu(); else this.openMenu(); }
  openMenu(): void {
    this.menuOpen = true;
    this.update(true);
    this.menu.classList.add('in');
    this.app.wake();
  }
  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menu.classList.remove('in');
  }

  /** 10 Hz; `full` also refreshes things that change only on store events */
  update(full: boolean): void {
    const app = this.app;
    const ctx = app.ctx;
    const np = ctx.nowPlaying();
    const n = app.notices;
    toggleClass(this.nothing, 'show', n.nothingPlaying && !app.overlayName);
    toggleClass(this.hint, 'show', n.noSignal && !app.overlayName);
    if (n.noSignal) {
      const cause = this.hintCause();
      setText(this.hintTitle, t(cause === 'other' ? 'state.nosignal.title' : 'state.noaccess.title'));
      setText(this.hintBody, t(cause === 'ask' ? 'state.noaccess.ask' : cause === 'denied' ? 'state.noaccess.denied'
        : cause === 'unavailable' ? 'state.noaccess.unavailable' : cause === 'pending' ? 'state.noaccess.pending' : 'state.nosignal.body'));
      setText(this.hintAction, t(cause === 'ask' || cause === 'pending' ? 'audio.allow' : cause === 'denied' ? 'audio.openSettings' : 'state.nosignal.action'));
    }
    toggleClass(this.chip, 'gone', !np);
    if (np) {
      setText(this.title, songTitle(lang(), np.title));
      setText(this.artist, np.artist || '');
      const src = np.artworkDataUrl;
      if (src !== this.coverSrc) {
        this.coverSrc = src;
        if (src) this.cover.src = src; else this.cover.removeAttribute('src');
      }
      const paused = !np.playing;
      setText(this.status, n.lyricsKey ? t(n.lyricsKey) : paused ? t('state.paused') : '');
      toggleClass(this.status, 'show', !!n.lyricsKey || paused);
    }
    if (full || this.fsBtn.dataset.fs !== String(app.fullscreen)) {
      this.fsBtn.dataset.fs = String(app.fullscreen);
      this.fsBtn.textContent = '';
      const label = t(app.fullscreen ? 'stage.exitFullscreen' : 'stage.fullscreen');
      this.fsBtn.appendChild(icon(app.fullscreen ? 'exitFullscreen' : 'fullscreen', 16));
      this.fsBtn.title = label + ' (F)';
      this.fsBtn.setAttribute('aria-label', label);
    }
    if (full) {
      const id = styleStore.activePackId();
      const pack = styleStore.pack(id);
      setText(this.packName, pack ? L(pack.name) : t('common.auto'));
      toggleClass(this.pin, 'show', !!styleStore.pinnedPack());
      toggleClass(this.fav, 'show', styleStore.isFavorite());
      const m = this.menuItems;
      toggleClass(m.calm, 'checked', styleStore.calm());
      toggleClass(m.debug, 'checked', ctx.debugPanelVisible());
      setText(m.favLabel, t(styleStore.isFavorite() ? 'menu.unfavorite' : 'menu.favorite'));
      toggleClass(m.fav, 'disabled', !np);
      toggleClass(m.unpin, 'gone', !styleStore.pinnedPack());
    }
  }
}
