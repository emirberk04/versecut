// Song palette (Stage 4). Pure. Since 11 Dec 2026 a song's colours come from its mood
// (songColor.ts scripts); the cover path below runs when the profile asks for "Album cover".
//
//   artwork pixels (≈48×48 RGBA) ──extractSwatches──► dominant colours (OKLab median cut + k-means)
//   no artwork ──fallbackSwatches(seed, mood)──► three generated swatches (hue by valence, chroma by energy)
//   swatches ──buildPalette──► roles for a cool "verse" and a warm "chorus" variant
//   palette ──resolveRoles(warmth)──► the roles of this moment (OKLab mix verse → chorus)
//
// Roles:
//   deep    darkest background tone (scene base, fog)          L 0.11–0.19, low chroma
//   mid     background body                                     L 0.27–0.37
//   accent  the cover's colour, used sparingly (light, motifs)  L 0.55–0.72
//   glow    light version of accent (particles, highlights)     L ≈ 0.86
//   text    normal words: near white, faintly tinted            contrast ≥ 4.5 vs the background ceiling
//   hero    hero word: the section's key colour, bright         contrast ≥ 4.5 vs the background ceiling
//
// Verse vs chorus (CLAUDE.md §5: verse cooler, chorus warmer) never invents colours: the verse
// is keyed on the coolest chromatic swatch of the cover, the chorus on the warmest. A cover with
// a single hue gets the same hue nudged ±12° towards cool / warm; a monochrome cover stays
// monochrome (the chorus only gains a whisper of warmth).
//
// Readability: the "background ceiling" is the brightest tone a scene may put behind text
// (mid mixed 30 % towards accent; the fog layer keeps scenes under it). text and hero are
// lifted until their WCAG contrast against it is ≥ MIN_TEXT_CONTRAST; if lightness runs out the
// backgrounds are darkened instead.
import type { SongMood } from '../../core/types';
import { rng } from '../../plan/seed';
import {
  contrastRatio, hueDelta, labToLch, lchToSrgb, linearToSrgb, mixHue, oklabToLinear, parseHex, srgbToLch, srgbToOklab,
  type Lab, type LCh, type RGB,
} from './color';

export type PaletteRole = 'deep' | 'mid' | 'accent' | 'glow' | 'text' | 'hero';
export const PALETTE_ROLES: readonly PaletteRole[] = ['deep', 'mid', 'accent', 'glow', 'text', 'hero'];
export type PaletteRoles = Record<PaletteRole, RGB>;

export interface Swatch {
  /** sRGB 0..1 */
  rgb: RGB;
  lab: Lab;
  /** share of the image 0..1 */
  weight: number;
}

export interface Palette {
  /** 'song' = a colour script the song's mood picked (songColor.ts) */
  source: 'artwork' | 'fallback' | 'override' | 'song';
  /** the colour script's id (source 'song') */
  script?: string;
  swatches: Swatch[];
  verse: PaletteRoles;
  chorus: PaletteRoles;
  /**
   * Stage 6D light-paper variants (paperRoles): background roles still in DARK semantics (the
   * background renders them and maps the result to paper, toPaper), text / hero dark inks.
   */
  paperVerse: PaletteRoles;
  paperChorus: PaletteRoles;
}

export const MIN_TEXT_CONTRAST = 4.5;
/** swatches with at least this OKLCh chroma count as "a colour" (not grey) */
export const CHROMATIC_MIN = 0.035;
/** OKLCh hue that counts as warmest (orange); warmth(h) = cos(h − WARM_HUE) */
export const WARM_HUE = 50;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number) => clamp(v, 0, 1);

// ---------------------------------------------------------------------------------------
// extraction

const dist2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * Dominant colours of an RGBA pixel array (values 0..255, 4 per pixel; alpha < 128 skipped).
 * Median cut in OKLab into ≤ 8 boxes, plus ≤ 3 farthest-point seeds (small vivid areas),
 * refined by 6 k-means iterations, near-duplicates
 * (ΔE_ok < 0.045) merged. Sorted by weight. Deterministic.
 */
