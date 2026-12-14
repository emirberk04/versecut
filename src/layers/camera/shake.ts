// Trauma shake (CLAUDE.md §4 "Kamera sarsıntısı", docs "Sarsıntı nasıl kodlanır"):
// amplitude = trauma², offsets from smooth gradient noise (not random jitter), applied to
// position AND roll, hard-capped. Pure in (trauma, time, seed) — the Director owns trauma.
import { noise1 } from './noise';
import { DEG, type CameraPose } from './moves/types';

/** caps at trauma = 1 (stage units of 1000 / radians) */
export const SHAKE_MAX_XY = 26;
export const SHAKE_MAX_ROLL = 2 * DEG;
/** Hz — fast enough to read as an impact, slow enough to stay smooth */
export const SHAKE_FREQ = 14;

export function shakeAmplitude(trauma: number): number {
  const t = trauma < 0 ? 0 : trauma > 1 ? 1 : trauma;
  return t * t;
}

/** Add the trauma shake for `time` (song seconds) into `out`. */
export function applyTraumaShake(out: CameraPose, trauma: number, time: number, seed = 0): void {
  const a = shakeAmplitude(trauma);
  if (a === 0) return;
  const p = time * SHAKE_FREQ;
  out.x += a * SHAKE_MAX_XY * noise1(p, seed + 11);
  out.y += a * SHAKE_MAX_XY * noise1(p + 37.7, seed + 23);
  out.roll += a * SHAKE_MAX_ROLL * noise1(p + 71.3, seed + 37);
}
