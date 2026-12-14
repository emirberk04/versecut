// Smooth 1D gradient noise for the camera (handheld drift, trauma shake). Pure and seeded:
// the same (x, seed) always gives the same value, so camera motion is seek-safe.

function hash1(i: number, seed: number): number {
  let h = Math.imul(i ^ Math.imul(seed | 0, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 1D Perlin-style gradient noise, continuous, in −1..1 (0 at integer x). */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const g0 = hash1(i, seed) * 2 - 1;
  const g1 = hash1(i + 1, seed) * 2 - 1;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const v = ((1 - u) * g0 * f + u * g1 * (f - 1)) * 4;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

/** Two octaves: organic, still bounded to −1..1. */
export function fbm1(x: number, seed = 0): number {
  return (noise1(x, seed) * 0.7 + noise1(x * 2.13 + 17.1, seed + 101) * 0.3);
}
