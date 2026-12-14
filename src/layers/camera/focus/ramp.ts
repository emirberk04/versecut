// "Velocity edit" speed ramp for camera travel (After Effects lyric edits): accelerate hard
// (cubic in) for the first ~22 %, then an exponential decay — a long slow tail that glides
// into the target. Velocity is continuous at the junction (E chosen for it). e(0)=0, e(1)=1.

const A = 0.22;
const K = 7; // tail steepness (2^(−K·q))
const TAIL_NORM = 1 - 2 ** -K;
const KV = (K * Math.LN2) / ((1 - A) * TAIL_NORM);
/** progress reached at the junction, so that 3E/A = (1−E)·KV */
const E = (A * KV) / (3 + A * KV);

export function speedRamp(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (p < A) return E * (p / A) ** 3;
  const q = (p - A) / (1 - A);
  return E + ((1 - E) * (1 - 2 ** (-K * q))) / TAIL_NORM;
}

/** d speedRamp / dp (≥ 0; peaks at the junction ≈ 4.2) */
export function speedRampVelocity(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < A) return (3 * E * (p / A) ** 2) / A;
  const q = (p - A) / (1 - A);
  return (1 - E) * KV * 2 ** (-K * q);
}

export const RAMP_PEAK_VELOCITY = (3 * E) / A;
