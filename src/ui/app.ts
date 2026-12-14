// The product interface: one root over the WebGL stage, a 10 Hz tick (no per-frame work), one
// overlay at a time (gallery / detail / customize / settings / onboarding), keyboard routing,
// native menu bridge and the song-driven accent colour.
import { styleStore } from '../style/store';
import type { UIContext } from './context';
import { IS_WINDOWS } from '../core/platform';
import { h, toggleClass } from './dom';
import { urlParam, withFakes } from './fake';
import { lang, resolveLang, setLang, t } from './i18n';
import {
  accentFromPalette, contrast, deriveNotices, easeColor, formatOffset, matchShortcut, NEUTRAL_ACCENT, OFFSET_STEP_MS, toCss,
  type Notices, type RGB, type ShortcutAction,
} from './logic';
import { StageView } from './stage';

export type OverlayName = 'gallery' | 'detail' | 'customize' | 'settings' | 'onboarding' | 'export';

export interface Overlay {
  el: HTMLElement;
  /** the overlay drives styleStore.setPreview (otherwise opening it clears any preview) */
  previews?: boolean;
  /** return true when the key was consumed */
  onKey?(e: KeyboardEvent): boolean;
  /** 10 Hz while open */
  tick?(): void;
  dispose?(): void;
  /** Esc / back: return true when handled inside (e.g. clear a filter) */
  back?(): boolean;
  /** argument to reopen the same view after a language change */
  arg?(): string | undefined;
}

export type OverlayFactory = (app: App, arg?: string) => Overlay;
const FACTORIES = new Map<OverlayName, OverlayFactory>();
export function registerOverlay(name: OverlayName, f: OverlayFactory): void { FACTORIES.set(name, f); }

const IDLE_MS = 2500;
const CURSOR_MS = 2000;
const SIGNAL_LEVEL = 0.0015;

export type View = UIContext & { fakeNoSignal: boolean };

export class App {
  readonly ctx: View;
  readonly root: HTMLDivElement;
  private stageHost: HTMLDivElement;
  private overlayHost: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private stage!: StageView;
  private current: { name: OverlayName; o: Overlay; from?: { name: OverlayName; arg?: string } } | null = null;

  /** live accent (eased) */
  accent: RGB = NEUTRAL_ACCENT;
  private accentCss = '';
  fullscreen = false;
  private awake = true;
  private idleTimer = 0;
  private cursorTimer = 0;
  private hovering = false;

  // signal / lyrics tracking for the notices
  private trackKey: string | null = null;
  private playingSince = 0;
  private lastSignalAt = 0;
  private lyricsStatus = '';
  private lyricsSince = 0;
  notices: Notices = { nothingPlaying: false, noSignal: false, lyricsKey: null };
  noSignalDismissed: string | null = null;

  private lastAction = { id: '', at: 0, src: '' };
  private langNow = lang();
  private calmNow: boolean | null = null;
  private toastTimer = 0;

  constructor(ctx: UIContext) {
    this.ctx = withFakes(ctx);
    this.applyLang();
    this.root = h('div', { id: 'ui', class: 'ui ui-awake' });
    // overlay title bar: draggable strip, nothing interactive inside it
    const drag = h('div', { class: 'ui-drag', 'data-tauri-drag-region': '' });
    this.stageHost = h('div', { class: 'ui-stage-host' });
    this.overlayHost = h('div', { class: 'ui-overlays' });
    this.toastEl = h('div', { class: 'ui-toast', role: 'status', 'aria-live': 'polite' });
    this.root.append(this.stageHost, this.overlayHost, this.toastEl, drag);
    document.body.appendChild(this.root);
    this.buildStage();

    this.installInput();
    this.installMenu();
    styleStore.subscribe(() => this.onStore());
    this.onStore();
    window.setInterval(() => this.tick(), 100);
    this.tick();
    this.syncFullscreen();
  }

  // ---- overlays ------------------------------------------------------------------------------

  get overlayName(): OverlayName | null { return this.current?.name ?? null; }

