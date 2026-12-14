// Desktop wallpaper mode + menu-bar life (package 9), page side. One instance (`desktop`).
//
// The Rust shell (src-tauri/src/desktop.rs) decides WHERE the app's single webview is — the main
// window, the desktop-level wallpaper window, or nowhere — and reports it with what covers the
// desktop. This module turns that into a render mode (./renderMode.ts) and
//   · schedules main.ts's frame callback: every frame, at DESKTOP.lowFps, or not at all;
//   · caps the quality level while mostly covered (QualityController.setCap);
//   · forces calm mode on the desktop (main.ts ORs it into the engine style);
//   · tells the shell whether there is anything to show (a song plays) → the wallpaper fades in / out;
//   · releases the audio capture while nothing is drawn for a while, and takes it back.
// Outside Tauri everything is inert: mode 'normal', frames on every requestAnimationFrame.
//   · decides when the idle picture (no song) replaces the song (renderMode.ts idleWanted) and
//     runs it at DESKTOP.idleFps, or holds its still frame; main.ts draws it (src/shell/idle.ts).
// Debug: `&desk=run|low|idle|still|stop` forces the render mode (any environment).
// `&idle=<pack id>|auto|still` shows the idle picture whenever nothing plays, also in a browser.
// `&desktest=<sec>` switches the wallpaper setting off and on every <sec> seconds (moves the webview
// between its two homes without a visible window; use with SARKI_SHELL so nothing is persisted).
// `&desklog` writes mode, frame rate, drawing-buffer size and coverage every 2 s to
// `<app data>/test-logs/desktop_<date>.jsonl` (measurements without a visible window).
import { isTauri } from '../core/nowplaying/NowPlaying';
import { liveQuality } from '../stage/qualityState';
import { surface } from '../layers/shared/surface';
import {
  DEFAULT_SHELL_SETTINGS, DESKTOP, WINDOW_STATE, coverBand, desktopCalm, idleWanted, parked, parseRenderMode, renderMode, wallpaperPresent,
  type CoverBand, type DesktopState, type LoginItem, type RenderMode, type ShellSettings,
} from './renderMode';
import './desktop.css';

export type { DesktopState, IdleMode, LoginItem, RenderMode, RunMode, ShellSettings } from './renderMode';

export interface DesktopHooks {
  /** src/stage/QualityController */
  quality?: { setCap(level: number | null): void };
  /** stop the audio capture (frame loop parked for a while) */
  releaseAudio?(): void;
  /** start it again, without any permission prompt */
  resumeAudio?(): void;
}

type FrameFn = (now: number) => void;
type Listener = () => void;

class DesktopShell {
  /** inside the Tauri app: the shell commands exist */
  readonly available = isTauri();
  settings: ShellSettings = { ...DEFAULT_SHELL_SETTINGS };
  state: DesktopState = { ...WINDOW_STATE };
  mode: RenderMode = 'normal';
  /** the main window is closed and the app lives in the menu bar */
  mainClosed = false;
  /** start at login, as the system reports it */
  loginItem: LoginItem = 'unsupported';
  /** the idle picture is shown (no song): main.ts draws it instead of the song */
  idle = false;

  /** `&idle=`: the idle picture also in a browser (any page without a playing song) */
  private readonly idleForce = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('idle') : null;
  private idleListeners = new Set<Listener>();
  private idleTimer = 0;

  private readonly forced = parseRenderMode(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('desk') : null);
  private band: CoverBand = 0;
  private hooks: DesktopHooks = {};
  private listeners = new Set<Listener>();
  private styleListeners = new Set<Listener>();
  private calmNow = false;

  // playing → present
  private hasTrack = false;
  private playing = false;
  private stoppedAt = -Infinity;
  private presentSent: boolean | null = null;
  private presentTimer = 0;

  // frame scheduling
  private frame: FrameFn | null = null;
  private armed = false;
  private burst = 0;
  private lastFrameAt = 0;
  private wokeAt = -Infinity;

  // audio release
  private audioTimer = 0;
  private audioReleased = false;

  constructor() {
    if (typeof window !== 'undefined') {
      // a resize while parked (display change, the move to the desktop) must still be drawn
      window.addEventListener('resize', () => { if (parked(this.mode)) this.kick(); });
    }
    if (this.available) void this.connect();
    if (this.available && typeof location !== 'undefined' && new URLSearchParams(location.search).has('desklog')) this.startLog();
    const test = typeof location !== 'undefined' ? parseFloat(new URLSearchParams(location.search).get('desktest') ?? '') : NaN;
    if (this.available && test > 0) window.setInterval(() => this.update({ wallpaper: !this.settings.wallpaper }), test * 1000);
  }

