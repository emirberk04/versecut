// "Basamaklı zoom / step zoom" — the frame punches IN on every beat and stays there, a staircase
// of cut-like zooms (one step per beat) that builds into the next block and snaps back on its
// downbeat. A zoom punch returns after each hit; this one accumulates, so the bar reads as a
// count-in ("1 – 2 – 3 – 4 → drop"). Steps: n = round(duration / beat) (2–8), each step snaps
// in over ~12 % of a beat (expo out), the last 15 % of the cue releases back to rest (expo in).
// Rest at 0 and 1; pure in progress (the step count comes from the cue length and the beat).
// Craft: the stepped punch-ins of Edgar Wright's cutting and of hip-hop video editors (count-in
// builds), here bound to the live beat grid instead of keyframes.
import { easeInExpo, easeOutExpo } from './ease';
import { type CameraMove, type CameraMoveMeta } from './types';

export const STEP_ZOOM_MIN = 0.06;
export const STEP_ZOOM_MAX = 0.13;
const ATTACK = 0.12; // of a step
const RELEASE = 0.15; // of the cue

export function stepCount(durationSec: number, beatSec: number): number {
  const b = beatSec > 0 ? beatSec : 0.5;
  return Math.max(2, Math.min(8, Math.round(durationSec / b)));
}

export function stepZoomShape(p: number, n: number): number {
  if (p <= 0 || p >= 1) return 0;
  const rel = 1 - RELEASE;
  const level = (q: number) => {
    const x = (q / rel) * n; // step position
    const k = Math.min(n - 1, Math.floor(x));
    const f = x - k;
    return (k + easeOutExpo(Math.min(1, f / ATTACK))) / n;
  };
  if (p < rel) return level(p);
  return level(rel - 1e-9) * (1 - easeInExpo((p - rel) / RELEASE));
}

export const stepZoom: CameraMove = {
  apply(out, cue, ctx) {
    const n = stepCount(cue.duration, ctx.beat.beatSec);
    const s = stepZoomShape(cue.progress, n);
    if (s === 0) return;
    out.zoom += (STEP_ZOOM_MIN + (STEP_ZOOM_MAX - STEP_ZOOM_MIN) * cue.intensity) * s;
  },
};

export const stepZoomMeta: CameraMoveMeta = {
  label: 'Basamaklı zoom', kind: 'accent', defaultBeats: 4,
  bestFor: ['verse', 'bridge'], energy: [0.45, 1], isBig: false, families: ['kinetic', 'raw'],
};
