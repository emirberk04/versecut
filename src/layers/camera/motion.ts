// Side channel CameraLayer → PostFX: the camera's motion-blur state of the current frame,
// stored on the shared camera's userData (both layers get the same LayerContext.camera).
// PostFX runs after every other layer, so it reads this frame's value.
import type { Camera } from 'three';

export interface CameraMotion {
  /** directional smear, screen space, signed −1..1 */
  blurX: number;
  blurY: number;
  /** radial smear 0..1 */
  blurZoom: number;
  /** Stage 6: lens defocus 0..1 (rack focus); optional for older producers */
  defocus?: number;
  /** package 11C: barrel (fisheye) distortion 0..BARREL_MAX — PostFX effects/OpticsEffect.ts */
  barrel?: number;
  /**
   * package 11C: split diopter — amount 0..1, seam angle (radians from vertical) and seam
   * position (fraction of the screen width from the centre; the CameraLayer has moved it into a
   * gap between the words)
   */
  diopter?: { amount: number; angle: number; offset: number };
  /**
   * package 11C: orbit of the world BEHIND the lyric, radians (carousel: a full turn of yaw;
   * overhead: pitch towards −π/2 = seen from above). The lyric keeps facing the camera; the
   * background (and decor that lives in depth) should turn by this on top of the real camera
   * rotation. 0 / absent = nothing.
   */
  worldYaw?: number;
  worldPitch?: number;
  /** current zoom (fraction), for effects that want to follow it */
  zoom: number;
  /** active cue ids (debug) */
  cues: string[];
}

const KEY = 'cameraMotion';

export function setCameraMotion(camera: Camera, m: CameraMotion): void {
  camera.userData[KEY] = m;
}

export function getCameraMotion(camera: Camera): CameraMotion | null {
  return (camera.userData[KEY] as CameraMotion | undefined) ?? null;
}
