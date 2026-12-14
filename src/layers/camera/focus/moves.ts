// The Stage 3b focus moves (camera / text cooperation). See ./types.ts for the contract.
import { mixSeed } from '../../../plan/PlanBuilder';
import { rng } from '../../../plan/seed';
import { easeInOutSine, easeOutBack, easeOutCubic, smoothstep } from '../moves/ease';
import { DEG, clamp01 } from '../moves/types';
import { noise1 } from '../noise';
import { copyRig, lerpRig, tanHalf, visibleHeight, type Lens, type Rig } from '../framing';
import { speedRamp, speedRampVelocity } from './ramp';
import { springSettleSec, type SpringParams } from './spring';
import type { FocusMoveMeta, SpringFocusMove, TimedFocusMove } from './types';

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wordFill = (i: number) => 0.3 + 0.12 * clamp01(i);

/** world-space travel → screen-space direction in the `from` camera (un-rolled) */
function screenDir(from: Rig, to: Rig): [number, number, number] {
  const dx = to.cx - from.cx, dy = to.cy - from.cy, dz = to.cz - from.cz;
  const c = Math.cos(-from.roll), s = Math.sin(-from.roll);
  const sx = dx * c - dy * s, sy = dx * s + dy * c;
  return [sx, sy, Math.hypot(dx, dy, dz)];
}

/** Motion blur of a rig travelling from → to with ramp velocity `v` (per unit progress) over `duration` s. */
function travelBlur(out: Rig, from: Rig, to: Rig, v: number, duration: number, lens: Lens, k = 0.06): void {
  const [sx, sy, len] = screenDir(from, to);
  const vh = visibleHeight(out.dist, lens);
  if (len > 1e-6 && duration > 0) {
    const speed = (len * v) / duration / Math.max(1, vh); // screens per second
    const blur = Math.min(0.85, speed * k);
    const sl = Math.hypot(sx, sy) || 1;
    out.blurX = (sx / sl) * blur * (Math.hypot(sx, sy) / len);
    out.blurY = (sy / sl) * blur * (Math.hypot(sx, sy) / len);
  }
  const dz = Math.abs(Math.log(Math.max(1e-3, to.dist) / Math.max(1e-3, from.dist)));
  if (duration > 0) out.blurZoom = Math.min(0.6, ((dz * v) / duration) * 0.08);
}

// ---- track: the operator following the singer ----------------------------------------------

/**
 * Track anticipation: the camera is a spring and needs time to frame a new word, so the focus
 * switches to the next word / phrase this long before it is sung — the spring's settle time
 * (to TRACK_SETTLE_RESIDUAL of the move) at a conservative song energy (a livelier song's
 * stiffer spring then lands a little early, never late) — capped by the caller at
 * TRACK_ANTICIPATE_GAP_SHARE of the time since the previous word's onset.
 */
export const TRACK_SETTLE_RESIDUAL = 0.1;
export const TRACK_SETTLE_ENERGY = 0.35;
export const TRACK_ANTICIPATE_GAP_SHARE = 0.7;

/** seconds the track spring of a cue intensity needs to frame a new target */
export function trackSettleSec(intensity: number): number {
  return springSettleSec(trackSpring(intensity, TRACK_SETTLE_ENERGY), TRACK_SETTLE_RESIDUAL);
}

/** spring of the track follow for a cue intensity (tightness) and the song energy */
export function trackSpring(intensity: number, energy: number): SpringParams {
  const i = clamp01(intensity);
  return { omega: (5 + 7 * i) * (0.8 + 0.4 * clamp01(energy)), zeta: 0.72 + 0.2 * (1 - i) };
}

export const track: SpringFocusMove = {
  type: 'spring',
  spring(cue, energy) {
    return trackSpring(cue.intensity, energy);
  },
  dutch(cue, wordIndex) {
    const r = rng(mixSeed(cue.seed >>> 0, wordIndex + 1))();
    return (r * 2 - 1) * (1 + 3 * clamp01(cue.intensity)) * DEG;
  },
};
export const trackMeta: FocusMoveMeta = {
  label: 'Takip (track)', kind: 'continuous', defaultBeats: 8, priority: 1, fill: wordFill,
  bestFor: ['verse', 'chorus', 'bridge'], energy: [0, 1], isBig: false,
};

