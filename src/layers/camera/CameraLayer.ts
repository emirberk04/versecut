// Camera layer.
//
// Stage 3: rest camera (z = 0 plane exactly STAGE_HEIGHT tall) + the Director's additive camera
// cues (frame.camera: zoom-punch, push-in, crash-zoom, whip-pan, roll…) + always-on handheld +
// trauma² shake, composed additively and capped (compose.ts). Publishes its motion blur for PostFX.
//
// Stage 3b — camera and text work together. The camera has a RIG (framing.ts: look-at point,
// distance, yaw / pitch / roll, fov) that the additive pose is applied on top of:
//   • focus cues (cue.id registered in ./focus — track, fly-to, reveal, hold-push, hold-orbit,
//     letter-snap) say what to frame (cue.focus: word / letter / line). The target is resolved
//     through the TextLayer's published word boxes (src/layers/shared/focus.ts; the Stage
//     updates this layer after the TextLayer, so the boxes are this frame's);
//   • the highest-priority active focus cue drives the rig: timed moves are pure functions from
//     the rig captured when they became active to the target; 'track' (and the idle state) is a
//     damped spring towards the target;
//   • without focus cues the rig rests (static lines) or keeps the whole line framed
//     (track / journey lines whose words do not fit the screen);
//   • when a line is in track / journey mode (or `&cammode=` forces one) and the Director sent
//     no focus cue for it, the cues are synthesised here (./focus/synth.ts).
// Seek-safe: on frame.jumped the spring snaps to its target and timed moves start from an
// origin derived from the focus (previous word / letter), not from the stale rig.
// Paused / paused seek (Stage 6 fix): the text layer may publish a line's boxes a frame or more
// after the jump (fonts / glyph layout are async), and while paused the song clock — and so
// frame.dt — stands still, so the old code snapped to whatever resolved on the jump frame (often
// nothing → rest, or a stale target) and then never moved again (springs step by dt = 0; the
// velocity's motion blur stayed on). Now a jump keeps the rig snapping until its target resolves
// (≤ SNAP_RETRY_FRAMES), and while paused the springs settle in wall-clock time, so a paused
// frame always ends up framed exactly as frame N is meant to look.
import { wallNow } from '../../core/clock';
import type { CameraCueState, DirectorFrame, DirectorLine } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { visualInfo } from '../../debug/visualInfo';
import type { Shot } from '../../director/shots';
import { lineCameraMode } from '../shared/cameraMode';
import { getFocusRegistry, type FocusReader, type FocusRegistry } from '../shared/focus';
import { Quaternion, Vector3 } from 'three';
import { resolveVocal } from '../shared/vocalState';
import type { Layer, LayerContext, TrackContext } from '../types';
import { STAGE_HEIGHT } from '../types';
import { CAMERA_CAPS, composeCamera } from './compose';
import { forcedLanguage } from '../../director/cameraCues';
import { liveFlash } from '../../director/flashGovernor';
import { forcedCue } from './forced';
import {
  LETTER_FILL, MIN_DIST, copyRig, frameBox, frameBoxes, restRig, visibleHeight, type Lens, type Rig,
} from './framing';
import { getFocusMove, getFocusMoveMeta, isFocusMove, type SpringFocusMove } from './focus';
import { RIG_CHANNELS, rigToVec, stepSpring, vecToRig, type SpringParams } from './focus/spring';
import { synthFocusCues } from './focus/synth';
import { setCameraMotion } from './motion';
import { seamBetween } from './moves/splitDiopter';
import { zeroPose, type CameraPose } from './moves/types';
import { liveComfort } from '../../stage/comfort';

/** spring of the idle rig (back to rest / to the line framing) */
const IDLE_SPRING: SpringParams = { omega: 3.2, zeta: 1 };
/** farthest the rig may pull back, × the rest distance (far plane is 6×) */
const MAX_DIST_FACTOR = 5;
/** a next-line preview (ghost) is framed calmly: the camera pulls back at most this much for it */
export const GHOST_MAX_PULL = 1.25;

/** what the idle framing is about (the line on screen, or a ghost) */
interface IdleRef { lineIndex: number; mode: 'static' | 'track' | 'journey'; ghost?: boolean; shot?: Shot; cutInDone?: boolean; age?: number }
/** shot sizes (src/director/shots.ts), × the rest distance; a close shot stops where the line fills the frame */
const SHOT_WIDE = 1.3;
const SHOT_CLOSE = 0.66;
/** the biggest letters of a line keep at least this share of the screen height in a wide */
const WIDE_MIN_CAP = 0.075;
/** a held shot creeps in this much over SHOT_CREEP_SEC */
const SHOT_CREEP = 0.05;
const SHOT_CREEP_SEC = 6;
/** in a line told in cuts, the cut lands this long before the word */
const CUT_LEAD = 0.09;
/** frames with a dt above this are treated like a seek (snap) */
const MAX_STEP_SEC = 0.25;
/** after a jump, keep snapping for at most this many frames until the focus target resolves */
export const SNAP_RETRY_FRAMES = 45;
/** wall-clock step used to settle the springs while paused (s, capped) */
const PAUSED_MAX_STEP = 1 / 20;
/**
 * Most a focus move may zoom in over the rest framing (× rest size). Small words (a 2-letter
 * "ON" in a stack) were framed like heroes and came out ~7× magnified; the camera now keeps
 * the line's hierarchy: it never zooms past this, and a word smaller than the line's biggest
 * is framed proportionally smaller (FOCUS_SIZE_KEEP).
 */
