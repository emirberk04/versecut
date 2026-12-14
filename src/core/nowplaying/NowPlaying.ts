// Now-playing store. Subscribes to the Rust `now-playing` event (mediaremote-adapter),
// keeps the latest NowPlayingInfo and interpolates the song position between events.
// Outside Tauri (plain browser / tests) it simply stays empty.
import type { NowPlayingInfo } from '../types';
import {
  APPLE_MUSIC_BUNDLE_ID,
  artworkToDataUrl,
  effectivePlaying,
  matchesBundle,
  positionAt,
  snapshotToInfo,
  trackKey,
  type RawNowPlayingSnapshot,
} from './position';
import { followsPlayer, isAdLike } from './players';

export { APPLE_MUSIC_BUNDLE_ID, positionAt, snapshotToInfo, trackKey };
export type { RawNowPlayingSnapshot };

export const NOW_PLAYING_EVENT = 'now-playing';

export interface NowPlayingOptions {
  /**
   * Which now-playing apps become `info` (while another app is the now-playing app `info` is
   * null; the raw snapshot stays available via `raw`):
   *   undefined (default) — music players: Apple Music, Spotify and any app that is not a browser
   *                         or a video / podcast app (players.ts)
   *   a bundle id         — only that app (bundle id or parent bundle id)
   *   null                — every app
   */
  bundleId?: string | null;
  /**
   * A track change is announced after the metadata has been stable for this long (title,
   * artist and album can arrive in separate updates). Default 150 ms.
   */
  trackSettleMs?: number;
  /** A jump of more than this (seconds) against the interpolated position counts as a seek. Default 1. */
  seekThresholdSec?: number;
  /**
   * A seek is announced only if the jump is still there after this long (ms). Apple Music
   * sometimes emits a stale position for one update and corrects it right after (10-song test,
   * 8 Dec 2026: the lyrics jumped back to the last seek target for a moment and the audio
   * analysis was reset mid-song); such a bounce must not count as a seek. 0 = announce at once
   * (default, as before).
   */
  seekConfirmMs?: number;
}

/** Raw position discontinuity (before confirmation), for diagnostics. */
export type JumpListener = (fromSec: number, toSec: number, raw: RawNowPlayingSnapshot) => void;

