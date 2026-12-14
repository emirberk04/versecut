// Camera → background parallax (pure). The background is not part of the 3D world (journeys fly
// thousands of units, rolls reach 180°); it is drawn in screen space and only *follows* the
// shared camera: rotation (pan / tilt / roll) moves it fully, like a backdrop at infinity;
// translation and dolly move it by a small parallax factor per layer depth (far = little).
import { STAGE_HEIGHT } from '../../types';

export interface BgView {
  /** scene-plane offset from camera pan / tilt (screen-height units), depth independent */
  rotX: number;
  rotY: number;
  /** camera translation in screen heights (multiply by a layer's parallax factor) */
  transX: number;
  transY: number;
  /** fov zoom (1 = base fov) */
  fovZoom: number;
  /** dolly amount: 0 at rest, > 0 moved in (scale a layer by exp(dolly · pf)) */
  dolly: number;
  /** roll, radians */
  roll: number;
}

export const REST_VIEW: BgView = { rotX: 0, rotY: 0, transX: 0, transY: 0, fovZoom: 1, dolly: 0, roll: 0 };

/** parallax factor of the base field (very far) */
export const BASE_PARALLAX = 0.05;

const clampA = (a: number) => Math.max(-1.2, Math.min(1.2, a));

export interface CameraLike {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  fov: number;
}

export function cameraView(cam: CameraLike, baseFov: number, restDist: number, out: BgView = { ...REST_VIEW }): BgView {
  const tb = Math.tan((baseFov * Math.PI) / 360);
  out.rotX = -Math.tan(clampA(cam.rotation.y)) / (2 * tb);
  out.rotY = Math.tan(clampA(cam.rotation.x)) / (2 * tb);
  out.transX = cam.position.x / STAGE_HEIGHT;
  out.transY = cam.position.y / STAGE_HEIGHT;
  out.fovZoom = tb / Math.tan((Math.max(5, Math.min(120, cam.fov)) * Math.PI) / 360);
  out.dolly = Math.max(-1, Math.min(3, (restDist - cam.position.z) / restDist));
  out.roll = cam.rotation.z;
  return out;
}

/** View of one layer at parallax factor `pf`: scene-plane offset, zoom, roll. */
export function layerView(v: BgView, pf: number): { x: number; y: number; zoom: number; roll: number } {
  return { x: v.rotX + v.transX * pf, y: v.rotY + v.transY * pf, zoom: v.fovZoom * Math.exp(v.dolly * pf), roll: v.roll };
}

// ---- package 12C: the world turns behind the lyric (CameraMotion.worldYaw / worldPitch) -------
// The backdrop is a flat picture, so a turn is staged on it:
//   yaw, looking ahead (carousel)  the picture pans sideways, one lap = TURN_LAP particle boxes.
//     A scene plane is not periodic; the lap is closed by drawing the plane a second time, one
//     lap behind, and dissolving to it while the far side passes (TURN_SEAM). At yaw ±2π the
//     second pass sits exactly at home, so the cue's end (yaw snaps to 0) is invisible.
//     The sprites wrap inside a box of WRAP_BOX × the aspect, so a lap is a whole number of them.
//   pitch (overhead)  the plane tips (a keystone that peaks half way and is gone when seen square
//     from above), the view sinks and opens a little; yaw then turns the floor about the centre.

/** half box of the wrapped sprites, × the half screen (ParticleField halfBox) */
export const WRAP_BOX = 1.2;
/** one full turn, in wrap boxes */
export const TURN_LAP = 2;
/** where along the lap (0..1) the second pass takes over */
export const TURN_SEAM: readonly [number, number] = [0.4, 0.6];

export interface WorldTurn {
  /** pan of the first / second pass, screen heights */
  pan: number;
  panB: number;
  /** weight of the second pass 0..1 */
  mix: number;
  /** 0..1 the world is turning (shapes lift over the lyric instead of sliding round it) */
  amount: number;
  keystone: number;
  spin: number;
  sink: number;
  scale: number;
  /** upright quarter turn (radians) of the first / second pass (uprightTurn) */
  up: number;
  upB: number;
}

export const NO_TURN: WorldTurn = { pan: 0, panB: 0, mix: 0, amount: 0, keystone: 0, spin: 0, sink: 0, scale: 1, up: 0, upB: 0 };

const smooth01 = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function worldTurn(yaw: number, pitch: number, aspect: number, out: WorldTurn = { ...NO_TURN }): WorldTurn {
  const down = Math.sin(Math.min(Math.PI / 2, Math.abs(pitch)));
  const lap = TURN_LAP * WRAP_BOX * aspect;
  // same sense as the camera's own pan (cameraView: +yaw looks left)
  const s = Math.max(-1, Math.min(1, -yaw / (2 * Math.PI))) || 0;
  const panK = 1 - down;
  out.pan = s * lap * panK;
  out.panB = (s - Math.sign(s)) * lap * panK;
  out.mix = panK > 0.5 ? smooth01(TURN_SEAM[0], TURN_SEAM[1], Math.abs(s)) : 0;
  // tipping down: the top of the picture is the far end
  out.keystone = Math.sign(pitch) * 0.55 * Math.sin(Math.min(Math.PI, 2 * Math.abs(pitch)));
  out.spin = yaw * down;
  out.sink = -0.16 * down;
  out.scale = 1 + 0.16 * down;
  out.up = out.upB = 0;
  const far = Math.min(Math.abs(s), 1 - Math.abs(s));
  out.amount = Math.max(smooth01(0, 0.04, far), smooth01(0, 0.2, down));
  return out;
}

/**
 * Scenes with a floor, a horizon or falling water (SceneMeta.upright). After a `world-turn` the
 * camera stays rolled by a quarter / half turn (the lyric is written in the turned world), and a
 * row of candles would hang from the wall for the rest of the song. Such a scene turns WITH the
 * camera while it turns and dissolves, half way through each quarter, to the same room standing
 * upright for the new direction. Pure function of the roll; ordinary rolls (≤ 22°) never reach it.
 */
export function uprightTurn(roll: number, t: WorldTurn): WorldTurn {
  const q = roll / (Math.PI / 2);
  const k = Math.floor(q + 1e-6);
  const w = smooth01(0.34, 0.66, q - k);
  t.up = k * (Math.PI / 2);
  t.upB = (k + 1) * (Math.PI / 2);
  if (w >= 1) { t.up = t.upB; return t; }
  if (w <= 0) { t.upB = t.up; return t; } // the second pass may be a carousel lap closing
  {
    if (t.mix > 0) t.upB = t.up; // a carousel lap is closing with the second pass: stay
    else { t.mix = w; t.panB = t.pan; }
  }
  return t;
}