export function extractSwatches(rgba: ArrayLike<number>, max = 8): Swatch[] {
  const px: Lab[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    px.push(srgbToOklab([rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255]));
  }
  if (px.length === 0) return [];

  // ---- median cut
  let boxes: number[][] = [px.map((_, i) => i)];
  const range = (box: number[], axis: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const i of box) { const v = px[i][axis]; if (v < lo) lo = v; if (v > hi) hi = v; }
    return hi - lo;
  };
  while (boxes.length < 8) {
    let best = -1;
    let bestAxis = 0;
    let bestScore = 0;
    boxes.forEach((b, bi) => {
      if (b.length < 2) return;
      for (let axis = 0; axis < 3; axis++) {
        const score = range(b, axis) * Math.sqrt(b.length);
        if (score > bestScore) { bestScore = score; best = bi; bestAxis = axis; }
      }
    });
    if (best < 0 || bestScore < 0.02) break;
    const sorted = [...boxes[best]].sort((a, b) => px[a][bestAxis] - px[b][bestAxis] || a - b);
    const half = sorted.length >> 1;
    boxes = [...boxes.slice(0, best), sorted.slice(0, half), sorted.slice(half), ...boxes.slice(best + 1)];
  }
  const mean = (idx: number[]): Lab => {
    const s: Lab = [0, 0, 0];
    for (const i of idx) { s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; }
    return [s[0] / idx.length, s[1] / idx.length, s[2] / idx.length];
  };
  let centers = boxes.map(mean);
  // median cut under-represents small vivid areas (a sun on a night sky): add the pixels that
  // are farthest from every centre as extra seeds (deterministic farthest-point refinement)
  for (let extra = 0; extra < 3; extra++) {
    let far = -1;
    let farD = 0;
    for (let i = 0; i < px.length; i++) {
      let d = Infinity;
      for (const c of centers) d = Math.min(d, dist2(px[i], c));
      if (d > farD) { farD = d; far = i; }
    }
    if (far < 0 || farD < 0.1 ** 2) break;
    centers.push([...px[far]] as Lab);
  }

  // ---- k-means refinement
  let counts: number[] = [];
  for (let it = 0; it < 6; it++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = centers.map(() => 0);
    for (const p of px) {
      let bi = 0;
      let bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = dist2(p, centers[c]);
        if (d < bd) { bd = d; bi = c; }
      }
      sums[bi][0] += p[0]; sums[bi][1] += p[1]; sums[bi][2] += p[2];
      counts[bi]++;
    }
    const next: Lab[] = [];
    const nextCounts: number[] = [];
    centers.forEach((_, c) => {
      if (counts[c] === 0) return;
      next.push([sums[c][0] / counts[c], sums[c][1] / counts[c], sums[c][2] / counts[c]]);
      nextCounts.push(counts[c]);
    });
    centers = next;
    counts = nextCounts;
  }

  // ---- merge near duplicates (weighted)
  const merged: { lab: Lab; n: number }[] = [];
  centers
    .map((lab, i) => ({ lab, n: counts[i] }))
    .sort((a, b) => b.n - a.n)
    .forEach((c) => {
      const near = merged.find((m) => dist2(m.lab, c.lab) < 0.045 ** 2);
      if (!near) { merged.push({ lab: [...c.lab] as Lab, n: c.n }); return; }
      const t = c.n / (near.n + c.n);
      near.lab = [near.lab[0] + (c.lab[0] - near.lab[0]) * t, near.lab[1] + (c.lab[1] - near.lab[1]) * t, near.lab[2] + (c.lab[2] - near.lab[2]) * t];
      near.n += c.n;
    });

  return merged
    .map((m) => ({ lab: m.lab, weight: m.n / px.length, rgb: lchToSrgb(labToLch(m.lab)) }))
    .filter((s) => s.weight >= 0.015)
    .sort((a, b) => b.weight - a.weight || a.lab[0] - b.lab[0])
    .slice(0, max);
}

export function swatchFromSrgb(rgb: RGB, weight: number): Swatch {
  return { rgb: [...rgb] as RGB, lab: srgbToOklab(rgb), weight };
}

// ---------------------------------------------------------------------------------------
// fallback (no artwork)