export type NowPlayingListener = (info: NowPlayingInfo | null) => void;
export type SeekListener = (info: NowPlayingInfo, fromSec: number, toSec: number) => void;
export type Unsubscribe = () => void;

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export class NowPlaying {
  private readonly bundleId: string | null | undefined;
  private readonly trackSettleMs: number;
  private readonly seekThresholdSec: number;
  private readonly seekConfirmMs: number;
  /** time base before the first unconfirmed jump (what the position would be without it) */
  private preJump: NowPlayingInfo | null = null;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly jumpListeners = new Set<JumpListener>();

  private current: NowPlayingInfo | null = null;
  private rawSnapshot: RawNowPlayingSnapshot | null = null;
  private lastSeq = -1;
  private lastRawElapsed: number | null = null;
  /** previous accepted raw snapshot (play-state decision, position.ts `effectivePlaying`) */
  private lastAccepted: RawNowPlayingSnapshot | null = null;
  /** performance.now() ms of the latest snapshot in which the current track was paused */
  private pausedSeenAt: number | null = null;
  /**
   * Time base given to a pause / resume whose snapshot still carried the (elapsed, timestamp)
   * pair of the state before it; it stays for as long as later snapshots repeat that raw pair.
   */
  private held: { playing: boolean; elapsed: number; timestamp: number } | null = null;
  private lastArtworkData: string | null = null;
  private lastArtworkUrl: string | null = null;

  private announcedKey = '';
  private settleTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly changeListeners = new Set<NowPlayingListener>();
  private readonly trackListeners = new Set<NowPlayingListener>();
  private readonly seekListeners = new Set<SeekListener>();

  private unlisten: (() => void) | null = null;
  private started = false;

  constructor(options: NowPlayingOptions = {}) {
    this.bundleId = options.bundleId;
    this.trackSettleMs = options.trackSettleMs ?? 150;
    this.seekThresholdSec = options.seekThresholdSec ?? 1;
    this.seekConfirmMs = options.seekConfirmMs ?? 0;
  }

  /** Latest accepted info (null: nothing playing / other app / not in Tauri). */
  get info(): NowPlayingInfo | null {
    return this.current;
  }

  /** Latest raw snapshot from Rust, regardless of the bundle filter. */
  get raw(): RawNowPlayingSnapshot | null {
    return this.rawSnapshot;
  }

  /** Subscribe to the Rust event and load the current snapshot. Safe to call outside Tauri. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    if (!isTauri()) return;
    try {
      const [{ listen }, { invoke }] = await Promise.all([
        import('@tauri-apps/api/event'),
        import('@tauri-apps/api/core'),
      ]);
      const unlisten = await listen<RawNowPlayingSnapshot>(NOW_PLAYING_EVENT, (event) => {
        this.ingest(event.payload);
      });
      if (!this.started) {
        unlisten();
        return;
      }
      this.unlisten = unlisten;
      const snapshot = await invoke<RawNowPlayingSnapshot>('now_playing_snapshot');
      this.ingest(snapshot);
    } catch (err) {
      console.warn('[NowPlaying] could not attach to Tauri', err);
    }
  }

  stop(): void {
    this.started = false;
    this.unlisten?.();
    this.unlisten = null;
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.seekTimer !== null) clearTimeout(this.seekTimer);
    this.seekTimer = null;
    this.preJump = null;
  }

  /** Song position in seconds at `now` (performance.now() ms); 0 when nothing is playing. */
  getPosition(now: number = performance.now()): number {
    return this.current ? positionAt(this.current, now) : 0;
  }

  /** Every accepted update (metadata, play/pause, seek, artwork). */
  onChange(cb: NowPlayingListener): Unsubscribe {
    this.changeListeners.add(cb);
    return () => this.changeListeners.delete(cb);
  }

  /** Fired once per new track (after `trackSettleMs`), and with null when playback goes away. */
  onTrackChange(cb: NowPlayingListener): Unsubscribe {
    this.trackListeners.add(cb);
    return () => this.trackListeners.delete(cb);
  }

  /** Position jumped within the same track (user scrubbed / track restarted). */
  onSeek(cb: SeekListener): Unsubscribe {
    this.seekListeners.add(cb);
    return () => this.seekListeners.delete(cb);
  }

  /** Every raw position jump within a track, confirmed as a seek or not (song log). */
  onPositionJump(cb: JumpListener): Unsubscribe {
    this.jumpListeners.add(cb);
    return () => this.jumpListeners.delete(cb);
  }

  /**
   * Feed a raw snapshot (called by the Tauri listener; public for tests / replay).
   * `perfNow` and `wallNow` must be sampled at the same instant.
   */
  ingest(raw: RawNowPlayingSnapshot, perfNow: number = performance.now(), wallNow: number = Date.now()): void {
    if (raw.seq <= this.lastSeq) return; // stale (snapshot command raced with an event)
    this.lastSeq = raw.seq;
    this.rawSnapshot = raw;

    const accepted = this.bundleId === null
      || (this.bundleId === undefined ? followsPlayer(raw.bundleId, raw.parentBundleId) : matchesBundle(raw, this.bundleId));
    let next: NowPlayingInfo | null = null;
    // an ad spot between songs is "nothing playing" (players.ts)
    if (accepted && !isAdLike(raw)) {
      // Rebuild the (large) data URL only when the artwork actually changed.
      if (raw.artworkData !== this.lastArtworkData) {
        this.lastArtworkData = raw.artworkData;
        this.lastArtworkUrl = artworkToDataUrl(raw);
      }
      next = snapshotToInfo(raw, perfNow, wallNow, this.lastArtworkUrl);
    }

    const prev = this.current;
    const sameTrack = prev !== null && next !== null && trackKey(prev) === trackKey(next);
    const prevRaw = this.lastAccepted;
    if (next) {
      next.playing = effectivePlaying(raw, prevRaw, prev?.playing ?? false);
      next.playbackRate = next.playing ? (raw.playbackRate > 0 ? raw.playbackRate : 1) : 0;
    }
    this.lastAccepted = next ? raw : null;
    if (!sameTrack) {
      this.pausedSeenAt = null;
      this.held = null;
    }
    // An update that repeats the previous elapsed time WITHOUT a timestamp carries no new
    // position (metadata / artwork refresh): stamping it "now" would throw the song back to the
    // last seek target, so the previous time base stays.
    if (
      sameTrack && prev!.playing && next!.playing && raw.timestampEpochMs == null
      && raw.elapsedTime != null && raw.elapsedTime === this.lastRawElapsed
    ) {
      next!.elapsed = prev!.elapsed;
      next!.timestamp = prev!.timestamp;
    }
    // Pause and resume each arrive as two updates: the `playing` flag first, the new
    // (elapsed, timestamp) pair 0.2 s to several seconds later. Until it comes the snapshot
    // repeats the pair of the previous state, which must not be read with the new state:
    //   pause   the old pair is where the song was at its timestamp (often 0 at the song's
    //           start), not where it stopped → hold the interpolated position
    //   resume  the paused pair is where the song stands, not since when it runs → run from
    //           there starting now (extrapolating threw the position forward by the length of
    //           the pause: `jump` records 0.2 → 223 → 0.6)
    // The time base given stays for as long as later snapshots repeat that raw pair.
    if (next && sameTrack) {
      const held = this.held;
      const samePair = prevRaw !== null
        && prevRaw.elapsedTime === raw.elapsedTime && prevRaw.timestampEpochMs === raw.timestampEpochMs;
      if (held && samePair && held.playing === next.playing) {
        next.elapsed = held.elapsed;
        next.timestamp = held.timestamp;
      } else {
        this.held = null;
        if (prev!.playing && !next.playing && samePair) {
          next.elapsed = positionAt(prev!, perfNow);
          next.timestamp = perfNow;
          this.held = { playing: false, elapsed: next.elapsed, timestamp: perfNow };
        } else if (!prev!.playing && next.playing && this.pausedSeenAt !== null && next.timestamp < this.pausedSeenAt) {
          // stamped before the player was last seen paused
          if (samePair) next.elapsed = prev!.elapsed;
          next.timestamp = perfNow;
          this.held = { playing: true, elapsed: next.elapsed, timestamp: perfNow };
        }
      }
    }
    if (next && !next.playing) this.pausedSeenAt = perfNow;
    this.lastRawElapsed = raw.elapsedTime;
    this.current = next;

    if (!sameTrack) {
      this.preJump = null;
      if (this.seekTimer !== null) clearTimeout(this.seekTimer);
      this.seekTimer = null;
    } else {
      const expected = positionAt(prev, perfNow);
      const actual = positionAt(next!, perfNow);
      if (Math.abs(actual - expected) > this.seekThresholdSec) {
        for (const cb of [...this.jumpListeners]) cb(expected, actual, raw);
        if (this.seekConfirmMs <= 0) {
          for (const cb of [...this.seekListeners]) cb(next!, expected, actual);
        } else {
          // compare against where the song was before the FIRST jump: a bounce (there and
          // back) nets to nothing, a real seek is still a jump when the timer fires
          if (!this.preJump) this.preJump = prev;
          if (this.seekTimer !== null) clearTimeout(this.seekTimer);
          this.seekTimer = setTimeout(() => this.confirmSeek(), this.seekConfirmMs);
        }
      }
    }

    for (const cb of [...this.changeListeners]) cb(next);
    this.scheduleTrackChange();
  }

  /** Fire the seek listeners if the position still differs from the pre-jump time base. Public for tests. */
  confirmSeek(perfNow: number = performance.now()): void {
    if (this.seekTimer !== null) clearTimeout(this.seekTimer);
    this.seekTimer = null;
    const before = this.preJump;
    this.preJump = null;
    const cur = this.current;
    if (!before || !cur || trackKey(before) !== trackKey(cur)) return;
    const expected = positionAt(before, perfNow);
    const actual = positionAt(cur, perfNow);
    if (Math.abs(actual - expected) > this.seekThresholdSec) {
      for (const cb of [...this.seekListeners]) cb(cur, expected, actual);
    }
  }

  private scheduleTrackChange(): void {
    const key = trackKey(this.current);
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    if (key === this.announcedKey) return;
    const fire = () => {
      this.settleTimer = null;
      const settledKey = trackKey(this.current);
      if (settledKey === this.announcedKey) return;
      this.announcedKey = settledKey;
      for (const cb of [...this.trackListeners]) cb(this.current);
    };
    if (this.trackSettleMs <= 0) fire();
    else this.settleTimer = setTimeout(fire, this.trackSettleMs);
  }
}
