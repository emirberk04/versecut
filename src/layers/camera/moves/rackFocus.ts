// "Odak kaydırma / rack focus" — between two lines the lens pulls focus: the outgoing line goes
// soft as it leaves, the frame is defocused in the gap, and the focus lands on the incoming line
// as it appears. Text is never being READ while it is soft (CLAUDE.md §4: readability first):
// the cue is placed over the line change only. PostFX turns `defocus` into a disc blur.
// Shape: sine rise to the middle, a slightly faster ease-out landing (focus "snaps" in the last
// part like a puller hitting the mark). Rest at 0 and 1.
// Craft: the focus pulls of emotional transitions in Barry Jenkins / James Laxton's Moonlight
// and If Beale Street Could Talk.
import { easeInOutSine, easeOutCubic } from './ease';
import { type CameraMove, type CameraMoveMeta } from './types';

/** peak defocus at intensity 0 / 1 (1 = PostFX's widest disc) */
export const RACK_MIN = 0.35;
export const RACK_MAX = 0.8;
const PEAK = 0.5;

export function rackShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < PEAK) return easeInOutSine(p / PEAK);
  return 1 - easeOutCubic((p - PEAK) / (1 - PEAK));
}

export const rackFocus: CameraMove = {
  apply(out, cue) {
    const s = rackShape(cue.progress);
    if (s === 0) return;
    out.defocus += (RACK_MIN + (RACK_MAX - RACK_MIN) * cue.intensity) * s;
    out.zoom -= 0.012 * s; // focus breathing: the image shrinks a hair as the lens racks
  },
};

export const rackFocusMeta: CameraMoveMeta = {
  label: 'Odak kaydırma', kind: 'accent', defaultBeats: 2,
  bestFor: ['verse', 'bridge', 'outro', 'intro'], energy: [0, 0.7], isBig: false, families: ['cinematic', 'dreamy', 'editorial'],
};