const MAX_FOCUS_ZOOM = 2.6;
const MAX_LETTER_ZOOM = 4;
/** package 6A: how long / how fast the camera pose is low-passed after a live style swap */
const SWAP_SMOOTH_SEC = 0.9;
const SWAP_SMOOTH_RATE = 6;
/** fill × (word cap height / line's biggest cap height) ^ this, at least MIN_SIZE_FILL_SHARE */
const FOCUS_SIZE_KEEP = 0.5;
const MIN_SIZE_FILL_SHARE = 0.6;
/** phrase chunk framing (fast passages): share of the screen width / height the phrase may fill */
const PHRASE_MARGIN: [number, number] = [0.84, 0.42];

/** package 11C: a snap zoom may always magnify this much; more only while the line still fits */
const SNAP_FREE_MAG = 1.25;
/** … and the line may come this much closer to the edges than the layout margins */
const SNAP_FIT_SLACK = 1.06;
/** flash governor: share of a word's box that is ink, and the luminance step between ink and ground */
const TEXT_INK_FILL = 0.4;
const TEXT_CONTRAST = 0.8;

interface ActiveTimed {
  key: string;
  from: Rig;
  /** cue progress when it became active (remapped to 0) */
  p0: number;
  since: number;
}

type Vec3 = [number, number, number];

/** v rotated by Ry(yaw)·Rx(pitch)·Rz(roll) (three's 'YXZ' camera order) */
function applyYXZ(v: Vec3, yaw: number, pitch: number, roll: number): Vec3 {
  let [x, y, z] = v;
  let c = Math.cos(roll), s = Math.sin(roll);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(pitch); s = Math.sin(pitch);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(yaw); s = Math.sin(yaw);
  [x, z] = [x * c + z * s, -x * s + z * c];
  return [x, y, z];
}

export class CameraLayer implements Layer {
  readonly id = 'camera';
  private ctx: LayerContext | null = null;
  private baseFov = 40;
  private baseDist = 0;
  private seed = 0;
  private pose = zeroPose();
  private lastFov = NaN;
  private registry: FocusRegistry | null = null;
  /**
   * Stage 6D: the boxes in the frame of the turned world (registry.view(frame.worldRoll)). The rig
   * works in that frame; the final camera is turned by the world roll (Rz(W) · rig).
   */
  private focus: FocusReader | null = null;
  private readonly qWorld = new Quaternion();
  /** world roll of the frame the rig state is expressed in */
  private refRoll = 0;
  private readonly zAxis = new Vector3(0, 0, 1);
  // rig state
  private rig: Rig = restRig(1);
  private x: number[] = new Array(RIG_CHANNELS).fill(0);
  private v: number[] = new Array(RIG_CHANNELS).fill(0);
  private prevX: number[] = new Array(RIG_CHANNELS).fill(0);
  private hasState = false;
  private active: ActiveTimed | null = null;
  private scratch: Rig = restRig(1);
  private target: Rig = restRig(1);
  /** frames left in which the rig keeps snapping (a jump whose target has not resolved yet) */
  private snapPending = 0;
  private lastWall = NaN;
  /** wall clock, seconds (injectable for tests) */
  private readonly wallClock: () => number;

  constructor(wallClock: () => number = () => wallNow() / 1000) {
    this.wallClock = wallClock;
  }

  init(ctx: LayerContext): void {
    this.ctx = ctx;
    this.baseFov = ctx.camera.fov;
    this.baseDist = STAGE_HEIGHT / 2 / Math.tan((this.baseFov * Math.PI) / 360);
    ctx.camera.rotation.order = 'YXZ'; // pan, tilt, then roll around the view axis
    this.registry = getFocusRegistry(ctx.scene);
    this.focus = this.registry;
    this.resetRig();
  }

  onTrackChange(track: TrackContext | null): void {
    this.seed = track?.seed ?? 0;
    this.resetRig();
  }

  /**
   * Package 6A: a live style swap replaces the camera schedule mid-move; for SWAP_SMOOTH_SEC the
   * additive pose follows the new one through a short low-pass instead of jumping.
   */
  setPlan(_plan?: unknown, opts?: { live?: boolean }): void {
    if (opts?.live && this.hasState) this.swapUntil = this.wallClock() + SWAP_SMOOTH_SEC;
  }

  private swapUntil = -Infinity;
  private readonly lastPose: CameraPose = zeroPose();
  private lastPoseWall = NaN;

  private resetRig(): void {
    this.rig = restRig(this.baseDist);
    rigToVec(this.rig, this.x);
    this.v.fill(0);
    this.hasState = false;
    this.active = null;
    this.snapPending = 0;
  }