  private frames = 0;
  private startLog(): void {
    const file = `desktop_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
    let last = performance.now();
    window.setInterval(() => {
      const now = performance.now();
      const canvas = document.querySelector<HTMLCanvasElement>('canvas.stage');
      const rec = {
        at: new Date().toISOString(), mode: this.mode, surface: this.state.surface, shown: this.state.shown, coverage: Math.round(this.state.coverage * 100) / 100,
        fullscreen: this.state.fullscreen, locked: this.state.locked, fps: Math.round((this.frames / (now - last)) * 10000) / 10,
        buffer: canvas ? `${canvas.width}x${canvas.height}` : null, css: `${window.innerWidth}x${window.innerHeight}`, q: liveQuality.level,
        calm: this.calmNow, playing: this.playing, hidden: document.hidden, audioReleased: this.audioReleased,
      };
      this.frames = 0;
      last = now;
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('test_log_append', { file, lines: [JSON.stringify(rec)] })).catch(() => undefined);
    }, 2000);
  }

  private async connect(): Promise<void> {
    try {
      const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);
      type Status = { settings: ShellSettings; state: DesktopState; mainClosed: boolean; loginItem?: LoginItem };
      const take = (s: Status) => {
        this.settings = { ...DEFAULT_SHELL_SETTINGS, ...s.settings };
        this.mainClosed = !!s.mainClosed;
        this.loginItem = s.loginItem ?? 'unsupported';
        this.state = { ...WINDOW_STATE, ...s.state };
        this.apply(true);
      };
      await listen<Status>('shell-settings', (e) => take(e.payload));
      await listen<DesktopState>('desktop-state', (e) => { this.state = { ...WINDOW_STATE, ...e.payload }; this.apply(false); });
      take(await invoke<Status>('shell_get'));
      this.sendPresent();
    } catch (e) {
      console.warn('desktop shell unavailable', e);
    }
  }

  attach(hooks: DesktopHooks): void {
    this.hooks = { ...this.hooks, ...hooks };
    this.apply(false);
  }

  /** settings changed (Settings sheet, menu-bar item) */
  subscribe(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** the forced calm mode changed: the engine style must be re-read */
  onStyle(fn: Listener): () => void { this.styleListeners.add(fn); return () => this.styleListeners.delete(fn); }

  /** change a setting (persisted by the shell; the answer comes back as `shell-settings`) */
  update(patch: Partial<ShellSettings>): void {
    this.settings = { ...this.settings, ...patch };
    for (const fn of this.listeners) fn();
    if (!this.available) return;
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('shell_set', { patch })).catch((e) => console.warn('shell_set failed', e));
  }

  /** start at login on / off (the answer comes back with `shell-settings`) */
  setLoginItem(on: boolean): void {
    if (!this.available) return;
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke<LoginItem>('login_item_set', { on }))
      .then((v) => { this.loginItem = v; for (const fn of this.listeners) fn(); })
      .catch((e) => console.warn('login_item_set failed', e));
  }

  /** the idle picture started or ended */
  onIdle(fn: Listener): () => void { this.idleListeners.add(fn); return () => this.idleListeners.delete(fn); }

  /** the idle picture changed (another pack) while its loop may be parked: draw it once more */
  redraw(): void { if (this.idle && parked(this.mode)) this.kick(DESKTOP.idleStillFrames); }

  /** calm mode is forced now (the picture is on the desktop) */
  get forceCalm(): boolean { return this.calmNow; }
  /** the picture is not in the main window */
  get onDesktop(): boolean { return this.state.surface !== 'window'; }

  /**
   * Frame gaps are expected: the loop is throttled, parked, or was until a moment ago (main.ts
   * does not log them as hitches).
   */
  quiet(now: number): boolean {
    return (this.mode !== 'normal' && this.mode !== 'run') || now - this.wokeAt < 1500;
  }

  /** main.ts: the player state (every frame while frames run, and on every now-playing event) */
  setPlaying(hasTrack: boolean, playing: boolean): void {
    if (hasTrack === this.hasTrack && playing === this.playing) return;
    // the still frame's time runs from the moment the song stopped; a song that never played here shows nothing
    if (!playing && this.playing) this.stoppedAt = performance.now();
    this.hasTrack = hasTrack;
    this.playing = playing;
    this.sendPresent();
    this.apply(false);
  }

  private sendPresent(): void {
    clearTimeout(this.presentTimer);
    const since = (performance.now() - this.stoppedAt) / 1000;
    const present = wallpaperPresent(this.hasTrack, this.playing, since, this.settings.idle);
    if (present && !this.playing && this.settings.idle === 'off') {
      // look again when the still frame has had its time
      const left = (this.hasTrack ? DESKTOP.idleHideSec : DESKTOP.goneHideSec) - since;
      this.presentTimer = window.setTimeout(() => this.sendPresent(), Math.max(50, left * 1000 + 20));
    }
    this.updateIdle();
    if (present === this.presentSent || !this.available) return;
    this.presentSent = present;
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('desktop_present', { present })).catch(() => undefined);
  }

  /** idle picture on / off (a paused song gets it after DESKTOP.idleAfterPauseSec) */
  private updateIdle(): void {
    clearTimeout(this.idleTimer);
    const force = this.idleForce !== null && !this.playing;
    const mode = force ? (this.idleForce === 'still' ? 'still' : 'animate') : this.settings.idle;
    const since = (performance.now() - this.stoppedAt) / 1000;
    const next = force || idleWanted(mode, this.state.surface === 'wallpaper', this.hasTrack, this.playing, since);
    if (!next && !this.playing && mode !== 'off' && this.hasTrack && this.state.surface === 'wallpaper') {
      this.idleTimer = window.setTimeout(() => this.apply(false), Math.max(50, (DESKTOP.idleAfterPauseSec - since) * 1000 + 20));
    }
    if (next === this.idle) return;
    this.idle = next;
    for (const fn of this.idleListeners) fn();
  }

  /** how the idle picture runs now: null = it is not shown */
  private idleRun(): 'animate' | 'still' | null {
    if (!this.idle) return null;
    if (this.idleForce !== null && !this.playing) return this.idleForce === 'still' ? 'still' : 'animate';
    return this.settings.idle === 'still' ? 'still' : 'animate';
  }

  private apply(settingsChanged: boolean): void {
    const prev = this.mode;
    const wasIdle = this.idle;
    if (settingsChanged) this.sendPresent(); // the idle setting decides whether the wallpaper stays
    this.updateIdle();
    this.band = this.state.surface === 'wallpaper' && this.state.shown ? coverBand(this.state.coverage, this.band) : 0;
    this.mode = this.forced ?? renderMode(this.state, this.playing, this.band, this.idleRun());
    surface.onDesktop = this.onDesktop;
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('on-desktop', this.onDesktop);
    // (parked: the cap stays as it was — the last frames before a stop are not drawn at full size again)
    if (!parked(this.mode)) this.hooks.quality?.setCap(this.mode === 'low' ? DESKTOP.lowLevel : null);

    const calm = desktopCalm(this.settings, this.state);
    if (calm !== this.calmNow) {
      this.calmNow = calm;
      for (const fn of this.styleListeners) fn();
    }
    if (settingsChanged) for (const fn of this.listeners) fn();

    // the idle picture began while it is held: its scene / look / colours must be drawn and fade in first
    if (this.idle && !wasIdle && parked(this.mode)) this.kick(DESKTOP.idleStillFrames);
    // nothing to listen to while the idle picture moves: the audio goes too (a song brings it back)
    const quietAudio = parked(this.mode) || (this.idle && this.mode !== 'normal');
    if (quietAudio && !(parked(prev) || wasIdle)) {
      clearTimeout(this.audioTimer);
      this.audioTimer = window.setTimeout(() => {
        const stillQuiet = parked(this.mode) || (this.idle && this.mode !== 'normal');
        if (!stillQuiet || this.audioReleased || !this.hooks.releaseAudio) return;
        this.audioReleased = true;
        this.hooks.releaseAudio();
      }, DESKTOP.audioReleaseSec * 1000);
    }
    if (parked(this.mode)) {
      if (!parked(prev)) {
        // the frame on screen is the still; a moved / resized picture gets a few more
        this.kick(2);
      }
    } else {
      if (!quietAudio) clearTimeout(this.audioTimer);
      if (this.audioReleased && !quietAudio) {
        this.audioReleased = false;
        this.hooks.resumeAudio?.();
      }
      if (parked(prev)) this.wokeAt = performance.now();
      this.arm();
    }
  }

  /** draw a few frames although the loop is parked */
  private kick(frames: number = DESKTOP.burstFrames): void {
    this.burst = Math.max(this.burst, frames);
    this.arm();
  }

  /** main.ts: run `frame` at the next opportunity the render mode allows (replaces requestAnimationFrame) */
  schedule(frame: FrameFn): void {
    this.frame = frame;
    this.arm();
  }

  private arm(): void {
    if (this.armed || !this.frame) return;
    if (parked(this.mode)) {
      if (this.burst <= 0) return; // parked: apply() arms again when there is something to draw
      this.burst--;
    }
    this.armed = true;
    if (this.mode === 'low' || this.mode === 'idle') {
      const fps = this.mode === 'low' ? DESKTOP.lowFps : DESKTOP.idleFps;
      const wait = this.lastFrameAt + 1000 / fps - performance.now();
      if (wait > 2) { window.setTimeout(() => requestAnimationFrame(this.run), wait); return; }
    }
    requestAnimationFrame(this.run);
  }

  private run = (now: number): void => {
    this.armed = false;
    this.lastFrameAt = performance.now();
    this.frames++;
    const f = this.frame;
    // the callback schedules itself again; if it throws, the loop must not die parked
    try { f?.(now); } finally { if (!this.armed && this.frame === f && !parked(this.mode)) this.arm(); }
  };

  /** one line for the debug panel / logs */
  describe(): string {
    const s = this.state;
    return `${s.surface} · ${this.mode}${this.idle ? ' · idle picture' : ''}${s.surface === 'wallpaper' ? ` · covered ${Math.round(s.coverage * 100)} %${s.fullscreen ? ' (fullscreen)' : ''}${s.locked ? ' · locked' : ''}${s.asleep ? ' · asleep' : ''}${s.shown ? '' : ' · hidden'}` : ''}`;
  }
}

export const desktop = new DesktopShell();
