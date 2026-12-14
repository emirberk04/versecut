// "Kayma / slider drift" — a slow, directional lateral glide with a counter-turn: the camera
// slides sideways on a slider while the position orbits a hair the other way, so the text
// holds its place and the background slides behind it (parallax). Unlike the handheld (noise),
// this has ONE direction and a calm sine in-out; a soft vertical float rides on top.
// Rest at 0 and 1 (out over 85 %, soft return over the rest — like the push-in).
// Craft: the slider / dolly "float" of quiet music videos and title sequences (Wong Kar-wai's
// Christopher Doyle, Sofia Coppola's Lost in Translation) — motion you feel, not see.
import { easeInOutSine } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** lateral travel at intensity 0 / 1, stage units (the compose drift cap is ~45) */
export const DRIFT_MIN = 18;
export const DRIFT_MAX = 38;
const OUT_END = 0.85;

export function driftShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < OUT_END) return easeInOutSine(p / OUT_END);
  return 1 - easeInOutSine((p - OUT_END) / (1 - OUT_END));
}

export const drift: CameraMove = {
  apply(out, cue) {
    const s = driftShape(cue.progress);
    if (s === 0) return;
    const dir = cue.sign < 0 ? -1 : 1;
    const amp = DRIFT_MIN + (DRIFT_MAX - DRIFT_MIN) * cue.intensity;
    out.x += dir * amp * (2 * s - s * s); // slightly front-loaded travel
    // counter-orbit: the frame keeps the text, the backdrop slides (parallax)
    out.orbitYaw -= dir * 1.2 * DEG * cue.intensity * s;
    // float: half a slow breath over the cue (0 at both ends)
    out.y += 10 * cue.intensity * Math.sin(Math.PI * cue.progress) * s;
  },
};

export const driftMeta: CameraMoveMeta = {
  label: 'Slider kayması', kind: 'continuous', defaultBeats: 8,
  bestFor: ['verse', 'intro', 'bridge', 'outro'], energy: [0, 0.65], isBig: false, families: ['dreamy', 'editorial'],
};
