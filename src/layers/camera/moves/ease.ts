// Tiny closed-form easings for camera moves (no GSAP needed in this hot, pure path).
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
export const easeInExpo = (t: number) => (t <= 0 ? 0 : 2 ** (10 * t - 10));
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInCubic = (t: number) => t * t * t;
export const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
export const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);
/** back.out: overshoots past 1 and settles at exactly 1 */
export function easeOutBack(t: number, s = 1.70158): number {
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}
/** 0 at a and below, 1 at b and above, smooth in between */
export function smoothstep(a: number, b: number, x: number): number {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
}