  open(name: OverlayName, arg?: string): void {
    const f = FACTORIES.get(name);
    if (!f) return;
    const prev = this.current;
    const from = prev && prev.name !== name ? { name: prev.name, arg: prev.o.arg?.() } : prev?.from;
    if (prev) this.retire(prev.o);
    const o = f(this, arg);
    if (!o.previews) styleStore.setPreview(null);
    this.overlayHost.appendChild(o.el);
    void o.el.offsetWidth; // start the fade from opacity 0
    o.el.classList.add('in');
    this.current = { name, o, from: name === 'detail' || name === 'customize' ? from ?? undefined : undefined };
    this.root.classList.add('ui-has-overlay');
    this.stage.closeMenu();
    this.wake();
    this.syncInset();
  }

  private insetNow = 0;

  /** the stage picture fits the preview frame of a side sheet (detail / customize), else full window */
  private syncInset(): void {
    const frame = this.current?.o.el.querySelector<HTMLElement>('.ui-preview-frame');
    let right = 0;
    if (frame && getComputedStyle(frame).display !== 'none') {
      const r = frame.getBoundingClientRect();
      if (r.width > 0) right = Math.max(0, Math.round(window.innerWidth - r.right));
    }
    if (right === this.insetNow) return;
    this.insetNow = right;
    this.ctx.setViewInset?.({ right });
  }

  close(): void {
    if (!this.current) return;
    this.retire(this.current.o);
    this.current = null;
    this.root.classList.remove('ui-has-overlay');
    styleStore.setPreview(null);
    this.wake();
    this.syncInset();
  }

  /** Esc / back button: detail and customize return where they came from */
  back(): void {
    const c = this.current;
    if (!c) return;
    if (c.o.back?.()) return;
    if (c.from && c.from.name !== c.name) this.open(c.from.name, c.from.arg);
    else this.close();
  }

  private retire(o: Overlay): void {
    o.dispose?.();
    o.el.classList.remove('in');
    o.el.classList.add('out');
    window.setTimeout(() => o.el.remove(), 240);
  }

  toggleGallery(): void {
    if (this.current?.name === 'gallery') this.close(); else this.open('gallery');
  }

  // ---- toast -----------------------------------------------------------------------------------