// ---- fly-to: speed-ramped travel between words in 3D -------------------------------------

/** most bank (roll into the turn) at intensity 0 / 1 */
export const FLY_BANK: [number, number] = [4 * DEG, 12 * DEG];

export const flyTo: TimedFocusMove = {
  type: 'timed',
  apply(from, to, cue, ctx, out) {
    const p = clamp01(cue.progress);
    if (p >= 1) { copyRig(to, out); return; }
    const e = speedRamp(p);
    lerpRig(from, to, e, out);
    const [sx, , len] = screenDir(from, to);
    const i = clamp01(cue.intensity);
    const bend = Math.sin(Math.PI * e);
    // pull out a little mid-flight (more for long hops) so the travel reads as travel
    const bulge = Math.min(0.6, len / Math.max(1, from.dist + to.dist)) * (0.5 + 0.5 * i);
    out.dist *= 1 + bulge * bend;
    // bank into the turn
    const dir = Math.abs(sx) > 1e-6 ? Math.sign(sx) : (cue.sign < 0 ? -1 : 1);
    out.roll += dir * (FLY_BANK[0] + (FLY_BANK[1] - FLY_BANK[0]) * i) * bend;
    travelBlur(out, from, to, speedRampVelocity(p), cue.duration, ctx.lens);
  },
};
export const flyToMeta: FocusMoveMeta = {
  label: 'Kelimeye uçuş (fly-to)', kind: 'accent', defaultBeats: 1, priority: 2, fill: wordFill,
  bestFor: ['chorus', 'bridge', 'verse'], energy: [0.2, 1], isBig: false,
};

// ---- reveal: pull out to the whole line ----------------------------------------------------

export const reveal: TimedFocusMove = {
  type: 'timed',
  apply(from, to, cue, ctx, out) {
    const p = clamp01(cue.progress);
    if (p >= 1) { copyRig(to, out); return; }
    const e = speedRamp(p);
    lerpRig(from, to, e, out);
    const i = clamp01(cue.intensity);
    const dir = cue.sign < 0 ? -1 : 1;
    // a little swing of the frame while it pulls out
    out.roll += dir * (1.5 + 3 * i) * DEG * Math.sin(Math.PI * e);
    // world turn (big reveals): turn by rollDeg with the ramp, return during the slow tail so
    // the revealed line ends level (readability first)
    const turn = cue.rollDeg;
    if (turn) {
      const back = easeInOutSine(clamp01((p - 0.5) / 0.5));
      out.roll += dir * turn * DEG * e * (1 - back);
    }
    travelBlur(out, from, to, speedRampVelocity(p), cue.duration, ctx.lens, 0.04);
  },
};
export const revealMeta: FocusMoveMeta = {
  label: 'Satırı göster (reveal)', kind: 'accent', defaultBeats: 2, priority: 5, fill: wordFill,
  bestFor: ['verse', 'chorus', 'bridge', 'outro'], energy: [0, 1], isBig: false,
};

// ---- hold-push: slow dolly in on a held word (+ dolly zoom), release snap ------------------

export const HOLD_PUSH: [number, number] = [0.1, 0.25];

export const holdPush: TimedFocusMove = {
  type: 'timed',
  apply(from, to, cue, ctx, out) {
    const p = clamp01(cue.progress);
    if (p >= 1) { copyRig(to, out); return; }
    lerpRig(from, to, easeOutCubic(clamp01(p / 0.25)), out);
    const i = clamp01(cue.intensity);
    const push = HOLD_PUSH[0] + (HOLD_PUSH[1] - HOLD_PUSH[0]) * i;
    const r = clamp01((p - 0.88) / 0.12);
    const amt = easeInOutSine(clamp01((p - 0.05) / 0.83)) * (1 - (r > 0 ? easeOutBack(r, 1.6) : 0));
    out.dist *= 1 - push * amt;
    if (i > 0.6) {
      // dolly zoom: widen the lens while dollying in (60 % compensation → the word still grows a bit)
      const k = ((i - 0.6) / 0.4) * 0.6;
      const f = ctx.lens.fovDeg;
      const t = tanHalf(f) * (1 + k * (1 / (1 - push * amt) - 1));
      out.fov += Math.min(12, (2 * Math.atan(t) * 180) / Math.PI - f);
    }
    out.blurZoom = 0.35 * i * Math.sin(Math.PI * r);
  },
};
export const holdPushMeta: FocusMoveMeta = {
  label: 'Uzatmada itme (hold-push)', kind: 'continuous', defaultBeats: 2, priority: 3, fill: () => 0.34,
  // the dolly (up to +33 % magnification) must not push the (stretching) word out of frame
  maxWidth: 0.56,
  bestFor: ['verse', 'chorus', 'bridge', 'outro'], energy: [0, 1], isBig: false,
};

