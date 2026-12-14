// Camera framing maths (Stage 3b), pure: turn a focus box (word / letter) or a set of boxes
// (line) into a camera RIG — what the camera looks at, from how far, with which orientation —
// such that the framed text fills a target share of the screen height and is never cropped.
//
// The rig is the camera's "base" for the frame; the Stage 3 additive moves (zoom-punch,
// shake, handheld…) are applied on top of it by the CameraLayer.
//
// Conventions: three.js PerspectiveCamera with rotation order 'YXZ' (yaw, pitch, then roll
// around the view axis). With yaw = pitch = 0 the camera looks down −z. Camera position =
// centre + dist · (sin yaw · cos pitch, −sin pitch, cos yaw · cos pitch).
import { boxCorners, type FocusBox, type Vec3 } from '../shared/focus';

export interface Rig {
  /** look-at point, world */
  cx: number;
  cy: number;
  cz: number;
  /** camera distance from the look-at point along the view axis */
  dist: number;
  /** radians */
  yaw: number;
  pitch: number;
  roll: number;
  /** degrees added to the base field of view (dolly zoom) */
  fov: number;
  /** motion blur produced by the rig's own movement (same channels as CameraPose) */
  blurX: number;
  blurY: number;
  blurZoom: number;
}

export interface Lens {
  aspect: number;
  /** vertical field of view, degrees (base, without rig.fov) */
  fovDeg: number;
}

/** Word framing: share of the screen height the word fills (its cap height when known, else its box). */
export const WORD_FILL: [number, number] = [0.3, 0.42];
export const LETTER_FILL = 0.45;
/** Never wider than this share of the screen width (leaves room for zoom-punch accents). */
export const MAX_WIDTH = 0.76;
/** The full ascender → descender box never takes more than this share of the height. */
export const MAX_HEIGHT = 0.8;
/** Line framing: everything inside these shares of the half-screen (x, y). */
export const LINE_MARGIN: [number, number] = [0.86, 0.78];
/** closest the camera gets to the framed point (stage units; near plane is 10) */
export const MIN_DIST = 60;

export function restRig(baseDist: number): Rig {
  return { cx: 0, cy: 0, cz: 0, dist: baseDist, yaw: 0, pitch: 0, roll: 0, fov: 0, blurX: 0, blurY: 0, blurZoom: 0 };
}

export function copyRig(src: Rig, out: Rig = restRig(1)): Rig {
  out.cx = src.cx; out.cy = src.cy; out.cz = src.cz; out.dist = src.dist;
  out.yaw = src.yaw; out.pitch = src.pitch; out.roll = src.roll; out.fov = src.fov;
  out.blurX = src.blurX; out.blurY = src.blurY; out.blurZoom = src.blurZoom;
  return out;
}

/** Interpolate two rigs (distance in log space so zooms feel even). Blur is not interpolated (0). */
export function lerpRig(a: Rig, b: Rig, t: number, out: Rig = restRig(1)): Rig {
  const l = (x: number, y: number) => x + (y - x) * t;
  out.cx = l(a.cx, b.cx); out.cy = l(a.cy, b.cy); out.cz = l(a.cz, b.cz);
  out.dist = Math.exp(l(Math.log(Math.max(1e-3, a.dist)), Math.log(Math.max(1e-3, b.dist))));
  out.yaw = l(a.yaw, b.yaw); out.pitch = l(a.pitch, b.pitch); out.roll = l(a.roll, b.roll);
  out.fov = l(a.fov, b.fov);
  out.blurX = out.blurY = out.blurZoom = 0;
  return out;
}

export const tanHalf = (fovDeg: number) => Math.tan((fovDeg * Math.PI) / 360);

/** Visible height (world units) at distance `dist` with the rig's fov. */
export function visibleHeight(dist: number, lens: Lens, fovOffset = 0): number {
  return 2 * dist * tanHalf(lens.fovDeg + fovOffset);
}

export function rigPosition(r: Rig): Vec3 {
  const cp = Math.cos(r.pitch);
  return [r.cx + r.dist * Math.sin(r.yaw) * cp, r.cy - r.dist * Math.sin(r.pitch), r.cz + r.dist * Math.cos(r.yaw) * cp];
}

/** World point → camera space (x right, y up, z = distance in front of the camera, > 0). */
export function toCameraSpace(p: Vec3, r: Rig): Vec3 {
  const [px, py, pz] = rigPosition(r);
  let x = p[0] - px, y = p[1] - py, z = p[2] - pz;
  // inverse of Ry(yaw)·Rx(pitch)·Rz(roll): Rz(−roll)·Rx(−pitch)·Ry(−yaw)
  let c = Math.cos(-r.yaw), s = Math.sin(-r.yaw);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-r.pitch); s = Math.sin(-r.pitch);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(-r.roll); s = Math.sin(-r.roll);
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x, y, -z];
}

/** World point → normalised screen coords (−1..1 inside the frame), or null behind the camera. */
export function project(p: Vec3, r: Rig, lens: Lens): [number, number] | null {
  const [x, y, d] = toCameraSpace(p, r);
  if (d <= 1e-6) return null;
  const t = tanHalf(lens.fovDeg + r.fov);
  return [x / (d * t * lens.aspect), y / (d * t)];
}

export interface BoxFraming {
  /** share of the screen height the box fills (when height-limited) */
  fill: number;
  /** most share of the screen width (default MAX_WIDTH) */
  maxWidth?: number;
  /** 0..1 how much the camera rolls with the word's in-plane rotation (1 = the word reads level) */
  rollMatch?: number;
  /** 0..1 how much the camera turns to face a turned / tilted word (1 = head-on) */
  face?: number;
  /** extra roll (dutch angle), radians */
  dutch?: number;
  minDist?: number;
  maxDist?: number;
}

