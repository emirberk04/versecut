// Camera move contract. Mirrors the text entrances: a move is a PURE function of the cue
// (progress, intensity, sign, seed) and the beat info. It ADDS its delta into a pose and keeps
// no state, so seeking and pausing need nothing special and every move is unit-testable.
// The CameraLayer sums all active cues + the trauma shake, caps the result and applies it.
import type { BeatState, CameraCueState, MotionMeta } from '../../../core/types';
import type { StyleFamily } from '../../../plan/styleKit';

/**
 * Camera offset from the rest camera. Units: stage units at the text plane (z = 0, visible
 * height 1000) for x / y; radians for rotations; `zoom` is the fractional magnification of
 * the text plane (+0.05 = text 5 % larger, −0.05 = 5 % smaller), realised by dollying.
 */
export interface CameraPose {
  x: number;
  y: number;
  zoom: number;
  /** tilt (look up/down) */
  rotX: number;
  /** pan (look left/right) */
  rotY: number;
  /** around the view axis */
  roll: number;
  /** degrees added to the base field of view (tiny; crash zoom uses it for a dolly-zoom bite) */
  fov: number;
  /** directional motion blur, screen space: signed −1..1 along x / y (whip pan) */
  blurX: number;
  blurY: number;
  /** radial (zoom) blur 0..1 (crash zoom) */
  blurZoom: number;
  /**
   * Stage 6: orbit of the camera POSITION around the rig's look-at point (radians): the camera
   * travels on an arc and keeps looking at the text (arc / boom), so the flat text plane gets a
   * real perspective turn — unlike rotX / rotY, which only turn the lens.
   */
  orbitYaw: number;
  orbitPitch: number;
  /** Stage 6: lens defocus 0..1 (rack focus between lines); PostFX blurs the whole frame */
  defocus: number;
  /**
   * Package 11C: barrel ("fisheye") distortion 0..BARREL_MAX — the centre of the picture bulges
   * (magnified 1 / (1 − barrel)), the edges compress, the corners stay put: nothing leaves the
   * frame. PostFX (effects/OpticsEffect.ts) resamples the image.
   */
  barrel: number;
  /**
   * Package 11C: split diopter 0..1 — a half lens in front of the camera: one side of the frame is
   * magnified a hair, a soft seam runs where the half lens ends. `diopterAngle` (radians from
   * vertical) and `diopterOffset` (seam position from the centre, −0.5..0.5 of the screen width)
   * are only meaningful while `diopter` > 0 (one split-diopter cue at a time).
   */
  diopter: number;
  diopterAngle: number;
  diopterOffset: number;
  /**
   * Package 11C: orbit of the WORLD behind the lyric (radians) — the carousel's full turn, the
   * overhead's look down. The lyric itself keeps facing the camera (a billboard: a flat line seen
   * from behind or edge-on cannot be read), so the real camera only swings a little (orbitYaw /
   * orbitPitch) and everything that is not the lyric plane turns by this: published in
   * CameraMotion.worldYaw / worldPitch for the background (and any decor that lives in depth).
   */
  worldYaw: number;
  worldPitch: number;
}

/** Package 11C: per-move widening of the compose caps (CAMERA_CAPS) while a cue of that move runs. */
export interface CameraMoveCaps {
  /** most negative lens change, degrees (snap zoom) */
  fovMin?: number;
  /** orbit of the position, radians */
  orbitYaw?: number;
  orbitPitch?: number;
  /** most negative zoom (pull-out) */
  zoomOut?: number;
  /** lens tilt / pan, radians */
  rot?: number;
  /** vertical travel, × viewport height (ascension) */
  driftY?: number;
}

export interface CameraMoveContext {
  /** song time, seconds */
  time: number;
  beat: BeatState;
  /** base field of view in degrees (dolly-zoom compensation); default BASE_FOV_DEG */
  fovDeg?: number;
}

/** the stage camera's field of view (src/stage/Stage.ts) */
export const BASE_FOV_DEG = 40;

export interface CameraMove {
  /**
   * Add this cue's delta into `out`. `cue.progress` is LINEAR 0..1 — apply easing here.
   * Must be pure. Moves with an envelope return to rest (zero delta) at progress 0 and 1.
   */
  apply(out: CameraPose, cue: CameraCueState, ctx: CameraMoveContext): void;
}

export interface CameraMoveMeta extends MotionMeta {
  /** edit families (src/plan/styleKit.ts) — required for camera moves so the scheduler can lean on the kit */
  families: StyleFamily[];
  label: string;
  /** typical cue length in beats (Director / debug forcing) */
  defaultBeats: number;
  /** continuous moves run the whole line/section (handheld, push-in); accents are short */
  kind: 'continuous' | 'accent';
  /** package 11C: caps this move may exceed while it runs (compose.ts) */
  caps?: CameraMoveCaps;
}

/** hard ceiling of the barrel channel: the centre is magnified at most 1 / (1 − 0.25) = 1.33× */
export const BARREL_MAX = 0.25;

export function zeroPose(): CameraPose {
  return {
    x: 0, y: 0, zoom: 0, rotX: 0, rotY: 0, roll: 0, fov: 0, blurX: 0, blurY: 0, blurZoom: 0, orbitYaw: 0, orbitPitch: 0, defocus: 0,
    barrel: 0, diopter: 0, diopterAngle: 0, diopterOffset: 0, worldYaw: 0, worldPitch: 0,
  };
}

export function resetCameraPose(p: CameraPose): void {
  p.x = p.y = p.zoom = p.rotX = p.rotY = p.roll = p.fov = p.blurX = p.blurY = p.blurZoom = 0;
  p.orbitYaw = p.orbitPitch = p.defocus = 0;
  p.barrel = p.diopter = p.diopterAngle = p.diopterOffset = p.worldYaw = p.worldPitch = 0;
}

/** Overall motion-blur amount 0..1 of a pose (directional + radial). */
export function motionBlurOf(p: CameraPose): number {
  return Math.min(1, Math.hypot(p.blurX, p.blurY) + p.blurZoom);
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const DEG = Math.PI / 180;
