// Pure position / snapshot maths for the now-playing store (no Tauri imports; unit-tested).
import type { NowPlayingInfo } from '../types';

import { APPLE_MUSIC_BUNDLE_ID } from './players';

export { APPLE_MUSIC_BUNDLE_ID };

/** Payload of the Tauri `now-playing` event / `now_playing_snapshot` command (Rust `NowPlayingSnapshot`). */
export interface RawNowPlayingSnapshot {
  /** false when no media player reports anything */
  active: boolean;
  title: string | null;
  artist: string | null;
  album: string | null;
  /** seconds */
  duration: number | null;
  /** seconds, valid at `timestampEpochMs` */
  elapsedTime: number | null;
  /** wall clock (Unix epoch) ms */
  timestampEpochMs: number | null;
  playing: boolean;
  playbackRate: number;
  /** base64 */
  artworkData: string | null;
  artworkMimeType: string | null;
  bundleId: string | null;
  parentBundleId: string | null;
  /** pid of the now-playing process (absent in snapshots recorded before the audio tap) */
  processId?: number | null;
  isAppleMusic: boolean;
  uniqueId: string | null;
  trackNumber: number | null;
  genre: string | null;
  /** wall clock ms when Rust built the snapshot */
  emittedAtEpochMs: number;
  seq: number;
}

/**
 * Song position in seconds at `now` (performance.now() ms): `elapsed` extrapolated from
 * `timestamp` while playing (respects playbackRate), clamped to [0, duration].
 */
export function positionAt(info: NowPlayingInfo, now: number): number {
  let pos = info.elapsed;
  if (info.playing) {
    const rate = info.playbackRate > 0 ? info.playbackRate : 1;
    pos += ((now - info.timestamp) / 1000) * rate;
  }
  if (!(pos > 0)) pos = 0;
  if (info.duration > 0 && pos > info.duration) pos = info.duration;
  return pos;
}

/**
 * Convert a raw snapshot to `NowPlayingInfo`. The adapter's timestamp is wall clock; it is
 * moved onto the performance.now() timeline using the pair (`perfNow`, `wallNow`) sampled
 * together by the caller.
 */
export function snapshotToInfo(
  raw: RawNowPlayingSnapshot,
  perfNow: number,
  wallNow: number,
  artworkDataUrl: string | null = artworkToDataUrl(raw),
): NowPlayingInfo | null {
  if (!raw.active || !raw.title) return null;
  const wallTs = raw.timestampEpochMs ?? raw.emittedAtEpochMs ?? wallNow;
  let timestamp = perfNow - (wallNow - wallTs);
  // A timestamp from the future (clock adjustments) would make the position run backwards.
  if (timestamp > perfNow) timestamp = perfNow;
  return {
    title: raw.title,
    artist: raw.artist ?? '',
    album: raw.album ?? '',
    duration: raw.duration ?? 0,
    elapsed: raw.elapsedTime ?? 0,
    timestamp,
    playing: raw.playing,
    playbackRate: raw.playbackRate > 0 ? raw.playbackRate : raw.playing ? 1 : 0,
    artworkDataUrl,
    bundleId: raw.bundleId ?? undefined,
    genre: raw.genre ?? null,
  };
}

/** What the play-state decision needs from a raw snapshot. */
export type RawPlayState = Pick<RawNowPlayingSnapshot, 'playing' | 'playbackRate'>;

/**
 * Is the player really playing? The adapter's stream is diffed and `playing` and
 * `playbackRate` arrive in separate updates (recorded 10 Dec 2026, Apple Music):
 *   pause   `{playing: false}`, ~0.2 s later `{playbackRate: 0, elapsed, timestamp}` — sometimes the
 *           `playing` flag never arrives and the player sits paused as `playing: true, rate 0`
 *   resume  `{playing: true}` (rate still 0, timestamp still the one of the pause), ~0.2 s later
 *           `{playbackRate: 1, timestamp}` — or only the second one after a flag-less pause
 * So `playing: true` with a zero rate is decided by what changed against the previous accepted
 * snapshot (`prev`, with `prevPlaying` = what was decided for it): the flag just went up → resumed;
 * the rate just dropped → paused; nothing new → as before. Without history it counts as playing
 * (a player that never reports a rate; Rust already fills in 1 when the key is missing).
 */
export function effectivePlaying(raw: RawPlayState, prev: RawPlayState | null, prevPlaying: boolean): boolean {
  if (!raw.playing) return false;
  if (raw.playbackRate > 0 || !prev) return true;
  if (!prev.playing) return true;
  if (prev.playbackRate > 0) return false;
  return prevPlaying;
}

export function artworkToDataUrl(raw: Pick<RawNowPlayingSnapshot, 'artworkData' | 'artworkMimeType'>): string | null {
  if (!raw.artworkData) return null;
  return `data:${raw.artworkMimeType || 'image/jpeg'};base64,${raw.artworkData}`;
}

/** Identity of a track; changes ⇒ track change. Duration is rounded so jitter doesn't re-trigger. */
export function trackKey(info: NowPlayingInfo | null): string {
  if (!info) return '';
  return [info.bundleId ?? '', info.title, info.artist, info.album, Math.round(info.duration)].join('\u001f');
}

export function matchesBundle(raw: RawNowPlayingSnapshot, bundleId: string): boolean {
  return raw.bundleId === bundleId || raw.parentBundleId === bundleId;
}