  private get lens(): Lens {
    return { aspect: this.ctx?.viewport.aspect ?? 16 / 9, fovDeg: this.baseFov };
  }

  update(frame: DirectorFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const cam = ctx.camera;
    // Stage 6D world turns: the rig frames in the world of the line it follows (refRoll) — that
    // line reads level to it — and the lens is turned by the world roll of the moment (worldRoll,
    // eased through a turn): during a turn the new line swings level as the camera rolls.
    const worldRoll = frame.worldRoll ?? 0;
    const refRoll = frame.lines[frame.lines.length - 1]?.worldRoll ?? worldRoll;
    this.focus = this.registry ? this.registry.view(refRoll) : null;
    // the rig's frame turned (a line of another world took over): keep the real camera where it is
    if (refRoll !== this.refRoll) {
      this.rebase(refRoll - this.refRoll);
      this.refRoll = refRoll;
    }
    const ov = getMotionOverrides();
    // (`&cam=still|oner|…` forces a camera LANGUAGE: the Director schedules it, nothing to replace here)
    const forced = forcedLanguage(ov.cam) ? undefined : ov.cam;
    let cues: readonly CameraCueState[] = frame.camera ?? [];
    if (forced) {
      const c = forcedCue(forced, frame.time, frame.beat);
      cues = c ? [c] : [];
    }
    const additive = cues.filter((c) => !isFocusMove(c.id));
    let focusCues = cues.filter((c) => isFocusMove(c.id) && c.focus);
    const line = frame.lines[frame.lines.length - 1] ?? null;
    let synth = false;
    // `&cammode=` is for inspecting a mode: the Director's focus cues (planned for another mode) are replaced
    if (ov.cammode) focusCues = [];
    if (ov.cammode !== 'static' && line && !focusCues.some((c) => c.focus!.lineIndex === line.lineIndex)) {
      const s = synthFocusCues({
        line, mode: lineCameraMode(line), time: frame.time, beatSec: frame.beat.beatSec,
        vocal: (i) => (line.words[i] ? resolveVocal(line.words[i], line.line.words[i], frame.time) : null),
      });
      if (s.length) { focusCues = [...focusCues, ...s]; synth = true; }
    }

    // package 11C: a wide reveal frames everything the block left on screen (see idleFraming)
    this.wideActive = additive.some((c) => c.id === 'wide-reveal');
    const focusInfo = this.driveRig(frame, focusCues, line);

    // handheld: always on, a bit livelier for energetic songs and while the screen breathes
    // (package 6A calm mode: a slow, gentle float only)
    const energy = frame.mood?.energy ?? 0.4;
    const handheld = (0.45 + 0.45 * energy) * (frame.breath ? 1.3 : 1) * (1 - 0.65 * liveComfort.calm);
    const p = composeCamera({
      cues: additive, time: frame.time, beat: frame.beat, trauma: frame.trauma, seed: this.seed, handheld,
      fovDeg: this.baseFov + this.rig.fov, viewWidth: ctx.viewport.width, viewHeight: ctx.viewport.height,
    }, this.pose);
    this.smoothSwap(p);
    this.keepLineInFrame(p, line);

    // additive pose on top of the rig: offsets scale with the rig distance (same look at any framing)
    const r = this.rig;
    const k = r.dist / this.baseDist;
    // Stage 6: arc / boom orbit the position around the look-at point (and keep looking at it)
    const yaw = r.yaw + p.orbitYaw;
    const pitch = r.pitch + p.orbitPitch;
    const right = applyYXZ([1, 0, 0], yaw, pitch, r.roll);
    const up = applyYXZ([0, 1, 0], yaw, pitch, r.roll);
    // a world turn breathes out a little while it rolls (the turn reads as the camera's, not the text's)
    const turnOut = frame.worldTurn !== undefined ? 1 + 0.1 * Math.sin(Math.PI * frame.worldTurn) : 1;
    const dist = (r.dist / (1 + p.zoom)) * turnOut;
    const cx = r.cx + (right[0] * p.x + up[0] * p.y) * k;
    const cy = r.cy + (right[1] * p.x + up[1] * p.y) * k;
    const cz = r.cz + (right[2] * p.x + up[2] * p.y) * k;
    // position from the (orbited) rig orientation only; the additive tilt / pan / roll just turn the lens
    const bp = applyYXZ([0, 0, 1], yaw, pitch, 0);
    cam.position.set(cx + bp[0] * dist, cy + bp[1] * dist, cz + bp[2] * dist);
    cam.rotation.set(pitch + p.rotX, yaw + p.rotY, r.roll + p.roll);
    if (worldRoll !== 0 || refRoll !== 0) {
      this.qWorld.setFromAxisAngle(this.zAxis, refRoll);
      cam.position.applyQuaternion(this.qWorld);
      this.qWorld.setFromAxisAngle(this.zAxis, worldRoll);
      cam.quaternion.premultiply(this.qWorld);
    }
    const fov = Math.max(10, Math.min(80, this.baseFov + r.fov + p.fov));
    if (fov !== this.lastFov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      this.lastFov = fov;
    }
    const clampB = (v: number, lo: number) => Math.max(lo, Math.min(1, v));
    const diopterCue = p.diopter > 0 ? additive.find((c) => c.id === 'split-diopter') ?? null : null;
    const seam = p.diopter > 0 ? this.seamOffset(diopterCue, p.diopterOffset, p.diopterAngle) : null;
    this.observeText(frame);
    setCameraMotion(cam, {
      blurX: clampB(p.blurX + r.blurX, -1), blurY: clampB(p.blurY + r.blurY, -1), blurZoom: clampB(p.blurZoom + r.blurZoom, 0),
      defocus: clampB(p.defocus, 0),
      barrel: p.barrel,
      ...(seam !== null ? { diopter: { amount: p.diopter, angle: p.diopterAngle, offset: seam } } : {}),
      worldYaw: p.worldYaw, worldPitch: p.worldPitch,
      zoom: this.baseDist / dist - 1, cues: [...focusCues.map((c) => c.id), ...additive.map((c) => c.id)],
    });
    if (import.meta.env?.DEV) {
      const all = [...focusCues, ...additive];
      visualInfo.camera = `cam ${all.length ? all.map((c) => `${c.id}${c.big ? '*' : ''} ${c.progress.toFixed(2)}`).join(' + ') : 'handheld'}`
        + `${focusInfo ? ` · ${focusInfo}${synth ? ' (synth)' : ''}` : ''}`
        + ` · zoom ${((this.baseDist / dist - 1) * 100).toFixed(1)}% · roll ${(((r.roll + p.roll) * 180) / Math.PI).toFixed(1)}°`
        + ` · blur ${Math.max(Math.abs(p.blurX + r.blurX), p.blurZoom + r.blurZoom).toFixed(2)}${forced ? ' (forced)' : ''}`
        + `${ov.cammode ? ` · cammode ${ov.cammode}` : ''}`;
    }
  }

