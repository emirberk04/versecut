// Band pilot — pose of each member as a pure function of the musical clock (no three.js).
// Angles in radians, written "symmetric": for both arms `sz` > 0 = away from the body, `sy` > 0 =
// turned inward; `sx` < 0 = raised forward; `elbow` > 0 = forearm bent forward/up. The rig
// mirrors the right side. Legs: `hip` < 0 = thigh forward, `knee` > 0 = shin back.
import { BEATS_PER_BAR, crashAt, strike, type BandClock, type BandSection } from './clock';

export type MemberId = 'drums' | 'bass' | 'keys' | 'guitar';
export const MEMBERS: readonly MemberId[] = ['drums', 'bass', 'keys', 'guitar'];

export interface ArmPose { sx: number; sy: number; sz: number; elbow: number; wrist: number }
export interface LegPose { hip: number; knee: number }

export interface Pose {
  /** vertical bob of the hips (m) */
  bob: number;
  yaw: number;
  /** spine pitch, + = leaning forward */
  lean: number;
  roll: number;
  /** head pitch, + = nodding down */
  nod: number;
  headYaw: number;
  headTilt: number;
  armL: ArmPose;
  armR: ArmPose;
  legL: LegPose;
  legR: LegPose;
  /** instrument channels (only the member's own are used) */
  inst: {
    /** stick pitch (tip down +) */
    stickL: number;
    stickR: number;
    kick: number;
    snare: number;
    hat: number;
    crash: number;
    /** right foot on the kick pedal: 0 = pressed, 1 = up */
    pedal: number;
    /** 0..1 fretting hand along the neck */
    fret: number;
    /** strum hand −1 (up) .. 1 (down) */
    strum: number;
    /** string vibration 0..1 */
    ring: number;
    keyL: number;
    keyR: number;
  };
}

export interface PoseInput {
  clock: BandClock;
  time: number;
  /** 0..1 how hard the band plays now (section × energy) */
  intensity: number;
  sections: readonly BandSection[];
  /** per-song seed (small personal variations) */
  seed: number;
}

const arm = (sx: number, sy: number, sz: number, elbow: number, wrist = 0): ArmPose => ({ sx, sy, sz, elbow, wrist });
const leg = (hip: number, knee: number): LegPose => ({ hip, knee });
const frac = (x: number) => x - Math.floor(x);
const TAU = Math.PI * 2;