/** Frame one box (word or letter): centred, filling `fill` of the height, never wider than `maxWidth`. */
export function frameBox(box: FocusBox, lens: Lens, o: BoxFraming, out: Rig = restRig(1)): Rig {
  const face = o.face ?? 1;
  // the word's orientation as camera angles (head-on = camera axes = word axes)
  const head = eulerXYZtoYXZ(box.rotX, box.rotY, box.rotZ);
  const roll = head.roll * (o.rollMatch ?? 1) + (o.dutch ?? 0);
  const res = head.roll - roll; // in-plane angle the word keeps on screen
  const c = Math.abs(Math.cos(res)), s = Math.abs(Math.sin(res));
  // facing residual foreshortens; perspective of a turned box can make the near edge bigger:
  // account for it conservatively with 1 / cos of the residual turn
  const turn = Math.max(Math.abs(head.yaw * (1 - face)), Math.abs(head.pitch * (1 - face)));
  const persp = 1 / Math.max(0.5, Math.cos(turn));
  const W = (box.width * c + box.height * s) * persp;
  const H = (box.width * s + box.height * c) * persp;
  // the fill is measured on the capitals when known (what reads as the word's size); the full
  // ascender → descender box must still fit MAX_HEIGHT
  const cap = box.capHeight !== undefined ? (box.width * s + box.capHeight * c) * persp : H;
  const t = tanHalf(lens.fovDeg);
  const maxW = o.maxWidth ?? MAX_WIDTH;
  let dist = Math.max(cap / (2 * t * o.fill), H / (2 * t * MAX_HEIGHT), W / (2 * t * lens.aspect * maxW), o.minDist ?? MIN_DIST);
  if (o.maxDist) dist = Math.min(dist, o.maxDist);
  out.cx = box.x; out.cy = box.y; out.cz = box.z;
  out.dist = dist;
  out.yaw = head.yaw * face;
  out.pitch = head.pitch * face;
  out.roll = roll;
  out.fov = 0;
  out.blurX = out.blurY = out.blurZoom = 0;
  return out;
}

export interface LineFraming {
  roll?: number;
  /** shares of the half-screen (x, y) everything must stay inside */
  margin?: [number, number];
  minDist?: number;
  maxDist?: number;
}

/**
 * Frame a set of boxes head-on (yaw = pitch = 0, given roll): exact for perspective — every
 * corner of every box lands inside the margins. Closed form: with the look-at centre fixed,
 * the camera must be behind every point p by at least |dx| / (mx·t·a) and |dy| / (my·t).
 */
export function frameBoxes(boxes: readonly FocusBox[], lens: Lens, o: LineFraming = {}, out: Rig = restRig(1)): Rig {
  const roll = o.roll ?? 0;
  const [mx, my] = o.margin ?? LINE_MARGIN;
  const t = tanHalf(lens.fovDeg);
  const cr = Math.cos(-roll), sr = Math.sin(-roll);
  const pts = boxes.flatMap((b) => boxCorners(b)).map(([x, y, z]) => [x * cr - y * sr, x * sr + y * cr, z] as Vec3);
  if (pts.length === 0) return copyRig(restRig(o.minDist ?? MIN_DIST), out);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, zs = 0;
  for (const [x, y, z] of pts) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); zs += z;
  }
  const ux = (x0 + x1) / 2, uy = (y0 + y1) / 2;
  const cz = zs / pts.length;
  let camZ = -Infinity;
  for (const [x, y, z] of pts) {
    camZ = Math.max(camZ, z + Math.max(Math.abs(x - ux) / (mx * t * lens.aspect), Math.abs(y - uy) / (my * t)));
  }
  let dist = Math.max(camZ - cz, o.minDist ?? MIN_DIST);
  // a point in front of the look-at plane must also stay in front of the near plane
  for (const [, , z] of pts) dist = Math.max(dist, z - cz + 20);
  if (o.maxDist) dist = Math.min(dist, o.maxDist);
  // centre back into world space (un-roll)
  const c2 = Math.cos(roll), s2 = Math.sin(roll);
  out.cx = ux * c2 - uy * s2;
  out.cy = ux * s2 + uy * c2;
  out.cz = cz;
  out.dist = dist;
  out.yaw = 0; out.pitch = 0; out.roll = roll; out.fov = 0;
  out.blurX = out.blurY = out.blurZoom = 0;
  return out;
}

/**
 * Re-express an orientation given as three's Euler 'XYZ' (Rx·Ry·Rz, how layouts rotate words)
 * as the camera's 'YXZ' angles (Ry(yaw)·Rx(pitch)·Rz(roll)): same rotation matrix.
 */
export function eulerXYZtoYXZ(rx: number, ry: number, rz: number): { yaw: number; pitch: number; roll: number } {
  if (rx === 0 && ry === 0) return { yaw: 0, pitch: 0, roll: rz };
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // M = Rx·Ry·Rz
  const m02 = sy;
  const m10 = cx * sz + sx * sy * cz;
  const m11 = cx * cz - sx * sy * sz;
  const m12 = -sx * cy;
  const m22 = cx * cy;
  // YXZ: m12 = −sin(pitch), m02 = sin(yaw)·cos(pitch), m22 = cos(yaw)·cos(pitch), m10 = cos(pitch)·sin(roll), m11 = cos(pitch)·cos(roll)
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m12)));
  return { yaw: Math.atan2(m02, m22), pitch, roll: Math.atan2(m10, m11) };
}

/** Wrap an angle difference to (−π, π]. */
export function wrapAngle(a: number): number {
  const t = Math.PI * 2;
  return a - t * Math.floor((a + Math.PI) / t);
}