  private wideActive = false;
  private seam: { key: string; offset: number | null } | null = null;
  private readonly proj = new Vector3();

  /**
   * Package 11C — no crop (CLAUDE.md "Kırpma yasak"): a move that narrows the lens past the
   * usual cap (snap zoom) magnifies only as far as the line on screen still fits the frame; a
   * long line gets a smaller snap. Moves inside the usual caps are untouched.
   */
  private keepLineInFrame(p: CameraPose, line: DirectorLine | null): void {
    if (p.fov >= -CAMERA_CAPS.fov) return;
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    const base = this.baseFov + this.rig.fov;
    let limit = SNAP_FREE_MAG;
    const fit = line ? this.lineRig(line.lineIndex, this.scratch) : null;
    // lineRig frames the line with the layout margins; the rig is at `dist`: the room left is their ratio
    if (fit && fit.dist > 0) limit = Math.max(limit, (this.rig.dist / fit.dist) * SNAP_FIT_SLACK);
    const mag = (1 + p.zoom) * (half(base) / half(base + p.fov));
    if (mag <= limit) return;
    const lens = Math.max(1, limit / (1 + p.zoom));
    const fov = (Math.atan(half(base) / lens) * 360) / Math.PI - base;
    p.fov = Math.min(-CAMERA_CAPS.fov, Math.max(p.fov, fov));
  }

