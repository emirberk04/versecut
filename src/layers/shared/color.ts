// Colour maths shared by the palette, the background scenes and the text (pure, no three.js).
//   • sRGB (0..1, gamma encoded) ↔ linear sRGB ↔ OKLab / OKLCh (Björn Ottosson, 2020)
//   • gamut mapping by chroma reduction (keeps lightness and hue)
//   • WCAG 2 relative luminance + contrast ratio
// All colours are plain [r, g, b] / [L, a, b] tuples so tests and the shaders can share them.

export type RGB = [number, number, number];
export type Lab = [number, number, number];
/** L 0..1, C ≥ 0, h in degrees 0..360 */
export type LCh = [number, number, number];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

export const toLinear = (c: RGB): RGB => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
export const toSrgb = (c: RGB): RGB => [linearToSrgb(c[0]), linearToSrgb(c[1]), linearToSrgb(c[2])];

export function linearToOklab(c: RGB): Lab {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → linear sRGB, unclamped (may be out of gamut). */
export function oklabToLinear(c: Lab): RGB {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export const srgbToOklab = (c: RGB): Lab => linearToOklab(toLinear(c));

export function labToLch(c: Lab): LCh {
  const C = Math.hypot(c[1], c[2]);
  let h = (Math.atan2(c[2], c[1]) * 180) / Math.PI;
  if (h < 0) h += 360;
  return [c[0], C, h];
}

export function lchToLab(c: LCh): Lab {
  const a = (c[2] * Math.PI) / 180;
  return [c[0], c[1] * Math.cos(a), c[1] * Math.sin(a)];
}

const inGamut = (c: RGB, eps = 1e-4) => c.every((v) => v >= -eps && v <= 1 + eps);

/**
 * OKLCh → sRGB (0..1) inside the gamut: chroma is reduced (binary search) until the colour
 * fits, lightness and hue stay. Lightness is clamped to 0..1 first.
 */
export function lchToSrgb(c: LCh): RGB {
  const L = clamp01(c[0]);
  let lo = 0;
  let hi = Math.max(0, c[1]);
  let lin = oklabToLinear(lchToLab([L, hi, c[2]]));
  if (!inGamut(lin)) {
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinear(lchToLab([L, mid, c[2]])))) lo = mid;
      else hi = mid;
    }
    lin = oklabToLinear(lchToLab([L, lo, c[2]]));
  }
  return toSrgb([clamp01(lin[0]), clamp01(lin[1]), clamp01(lin[2])]);
}

export const srgbToLch = (c: RGB): LCh => labToLch(srgbToOklab(c));

/** Perceptual mix of two sRGB colours (in OKLab). */
export function mixSrgb(a: RGB, b: RGB, t: number): RGB {
  const la = srgbToOklab(a);
  const lb = srgbToOklab(b);
  const lin = oklabToLinear([la[0] + (lb[0] - la[0]) * t, la[1] + (lb[1] - la[1]) * t, la[2] + (lb[2] - la[2]) * t]);
  return toSrgb([clamp01(lin[0]), clamp01(lin[1]), clamp01(lin[2])]);
}

/** WCAG 2 relative luminance of an sRGB colour. */
export function relativeLuminance(c: RGB): number {
  const l = toLinear(c);
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
}

/** WCAG 2 contrast ratio (1..21). */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Smallest signed difference between two hues, degrees (−180..180). */
export function hueDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** Hue interpolation along the short arc. */
export function mixHue(a: number, b: number, t: number): number {
  const h = a + hueDelta(a, b) * t;
  return ((h % 360) + 360) % 360;
}

export function toHex(c: RGB): string {
  return '#' + c.map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('');
}

/** "#ff8800" / "ff8800" / "f80" → sRGB, or null. */
export function parseHex(s: string): RGB | null {
  let h = s.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
