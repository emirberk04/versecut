// Common layer contract (CLAUDE.md §3): Text, Camera, Background, Decor and PostFX layers are
// independent modules; each one gets the same DirectorFrame every frame.
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { DirectorFrame, Plan } from '../core/types';
import type { EngineStyle } from '../plan/profile';

/**
 * Stage units: the visible area at z = 0 is always STAGE_HEIGHT units tall, whatever the
 * window size; the width follows the aspect ratio. Origin in the centre, +y up, +z towards
 * the camera. Layouts and motions work in these units, so nothing depends on pixels.
 */
export const STAGE_HEIGHT = 1000;

export interface Viewport {
  /** stage units at z = 0 */
  width: number;
  /** always STAGE_HEIGHT */
  height: number;
  aspect: number;
  /** CSS pixels */
  pxWidth: number;
  pxHeight: number;
  pixelRatio: number;
}

export interface LayerContext {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  /** current viewport; resize() delivers changes */
  viewport: Viewport;
}

export interface TrackContext {
  title: string;
  artist: string;
  album: string;
  /** songSeed(artist, title) */
  seed: number;
  artworkDataUrl: string | null;
  /** the idle picture (wallpaper, no song): the background shows its pack's full picture (src/shell/idle.ts) */
  idle?: boolean;
}

/**
 * Lifecycle: init → (onTrackChange → setPlan)* with update() every frame → dispose.
 *  • onTrackChange(track) arrives as soon as the song changes (null = nothing playing);
 *    the plan for it follows later via setPlan (lyrics are fetched asynchronously).
 *  • setPlan(null) means "no plan (yet)": show nothing lyric-related.
 *  • update(frame) must be idempotent for a given frame: frames are derived from the song
 *    time, so a layer must render frame N correctly without having seen frame N−1 (seek).
 *    Keep only caches, never accumulated animation state; honour frame.jumped by snapping.
 */
export interface Layer {
  readonly id: string;
  init(ctx: LayerContext): void;
  onTrackChange(track: TrackContext | null): void;
  /**
   * `opts.live` (package 6A): the SAME song re-planned under another style profile / calm mode
   * while it plays — keep what is on screen (no flash, no reset of song state); the new plan
   * takes over at the next line. Without it: a new plan for a (new) song, reset as before.
   */
  setPlan(plan: Plan | null, opts?: { live?: boolean }): void;
  /**
   * Package 6A, optional: the active style (profile + calm), independent of the plan (a song
   * without synced lyrics still follows it). Delivered at start and on every change; kept across
   * tracks. `live`: changed while a song plays (re-select / crossfade instead of waiting).
   */
  setStyle?(style: EngineStyle, live: boolean): void;
  resize?(viewport: Viewport): void;
  update(frame: DirectorFrame): void;
  dispose(): void;
}