  /** screen-space bounds (uv) of a published box under the camera of this frame */
  private screenRect(b: { x: number; y: number; z: number; width: number; height: number; rotZ: number }): [number, number, number, number] {
    const cam = this.ctx!.camera;
    const c = Math.cos(b.rotZ) / 2, s = Math.sin(b.rotZ) / 2;
    const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const dx = sx * b.width * c - sy * b.height * s, dy = sx * b.width * s + sy * b.height * c;
      const p = this.proj.set(b.x + dx, b.y + dy, b.z).project(cam);
      const x = p.x * 0.5 + 0.5, y = p.y * 0.5 + 0.5;
      out[0] = Math.min(out[0], x); out[2] = Math.max(out[2], x);
      out[1] = Math.min(out[1], y); out[3] = Math.max(out[3], y);
    }
    return out;
  }

  /**
   * Package 11C, split diopter: where the seam runs. Chosen once per cue: the widest gap between
   * the words on screen near the side the cue asked for — no word is read through the blurred
   * seam. Without a usable gap (a stack, one long word) null: no diopter.
   */
  private seamOffset(cue: CameraCueState | null, wanted: number, angle: number): number | null {
    if (!cue) return wanted;
    const key = `${cue.start.toFixed(3)}|${cue.seed}`;
    if (this.seam?.key === key) return this.seam.offset;
    const words = (this.registry?.all() ?? []).filter((l) => l.onScreen && !l.ghost).flatMap((l) => l.words);
    if (words.length === 0) return null; // not published yet: decide when the line is there
    this.ctx!.camera.updateMatrixWorld();
    const offset = seamBetween(words.map((w) => this.screenRect(w)), wanted, this.ctx!.viewport.aspect, angle);
    this.seam = { key, offset };
    return offset;
  }

  private lastInk = NaN;
  /**
   * Package 11C — flash governor input: how much of the frame the lyric's ink covers, from the
   * published word boxes (visible words, not the ghosts). A large word cut on / off or swapped
   * is a luminance change of a big area; the governor counts it (FlashGovernor.observeText).
   */
  private observeText(frame: DirectorFrame): void {
    const reg = this.registry;
    const vp = this.ctx!.viewport;
    if (!reg) return;
    const vh = visibleHeight(this.rig.dist, this.lens);
    let area = 0;
    for (const l of reg.all()) {
      if (!l.onScreen || l.ghost) continue;
      for (const w of l.words) if (w.visible) area += (w.restWidth ?? w.width) * (w.capHeight ?? w.height * 0.7);
    }
    const ink = Math.min(1, (area / (vh * vh * vp.aspect)) * TEXT_INK_FILL);
    // in the dark nobody sees the words change; the reopen itself is committed by the Director
    if (frame.jumped || (frame.blackout ?? 0) >= 0.5) this.lastInk = NaN;
    liveFlash.observeText(frame.songTime ?? frame.time, ink, TEXT_CONTRAST, frame.jumped || !Number.isFinite(this.lastInk));
    this.lastInk = ink;
  }

  /** package 6A: low-pass the additive pose for a moment after a live plan swap (no camera pop). */
  private smoothSwap(p: CameraPose): void {
    const wall = this.wallClock();
    const dt = Number.isFinite(this.lastPoseWall) ? Math.max(0, Math.min(0.1, wall - this.lastPoseWall)) : 0;
    this.lastPoseWall = wall;
    if (wall < this.swapUntil && dt > 0) {
      const a = 1 - Math.exp(-dt * SWAP_SMOOTH_RATE);
      for (const k of Object.keys(p) as (keyof CameraPose)[]) p[k] = this.lastPose[k] + (p[k] - this.lastPose[k]) * a;
    }
    Object.assign(this.lastPose, p);
  }

  /** Advance the rig for this frame; returns a short debug description of the focus. */
  private driveRig(frame: DirectorFrame, focusCues: CameraCueState[], line: DirectorLine | null): string {
    // the highest priority focus cue drives; ties → the latest start
    let cue: CameraCueState | null = null;
    let best = -Infinity;
    for (const c of focusCues) {
      const pr = getFocusMoveMeta(c.id)!.priority * 1e6 + c.start;
      if (pr > best) { best = pr; cue = c; }
    }
    const cutNow = this.cutTo(frame, cue, line);
    if (cutNow === 'hold') cue = this.cutCue ?? cue;
    const hardSnap = cutNow === 'cut' || frame.jumped || !this.hasState || !(frame.dt >= 0) || frame.dt > MAX_STEP_SEC;
    if (hardSnap) this.snapPending = SNAP_RETRY_FRAMES;
    const snap = hardSnap || this.snapPending > 0;
    const wall = this.wallClock();
    const wallDt = Number.isFinite(this.lastWall) ? Math.max(0, Math.min(PAUSED_MAX_STEP, wall - this.lastWall)) : 0;
    this.lastWall = wall;
    // paused: the song clock stands still, the camera settles in wall-clock time
    const dt = snap ? 0 : !frame.playing ? wallDt : frame.dt;
    for (let i = 0; i < RIG_CHANNELS; i++) this.prevX[i] = this.x[i];

    const move = cue ? getFocusMove(cue.id) : undefined;
    const target = cue ? this.resolveTarget(cue, this.target) : null;
    const told = !!cue && !!line?.shot?.cut && lineCameraMode(line) === 'track' && cue.focus?.lineIndex === line.lineIndex;
    if (told && target && cue!.id !== 'reveal') target.dist *= 1 - SHOT_CREEP * Math.max(0, Math.min(1, (frame.time - cue!.start) / 2));
    let info = '';

    if (cue && move && target && move.type === 'timed' && !(told && cue.id === 'reveal')) {
      const f = cue.focus!;
      const key = `${cue.id}|${cue.start.toFixed(3)}|${f.mode}|${f.lineIndex}|${f.wordIndex}|${f.toWordIndex ?? -1}|${f.letterIndex ?? -1}`;
      if (snap || !this.active || this.active.key !== key) {
        const from = snap ? (this.deriveOrigin(cue) ?? copyRig(target)) : copyRig(this.rig);
        this.active = {
          key, from, p0: snap ? 0 : Math.min(cue.progress, 0.999),
          since: f.since ?? (snap ? cue.start : frame.time),
        };
      }
      const a = this.active;
      const remapped = a.p0 > 0 ? { ...cue, progress: Math.max(0, (cue.progress - a.p0) / (1 - a.p0)) } : cue;
      move.apply(a.from, target, remapped, { time: frame.time, since: a.since, lens: this.lens }, this.scratch);
      this.setRig(this.scratch);
      rigToVec(this.rig, this.x);
      if (dt > 0) for (let i = 0; i < RIG_CHANNELS; i++) this.v[i] = (this.x[i] - this.prevX[i]) / dt;
      else if (snap) this.v.fill(0);
      info = `${cue.id} → ${this.describeFocus(cue)}`;
    } else {
      this.active = null;
      let params = IDLE_SPRING;
      let goal = target;
      if (cue && move && goal && move.type === 'spring') {
        params = (move as SpringFocusMove).spring(cue, frame.mood?.energy ?? 0.5);
        info = `${cue.id} → ${this.describeFocus(cue)}${told ? ' (cuts)' : ''}`;
      } else if (!(told && goal)) {
        goal = this.idleTarget(this.idleRef(line), this.target);
        info = goal.dist !== this.baseDist || goal.cx !== 0 || goal.cy !== 0 ? 'line framing' : '';
      }
      const tv = rigToVec(goal!);
      if (snap || (told && dt > 0 && cutNow === 'none')) {
        for (let i = 0; i < RIG_CHANNELS; i++) this.x[i] = tv[i];
        this.v.fill(0);
      } else {
        stepSpring(this.x, this.v, tv, params, dt);
      }
      vecToRig(this.x, this.rig);
      this.springBlur(this.rig);
    }
    this.clampRig(this.rig);
    rigToVec(this.rig, this.x);
    this.hasState = true;
    // a jump stays "open" until what the rig should frame is known (text boxes published)
    const resolved = cue ? target !== null : !line || !!this.focus?.line(line.lineIndex)?.words.length;
    if (resolved) this.snapPending = 0;
    else if (this.snapPending > 0) this.snapPending--;
    return info;
  }

  private setRig(r: Rig): void {
    copyRig(r, this.rig);
  }

  private springBlur(r: Rig): void {
    const vh = visibleHeight(r.dist, this.lens);
    const c = Math.cos(-r.roll), s = Math.sin(-r.roll);
    const sx = (this.v[0] * c - this.v[1] * s) / vh;
    const sy = (this.v[0] * s + this.v[1] * c) / vh;
    const speed = Math.hypot(sx, sy);
    const b = Math.min(0.5, speed * 0.05);
    r.blurX = speed > 1e-6 ? (sx / speed) * b : 0;
    r.blurY = speed > 1e-6 ? (sy / speed) * b : 0;
    r.blurZoom = Math.min(0.4, Math.abs(this.v[3]) * 0.05);
  }

  private clampRig(r: Rig): void {
    const ok = [r.cx, r.cy, r.cz, r.dist, r.yaw, r.pitch, r.roll, r.fov].every(Number.isFinite);
    if (!ok) { copyRig(restRig(this.baseDist), r); this.v.fill(0); return; }
    // hard floor: no move (push-ins on top of a framing included) magnifies past the letter cap
    r.dist = Math.max(MIN_DIST * 0.8, this.baseDist / MAX_LETTER_ZOOM, Math.min(this.baseDist * MAX_DIST_FACTOR, r.dist));
    r.fov = Math.max(-10, Math.min(14, r.fov));
    // flat text must never be seen edge-on
    r.yaw = Math.max(-0.75, Math.min(0.75, r.yaw));
    r.pitch = Math.max(-0.5, Math.min(0.5, r.pitch));
  }

  // ---- targets ---------------------------------------------------------------------------

  private frameOpts(cue: CameraCueState) {
    const meta = getFocusMoveMeta(cue.id)!;
    let fill = meta.fill(cue.intensity);
    const f = cue.focus;
    const lf = f ? this.focus?.line(f.lineIndex) : null;
    const box = f && lf ? lf.words[f.wordIndex] : null;
    if (box?.capHeight && lf) {
      const biggest = Math.max(...lf.words.map((w) => w.capHeight ?? 0));
      if (biggest > 0) fill *= Math.max(MIN_SIZE_FILL_SHARE, (box.capHeight / biggest) ** FOCUS_SIZE_KEEP);
    }
    // package 6A: the comfort text size also sizes a framed word (never past maxWidth / the screen)
    fill *= liveComfort.textScale;
    return {
      maxDist: this.baseDist * MAX_DIST_FACTOR, minDist: this.baseDist / MAX_FOCUS_ZOOM,
      fill, maxWidth: meta.maxWidth,
    };
  }

  /** Express the rig state in a frame turned by `delta` (positions and velocities turn by −delta). */
  private rebase(delta: number): void {
    const c = Math.cos(-delta), s = Math.sin(-delta);
    const turn = (a: number[] | Rig) => {
      if (Array.isArray(a)) { const x = a[0], y = a[1]; a[0] = x * c - y * s; a[1] = x * s + y * c; }
      else { const x = a.cx, y = a.cy; a.cx = x * c - y * s; a.cy = x * s + y * c; }
    };
    turn(this.rig); turn(this.x); turn(this.v); turn(this.prevX);
    if (this.active) turn(this.active.from);
  }

  /** Resolve cue.focus to a framing rig, or null when the text layer has not published it (yet). */
  private resolveTarget(cue: CameraCueState, out: Rig): Rig | null {
    const f = cue.focus;
    const reg = this.focus;
    if (!f || !reg) return null;
    const lens = this.lens;
    if (f.mode === 'line') return this.lineRig(f.lineIndex, out);
    if (f.mode === 'letter') {
      const box = reg.letter(f.lineIndex, f.wordIndex, f.letterIndex ?? 0);
      return box ? frameBox(box, lens, { fill: LETTER_FILL, maxWidth: 0.6, maxDist: this.baseDist * MAX_DIST_FACTOR, minDist: this.baseDist / MAX_LETTER_ZOOM }, out) : null;
    }
    if (f.toWordIndex !== undefined && f.toWordIndex > f.wordIndex) {
      // a phrase chunk (fast-sung passage): frame its words together, like a short line
      const boxes = [];
      for (let i = f.wordIndex; i <= f.toWordIndex; i++) { const b = reg.word(f.lineIndex, i); if (b) boxes.push(b); }
      if (boxes.length === 0) return null;
      return frameBoxes(boxes, lens, { maxDist: this.baseDist * MAX_DIST_FACTOR, margin: PHRASE_MARGIN }, out);
    }
    const box = reg.word(f.lineIndex, f.wordIndex);
    if (!box) return null;
    const move = getFocusMove(cue.id);
    const dutch = move?.type === 'spring' ? move.dutch(cue, f.wordIndex) : 0;
    return frameBox(box, lens, { ...this.frameOpts(cue), dutch }, out);
  }

  private lineRig(lineIndex: number, out: Rig): Rig | null {
    const lf = this.focus?.line(lineIndex);
    if (!lf || lf.words.length === 0) return null;
    return frameBoxes(lf.words, this.lens, { maxDist: this.baseDist * MAX_DIST_FACTOR }, out);
  }

  /** Where a timed move "came from" when we did not see it start (seek / first frame). */
  private deriveOrigin(cue: CameraCueState): Rig | null {
    const f = cue.focus!;
    const reg = this.focus!;
    const lens = this.lens;
    const opts = this.frameOpts(cue);
    if (cue.id === 'fly-to') {
      const prev = f.prevWordIndex ?? f.wordIndex - 1;
      const box = prev >= 0 ? reg.word(f.lineIndex, prev) : null;
      return box ? frameBox(box, lens, opts) : restRig(this.baseDist);
    }
    if (cue.id === 'reveal') {
      const lf = reg.line(f.lineIndex);
      const last = lf?.words[lf.words.length - 1];
      return last ? frameBox(last, lens, opts) : null;
    }
    if (cue.id === 'letter-snap' && (f.letterIndex ?? 0) > 0) {
      const box = reg.letter(f.lineIndex, f.wordIndex, (f.letterIndex ?? 0) - 1);
      return box ? frameBox(box, lens, { fill: LETTER_FILL, maxWidth: 0.6, minDist: this.baseDist / MAX_LETTER_ZOOM }) : null;
    }
    return null;
  }

  /**
   * The line the idle framing is about: the line on screen, else a next-line preview (ghost,
   * src/layers/text/ghost.ts) framed as its line will be — static / track only: a journey line
   * is scattered in depth and would pull the camera far out during the breath.
   */
  private idleRef(line: DirectorLine | null): IdleRef | null {
    if (line) {
      const h = line.words[line.heroWordIndex];
      return {
        lineIndex: line.lineIndex, mode: lineCameraMode(line), shot: line.transition ? undefined : line.shot,
        cutInDone: !!h?.visible, age: this.now - (line.words[0]?.appearTime ?? this.now),
      };
    }
    const g = this.focus?.all().find((l) => l.ghost);
    if (!g?.ghost || g.ghost.mode === 'journey') return null;
    return { lineIndex: g.lineIndex, mode: g.ghost.mode, ghost: true };
  }

  /** No focus cue: rest for static lines / breaths, the whole line for track / journey lines. */
  private idleTarget(ref: IdleRef | null, out: Rig): Rig {
    const r = this.idleFraming(ref, out);
    // a ghost is framed calmly (nothing big moves in a breath): a bounded pull-back, centred
    if (ref?.ghost && r.dist > this.baseDist * GHOST_MAX_PULL) r.dist = this.baseDist * GHOST_MAX_PULL;
    return r;
  }

  private idleFraming(line: IdleRef | null, out: Rig): Rig {
    if (this.wideActive) {
      // package 11C wide reveal: every line still on screen (lines a block left "set") as one poster
      const all = (this.focus?.all() ?? []).filter((l) => l.onScreen && !l.ghost && l.words.length > 0);
      if (all.length > 1) return frameBoxes(all.flatMap((l) => l.words), this.lens, { maxDist: this.baseDist * MAX_DIST_FACTOR }, out);
    }
    const isStatic = !line || line.mode === 'static' || getMotionOverrides().cammode === 'static';
    if (line && isStatic) {
      // a static line stays at rest — unless it (with its widest vocal treatment) would not
      // fit the rest frame: then pull back just enough, so nothing is cropped at the edges
      const r = this.lineRig(line.lineIndex, out);
      if (r && r.dist > this.baseDist * 1.001) return r;
      if (r && line.shot) return this.shotRig(line, r);
      return copyRig(restRig(this.baseDist), out);
    }
    if (line && line.mode !== 'static' && getMotionOverrides().cammode !== 'static') {
      const r = this.lineRig(line.lineIndex, out);
      if (r) {
        // a line that already fits the rest frame stays at rest (no needless pull)
        if (r.dist <= this.baseDist) return copyRig(restRig(this.baseDist), out);
        return r;
      }
    }
    return copyRig(restRig(this.baseDist), out);
  }

  private now = 0;
  private cutKey = '';
  private cutCue: CameraCueState | null = null;

  /**
   * Hard cuts (src/director/shots.ts). 'cut': the picture jumps to the new framing this frame;
   * 'hold': a line told in cuts keeps its framing until just before the next word.
   */
  private cutTo(frame: DirectorFrame, cue: CameraCueState | null, line: DirectorLine | null): 'cut' | 'hold' | 'none' {
    this.now = frame.time;
    const shot = line?.shot;
    const f = cue?.focus;
    const track = !!line && lineCameraMode(line) === 'track';
    // a move that starts early for a line not on screen yet waits for the cut as well
    const own = !!f && !!line && f.lineIndex === line.lineIndex;
    let key = line ? `${line.lineIndex}` : this.cutKey;
    if (line && shot?.cutIn && !track && line.words[line.heroWordIndex]?.visible) key += '+hero';
    if (line && track && own && shot?.cut) {
      const next = `${line.lineIndex}:${f!.mode}:${f!.mode === 'line' ? '' : f!.wordIndex}`;
      const start = f!.mode === 'word' ? line.line.words[f!.wordIndex]?.start ?? 0 : -Infinity;
      if (next !== this.cutKey && this.cutKey.startsWith(`${line.lineIndex}:`) && frame.time < start - CUT_LEAD && !frame.jumped) return 'hold';
      key = next;
      this.cutCue = cue;
    }
    if (key === this.cutKey) { if (this.cutCue && track) this.cutCue = cue; return 'none'; }
    const wasLine = this.cutKey.split(/[:+]/)[0];
    this.cutKey = key;
    const cut = !!shot && !line!.transition && (shot.cut || (shot.cutIn && key.endsWith('+hero') && wasLine === `${line!.lineIndex}`));
    return cut ? 'cut' : 'none';
  }

  /** the framing of a static line's shot; `r` = the line framed as tightly as it fits */
  private shotRig(line: IdleRef, r: Rig): Rig {
    const shot = line.shot!;
    const size = shot.cutIn ? (line.cutInDone ? 'close' : 'wide') : shot.size;
    const base = this.baseDist;
    const fit = r.dist / base;
    const creep = 1 - SHOT_CREEP * Math.max(0, Math.min(1, (line.age ?? 0) / SHOT_CREEP_SEC));
    const aspect = this.lens.aspect;
    if (size === 'close') {
      const d = Math.max(SHOT_CLOSE, fit * 1.04);
      if (d < 0.97) {
        // set off the middle with the room that is left
        r.cx -= shot.side * Math.max(0, d - fit) * STAGE_HEIGHT * aspect * 0.3;
        r.dist = base * Math.max(fit * 1.01, d * creep);
        return r;
      }
    }
    if (size === 'wide') {
      const lf = this.focus?.line(line.lineIndex);
      const cap = Math.max(0, ...(lf?.words ?? []).map((w) => w.capHeight ?? 0)) / STAGE_HEIGHT;
      const d = Math.min(SHOT_WIDE, Math.max(1, cap / WIDE_MIN_CAP));
      const { cx, cy } = r;
      copyRig(restRig(base * d * creep), r);
      if (d > 1.05) {
        const room = Math.max(0, d - fit) * STAGE_HEIGHT * aspect * 0.28;
        r.cx = cx - shot.side * room; r.cy = cy * 0.5;
      }
      return r;
    }
    return copyRig(restRig(base * Math.max(Math.min(1, fit * 1.01), creep)), r);
  }

  private describeFocus(cue: CameraCueState): string {
    const f = cue.focus!;
    const w = this.focus?.word(f.lineIndex, f.wordIndex);
    if (f.mode === 'line') return `line ${f.lineIndex}`;
    if (f.mode === 'letter') return `"${w?.text[f.letterIndex ?? 0] ?? '?'}" of "${w?.text ?? '?'}"`;
    if (f.toWordIndex !== undefined && f.toWordIndex > f.wordIndex) {
      const last = this.focus?.word(f.lineIndex, f.toWordIndex);
      return `phrase "${w?.text ?? '?'} … ${last?.text ?? '?'}"`;
    }
    return `"${w?.text ?? '?'}"`;
  }

  dispose(): void {
    const cam = this.ctx?.camera;
    if (cam) {
      cam.position.set(0, 0, this.baseDist);
      cam.rotation.set(0, 0, 0);
      cam.fov = this.baseFov;
      cam.updateProjectionMatrix();
    }
    this.ctx = null;
  }
}