/**
 * Generated swatches from the song seed and (once known) its mood: hue family by valence
 * (warm for bright songs, cool for dark ones, anything in between), chroma by energy. Before
 * the mood is known the colours stay nearly grey, so the arrival of the real palette reads as
 * colour coming in rather than a jump.
 */
export function fallbackSwatches(seed: number, mood: SongMood | null): Swatch[] {
  const r = rng((seed ^ 0x9a1e77e) >>> 0);
  const v = mood?.valence ?? 0;
  const e = mood?.energy ?? 0.4;
  const roll = r();
  const hue = !mood ? roll * 360
    : v > 0.15 ? 15 + roll * 95 // red → orange → yellow
    : v < -0.15 ? 195 + roll * 100 // cyan → blue → violet
    : roll * 360;
  const C = mood ? 0.05 + 0.11 * clamp01(e) : 0.025;
  const side = r() < 0.5 ? -1 : 1;
  const mk = (L: number, c: number, h: number, w: number): Swatch => {
    const rgb = lchToSrgb([L, c, ((h % 360) + 360) % 360]);
    return { rgb, lab: srgbToOklab(rgb), weight: w };
  };
  return [
    mk(0.24, C * 0.7, hue, 0.5),
    mk(0.55, C, hue + side * (25 + r() * 25), 0.3),
    // a second family for the verse / chorus split (cool ↔ warm partner of the main hue)
    mk(0.62, C * 1.1, hue + side * (140 + r() * 50), 0.2),
  ];
}

// ---------------------------------------------------------------------------------------
// roles

/** How the mood tunes the cover colours: chroma by energy, a little lightness by valence. */
export interface PaletteTone {
  /** chroma multiplier (1 = as on the cover) */
  chroma: number;
  /** lightness offset of the backgrounds */
  lift: number;
}

export function moodTone(mood: SongMood | null): PaletteTone {
  if (!mood) return { chroma: 0.85, lift: 0 };
  const e = clamp01(mood.energy);
  const v = clamp(mood.valence, -1, 1);
  return { chroma: (0.75 + 0.45 * e) * (1 + 0.2 * Math.min(0, v)), lift: 0.02 * v };
}

export const warmth = (hue: number) => Math.cos(((hue - WARM_HUE) * Math.PI) / 180);

interface Key { lch: LCh; weight: number }

/** Cool and warm key colours of a swatch set (see header). null = monochrome cover. */
export function keyColors(swatches: readonly Swatch[]): { cool: LCh; warm: LCh } | null {
  const chroma: Key[] = swatches
    .map((s) => ({ lch: labToLch(s.lab), weight: s.weight }))
    .filter((k) => k.lch[1] >= CHROMATIC_MIN && k.weight >= 0.03);
  if (chroma.length === 0) return null;
  // the most colourful + present swatches compete; pure warmth decides cool vs warm
  const score = (k: Key) => warmth(k.lch[2]);
  const byWarmth = [...chroma].sort((a, b) => score(a) - score(b) || b.weight - a.weight);
  const cool = byWarmth[0];
  const warm = byWarmth[byWarmth.length - 1];
  if (cool === warm || Math.abs(hueDelta(cool.lch[2], warm.lch[2])) < 20) {
    // one hue family: nudge it ±12° towards cool (blue, 250°) and warm (orange, 50°)
    const k = [...chroma].sort((a, b) => b.weight * (0.5 + b.lch[1] * 4) - a.weight * (0.5 + a.lch[1] * 4))[0].lch;
    const toward = (target: number) => mixHue(k[2], target, Math.min(1, 12 / Math.max(1, Math.abs(hueDelta(k[2], target)))));
    return { cool: [k[0], k[1], toward(250)], warm: [k[0], k[1], toward(WARM_HUE)] };
  }
  return { cool: cool.lch, warm: warm.lch };
}

