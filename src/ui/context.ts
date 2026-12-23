// What the app shell hands the UI (src/ui/mount.ts). The UI reads the engine only through this,
// and writes style choices only through src/style/store.ts — it never imports layers directly.
import type { NowPlayingInfo } from '../core/types';
import type { PaletteRoles } from '../layers/shared/palette';
import type { LoginItem, ShellSettings } from '../shell/renderMode';
import type { LyricLine } from '../core/types';
import type { ClipExporter } from '../export/ClipExporter';

export interface AudioInputDevice { id: string; label: string; isBlackHole: boolean }

export interface UIContext {
  /** demo mode (?demo): the synthetic track */
  isDemo: boolean;
  /** running inside the Tauri app (false in a plain browser tab) */
  isTauri: boolean;
  /** the track now playing (null = nothing) */
  nowPlaying(): NowPlayingInfo | null;
  /** song position in seconds (offset applied) */
  position(): number;
  /** the palette roles of the last rendered frame (sRGB 0..1); the UI's accent comes from here */
  palette(): PaletteRoles;
  /** lyrics state for empty / error screens */
  lyrics(): { status: 'none' | 'loading' | 'synced' | 'unsynced' | 'instrumental' | 'not-found' | 'error'; text: string };
  /** audio capture state for onboarding / the audio panel */
  audio(): {
    running: boolean;
    /** RMS of the last frame, 0..1 (signal meter) */
    level: number;
    /** is the capture device a BlackHole device */
    blackHole: boolean;
    deviceId: string | null;
    status: string;
    error: string | null;
    /**
     * where the audio comes from: the system's process tap of the playing app (no setup), a
     * BlackHole input, another input (microphone); null = nothing started
     */
    source: 'tap' | 'blackhole' | 'mic' | null;
    /**
     * "System Audio Recording" permission of the process tap. `unsupported`: this macOS has no
     * process taps (before 14.2) or the app runs outside Tauri — only the input path exists.
     */
    permission: 'granted' | 'denied' | 'undetermined' | 'unsupported';
    /** the tap is selected but not delivering yet (permission pending / starting) */
    waiting: boolean;
    /** macOS could not show the audio-access dialog for this launch (asking again will not help) */
    promptUnavailable?: boolean;
    /** the capture was moved from system audio to the input device automatically, and why (null = not) */
    fallback?: string | null;
  };
  listAudioDevices(): Promise<AudioInputDevice[]>;
  /** start capturing: no id = automatic (system audio, else the input fallback); an id = that input device */
  startAudio(deviceId?: string): Promise<void>;
  /** ask for system audio access (shows the system dialog when it was never answered) and start */
  requestAudioPermission(): Promise<void>;
  /** open System Settings → Privacy & Security → Screen & System Audio Recording */
  openAudioPermissionSettings(): Promise<void>;
  /** LRC offset of the current song, ms */
  offsetMs(): number;
  setOffsetMs(ms: number): void;
  /** show / hide the developer debug panel */
  setDebugPanel(visible: boolean): void;
  debugPanelVisible(): boolean;
  toggleFullscreen(): Promise<void>;
  /**
   * The right `right` css px of the window are covered by a side sheet (detail, customize): the
   * stage shows the whole picture scaled into the area left of it, eased over ~240 ms. 0 = none.
   */
  setViewInset?(inset: { right: number }): void;
  /**
   * Package 9: desktop wallpaper + run mode, owned by the app shell (src/shell/desktop.ts →
   * src-tauri/src/desktop.rs). Absent outside the Tauri app.
   */
  /** Package 10: clip export (src/export). */
  clip?: {
    exporter: ClipExporter;
    /** the song's synced lines ([] = none: the range is picked by time only) */
    lines(): LyricLine[];
    /** indices of the hook's lines (plan.hook), null = the song has none */
    hookLines(): number[] | null;
    /** keep the playing song's audio in memory for instant export */
    setKeep(on: boolean): void;
  };
  /** measured word times (src/core/align): the optional model behind them; absent = not offered */
  wordSync?: import('../core/align/native').AlignModel;
  shell?: {
    settings(): ShellSettings;
    update(patch: Partial<ShellSettings>): void;
    subscribe(fn: () => void): () => void;
    /** start at login, as the system reports it (absent: not offered) */
    loginItem?(): LoginItem;
    setLoginItem?(on: boolean): void;
  };
}
