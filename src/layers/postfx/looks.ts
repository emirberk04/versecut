// Post-processing "looks" (CLAUDE.md §4, docs "Filtreler ve post-processing"): a look is a
// fixed set of ≤ 5 filters + a colour grade, chosen once per song. Every look is expressed in
// the same parameter struct (one shared uber-shader), so a crossfade between two looks is a
// plain lerp and switching never recompiles anything. Per frame only intensities move
// (drive.ts): bloom with the beat/bass, RGB split with trauma² and hero hits, flash, smear.
//
// Filters per look (a filter is "on" when its parameter is non-zero):
//   sinema     bars · grain · teal-orange grade · vignette                (ballads, emotional)
//   neon-gece  bloom · chromatic aberration · blue-purple grade · vignette · grain (night, electronic)
//   ham        near-B/W high-contrast grade · hard grain · glitch (hits) · vignette (rap, rock)
//   vhs        scanlines (+ tape tracking band) · grain · chromatic · glitch (hits) · washed grade (lo-fi, nostalgic)
//   ruya       soft bloom · mist (Pro-Mist halation) · light leak · pastel grade · soft vignette (dream pop, ambient)
//   kagit      halftone (shadows / mids only) · paper fibre · warm print grade · vignette (folk, indie, jazz)
//   temiz      light bloom · near-neutral grade — nothing else (bright pop)
//   gumus      silver gelatin: B/W grade toned sepia ↔ selenium · silver grain · halation · vignette (portraits, dark ballads, rap)
//   xerox      photocopy threshold + toner dust · paper fibre · grain · vignette (punk, garage, zine)
//   bleach     bleach bypass: half the colour, crushed blacks · grain · vignette · wide bars (metal, trap, dark)
//   aerochrome infrared film: greens turn magenta · low bloom · grain · vignette (psychedelic, shoegaze)
//   kirlian    corona discharge around the bright edges, 12 fps · bloom · chromatic · grade (techno, rave)
//   capraz     cross processing: yellow-green light over blue shadows, high colour · grain · vignette · leak (britpop, 90s)
//   neutral    soft grade · light grain · light vignette — before the song is understood
// Craft references (Stage 6, never preset packs): VHS — the lo-fi texture of Spike Jonze's and
// Harmony Korine's camcorder videos; Rüya — the diffusion-filter halation of Lubezki / Sofia
// Coppola's Virgin Suicides (Ed Lachman); Kâğıt — letterpress / risograph print (Bon Iver's
// 22, A Million artwork by Eric Timothy Carlson); Temiz — the clean grade of Apple's own
// lyric / Dave Meyers pop videos: no texture between the viewer and the colour.
// Package 11D references: Gümüş — Anton Corbijn's music portraits, silver gelatin prints toned by
// hand; Fotokopi — David Carson's Ray Gun and the punk zines' third-generation copies; Ağartma —
// Darius Khondji's Se7en (silver retention), Kamiński's Saving Private Ryan; Kızılötesi — Richard
// Mosse's Infra / The Enclave (Kodak Aerochrome); Kirlian — Tom Kan and Thorsten Fleisch's titles
// for Enter the Void; Çapraz işlem — E-6 film in C-41 baths, 90s music press photography.
// Not counted as look filters (they are 0 at rest and belong to the impact system shared by
// every look): hero white flash, trauma²/hero RGB split, camera motion smear.

import type { StyleFamily } from '../../plan/styleKit';

export type RGB = [number, number, number];

