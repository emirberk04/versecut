// "Oner / kesintisiz sürüklenme" — the camera of a single long take: it never stops and never
// cuts. A slow path that runs for the whole song (not per line, like `drift`): the position
// wanders on a wide loop, the frame breathes in and out, the horizon leans a hair — a sum of a
// few slow sines with seeded phases and periods that never line up, so it is a pure function of
// the song time (seek-safe) and does not repeat within a song. The track cues of the `oner`
// camera language ride on top: the camera bends towards the next line instead of cutting to it.
// Craft: Hiro Murai / Larkin Seiple's "This Is America" (six long takes, "the camera always
// drifting"), Emmanuel Lubezki's floating long takes.
import { smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** amplitudes at intensity 1 */
export const ONER_XY = 30; // stage units (the compose drift cap is 45)
export const ONER_ORBIT_YAW = 5 * DEG;
export const ONER_ORBIT_PITCH = 2.5 * DEG;
export const ONER_ZOOM = 0.035;
export const ONER_ROLL = 1.1 * DEG;
/** periods, seconds (pairwise incommensurate) */
const PERIODS = [23, 37, 61, 29, 47] as const;
const EDGE_SEC = 1.5;

const phase = (seed: number, i: number) => {
  let h = Math.imul((seed | 0) ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 15;
  return ((h >>> 0) / 4294967296) * 2 * Math.PI;
};

/** two slow sines, in −1..1 */
function wander(t: number, seed: number, i: number): number {
  const a = PERIODS[i % PERIODS.length];
  const b = PERIODS[(i + 2) % PERIODS.length];
  return 0.65 * Math.sin((2 * Math.PI * t) / a + phase(seed, i)) + 0.35 * Math.sin((2 * Math.PI * t) / b + phase(seed, i + 7));
}

export const oner: CameraMove = {
  apply(out, cue, ctx) {
    const elapsed = cue.progress * cue.duration;
    const env = Number.isFinite(cue.duration) && cue.duration > 0
      ? Math.min(smoothstep(0, EDGE_SEC, elapsed), smoothstep(0, EDGE_SEC, cue.duration - elapsed))
      : 1;
    if (env <= 0) return;
    const a = cue.intensity * env;
    const t = ctx.time;
    const s = cue.seed;
    const yaw = wander(t, s, 0);
    out.orbitYaw += a * ONER_ORBIT_YAW * yaw;
    // the slider travels against the orbit, so the lyric keeps its place and the world slides
    out.x -= a * ONER_XY * 0.8 * yaw;
    out.y += a * ONER_XY * 0.5 * wander(t, s, 1);
    out.orbitPitch += a * ONER_ORBIT_PITCH * wander(t, s, 2);
    out.zoom += a * ONER_ZOOM * wander(t, s, 3);
    out.roll += a * ONER_ROLL * wander(t, s, 4);
  },
};

export const onerMeta: CameraMoveMeta = {
  label: 'Oner (kesintisiz)', kind: 'continuous', defaultBeats: 32,
  bestFor: ['intro', 'verse', 'chorus', 'bridge', 'outro', 'instrumental'], energy: [0, 0.7], isBig: false, families: ['cinematic', 'dreamy'],
};
