// Desktop wallpaper mode (package 9) — the pure part: what the engine should do with a frame,
// given where the picture is (src-tauri/src/desktop.rs → `desktop-state`) and whether a song plays.
//
//   normal  the picture is in the main window: nothing changes
//   run     on the desktop, in sight: full frame rate, the quality governor as usual
//   low     on the desktop, mostly covered by windows: DESKTOP.lowFps and the lowest quality level
//   idle    on the desktop, no song plays and the idle picture moves (DESKTOP.idleFps)
//   still   on the desktop, the song is paused (or the idle picture is paused): the last frame
//           stays, nothing is drawn
//   stop    nothing to draw for: a window covers the display (fullscreen app), the screen is locked
//           or asleep, the wallpaper has faded out (nothing playing), or the app lives in the menu
//           bar without a wallpaper
// `still` and `stop` park the frame loop (no requestAnimationFrame at all) and, after
// DESKTOP.audioReleaseSec, the audio capture.

export type RunMode = 'open' | 'always' | 'stopped';
/** what the wallpaper shows while no song plays: our scene moving / its still frame / the system's own wallpaper */
export type IdleMode = 'animate' | 'still' | 'off';

export interface ShellSettings {
  /** the desktop wallpaper is switched on */
  wallpaper: boolean;
  /** open: only while the app is open · always: stays in the menu bar · stopped: never on the desktop */
  runMode: RunMode;
  /** calm mode is forced while the picture is on the desktop */
  calm: boolean;
  /** "wallpaper only": the app starts without its window, in the menu bar */
  startHidden: boolean;
  /** what the desktop shows while no song plays */
  idle: IdleMode;
  /** the pack whose scene / look / colours the idle picture uses; 'auto' = src/shell/idle.ts */
  idlePack: string;
}

export const DEFAULT_SHELL_SETTINGS: ShellSettings = { wallpaper: false, runMode: 'open', calm: true, startHidden: false, idle: 'animate', idlePack: 'auto' };

/** start at login, as the system reports it */
export type LoginItem = 'on' | 'off' | 'approval' | 'unsupported';

export interface DesktopState {
  surface: 'window' | 'wallpaper' | 'none';
  /** the wallpaper window is on screen */
  shown: boolean;
  /** share of the wallpaper's display covered by normal windows, 0..1 */
  coverage: number;
  /** one window covers the whole display */
  fullscreen: boolean;
  locked: boolean;
  asleep: boolean;
}

export const WINDOW_STATE: DesktopState = { surface: 'window', shown: false, coverage: 0, fullscreen: false, locked: false, asleep: false };

export type RenderMode = 'normal' | 'run' | 'low' | 'idle' | 'still' | 'stop';

export const DESKTOP = {
  /** coverage from which the wallpaper is "mostly covered" / where it counts as in sight again */
  lowEnter: 0.6,
  lowLeave: 0.5,
  /** coverage from which nothing is drawn (a zoomed window without a Dock is ≈ 0.97) / back */
  stopEnter: 0.95,
  stopLeave: 0.9,
  /** frame rate while mostly covered */
  lowFps: 12,
  /** frame rate of the idle picture (slow scenes: half the display rate is enough, and it saves power) */
  idleFps: 30,
  /** a paused song keeps its still frame this long before the idle picture takes over */
  idleAfterPauseSec: 8,
  /** frames drawn when the idle picture starts while it is paused (its scene / look / colours fade in over ~1 s) */
  idleStillFrames: 75,
  /** quality ladder index while mostly covered (src/stage/quality.ts LADDER: the last = DPR 1, no MSAA) */
  lowLevel: 6,
  /** idle "off": a paused song keeps its still frame this long, then the wallpaper fades to the system's own */
  idleHideSec: 20,
  /** nothing playing at all: the wallpaper leaves after this */
  goneHideSec: 3,
  /** frame loop parked this long → the audio capture is released too */
  audioReleaseSec: 10,
  /** frames drawn after the picture moved or was resized while parked (the canvas must not stay blank) */
  burstFrames: 6,
} as const;

/** 0 = in sight, 1 = mostly covered, 2 = covered. Hysteresis around both thresholds. */
export type CoverBand = 0 | 1 | 2;

export function coverBand(coverage: number, prev: CoverBand): CoverBand {
  const c = Number.isFinite(coverage) ? coverage : 0;
  if (c >= (prev === 2 ? DESKTOP.stopLeave : DESKTOP.stopEnter)) return 2;
  if (c >= (prev >= 1 ? DESKTOP.lowLeave : DESKTOP.lowEnter)) return 1;
  return 0;
}

/**
 * @param idle the idle picture is on screen and how ('animate' moves, 'still' holds), null = it is not
 */
export function renderMode(state: DesktopState, playing: boolean, band: CoverBand, idle: 'animate' | 'still' | null = null): RenderMode {
  if (state.surface === 'window') return 'normal';
  if (state.surface === 'none') return 'stop';
  if (!state.shown || state.locked || state.asleep || state.fullscreen || band === 2) return 'stop';
  if (!playing) return idle === 'animate' ? (band === 1 ? 'low' : 'idle') : 'still';
  return band === 1 ? 'low' : 'run';
}

export const parked = (m: RenderMode): boolean => m === 'still' || m === 'stop';

/**
 * The idle picture replaces the song: the picture is on the desktop, nothing plays, idle is not
 * off, and there is no song loaded or it has been paused for DESKTOP.idleAfterPauseSec.
 */
export function idleWanted(idle: IdleMode, onWallpaper: boolean, hasTrack: boolean, playing: boolean, sinceStoppedSec: number): boolean {
  if (!onWallpaper || playing || idle === 'off') return false;
  return !hasTrack || sinceStoppedSec >= DESKTOP.idleAfterPauseSec;
}

/**
 * Should the wallpaper be on the desktop at all? While a song plays; always when there is an
 * idle picture; with idle off for idleHideSec after it was paused (the still frame) and
 * goneHideSec after the player has nothing loaded.
 */
export function wallpaperPresent(hasTrack: boolean, playing: boolean, sinceStoppedSec: number, idle: IdleMode = 'off'): boolean {
  if (playing || idle !== 'off') return true;
  return sinceStoppedSec < (hasTrack ? DESKTOP.idleHideSec : DESKTOP.goneHideSec);
}

/** Calm mode is forced: the picture is on the desktop and the user has not switched that off. */
export function desktopCalm(settings: ShellSettings, state: DesktopState): boolean {
  return state.surface === 'wallpaper' && settings.calm;
}

export function parseRenderMode(v: string | null): RenderMode | null {
  return v === 'run' || v === 'low' || v === 'idle' || v === 'still' || v === 'stop' || v === 'normal' ? v : null;
}