export interface LookParams {
  // ---- colour grade (ASC-CDL-like, linear light) --------------------------------------
  lift: RGB;
  gamma: RGB;
  gain: RGB;
  /** 0 = black & white, 1 = untouched */
  saturation: number;
  /** log contrast around mid grey, 1 = untouched */
  contrast: number;
  /** split toning: tint of the shadows / highlights (white = none) and its strength 0..1 */
  shadowTint: RGB;
  highlightTint: RGB;
  toneAmount: number;
  // ---- filters (0 = off) ----------------------------------------------------------------
  /** cinema bars: target frame aspect (2.0–2.4), 0 = off; capped so bars stay in the safe margin */
  barsAspect: number;
  /** 0..1 how far the bars are in (only used while crossfading; undefined = fully in) */
  barsAmount?: number;
  /** film grain strength 0..1 and grain size in CSS px */
  grain: number;
  grainSize: number;
  /** edge darkening 0..1 */
  vignette: number;
  /** bloom: base intensity, extra on beat/bass, luminance threshold */
  bloom: number;
  bloomPulse: number;
  bloomThreshold: number;
  /** chromatic aberration (fraction of the screen): always-on base */
  ca: number;
  // ---- impact response (shared system, scaled per look) ---------------------------------
  /** RGB split added × trauma² */
  caTrauma: number;
  /** RGB split added during a hero word's first ~150 ms */
  caHero: number;
  /** glitch strength on selected hits, 0 = never */
  glitch: number;
  /** multiplier of the Director's white flash */
  flash: number;
  // ---- Stage 6 filters (0 = off) ----------------------------------------------------------
  /** VHS scanlines 0..1 (+ a slow tape tracking band) and their spacing in CSS px */
  scanlines: number;
  scanlineSize: number;
  /** Pro-Mist halation 0..1: dark pixels next to bright ones lift (soft glow, edges stay) */
  mist: number;
  /** light leak 0..1 from one screen edge (never the centre), its colour and edge angle (radians) */
  leak: number;
  leakColor: RGB;
  leakAngle: number;
  /** halftone dot screen 0..1 (shadows / mids only: light text stays solid) and cell size, CSS px */
  halftone: number;
  halftoneSize: number;
  /** paper fibre texture 0..1 */
  paper: number;
  // ---- package 11D filters (0 = off) --------------------------------------------------------
  /** film halation 0..1: light scattered back through the emulsion, a warm red rim on bright edges */
  halation: number;
  /** photocopy 0..1: soft threshold to black / white + toner dust; what lies under the palette ceiling stays black */
  threshold: number;
  /** infrared film 0..1: greens (and only greens) turn magenta, lightness kept */
  infra: number;
  /** corona discharge 0..1 around bright shapes, re-seeded at 12 fps (local, small: no strobe) */
  corona: number;
}

export type LookId = 'neutral' | 'sinema' | 'neon-gece' | 'ham' | 'vhs' | 'ruya' | 'kagit' | 'temiz'
  | 'gumus' | 'xerox' | 'bleach' | 'aerochrome' | 'kirlian' | 'capraz';
export const LOOK_IDS: readonly LookId[] = [
  'sinema', 'neon-gece', 'ham', 'vhs', 'ruya', 'kagit', 'temiz',
  'gumus', 'xerox', 'bleach', 'aerochrome', 'kirlian', 'capraz',
];

export interface LookDef {
  id: LookId;
  label: string;
  /** documented filter list (≤ 5) — checked against the params in the tests */
  filters: ('bars' | 'grain' | 'grade' | 'vignette' | 'bloom' | 'chromatic' | 'glitch' | 'scanlines' | 'mist' | 'leak' | 'halftone' | 'paper'
    | 'halation' | 'threshold' | 'infra' | 'corona')[];
  /** edit families (src/plan/styleKit.ts): selectLook leans towards the song's kit */
  families: StyleFamily[];
  base: LookParams;
}

const W: RGB = [1, 1, 1];
const Z: RGB = [0, 0, 0];
/** the Stage 6 filters, all off (spread into the older looks) */
const OFF6 = {
  scanlines: 0, scanlineSize: 3, mist: 0, leak: 0, leakColor: [1, 0.6, 0.35] as RGB, leakAngle: 0.6,
  halftone: 0, halftoneSize: 5, paper: 0, halation: 0, threshold: 0, infra: 0, corona: 0,
};