  toast(msg: string, mono = false): void {
    this.toastEl.textContent = msg;
    toggleClass(this.toastEl, 'mono', mono);
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 1600);
  }

  // ---- actions (keyboard, native menu, buttons) ----------------------------------------------

  action(id: string, src: 'key' | 'menu' | 'ui' = 'ui'): void {
    const now = performance.now();
    // a native accelerator and the webview may both see the same shortcut
    if (id === this.lastAction.id && src !== this.lastAction.src && now - this.lastAction.at < 250) return;
    this.lastAction = { id, at: now, src };
    switch (id) {
      case 'packs': this.toggleGallery(); break;
      case 'settings': this.current?.name === 'settings' ? this.close() : this.open('settings'); break;
      case 'fullscreen': void this.ctx.toggleFullscreen().catch(() => {}); break;
      case 'calm': {
        const on = !styleStore.calm();
        styleStore.updateSettings({ calm: on ? 'on' : 'off' });
        this.toast(t(on ? 'toast.calmOn' : 'toast.calmOff'));
        break;
      }
      case 'favorite': {
        if (!styleStore.songKey()) break;
        styleStore.toggleFavorite();
        this.toast(t(styleStore.isFavorite() ? 'toast.favorite' : 'toast.unfavorite'));
        break;
      }
      case 'offset-earlier': this.nudgeOffset(-OFFSET_STEP_MS); break;
      case 'offset-later': this.nudgeOffset(OFFSET_STEP_MS); break;
      case 'offset-reset': this.nudgeOffset(0, true); break;
      case 'debug': this.ctx.setDebugPanel(!this.ctx.debugPanelVisible()); break;
      case 'onboarding': this.open('onboarding'); break;
      case 'credits': this.open('settings', 'about'); break;
      case 'about': break; // the shell shows the native macOS About panel
      case 'customize': this.open('customize'); break;
      case 'export':
        if (this.current?.name === 'export') this.back();
        else if (!this.ctx.clip?.exporter.available() && !this.ctx.isDemo) this.toast(t('export.unavailable'));
        else if (!this.ctx.nowPlaying()) this.toast(t('export.err.noSong'));
        else this.open('export');
        break;
      default: break;
    }
  }

  nudgeOffset(delta: number, reset = false): void {
    if (!this.ctx.nowPlaying()) return;
    const v = reset ? 0 : this.ctx.offsetMs() + delta;
    this.ctx.setOffsetMs(v);
    this.toast(t('toast.offset', { ms: formatOffset(this.ctx.offsetMs()) }), true);
  }

  private installInput(): void {
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    const wake = () => this.wake();
    window.addEventListener('mousemove', wake, { passive: true });
    window.addEventListener('mousedown', wake, { passive: true });
    window.addEventListener('wheel', wake, { passive: true });
    // no browser context menu, no rubber band (index.html / ui.css), no text selection
    window.addEventListener('contextmenu', (e) => {
      if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) e.preventDefault();
    });
    window.addEventListener('resize', () => {
      clearTimeout(this.fsTimer);
      this.fsTimer = window.setTimeout(() => this.syncFullscreen(), 400);
    });
    document.addEventListener('fullscreenchange', () => this.syncFullscreen());
    this.root.addEventListener('mouseover', (e) => { this.hovering = !!(e.target as Element).closest?.('.ui-chip, .ui-dock, .ui-menu, .ui-hint'); });
  }
  private fsTimer = 0;

  private onKey(e: KeyboardEvent): void {
    const tgt = e.target as HTMLElement | null;
    const typing = !!tgt && (tgt instanceof HTMLInputElement || tgt instanceof HTMLTextAreaElement || tgt instanceof HTMLSelectElement || tgt.isContentEditable);
    const sc: ShortcutAction | null = matchShortcut(e, typing);
    // inside the app these are native menu accelerators (they arrive as `app-menu` events)
    if (sc && this.ctx.isTauri && !IS_WINDOWS) return;
    if (sc) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.action(sc, 'key');
      return;
    }
    if (this.stage.menuOpen && e.key === 'Escape') {
      this.stage.closeMenu();
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const c = this.current;
    if (!c) return;
    if (e.metaKey || e.ctrlKey) return; // ⌘Q, ⌘C … stay native
    const handled = c.o.onKey?.(e) ?? false;
    if (!handled && e.key === 'Escape') { e.preventDefault(); this.back(); }
    // the stage's bare keys (d, p, f, k, i, Space, ←/→, R, Esc) don't fire under an overlay
    e.stopImmediatePropagation();
  }

  private async installMenu(): Promise<void> {
    if (!this.ctx.isTauri) return;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      await listen<string>('app-menu', (ev) => this.action(String(ev.payload), 'menu'));
    } catch (err) {
      console.warn('app-menu listener failed', err);
    }
  }

  private async syncMenuCalm(on: boolean): Promise<void> {
    if (!this.ctx.isTauri) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('menu_set_checked', { id: 'calm', checked: on });
    } catch { /* the shell may not expose it yet */ }
  }

  private async syncFullscreen(): Promise<void> {
    let fs = false;
    try {
      if (this.ctx.isTauri) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        fs = await getCurrentWindow().isFullscreen();
      } else fs = !!document.fullscreenElement;
    } catch { /* ignore */ }
    if (fs !== this.fullscreen) {
      this.fullscreen = fs;
      toggleClass(this.root, 'ui-fs', fs);
      this.stage.update(true);
    }
  }

  // ---- idle fade ---------------------------------------------------------------------------

  wake(): void {
    if (!this.awake) { this.awake = true; this.root.classList.add('ui-awake'); }
    toggleClass(document.documentElement, 'ui-nocursor', false);
    clearTimeout(this.idleTimer);
    clearTimeout(this.cursorTimer);
    this.idleTimer = window.setTimeout(() => this.sleep(), IDLE_MS);
    this.cursorTimer = window.setTimeout(() => {
      if (this.fullscreen && !this.current && !this.stage.menuOpen) toggleClass(document.documentElement, 'ui-nocursor', true);
    }, CURSOR_MS);
  }
  private sleep(): void {
    if (this.current || this.stage.menuOpen || this.hovering) { this.idleTimer = window.setTimeout(() => this.sleep(), IDLE_MS); return; }
    this.awake = false;
    this.root.classList.remove('ui-awake');
  }
  /** show the chip for a moment (e.g. a lyrics status changed) */
  peek(): void { this.wake(); }

  // ---- store / language ------------------------------------------------------------------------

  private applyLang(): void {
    const l = resolveLang(styleStore.settings().language, typeof navigator !== 'undefined' ? navigator.language : 'en');
    setLang(l);
    document.documentElement.lang = l;
  }

  private onStore(): void {
    const calm = styleStore.calm();
    if (calm !== this.calmNow) { this.calmNow = calm; void this.syncMenuCalm(calm); }
    const before = this.langNow;
    this.applyLang();
    this.langNow = lang();
    if (before !== this.langNow) this.rebuild();
    else this.stage?.update(true);
  }

  private buildStage(): void {
    this.stageHost.textContent = '';
    this.stage = new StageView(this);
    this.stageHost.appendChild(this.stage.el);
  }

  /** language changed: rebuild every string */
  private rebuild(): void {
    this.buildStage();
    const c = this.current;
    if (c) {
      const arg = c.o.arg?.();
      const from = c.from;
      this.retire(c.o);
      this.current = null;
      this.open(c.name, arg);
      if (this.current && from) (this.current as { from?: typeof from }).from = from;
    }
  }

  // ---- 10 Hz tick ------------------------------------------------------------------------------

  private tick(): void {
    const now = performance.now();
    const ctx = this.ctx;
    this.syncInset(); // window resize / sheet width changes
    // accent from the song palette, eased (~1.5 s)
    let target: RGB = NEUTRAL_ACCENT;
    try { target = accentFromPalette(ctx.palette() as unknown as Record<string, RGB>); } catch { /* palette not ready */ }
    this.accent = easeColor(this.accent, target, 0.12);
    const css = toCss(this.accent);
    if (css !== this.accentCss) {
      this.accentCss = css;
      const ink: RGB = contrast([0.05, 0.05, 0.06], this.accent) >= 4.5 ? [0.05, 0.05, 0.06] : [1, 1, 1];
      this.root.style.setProperty('--ui-accent', css);
      this.root.style.setProperty('--ui-accent-soft', toCss(this.accent, 0.16));
      this.root.style.setProperty('--ui-accent-ink', toCss(ink));
    }

    // track / playing / signal bookkeeping
    const np = ctx.nowPlaying();
    const key = np ? `${np.artist}|${np.title}` : null;
    if (key !== this.trackKey) {
      this.trackKey = key;
      this.playingSince = np?.playing ? now : 0;
      this.lastSignalAt = 0;
      this.noSignalDismissed = null;
    }
    if (np?.playing) { if (!this.playingSince) this.playingSince = now; } else this.playingSince = 0;
    const a = ctx.audio();
    if (!ctx.fakeNoSignal && a.running && a.level > SIGNAL_LEVEL) this.lastSignalAt = now;
    const silentFrom = Math.max(this.playingSince, this.lastSignalAt);
    const silentPlaySec = np?.playing && silentFrom ? (now - silentFrom) / 1000 : 0;

    const ly = ctx.lyrics();
    if (ly.status !== this.lyricsStatus) {
      const wasSet = this.lyricsStatus !== '';
      this.lyricsStatus = ly.status;
      this.lyricsSince = now;
      if (wasSet && ly.status !== 'synced' && ly.status !== 'loading') this.peek();
    }
    this.notices = deriveNotices({
      isDemo: ctx.isDemo && !ctx.fakeNoSignal,
      hasTrack: !!np,
      playing: !!np?.playing || ctx.fakeNoSignal,
      lyrics: ly.status,
      silentPlaySec: ctx.fakeNoSignal ? 99 : silentPlaySec,
      lyricsAgeSec: (now - this.lyricsSince) / 1000,
    });
    if (this.notices.noSignal && this.noSignalDismissed === key) this.notices.noSignal = false;

    toggleClass(this.root, 'ui-dbg', ctx.debugPanelVisible());
    this.stage.update(false);
    this.current?.o.tick?.();
  }

  /** a signal was heard in the last 2 s (meters / status rows) */
  hearing(): boolean {
    return !this.ctx.fakeNoSignal && performance.now() - this.lastSignalAt < 2000 && this.lastSignalAt > 0;
  }

  /** open whatever the URL asks for (screenshots, docs) */
  startScreens(): void {
    const open = urlParam('uiopen');
    const forceOnb = urlParam('uistate') === 'onboarding';
    if (open) {
      const [name, arg] = open.split(':');
      this.open(name as OverlayName, arg);
    } else if (forceOnb || (!styleStore.settings().onboarded && !this.ctx.isDemo)) {
      this.open('onboarding');
    }
  }
}
