// "Geri çekilme" — pull out to show the whole frame (line end, breath). Eases out to
// −(3–8) %, holds, and floats back to rest by the end of the cue. A slight upward drift
// (sign picks the side for a lateral one) gives it a "stepping back" feel.
import { easeInOutSine, easeOutCubic } from './ease';
import { type CameraMove, type CameraMoveMeta } from './types';

export const PULL_BACK_MIN = 0.03;
export const PULL_BACK_MAX = 0.08;

export function pullBackShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < 0.45) return easeOutCubic(p / 0.45);
  if (p < 0.7) return 1;
  return 1 - easeInOutSine((p - 0.7) / 0.3);
}

export const pullBack: CameraMove = {
  apply(out, cue) {
    const s = pullBackShape(cue.progress);
    if (s === 0) return;
    const amp = PULL_BACK_MIN + (PULL_BACK_MAX - PULL_BACK_MIN) * cue.intensity;
    out.zoom -= amp * s;
    out.y += 8 * cue.intensity * s;
    out.x += 6 * cue.intensity * s * (cue.sign < 0 ? -1 : 1);
  },
};

export const pullBackMeta: CameraMoveMeta = {
  label: 'Geri çekilme', kind: 'accent', defaultBeats: 4,
  bestFor: ['verse', 'bridge', 'outro', 'instrumental'], energy: [0, 1], isBig: false, families: ['cinematic', 'editorial', 'dreamy'],
};
