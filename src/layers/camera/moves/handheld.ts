// "El kamerası kayması" — always-on, very low amplitude drift so the frame never freezes.
// Slow two-octave noise on position, tilt/pan and roll; fades in/out over the cue edges (so a
// finite cue starts and ends at rest). Amplitudes are tiny on purpose: readability first.
import { fbm1 } from '../noise';
import { smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** at intensity 1 */
const MAX_XY = 9; // stage units (of 1000)
const MAX_ROT = 0.25 * DEG;
const MAX_ROLL = 0.6 * DEG;
const FREQ = 0.23; // Hz
const EDGE_SEC = 0.6;

export const handheld: CameraMove = {
  apply(out, cue, ctx) {
    const elapsed = cue.progress * cue.duration;
    const env = Number.isFinite(cue.duration) && cue.duration > 0
      ? Math.min(smoothstep(0, EDGE_SEC, elapsed), smoothstep(0, EDGE_SEC, cue.duration - elapsed))
      : 1;
    if (env <= 0) return;
    const a = cue.intensity * env;
    const p = ctx.time * FREQ;
    const s = cue.seed;
    out.x += a * MAX_XY * fbm1(p, s + 1);
    out.y += a * MAX_XY * 0.7 * fbm1(p + 31.7, s + 2);
    out.rotX += a * MAX_ROT * fbm1(p * 0.8 + 63.1, s + 3);
    out.rotY += a * MAX_ROT * fbm1(p * 0.8 + 91.3, s + 4);
    out.roll += a * MAX_ROLL * fbm1(p * 0.6 + 7.9, s + 5);
  },
};

export const handheldMeta: CameraMoveMeta = {
  label: 'El kamerası', kind: 'continuous', defaultBeats: 16,
  bestFor: ['intro', 'verse', 'chorus', 'bridge', 'outro', 'instrumental'], energy: [0, 1], isBig: false, families: ['raw', 'cinematic'],
};