/** Background hue/chroma/lightness reference: the largest chromatic area, else the largest area. */
function backgroundRef(swatches: readonly Swatch[]): LCh {
  const lchs = swatches.map((s) => ({ lch: labToLch(s.lab), w: s.weight }));
  const chromatic = lchs.filter((k) => k.lch[1] >= CHROMATIC_MIN && k.w >= 0.05);
  const dom = lchs[0]?.lch ?? [0.3, 0, 250];
  const ref = chromatic[0]?.lch ?? dom;
  // lightness: area-weighted mean of the whole cover (a bright cover gets a slightly lighter base)
  const wSum = lchs.reduce((s, k) => s + k.w, 0) || 1;
  const L = lchs.reduce((s, k) => s + k.lch[0] * k.w, 0) / wSum;
  return [L, ref[1], ref[2]];
}

function rolesFor(bg: LCh, key: LCh | null, tone: PaletteTone, textHue: number, warmSide: boolean): PaletteRoles {
  const cs = tone.chroma;
  const L = clamp01(bg[0]);
  const deepL = clamp(0.12 + 0.07 * L + tone.lift, 0.1, 0.2);
  const midL = clamp(0.28 + 0.08 * L + tone.lift, 0.25, 0.38);
  const kH = key ? key[2] : bg[2];
  const kC = key ? key[1] : 0;
  const mono = !key;
  // the monochrome chorus still gets a whisper of warmth
  const monoC = mono && warmSide ? 0.018 : 0;
  const monoH = mono && warmSide ? WARM_HUE : kH;
  const deep = lchToSrgb([deepL, (mono ? monoC * 0.5 : Math.min(Math.max(bg[1], kC * 0.6) * 0.7, 0.06)) * cs, mono ? monoH : mixHue(bg[2], kH, 0.3)]);
  const mid = lchToSrgb([midL, (mono ? monoC : Math.min(Math.max(kC, bg[1]) * 0.75, 0.11)) * cs, mono ? monoH : mixHue(bg[2], kH, 0.8)]);
  const accentC = mono ? monoC * 1.5 : clamp(kC * 1.25, 0.08, 0.2) * cs;
  const accentL = mono ? 0.62 : clamp(key![0], 0.55, 0.72);
  const accent = lchToSrgb([accentL, accentC, mono ? monoH : kH]);
  const glow = lchToSrgb([0.86, accentC * 0.55, mono ? monoH : kH]);
  const hero = mono
    ? lchToSrgb([0.98, monoC, monoH])
    : lchToSrgb([warmSide ? 0.82 : 0.84, clamp(kC * 1.1, 0.06, 0.17) * Math.max(0.85, cs), kH]);
  const text = lchToSrgb([0.95, mono ? 0.004 : 0.012, textHue]);
  return { deep, mid, accent, glow, text, hero };
}

/** Brightest background tone a scene may put behind text (what contrast is measured against). */
export function backgroundCeiling(r: PaletteRoles): RGB {
  const a = srgbToOklab(r.mid);
  const b = srgbToOklab(r.accent);
  const t = 0.3;
  return lchToSrgb(labToLch([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]));
}

/** Lift text / hero (then darken backgrounds if needed) until both reach `min` contrast. */
export function enforceContrast(roles: PaletteRoles, min = MIN_TEXT_CONTRAST): PaletteRoles {
  const out: PaletteRoles = { ...roles };
  const lift = (role: 'text' | 'hero') => {
    let c = srgbToLch(out[role]);
    for (let i = 0; i < 60 && contrastRatio(out[role], backgroundCeiling(out)) < min && c[0] < 1; i++) {
      c = [Math.min(1, c[0] + 0.01), c[0] > 0.9 ? c[1] * 0.9 : c[1], c[2]];
      out[role] = lchToSrgb(c);
    }
  };
  for (let pass = 0; pass < 12; pass++) {
    lift('text');
    lift('hero');
    const ceiling = backgroundCeiling(out);
    if (contrastRatio(out.text, ceiling) >= min && contrastRatio(out.hero, ceiling) >= min) break;
    // out of lightness: darken the backgrounds a step
    for (const role of ['mid', 'accent', 'deep'] as const) {
      const c = srgbToLch(out[role]);
      out[role] = lchToSrgb([Math.max(0.04, c[0] - 0.03), c[1], c[2]]);
    }
  }
  return out;
}

export interface BuildPaletteOptions {
  source: Palette['source'];
  /** mood once known (tunes chroma / lightness); null before */
  mood?: SongMood | null;
}

