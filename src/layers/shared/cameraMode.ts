// Which camera mode a line is in, as both the TextLayer (layout choice) and the CameraLayer
// (focus cues) see it. Order: debug override `&cammode=` → the Director's live mode
// (DirectorLine.cameraMode, may downgrade journey → track) → the plan's mode → 'static'.
import type { DirectorLine, PlanLine } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';

export type CameraMode = 'static' | 'track' | 'journey';

export function planCameraMode(pl: PlanLine | null | undefined): CameraMode {
  return getMotionOverrides().cammode ?? pl?.cameraMode ?? 'static';
}

export function lineCameraMode(dl: DirectorLine): CameraMode {
  return getMotionOverrides().cammode ?? dl.cameraMode ?? dl.plan.cameraMode ?? 'static';
}
