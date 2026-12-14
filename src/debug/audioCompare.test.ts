import { describe, expect, it } from 'vitest';
import { bestLag } from './audioCompare';

function noise(n: number, seed: number): Float32Array {
  const out = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s / 2 ** 31 - 1;
  }
  return out;
}

describe('bestLag', () => {
  it('finds how far the second signal is behind the first', () => {
    const src = noise(6000, 3);
    const a = src.subarray(500, 4596);
    for (const d of [0, 37, -120, 400]) {
      const b = src.subarray(500 - d, 4596 - d); // b[i] = a[i - d]: delayed by d
      const r = bestLag(a, b, 480);
      expect(r.lag).toBe(d);
      expect(r.corr).toBeGreaterThan(0.98);
    }
  });

  it('reports no correlation for unrelated or silent signals', () => {
    expect(bestLag(noise(4096, 1), noise(4096, 2), 200).corr).toBeLessThan(0.2);
    expect(bestLag(new Float32Array(4096), noise(4096, 2), 200).corr).toBe(0);
  });
});