export function buildPalette(swatches: readonly Swatch[], opts: BuildPaletteOptions): Palette {
  const tone = moodTone(opts.mood ?? null);
  const sw = swatches.length ? swatches : [swatchFromSrgb([0.1, 0.11, 0.14], 1)];
  const bg = backgroundRef(sw);
  const keys = keyColors(sw);
  return {
    source: opts.source,
    swatches: sw.map((s) => ({ ...s })),
    ...withPaper(
      enforceContrast(rolesFor(bg, keys?.cool ?? null, tone, bg[2], false)),
      enforceContrast(rolesFor(bg, keys?.warm ?? null, tone, bg[2], true)),
    ),
  };
}

export function withPaper(verse: PaletteRoles, chorus: PaletteRoles): Pick<Palette, 'verse' | 'chorus' | 'paperVerse' | 'paperChorus'> {
  return { verse, chorus, paperVerse: paperRoles(verse), paperChorus: paperRoles(chorus) };
}

// ---------------------------------------------------------------------------------------
// Stage 6D: light paper, dark ink (polarity 'light')
//
// The scenes keep drawing the song's DARK palette; the background maps its result to paper
// (the same function in GLSL, glsl.ts PAPER): OKLab lightness turned over (dark ground → paper,
// light accents → ink), chroma eased off near paper (print paper is never saturated), a faint
// warm paper tint. Text and hero become dark inks measured against the darkest tone a scene may
// put behind the words on paper (toPaper of the dark background ceiling). Mirrored exactly by
// PAPER_GLSL below — change both together.

const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** OKLab lightness on paper of a dark-palette lightness */
export const paperL = (L: number) => clamp(1.08 - 0.95 * L, 0.04, 0.965);

/** a dark-palette colour (sRGB) as it shows on paper */
export function toPaper(c: RGB): RGB {
  const [L, a, b] = srgbToOklab(c);
  const L2 = paperL(L);
  const k = 0.45 + 0.55 * (1 - smoothstep(0.45, 0.85, L2));
  const tint = smoothstep(0.7, 0.95, L2);
  const lin = oklabToLinear([L2, a * k + 0.002 * tint, b * k + 0.008 * tint]);
  return [linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])].map(clamp01) as RGB;
}

/** what a scene's darkest tone behind the words is on paper (text contrast is measured against it) */
export const paperCeiling = (r: PaletteRoles) => toPaper(backgroundCeiling(r));

/**
 * Light-paper roles from the (contrast-checked) dark roles: backgrounds unchanged (dark
 * semantics), text a near-black ink faintly tinted like the dark text, hero the section's key
 * colour as a deep ink. Inks darken until both reach `min` against paperCeiling; if they run out
 * the paper behind the text is lightened (= the dark mid / accent darkened).
 */
export function paperRoles(dark: PaletteRoles, min = MIN_TEXT_CONTRAST): PaletteRoles {
  const out: PaletteRoles = { ...dark };
  const t = srgbToLch(dark.text);
  const h = srgbToLch(dark.hero);
  out.text = lchToSrgb([0.25, Math.min(0.02, t[1] * 1.5 + 0.006), t[2]]);
  out.hero = lchToSrgb([0.44, clamp(h[1] * 1.15, 0, 0.16), h[2]]);
  const darken = (role: 'text' | 'hero') => {
    let c = srgbToLch(out[role]);
    for (let i = 0; i < 60 && contrastRatio(out[role], paperCeiling(out)) < min && c[0] > 0.05; i++) {
      c = [Math.max(0.05, c[0] - 0.01), c[1], c[2]];
      out[role] = lchToSrgb(c);
    }
  };
  for (let pass = 0; pass < 12; pass++) {
    darken('text');
    darken('hero');
    const ceil = paperCeiling(out);
    if (contrastRatio(out.text, ceil) >= min && contrastRatio(out.hero, ceil) >= min) break;
    for (const role of ['mid', 'accent'] as const) {
      const c = srgbToLch(out[role]);
      out[role] = lchToSrgb([Math.max(0.04, c[0] - 0.03), c[1], c[2]]);
    }
  }
  return out;
}