// ---- hold-orbit: slow orbit around a held word ----------------------------------------------

/** orbit angle at intensity 0 / 1 — capped well before the flat text turns edge-on */
export const ORBIT_DEG: [number, number] = [18, 30];

export const holdOrbit: TimedFocusMove = {
  type: 'timed',
  apply(from, to, cue, _ctx, out) {
    const p = clamp01(cue.progress);
    if (p >= 1) { copyRig(to, out); return; }
    lerpRig(from, to, easeOutCubic(clamp01(p / 0.25)), out);
    const i = clamp01(cue.intensity);
    const a = (ORBIT_DEG[0] + (ORBIT_DEG[1] - ORBIT_DEG[0]) * i) * DEG;
    const env = easeInOutSine(clamp01(p / 0.85)) * (1 - easeInOutCubic(clamp01((p - 0.85) / 0.15)));
    out.yaw += (cue.sign < 0 ? -1 : 1) * a * env;
    out.pitch += 2.5 * DEG * Math.sin(Math.PI * env) * (cue.seed % 2 ? 1 : -1);
    out.dist *= 1 - 0.06 * env;
  },
};
export const holdOrbitMeta: FocusMoveMeta = {
  label: 'Yörünge (hold-orbit)', kind: 'continuous', defaultBeats: 3, priority: 3, fill: () => 0.34, maxWidth: 0.66,
  bestFor: ['chorus', 'bridge', 'outro'], energy: [0, 1], isBig: false,
};

// ---- letter-snap: snap-frame each letter of a spelled word ---------------------------------

export const LETTER_SNAP_SEC = 0.09;

export const letterSnap: TimedFocusMove = {
  type: 'timed',
  apply(from, to, cue, ctx, out) {
    const p = clamp01(cue.progress);
    if (p >= 1) { copyRig(to, out); return; }
    const local = Math.max(0, ctx.time - ctx.since);
    const snap = Math.max(0.03, Math.min(LETTER_SNAP_SEC, 0.4 * cue.duration));
    const q = clamp01(local / snap);
    lerpRig(from, to, easeOutExpo(q), out);
    // micro shake after the hit, gone before the cue ends
    const i = clamp01(cue.intensity);
    const env = smoothstep(0, 0.02, local) * (1 - clamp01(local / 0.35)) ** 3 * (1 - smoothstep(0.85, 1, p));
    const vh = visibleHeight(out.dist, ctx.lens);
    const s = cue.seed + Math.round(ctx.since * 100);
    out.cx += env * vh * 0.012 * (0.5 + i) * noise1(local * 32, s);
    out.cy += env * vh * 0.012 * (0.5 + i) * noise1(local * 32 + 17.3, s + 1);
    out.roll += env * 0.8 * DEG * noise1(local * 25 + 41.1, s + 2);
    if (q < 1) {
      const [sx, sy, len] = screenDir(from, to);
      const b = Math.min(0.7, (len / Math.max(1, vh)) * 0.5) * Math.sin(Math.PI * q);
      const sl = Math.hypot(sx, sy) || 1;
      out.blurX = (sx / sl) * b;
      out.blurY = (sy / sl) * b;
    }
  },
};
export const letterSnapMeta: FocusMoveMeta = {
  label: 'Harf harf kadraj (letter-snap)', kind: 'accent', defaultBeats: 0.5, priority: 4, fill: () => 0.45,
  bestFor: ['verse', 'chorus', 'bridge'], energy: [0, 1], isBig: false,
};
