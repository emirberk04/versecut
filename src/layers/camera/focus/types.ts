// Focus move contract (Stage 3b). Unlike the additive Stage 3 moves (moves/), a focus move
// decides WHERE the camera is: it produces the camera rig (look-at point, distance,
// orientation) from the framing of the cue's focus target. The additive accents (zoom-punch,
// shake, handheld…) are still summed on top of the rig by the CameraLayer.
//
//   • timed moves (fly-to, reveal, hold-push, hold-orbit, letter-snap) are PURE functions of
//     (from rig, target rig, cue, time): `from` is where the camera was when the move became
//     active (captured by the layer; on a seek it is derived from the focus instead), so the
//     move starts exactly there and ends exactly on the target at progress 1;
//   • the spring move (track) only gives the target's spring parameters — the layer keeps the
//     spring state (seek-safe: it snaps to the target on frame.jumped).
import type { CameraCueState, MotionMeta } from '../../../core/types';
import type { Lens, Rig } from '../framing';
import type { SpringParams } from './spring';

export interface FocusMoveContext {
  /** song time, seconds */
  time: number;
  /** song time the current target was taken (focus.since, or when the layer saw it change) */
  since: number;
  lens: Lens;
}

export interface TimedFocusMove {
  type: 'timed';
  /** write the rig for cue.progress (LINEAR 0..1) into `out`; progress ≥ 1 → exactly `to` */
  apply(from: Rig, to: Rig, cue: CameraCueState, ctx: FocusMoveContext, out: Rig): void;
}

export interface SpringFocusMove {
  type: 'spring';
  /** spring constants (song energy 0..1 makes the operator snappier) */
  spring(cue: CameraCueState, energy: number): SpringParams;
  /** small seeded dutch angle for the framed word (radians) */
  dutch(cue: CameraCueState, wordIndex: number): number;
}

export type FocusMove = TimedFocusMove | SpringFocusMove;

export interface FocusMoveMeta extends MotionMeta {
  label: string;
  kind: 'continuous' | 'accent';
  defaultBeats: number;
  /** when several focus cues are active the highest priority one drives the rig */
  priority: number;
  /** word framing: share of screen height the focused word fills, for a cue intensity */
  fill(intensity: number): number;
  /** word framing: most share of the screen width (default framing.MAX_WIDTH) — moves that push in leave room */
  maxWidth?: number;
}