export const LOOKS: Record<LookId, LookDef> = {
  neutral: {
    id: 'neutral', label: 'Nötr', filters: ['grade', 'grain', 'vignette'], families: [],
    base: {
      lift: Z, gamma: W, gain: W, saturation: 1, contrast: 1.04, shadowTint: W, highlightTint: W, toneAmount: 0,
      barsAspect: 0, grain: 0.05, grainSize: 1.2, vignette: 0.25,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.8, ca: 0,
      caTrauma: 0.0025, caHero: 0.005, glitch: 0, flash: 0.45, ...OFF6,
    },
  },
  sinema: {
    id: 'sinema', label: 'Sinema', filters: ['bars', 'grain', 'grade', 'vignette'], families: ['cinematic'],
    base: {
      lift: [0.0, 0.012, 0.02], gamma: [0.98, 1.0, 1.03], gain: [1.04, 1.0, 0.95],
      saturation: 0.9, contrast: 1.12,
      shadowTint: [0.55, 0.95, 1.05], highlightTint: [1.15, 0.95, 0.75], toneAmount: 0.55,
      barsAspect: 2.1, grain: 0.09, grainSize: 1.4, vignette: 0.42,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.85, ca: 0,
      caTrauma: 0.003, caHero: 0.006, glitch: 0, flash: 0.5, ...OFF6,
    },
  },
  'neon-gece': {
    id: 'neon-gece', label: 'Neon gece', filters: ['bloom', 'chromatic', 'grade', 'vignette', 'grain'], families: ['neon'],
    base: {
      lift: [0.01, 0.0, 0.035], gamma: [1.0, 0.96, 1.06], gain: [1.05, 0.92, 1.12],
      saturation: 1.25, contrast: 1.1,
      shadowTint: [0.6, 0.55, 1.3], highlightTint: [1.2, 0.8, 1.15], toneAmount: 0.6,
      barsAspect: 0, grain: 0.04, grainSize: 1.1, vignette: 0.38,
      bloom: 0.9, bloomPulse: 0.9, bloomThreshold: 0.45, ca: 0.0006,
      caTrauma: 0.0035, caHero: 0.007, glitch: 0, flash: 0.5, ...OFF6,
    },
  },
  ham: {
    id: 'ham', label: 'Ham', filters: ['grade', 'grain', 'glitch', 'vignette'], families: ['raw'],
    base: {
      lift: [0, 0, 0], gamma: [0.95, 0.95, 0.95], gain: [1.08, 1.08, 1.08],
      saturation: 0.06, contrast: 1.45,
      shadowTint: W, highlightTint: W, toneAmount: 0,
      barsAspect: 0, grain: 0.2, grainSize: 1.8, vignette: 0.5,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.004, caHero: 0.007, glitch: 0.85, flash: 0.6, ...OFF6,
    },
  },
  vhs: {
    id: 'vhs', label: 'VHS', filters: ['scanlines', 'grain', 'chromatic', 'glitch', 'grade'], families: ['neon', 'raw'],
    base: {
      // tape: lifted blacks, clipped soft highlights, a little magenta-green drift, low contrast
      lift: [0.035, 0.03, 0.045], gamma: [1.02, 1.0, 0.98], gain: [0.97, 0.96, 0.93],
      saturation: 0.82, contrast: 0.92,
      shadowTint: [0.95, 1.05, 1.1], highlightTint: [1.1, 1.0, 0.88], toneAmount: 0.35,
      barsAspect: 0, grain: 0.11, grainSize: 1.6, vignette: 0,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0.0011,
      caTrauma: 0.003, caHero: 0.006, glitch: 0.55, flash: 0.45,
      ...OFF6, scanlines: 0.16, scanlineSize: 3,
    },
  },
  ruya: {
    id: 'ruya', label: 'Rüya', filters: ['bloom', 'mist', 'leak', 'grade', 'vignette'], families: ['dreamy'],
    base: {
      // pastel: lifted, softened blacks, gentle saturation, warm-rose highlights over lilac shadows
      lift: [0.03, 0.025, 0.04], gamma: [1.04, 1.03, 1.02], gain: [1.02, 0.99, 1.0],
      saturation: 0.86, contrast: 0.94,
      shadowTint: [0.95, 0.9, 1.15], highlightTint: [1.12, 0.98, 0.95], toneAmount: 0.4,
      barsAspect: 0, grain: 0, grainSize: 1.2, vignette: 0.22,
      bloom: 0.55, bloomPulse: 0.35, bloomThreshold: 0.55, ca: 0,
      caTrauma: 0.002, caHero: 0.004, glitch: 0, flash: 0.4,
      ...OFF6, mist: 0.38, leak: 0.32, leakColor: [1, 0.62, 0.42], leakAngle: 0.7,
    },
  },
  kagit: {
    id: 'kagit', label: 'Kâğıt', filters: ['halftone', 'paper', 'grade', 'vignette'], families: ['editorial'],
    base: {
      // print: warm paper white point, ink-dense shadows, slightly desaturated, sepia split
      lift: [0.02, 0.016, 0.008], gamma: [1.0, 0.99, 0.96], gain: [1.03, 1.0, 0.92],
      saturation: 0.8, contrast: 1.06,
      shadowTint: [1.05, 0.98, 0.9], highlightTint: [1.1, 1.0, 0.82], toneAmount: 0.4,
      barsAspect: 0, grain: 0, grainSize: 1.2, vignette: 0.3,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.002, caHero: 0.004, glitch: 0, flash: 0.35,
      ...OFF6, halftone: 0.55, halftoneSize: 5, paper: 0.5,
    },
  },
  temiz: {
    id: 'temiz', label: 'Temiz', filters: ['bloom', 'grade'], families: ['kinetic'],
    base: {
      lift: Z, gamma: W, gain: [1.01, 1.0, 0.99], saturation: 1.06, contrast: 1.03,
      shadowTint: W, highlightTint: W, toneAmount: 0,
      barsAspect: 0, grain: 0, grainSize: 1, vignette: 0,
      bloom: 0.3, bloomPulse: 0.35, bloomThreshold: 0.72, ca: 0,
      caTrauma: 0.0025, caHero: 0.005, glitch: 0, flash: 0.5,
      ...OFF6,
    },
  },
  gumus: {
    id: 'gumus', label: 'Gümüş', filters: ['grade', 'grain', 'halation', 'vignette'], families: ['cinematic', 'raw'],
    base: {
      // silver gelatin: no colour but the toning bath, a long S-curve, deep but open blacks
      lift: [0.004, 0.004, 0.004], gamma: [1.04, 1.04, 1.04], gain: [1.08, 1.08, 1.08],
      saturation: 0, contrast: 1.28,
      shadowTint: [1.06, 1.0, 0.93], highlightTint: [1.08, 1.0, 0.88], toneAmount: 0.6,
      barsAspect: 0, grain: 0.15, grainSize: 1.7, vignette: 0.46,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.0015, caHero: 0.002, glitch: 0, flash: 0.5, ...OFF6, halation: 0.5,
    },
  },
  xerox: {
    id: 'xerox', label: 'Fotokopi', filters: ['threshold', 'paper', 'grain', 'grade', 'vignette'], families: ['raw', 'editorial'],
    base: {
      lift: Z, gamma: W, gain: W, saturation: 0.35, contrast: 1.05,
      shadowTint: W, highlightTint: [1.02, 1.0, 0.95], toneAmount: 0.3,
      barsAspect: 0, grain: 0.1, grainSize: 1.6, vignette: 0.2,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.002, caHero: 0.004, glitch: 0, flash: 0.45, ...OFF6, threshold: 0.9, paper: 0.4,
    },
  },
  bleach: {
    id: 'bleach', label: 'Ağartma', filters: ['grade', 'grain', 'vignette', 'bars'], families: ['cinematic', 'raw'],
    base: {
      // silver left in the print: half the colour, blacks crushed, metal-grey highlights
      lift: [0, 0.002, 0.004], gamma: [0.93, 0.94, 0.94], gain: [1.16, 1.15, 1.1],
      saturation: 0.46, contrast: 1.42,
      shadowTint: [0.88, 1.02, 1.06], highlightTint: [1.03, 1.02, 0.94], toneAmount: 0.45,
      barsAspect: 2.35, grain: 0.15, grainSize: 1.6, vignette: 0.5,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.003, caHero: 0.005, glitch: 0, flash: 0.55, ...OFF6,
    },
  },
  aerochrome: {
    id: 'aerochrome', label: 'Kızılötesi', filters: ['infra', 'grade', 'bloom', 'grain', 'vignette'], families: ['dreamy', 'neon'],
    base: {
      // the stock's own cast even without foliage: rose light, petrol shadows
      lift: [0.006, 0.0, 0.016], gamma: [1.03, 0.97, 1.02], gain: [1.08, 0.96, 1.02],
      saturation: 1.18, contrast: 1.1,
      shadowTint: [0.62, 0.95, 1.12], highlightTint: [1.25, 0.82, 0.98], toneAmount: 0.6,
      barsAspect: 0, grain: 0.08, grainSize: 1.5, vignette: 0.32,
      bloom: 0.3, bloomPulse: 0.2, bloomThreshold: 0.6, ca: 0,
      caTrauma: 0.002, caHero: 0.005, glitch: 0, flash: 0.45, ...OFF6, infra: 0.9,
    },
  },
  kirlian: {
    id: 'kirlian', label: 'Kirlian', filters: ['corona', 'bloom', 'chromatic', 'grade'], families: ['neon'],
    base: {
      lift: [0.0, 0.0, 0.012], gamma: [0.97, 0.95, 1.04], gain: [1.02, 0.98, 1.1],
      saturation: 1.15, contrast: 1.22,
      shadowTint: [0.65, 0.6, 1.3], highlightTint: [0.98, 0.95, 1.1], toneAmount: 0.45,
      barsAspect: 0, grain: 0, grainSize: 1, vignette: 0,
      bloom: 0.45, bloomPulse: 0.4, bloomThreshold: 0.6, ca: 0.0008,
      caTrauma: 0.0035, caHero: 0.007, glitch: 0, flash: 0.5, ...OFF6, corona: 0.85,
    },
  },
  capraz: {
    id: 'capraz', label: 'Çapraz işlem', filters: ['grade', 'grain', 'vignette', 'leak'], families: ['kinetic', 'raw'],
    base: {
      // slide film in negative chemistry: each channel bends its own way — red steepens, green
      // lifts the middle, blue is flattened (blue shadows, yellow highlights)
      lift: [0.0, 0.006, 0.042], gamma: [0.94, 1.07, 0.98], gain: [1.12, 1.08, 0.78],
      saturation: 1.28, contrast: 1.2,
      shadowTint: [0.62, 0.92, 1.35], highlightTint: [1.1, 1.12, 0.66], toneAmount: 0.5,
      barsAspect: 0, grain: 0.1, grainSize: 1.5, vignette: 0.4,
      bloom: 0, bloomPulse: 0, bloomThreshold: 0.9, ca: 0,
      caTrauma: 0.0025, caHero: 0.005, glitch: 0, flash: 0.5, ...OFF6, leak: 0.2, leakColor: [1, 0.5, 0.2],
    },
  },
};

