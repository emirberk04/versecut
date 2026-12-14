// Trauma-based shake (CLAUDE.md §4 "Kamera sarsıntısı"): trauma is 0..1 and decays linearly;
// everything driven by it uses trauma² as amplitude; the offsets come from smooth gradient
// (Perlin) noise, so the shake is continuous and bounded (|offset| ≤ 1 before scaling).
import type { ShakeOffset } from '../core/types';

function hash1(i: number, seed: number): number {
  let h = Math.imul(i ^ (seed * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 1D Perlin gradient noise, output in about −1..1, continuous in x. */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const g0 = hash1(i, seed) * 2 - 1;
  const g1 = hash1(i + 1, seed) * 2 - 1;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  // gradients g·distance, scaled so the range is roughly −1..1
  return Math.max(-1, Math.min(1, ((1 - u) * g0 * f + u * g1 * (f - 1)) * 4));
}

/** Shake offsets for a trauma value at time `t` (seconds). Pure. */
export function shakeAt(trauma: number, t: number, frequency = 14, seed = 0): ShakeOffset {
  const a = Math.min(1, Math.max(0, trauma)) ** 2;
  if (a === 0) return { x: 0, y: 0, rot: 0 };
  const p = t * frequency;
  return {
    x: a * noise1(p, seed + 11),
    y: a * noise1(p + 37.7, seed + 23),
    rot: a * noise1(p + 71.3, seed + 37),
  };
}

/** Stateful trauma for live events (onsets, manual kicks). Scripted hits are derived from song time in the Director. */
export class Trauma {
  value = 0;
  /** trauma lost per second */
  decayPerSec: number;

  constructor(decayPerSec = 1.6) {
    this.decayPerSec = decayPerSec;
  }

  add(amount: number): void {
    this.value = Math.min(1, Math.max(0, this.value + amount));
  }

  update(dtSec: number): number {
    if (dtSec > 0) this.value = Math.max(0, this.value - this.decayPerSec * dtSec);
    return this.value;
  }

  reset(): void {
    this.value = 0;
  }
}