function hash(n: number, seed: number): number {
  let h = (Math.imul(n | 0, 0x9e3779b1) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function basePose(): Pose {
  return {
    bob: 0, yaw: 0, lean: 0, roll: 0, nod: 0, headYaw: 0, headTilt: 0,
    armL: arm(0, 0, 0.12, 0.2), armR: arm(0, 0, 0.12, 0.2),
    legL: leg(0, 0), legR: leg(0, 0),
    inst: { stickL: 0, stickR: 0, kick: 0, snare: 0, hat: 0, crash: 0, pedal: 1, fret: 0.3, strum: 0, ring: 0, keyL: 0, keyR: 0 },
  };
}

/** amplitude of the groove: full with a live grid, a gentle idle sway without */
const grooveAmp = (inp: PoseInput) => (inp.clock.locked ? 0.45 + 0.55 * inp.intensity : 0.3);

/** head nod: down on every beat (smooth), `lag` beats behind it (each member has its own feel) */
const nodOn = (b: number, lag: number) => 0.5 + 0.5 * Math.cos(TAU * (b - lag));

// ---- drummer ------------------------------------------------------------------------------

/** Drum pattern of the pilot: kick on 1 & 3, snare on 2 & 4, hats on 8ths (quarters when calm). */
export function drumHits(inp: PoseInput) {
  const { clock, intensity } = inp;
  const b = clock.b;
  const kick = strike(b, 2, 0);
  // busier kick in the big parts: an extra on the "and" of 3
  const kickExtra = intensity > 0.75 && clock.locked ? strike(b, 4, 2.5) : null;
  const snare = strike(b, 2, 1);
  const hat = strike(b, intensity > 0.5 ? 0.5 : 1, 0);
  const crash = crashAt(clock, inp.time, inp.sections);
  return { kick, kickExtra, snare, hat, crash };
}

export function drummerPose(inp: PoseInput): Pose {
  const p = basePose();
  const a = grooveAmp(inp);
  const { b } = inp.clock;
  const h = drumHits(inp);
  // seated: thighs forward, shins down
  p.legL = leg(-1.45, 1.35);
  p.legR = leg(-1.45, 1.35);
  const kickLift = Math.min(h.kick.lift, h.kickExtra ? Math.max(h.kickExtra.lift, 0.35) : 1);
  p.inst.pedal = kickLift;
  p.legR.hip -= 0.12 * kickLift * a;
  p.legR.knee += 0.05 * kickLift * a;
  // left hand: snare (crossed under the right on the hat)
  const sl = h.snare.lift * a;
  p.armL = arm(-0.4 - 0.3 * sl, 0.35, 0.28, 1.2 + 0.25 * sl, 0);
  p.inst.stickL = 0.05 - 0.95 * sl;
  // right hand: hats, or the crash for a bar-one crash
  const hl = h.hat.lift * a * 0.8;
  const crashing = h.crash.impact > 0.02 ? 1 - h.crash.lift : 0;
  p.armR = arm(-0.5 - 0.25 * hl - 0.75 * crashing, 0.4 - 0.3 * crashing, 0.22 + 0.45 * crashing, 1.15 + 0.15 * hl - 0.15 * crashing, 0);
  p.inst.stickR = 0.05 - 0.8 * hl - 0.4 * crashing;
  p.inst.kick = Math.max(h.kick.impact, h.kickExtra?.impact ?? 0) * a;
  p.inst.snare = h.snare.impact * a;
  p.inst.hat = h.hat.impact * a;
  p.inst.crash = h.crash.impact;
  // body: the drummer drives the whole groove — strongest nod, lean into the snare
  p.nod = 0.06 + 0.2 * a * nodOn(b, 0.06);
  p.lean = 0.12 + 0.06 * a * (1 - h.snare.lift);
  p.bob = -0.025 * a * (1 - h.kick.lift);
  p.yaw = 0.05 * Math.sin((TAU * b) / 4) * a;
  p.headTilt = 0.06 * Math.sin((TAU * b) / 8);
  return p;
}

// ---- bassist ------------------------------------------------------------------------------

export function bassPose(inp: PoseInput): Pose {
  const p = basePose();
  const a = grooveAmp(inp);
  const { b, bar } = inp.clock;
  // plucks: 8ths when it drives, quarters when calm
  const pl = strike(b, inp.intensity > 0.6 ? 0.5 : 1, 0);
  // fretting hand changes position on every bar (root of a "chord change"), quick slide
  const pos = (n: number) => [0.18, 0.42, 0.3, 0.62][Math.floor(hash(n, inp.seed ^ 0xb455) * 4)];
  const into = Math.min(1, frac(b / BEATS_PER_BAR) * BEATS_PER_BAR * 4); // slide over ¼ beat
  p.inst.fret = pos(bar - 1) + (pos(bar) - pos(bar - 1)) * (into * into * (3 - 2 * into));
  // right arm down to the strings, fingers pluck
  p.armR = arm(-0.35, 0.55, 0.12, 1.25 + 0.15 * pl.lift * a, -0.2 + 0.25 * pl.lift);
  // left arm out along the neck (further out for higher positions... lower notes)
  p.armL = arm(-0.75 - 0.15 * p.inst.fret, 0.1, 0.95 - 0.45 * p.inst.fret, 0.75 + 0.5 * p.inst.fret, 0.2);
  p.inst.ring = pl.impact * a;
  // body: knee bounce on the beat, cool lean back in the big parts
  const down = nodOn(b, 0.12);
  p.bob = -0.04 * a * down;
  p.legL = leg(-0.12 * a * down, 0.25 * a * down);
  p.legR = leg(-0.05 * a * down, 0.18 * a * down);
  p.lean = -0.06 * inp.intensity + 0.04 * a * down;
  p.nod = 0.03 + 0.12 * a * down;
  p.headYaw = -0.25; // looks towards the drummer / guitarist
  p.headTilt = -0.05;
  p.yaw = 0.06 * Math.sin((TAU * (b - 0.3)) / 2) * a;
  return p;
}

// ---- keys ---------------------------------------------------------------------------------

export function keysPose(inp: PoseInput): Pose {
  const p = basePose();
  const a = grooveAmp(inp);
  const { b } = inp.clock;
  // left hand: chords on 1 and 3; right: stabs on every beat (8ths when it drives)
  const lh = strike(b, 2, 0);
  const rh = strike(b, inp.intensity > 0.7 ? 0.5 : 1, 0);
  const l = lh.lift * a;
  const r = rh.lift * a;
  p.armL = arm(-0.62 - 0.22 * l, 0.42, 0.22, 1.15 + 0.15 * l, -0.25 - 0.2 * l);
  p.armR = arm(-0.62 - 0.25 * r, 0.42, 0.22, 1.15 + 0.15 * r, -0.25 - 0.25 * r);
  p.inst.keyL = lh.impact * a;
  p.inst.keyR = rh.impact * a;
  // the keys player sways side to side over two beats, nods on the off-beat (own feel)
  p.roll = 0.07 * Math.sin((TAU * b) / 2) * a;
  p.yaw = 0.04 * Math.sin((TAU * b) / 4);
  p.lean = 0.16;
  p.nod = 0.08 + 0.12 * a * nodOn(b, 0.5);
  p.headTilt = 0.1 * Math.sin((TAU * b) / 2 + 0.6) * a;
  p.bob = -0.02 * a * nodOn(b, 0.5);
  return p;
}

// ---- guitarist ----------------------------------------------------------------------------

export function guitarPose(inp: PoseInput): Pose {
  const p = basePose();
  const a = grooveAmp(inp);
  const { b, bar } = inp.clock;
  const eighths = inp.intensity > 0.5;
  // down on the beat, up on the "and": −sin crosses the strings moving down on every beat
  const s = -Math.sin(TAU * b * (eighths ? 1 : 0.5));
  p.inst.strum = s * (0.5 + 0.5 * a);
  p.inst.ring = Math.max(0, Math.abs(Math.cos(TAU * b * (eighths ? 1 : 0.5)))) * a * 0.6;
  // strum arm crosses the body to the guitar body
  p.armR = arm(-0.35 - 0.22 * p.inst.strum, 0.75, 0.18, 1.45 + 0.2 * p.inst.strum, 0.2 * p.inst.strum);
  const pos = (n: number) => [0.25, 0.5, 0.35, 0.55][Math.floor(hash(n, inp.seed ^ 0x6ea7) * 4)];
  const into = Math.min(1, frac(b / BEATS_PER_BAR) * BEATS_PER_BAR * 4);
  p.inst.fret = pos(bar - 1) + (pos(bar) - pos(bar - 1)) * (into * into * (3 - 2 * into));
  p.armL = arm(-0.85 - 0.2 * p.inst.fret, 0.05, 0.85 - 0.4 * p.inst.fret, 0.7 + 0.55 * p.inst.fret, 0.25);
  // stance wide, big body nod; on a bar-one crash: head back, guitar up
  const crash = crashAt(inp.clock, inp.time, inp.sections);
  const lift = crash.impact;
  const down = nodOn(b, 0.04);
  p.legL = leg(-0.18, 0.08 + 0.18 * a * down);
  p.legR = leg(0.16, 0.08 + 0.12 * a * down);
  p.bob = -0.05 * a * down;
  p.lean = 0.1 + 0.08 * a * down - 0.3 * lift;
  p.nod = 0.04 + 0.22 * a * down - 0.45 * lift;
  p.yaw = 0.15 + 0.06 * Math.sin((TAU * b) / 4) * a;
  p.headTilt = 0.08 * Math.sin((TAU * b) / 4);
  p.roll = -0.12 * lift;
  return p;
}

export function memberPose(id: MemberId, inp: PoseInput): Pose {
  switch (id) {
    case 'drums': return drummerPose(inp);
    case 'bass': return bassPose(inp);
    case 'keys': return keysPose(inp);
    case 'guitar': return guitarPose(inp);
  }
}
