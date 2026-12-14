// The quality settings in force (package 5): written by the Stage's QualityController, read by
// the layers. `version` bumps on every change, so a layer compares one number per frame.
import { LADDER, type QualitySettings } from './quality';

export const liveQuality: { settings: QualitySettings; level: number; version: number } = {
  settings: LADDER[0], level: 0, version: 0,
};
