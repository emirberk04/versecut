// Damped spring for the camera rig (the operator following the singer). Pure step function;
// the CameraLayer keeps the state and snaps it on seeks (frame.jumped).
import { type Rig } from '../framing';

export interface SpringParams {
  /** angular frequency, rad/s (higher = tighter follow) */
  omega: number;
  /** damping ratio: 1 = critically damped, < 1 = a little overshoot */
  zeta: number;
}

/** Rig channels the spring moves (distance in log space). */
export const RIG_CHANNELS = 8;

export function rigToVec(r: Rig, out: number[] = new Array(RIG_CHANNELS)): number[] {
  out[0] = r.cx; out[1] = r.cy; out[2] = r.cz; out[3] = Math.log(Math.max(1e-3, r.dist));
  out[4] = r.yaw; out[5] = r.pitch; out[6] = r.roll; out[7] = r.fov;
  return out;
}

export function vecToRig(v: readonly number[], out: Rig): Rig {
  out.cx = v[0]; out.cy = v[1]; out.cz = v[2]; out.dist = Math.exp(v[3]);
  out.yaw = v[4]; out.pitch = v[5]; out.roll = v[6]; out.fov = v[7];
  return out;
}

const MAX_STEP = 1 / 240;

/** Advance x / v towards target by dt seconds (semi-implicit Euler, sub-stepped). */
export function stepSpring(x: number[], v: number[], target: readonly number[], p: SpringParams, dt: number): void {
  if (!(dt > 0)) return;
  const n = Math.ceil(dt / MAX_STEP);
  const h = dt / n;
  const k = p.omega * p.omega;
  const c = 2 * p.zeta * p.omega;
  for (let s = 0; s < n; s++) {
    for (let i = 0; i < x.length; i++) {
      v[i] += (k * (target[i] - x[i]) - c * v[i]) * h;
      x[i] += v[i] * h;
    }
  }
}

/**
 * Seconds a spring at rest needs to cover (1 − residual) of a step towards a new target — the
 * time the camera needs to frame a new word. Independent of the step size (linear spring).
 * Memoised (the camera schedule asks for a handful of parameter sets).
 */
export function springSettleSec(p: SpringParams, residual = 0.1): number {
  const key = `${p.omega.toFixed(4)}|${p.zeta.toFixed(4)}|${residual}`;
  const hit = settleCache.get(key);
  if (hit !== undefined) return hit;
  const x = [0], v = [0], target = [1];
  const h = 1 / 480;
  let t = 0;
  while (t < 5 && 1 - x[0] > residual) { stepSpring(x, v, target, p, h); t += h; }
  settleCache.set(key, t);
  return t;
}
const settleCache = new Map<string, number>();