/** Display roles on paper: backgrounds mapped to paper by `paper` (0..1), text / hero as given. */
export function paperDisplay(r: PaletteRoles, paper: number, out?: PaletteRoles): PaletteRoles {
  const o = out ?? ({} as PaletteRoles);
  for (const k of ['deep', 'mid', 'accent', 'glow'] as const) o[k] = paper <= 0 ? [...r[k]] as RGB : mixLab(r[k], toPaper(r[k]), paper);
  o.text = [...r.text] as RGB;
  o.hero = [...r.hero] as RGB;
  return o;
}

/** GLSL twin of toPaper (linear sRGB in/out); needs nothing else. */
export const PAPER_GLSL = /* glsl */ `
vec3 paperLinToLab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0); m = pow(max(m, 0.0), 1.0 / 3.0); s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
vec3 paperLabToLin(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return max(vec3(0.0), vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s));
}
vec3 toPaper(vec3 lin) {
  vec3 o = paperLinToLab(lin);
  float L2 = clamp(1.08 - 0.95 * o.x, 0.04, 0.965);
  float k = 0.45 + 0.55 * (1.0 - smoothstep(0.45, 0.85, L2));
  float tint = smoothstep(0.7, 0.95, L2);
  return min(paperLabToLin(vec3(L2, o.y * k + 0.002 * tint, o.z * k + 0.008 * tint)), vec3(1.0));
}
`;

// ---------------------------------------------------------------------------------------
// per-frame resolution

/**
 * Straight OKLab mix: between two different hues it passes through a calmer, greyer tone
 * instead of sweeping through hues the cover does not have.
 */
function mixLab(a: RGB, b: RGB, t: number): RGB {
  if (t <= 0) return [...a] as RGB;
  if (t >= 1) return [...b] as RGB;
  const x = srgbToOklab(a);
  const y = srgbToOklab(b);
  return lchToSrgb(labToLch([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]));
}

/** Roles of the moment: verse → chorus by `warm` (0..1, see background/drive.ts). */
export function resolveRoles(p: Palette, warm: number, out?: PaletteRoles, paper = false): PaletteRoles {
  // a colour script's sections are two different hues: in between lies mud, so the change is quick
  // and the half-warm sections (break, resolve) keep the verse's colours
  const t = p.source === 'song' ? smoothstep(0.32, 0.68, warm) : clamp01(warm);
  const r = out ?? ({} as PaletteRoles);
  const a = paper ? p.paperVerse : p.verse;
  const b = paper ? p.paperChorus : p.chorus;
  for (const k of PALETTE_ROLES) r[k] = mixLab(a[k], b[k], t);
  return r;
}

/** Crossfade two palettes' roles (track / lock transitions). */
export function mixRoles(a: PaletteRoles, b: PaletteRoles, t: number, out?: PaletteRoles): PaletteRoles {
  const r = out ?? ({} as PaletteRoles);
  for (const k of PALETTE_ROLES) r[k] = mixLab(a[k], b[k], t);
  return r;
}

/** Rotate the hue of the background roles (per-scene seeded variation), text / hero untouched. */
export function rotateBackground(r: PaletteRoles, deg: number): PaletteRoles {
  if (!deg) return r;
  const out = { ...r };
  for (const k of ['deep', 'mid', 'accent', 'glow'] as const) {
    const c = srgbToLch(r[k]);
    out[k] = lchToSrgb([c[0], c[1], c[2] + deg]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// debug override (`&palette=`)

/**
 * `fallback` / `seed` → ignore the artwork; `ff3366,1a1a2e,ffd166` → these colours as the
 * cover's swatches (first = most dominant). Anything else → null (no override).
 */
export function parsePaletteOverride(s: string | undefined | null): Swatch[] | 'fallback' | null {
  if (!s) return null;
  const v = s.trim().toLowerCase();
  if (v === 'fallback' || v === 'seed') return 'fallback';
  const cols = v.split(/[,\s]+/).map(parseHex).filter((c): c is RGB => !!c);
  if (!cols.length) return null;
  const raw = cols.map((_, i) => 1 / (i + 1.5));
  const sum = raw.reduce((a, b) => a + b, 0);
  return cols.map((c, i) => swatchFromSrgb(c, raw[i] / sum));
}