export function cloneParams(p: LookParams): LookParams {
  return {
    ...p, lift: [...p.lift], gamma: [...p.gamma], gain: [...p.gain],
    shadowTint: [...p.shadowTint], highlightTint: [...p.highlightTint], leakColor: [...p.leakColor],
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (out: RGB, a: RGB, b: RGB, t: number) => {
  out[0] = lerp(a[0], b[0], t); out[1] = lerp(a[1], b[1], t); out[2] = lerp(a[2], b[2], t);
};

/** out = a → b at t (0..1). `out` may alias neither a nor b's arrays. */
export function lerpParams(out: LookParams, a: LookParams, b: LookParams, t: number): LookParams {
  lerp3(out.lift, a.lift, b.lift, t);
  lerp3(out.gamma, a.gamma, b.gamma, t);
  lerp3(out.gain, a.gain, b.gain, t);
  lerp3(out.shadowTint, a.shadowTint, b.shadowTint, t);
  lerp3(out.highlightTint, a.highlightTint, b.highlightTint, t);
  // a leak's colour / edge come from whichever look has the leak (no colour drift through grey)
  const leakSrc = b.leak > 0 || a.leak === 0 ? b : a;
  lerp3(out.leakColor, leakSrc.leakColor, leakSrc.leakColor, 0);
  out.leakAngle = leakSrc.leakAngle;
  for (const k of NUMERIC_KEYS) out[k] = lerp(a[k], b[k], t);
  // bars: fade the bar size, not the aspect (aspect 0 means "off")
  if (a.barsAspect === 0 || b.barsAspect === 0) {
    const on = a.barsAspect || b.barsAspect;
    out.barsAspect = on;
    out.barsAmount = a.barsAspect ? 1 - t : b.barsAspect ? t : 0;
  } else {
    out.barsAmount = 1;
  }
  return out;
}

const NUMERIC_KEYS = [
  'saturation', 'contrast', 'toneAmount', 'barsAspect', 'grain', 'grainSize', 'vignette', 'bloom', 'bloomPulse',
  'bloomThreshold', 'ca', 'caTrauma', 'caHero', 'glitch', 'flash',
  'scanlines', 'scanlineSize', 'mist', 'leak', 'halftone', 'halftoneSize', 'paper',
  'halation', 'threshold', 'infra', 'corona',
] as const satisfies readonly (keyof LookParams)[];

