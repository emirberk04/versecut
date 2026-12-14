// Fullscreen toggle: the Tauri window API in the app (needs core:window:allow-set-fullscreen /
// allow-is-fullscreen in src-tauri/capabilities/default.json), the Fullscreen API in a browser.
import { isTauri } from '../core/nowplaying/NowPlaying';

export async function toggleFullscreen(): Promise<void> {
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.setFullscreen(!(await win.isFullscreen()));
  } else if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await document.documentElement.requestFullscreen();
  }
}

export async function exitFullscreen(): Promise<void> {
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    if (await win.isFullscreen()) await win.setFullscreen(false);
  } else if (document.fullscreenElement) {
    await document.exitFullscreen();
  }
}

/**
 * package 5: the display must not go to sleep while the visualizer is watched fullscreen (hours
 * without input). The app holds a wake assertion exactly while its window is fullscreen (Rust
 * keep_awake → /usr/bin/caffeinate); however fullscreen was entered or left (key, green button,
 * Mission Control), the window's resize tells us.
 */
let awake: boolean | null = null;
async function syncKeepAwake(): Promise<void> {
  if (!isTauri()) return;
  try {
    const [{ getCurrentWindow }, { invoke }] = await Promise.all([import('@tauri-apps/api/window'), import('@tauri-apps/api/core')]);
    const on = await getCurrentWindow().isFullscreen();
    if (on === awake) return;
    awake = on;
    await invoke('keep_awake', { on });
  } catch (e) {
    console.warn('keep-awake failed', e);
  }
}

/** `f` toggles fullscreen, Escape leaves it. Ignored while typing in a form control. */
export function installFullscreenKeys(): void {
  let timer = 0;
  window.addEventListener('resize', () => {
    // the fullscreen animation fires a burst of resizes: ask once it has settled
    clearTimeout(timer);
    timer = window.setTimeout(() => { void syncKeepAwake(); }, 900);
  });
  void syncKeepAwake();
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === 'f' || e.key === 'F') void toggleFullscreen().catch((err) => console.warn('fullscreen failed', err));
    else if (e.key === 'Escape') void exitFullscreen().catch(() => {});
  });
}
