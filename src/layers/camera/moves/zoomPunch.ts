// "Zoom punch" — the camera jumps 3–8 % closer on the kick and eases back within the cue.
// Peak at ~10 % of the cue (the hit), expo decay back to exactly rest at progress 1.
import { easeOutCubic } from './ease';
import { type CameraMove, type CameraMoveMeta } from './types';

export const ZOOM_PUNCH_MIN = 0.03;
export const ZOOM_PUNCH_MAX = 0.08;
const ATTACK = 0.1;

export function zoomPunchShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < ATTACK) return easeOutCubic(p / ATTACK);
  const q = (p - ATTACK) / (1 - ATTACK);
  // exponential release, renormalised so it lands on 0 at q = 1
  const k = 5;
  return (Math.exp(-k * q) - Math.exp(-k)) / (1 - Math.exp(-k));
}

export const zoomPunch: CameraMove = {
  apply(out, cue) {
    const amp = ZOOM_PUNCH_MIN + (ZOOM_PUNCH_MAX - ZOOM_PUNCH_MIN) * cue.intensity;
    out.zoom += amp * zoomPunchShape(cue.progress);
  },
};

export const zoomPunchMeta: CameraMoveMeta = {
  label: 'Zoom punch', kind: 'accent', defaultBeats: 1,
  bestFor: ['verse', 'chorus'], energy: [0.2, 1], isBig: false, families: ['kinetic', 'raw', 'neon'],
};
