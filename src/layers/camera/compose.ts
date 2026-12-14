// Composes the camera for one frame: always-on handheld + every active cue (additive) +
// trauma shake, then caps everything so text stays readable and inside the safe area.
// Pure: same input → same pose. Used by the CameraLayer (and its tests).
import type { BeatState, CameraCueState } from '../../core/types';
import { getCameraMove, getCameraMoveMeta } from './moves';
import { BARREL_MAX, DEG, clamp, motionBlurOf, resetCameraPose, zeroPose, type CameraMoveCaps, type CameraPose } from './moves/types';
import { applyTraumaShake } from './shake';

/** Hard caps on the summed pose (readability first, CLAUDE.md §4). */
export const CAMERA_CAPS = {
  zoomIn: 0.25,
  zoomOut: -0.12,
  roll: 22 * DEG,
  /** tilt / pan at rest; whip blur may add WHIP_ROT_EXTRA × blur */
  rot: 1.5 * DEG,
  whipRotExtra: 2.5 * DEG,
  /** lens change, degrees (8: the dolly zoom's lens swing; crash zoom uses −2.5) */
  fov: 8,
  /** Stage 6: orbit of the position around the look-at point (arc / boom); flat text stays readable */
  orbitYaw: 9 * DEG,
  orbitPitch: 7 * DEG,
  /** lateral drift at zoom 0, × viewport height (layout safe margins are 7–8 %) */
  drift: 0.045,
} as const;

export interface CameraComposeInput {
  cues: readonly CameraCueState[];
  time: number;
  beat: BeatState;
  trauma: number;
  /** per-song seed (noise channels) */
  seed: number;
  /** intensity of the implicit always-on handheld (used when no 'handheld' cue is active) */
  handheld: number;
  /** base field of view, degrees (dolly-zoom compensation); default 40 */
  fovDeg?: number;
  /** viewport in stage units */
  viewWidth: number;
  viewHeight: number;
}

const implicitHandheld: CameraCueState = {
  id: 'handheld', start: 0, duration: Infinity, progress: 0.5, intensity: 0, sign: 1, seed: 0, big: false,
};

export function composeCamera(input: CameraComposeInput, out: CameraPose = zeroPose()): CameraPose {
  resetCameraPose(out);
  const ctx = { time: input.time, beat: input.beat, fovDeg: input.fovDeg };
  let hasHandheld = false;
  // package 11C: a running move may widen single caps (snap zoom's lens, the ascension's rise …)
  let wide: CameraMoveCaps | null = null;
  for (const cue of input.cues) {
    const move = getCameraMove(cue.id);
    if (!move) continue;
    if (cue.id === 'handheld') hasHandheld = true;
    move.apply(out, cue, ctx);
    const caps = getCameraMoveMeta(cue.id)?.caps;
    if (caps) wide = widenCaps(wide, caps);
  }
  if (!hasHandheld && input.handheld > 0) {
    implicitHandheld.intensity = input.handheld;
    implicitHandheld.seed = input.seed;
    getCameraMove('handheld')!.apply(out, implicitHandheld, ctx);
  }
  applyTraumaShake(out, input.trauma, input.time, input.seed);
  return capCameraPose(out, input.viewWidth, input.viewHeight, wide);
}

/** the widest of two cap sets (per field) */
export function widenCaps(a: CameraMoveCaps | null, b: CameraMoveCaps): CameraMoveCaps {
  if (!a) return { ...b };
  return {
    fovMin: Math.min(a.fovMin ?? 0, b.fovMin ?? 0) || undefined,
    orbitYaw: Math.max(a.orbitYaw ?? 0, b.orbitYaw ?? 0) || undefined,
    orbitPitch: Math.max(a.orbitPitch ?? 0, b.orbitPitch ?? 0) || undefined,
    zoomOut: Math.min(a.zoomOut ?? 0, b.zoomOut ?? 0) || undefined,
    rot: Math.max(a.rot ?? 0, b.rot ?? 0) || undefined,
    driftY: Math.max(a.driftY ?? 0, b.driftY ?? 0) || undefined,
  };
}

/** Clamp a summed pose in place (also NaN-safe). `wide`: caps widened by the moves running (package 11C). */
export function capCameraPose(p: CameraPose, viewWidth: number, viewHeight: number, wide: CameraMoveCaps | null = null): CameraPose {
  for (const k of Object.keys(p) as (keyof CameraPose)[]) if (!Number.isFinite(p[k])) p[k] = 0;
  const c = {
    ...CAMERA_CAPS,
    zoomOut: Math.min(CAMERA_CAPS.zoomOut, wide?.zoomOut ?? 0),
    rot: Math.max(CAMERA_CAPS.rot, wide?.rot ?? 0),
    orbitYaw: Math.max(CAMERA_CAPS.orbitYaw, wide?.orbitYaw ?? 0),
    orbitPitch: Math.max(CAMERA_CAPS.orbitPitch, wide?.orbitPitch ?? 0),
  };
  const fovMin = Math.min(-CAMERA_CAPS.fov, wide?.fovMin ?? 0);
  p.blurX = clamp(p.blurX, -1, 1);
  p.blurY = clamp(p.blurY, -1, 1);
  p.blurZoom = clamp(p.blurZoom, 0, 1);
  const blur = motionBlurOf(p);
  p.zoom = clamp(p.zoom, c.zoomOut, c.zoomIn);
  p.roll = clamp(p.roll, -c.roll, c.roll);
  const rot = c.rot + c.whipRotExtra * blur;
  p.rotX = clamp(p.rotX, -rot, rot);
  p.rotY = clamp(p.rotY, -rot, rot);
  p.fov = clamp(p.fov, fovMin, c.fov);
  p.orbitYaw = clamp(p.orbitYaw, -c.orbitYaw, c.orbitYaw);
  p.orbitPitch = clamp(p.orbitPitch, -c.orbitPitch, c.orbitPitch);
  p.defocus = clamp(p.defocus, 0, 1);
  p.barrel = clamp(p.barrel, 0, BARREL_MAX);
  p.diopter = clamp(p.diopter, 0, 1);
  p.diopterAngle = clamp(p.diopterAngle, -0.5, 0.5);
  p.diopterOffset = clamp(p.diopterOffset, -0.4, 0.4);
  p.worldYaw = clamp(p.worldYaw, -2 * Math.PI, 2 * Math.PI);
  p.worldPitch = clamp(p.worldPitch, -Math.PI / 2, Math.PI / 2);
  // drift: the closer we are, the less lateral room; smeared frames (whip) may travel far
  const drift = (c.drift * viewHeight) / (1 + Math.max(0, p.zoom));
  const mx = drift + Math.abs(p.blurX) * viewWidth;
  const my = Math.max(drift, (wide?.driftY ?? 0) * viewHeight) + Math.abs(p.blurY) * viewHeight;
  p.x = clamp(p.x, -mx, mx);
  p.y = clamp(p.y, -my, my);
  return p;
}
