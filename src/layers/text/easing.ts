// GSAP easings by name ("expo.out", "back.out(1.7)", "power3.in", "steps(8)" …), cached.
// Rule (CLAUDE.md §4): entrances use an `out` ease. Exits are the same entrance played
// backwards, which turns the curve into its `in` counterpart automatically — never ease twice.
import gsap from 'gsap';

export type EaseFn = (t: number) => number;

const cache = new Map<string, EaseFn>();

export function getEase(name: string): EaseFn {
  let fn = cache.get(name);
  if (!fn) {
    fn = gsap.parseEase(name) as EaseFn | undefined;
    if (typeof fn !== 'function') throw new Error(`unknown ease "${name}"`);
    cache.set(name, fn);
  }
  return fn;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
