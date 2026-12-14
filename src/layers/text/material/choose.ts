// Text materials — which "material" the lyric is made of, per background scene (pure, tested).
//
// The lyric should belong to the scene's world instead of reading as type laid on top of a
// background. Every scene names a material for the words (SCENE_TEXT_MATERIAL); the shader is
// ./shader.ts, the runtime ./TextMaterials.ts. Subtle by default, stronger on the hero word;
// legibility first (the palette's text / hero roles keep their contrast — a material only
// varies ink density ≥ 0.82 toward the ground, erodes edges by < 1 % of the em, adds light).
//
// References (craft, not presets):
//   glass     rain-glass — a word wiped into a fogged window: the cleared letter is lit by the
//             city behind it, beads of condensation left on its border, a rare drip (hero)
//   neon      glow-lines / neon kit — a bent glass tube (Neon sign craft): hot core, tinted glass
//             edge, halation; the tube ignites with a short flicker; unlit glass before it lights
//   ink       type-wall / light paper — letterpress / screen ink: density grain, a fuller rim
//             where ink pools, a slightly eaten edge
//   screen    halftone — ink + a fine dot screen inside the letters (Kuntzel + Deygas, Spider-Verse)
//   riso      riso — coarse riso grain + a second ink plate out of register (see ../imperfect.ts)
//   cutpaper  cut-paper — Saul Bass: the hero is a cut paper piece casting a soft shadow
//   film      film-grit — Kyle Cooper's Se7en titles: grain in the letters, the gate weave of
//             the scene, a rare scratch through the hero
//   light     nebula / starfield — words emit faint light into the fog; motes part around them
//   dither    dither — the letter edges dithered on the scene's own Bayer grid (Obra Dinn)
//   plain     gradient, op-art, double-exposure, metaball — their own language is enough
import type { SceneId } from '../../background/scenes/types';
import type { StyleFamily } from '../../../plan/styleKit';

export const TEXT_MATERIALS = ['plain', 'glass', 'neon', 'ink', 'screen', 'riso', 'cutpaper', 'film', 'light', 'dither'] as const;
export type TextMaterialId = (typeof TEXT_MATERIALS)[number];

/** shader index of a material (./shader.ts branches on it) */
export function materialIndex(id: TextMaterialId): number {
  return TEXT_MATERIALS.indexOf(id);
}

export const SCENE_TEXT_MATERIAL: Readonly<Record<SceneId, TextMaterialId>> = {
  gradient: 'plain',
  nebula: 'light',
  starfield: 'light',
  'rain-glass': 'glass',
  halftone: 'screen',
  riso: 'riso',
  'cut-paper': 'cutpaper',
  'op-art': 'plain',
  'type-wall': 'ink',
  'film-grit': 'film',
  dither: 'dither',
  'double-exposure': 'plain',
  'glow-lines': 'neon',
  metaball: 'plain',
  // package 11D (background agent): single rows — print scenes take ink
  'void-light': 'plain', // one lamp in the dark: the words must not be a second one
  'tape-minimal': 'plain',
  'pulsar-ridges': 'plain',
  'charcoal-palimpsest': 'ink',
  'title-list': 'ink',
  'ink-water': 'plain', // the halo read as a thick outline on the black water
  'musica-viva': 'plain',
  glacier: 'plain',
  'word-map': 'ink',
  'cel-sky': 'plain',
  'wrapped-shapes': 'plain',
  'color-code': 'plain',
  // package 12C: lit places — the words stay plain, the scene holds the light
  'stage-led': 'plain',
  caustics: 'plain',
  candlelit: 'plain',
  'eclipse-totality': 'plain',
  'chrome-relic': 'plain',
};

/** Materials that light up (glass, neon, light) have no place on light paper: printed ink instead. */
const NEEDS_DARK: ReadonlySet<TextMaterialId> = new Set(['glass', 'neon', 'light']);

export interface MaterialContext {
  /** 0..1 light paper (PaletteStore.paper) */
  paper: number;
  /** the plan's style kit primary family */
  kit?: StyleFamily | null;
}

/** The material of one scene (no context). Unknown scene → plain. */
export function sceneTextMaterial(sceneId: string | null | undefined): TextMaterialId {
  return (sceneId && (SCENE_TEXT_MATERIAL as Record<string, TextMaterialId>)[sceneId]) || 'plain';
}

/**
 * The material of a scene in the song's context: on light paper the luminous materials become
 * printed ink (and a plain scene prints too); a neon-kit song lights a plain / light scene as
 * neon tubes (neon is the kit's own material).
 */
export function materialFor(sceneId: string | null | undefined, ctx: MaterialContext): TextMaterialId {
  const base = sceneTextMaterial(sceneId);
  if (ctx.paper >= 0.5) return base === 'plain' || NEEDS_DARK.has(base) ? 'ink' : base;
  if (ctx.kit === 'neon' && (base === 'plain' || base === 'light')) return 'neon';
  return base;
}

export interface MaterialMix {
  /** material under the crossfade (the neutral scene's) and over it (the chosen scene's) */
  a: TextMaterialId;
  b: TextMaterialId;
  /** 0..1 weight of b */
  t: number;
}

export interface SceneState {
  neutralId: string | null;
  id: string | null;
  /** 0..1 crossfade neutral → chosen */
  fade: number;
}

/**
 * The material(s) of this frame: crossfades with the scene (one material per scene, the two
 * blended while the scene fades in). `forced` = `&textmat=<scene id>|off` (debug): that scene's
 * material (in context) from the first frame, no fade.
 */
export function materialMix(scene: SceneState, ctx: MaterialContext, forced?: string | null): MaterialMix {
  if (forced) {
    const m = forced === 'off' ? 'plain' : (TEXT_MATERIALS as readonly string[]).includes(forced) ? forced as TextMaterialId : materialFor(forced, ctx);
    return { a: m, b: m, t: 0 };
  }
  const a = materialFor(scene.neutralId, ctx);
  if (!scene.id) return { a, b: a, t: 0 };
  const b = materialFor(scene.id, ctx);
  const t = Math.max(0, Math.min(1, scene.fade));
  if (a === b || t >= 1) return { a: b, b, t: 0 };
  return { a, b, t };
}

/** Weight of one material in a mix (0..1). */
export function materialWeight(mix: MaterialMix, id: TextMaterialId): number {
  return (mix.a === id ? 1 - mix.t : 0) + (mix.b === id ? mix.t : 0);
}

/** Debug label: "glass" or "plain → glass 40%". */
export function describeMix(mix: MaterialMix): string {
  return mix.t > 0 && mix.a !== mix.b ? `${mix.a} → ${mix.b} ${(mix.t * 100).toFixed(0)}%` : mix.a;
}

// ---- material moments (pure, seek-safe) ------------------------------------------------

const hash = (a: number, b: number): number => {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return ((h >>> 0) % 100003) / 100003;
};

/** neon tube ignition: ≤ 150 ms, never below 0.35, then steady (no strobe) */
export const IGNITE = { sec: 0.15, floor: 0.35 } as const;

/**
 * Brightness multiplier of a neon word `dt` seconds after it appears: the tube catches with two
 * or three short dips (different per word), steady from IGNITE.sec on.
 */
export function igniteFlicker(dt: number, seed: number): number {
  if (dt >= IGNITE.sec || dt < 0) return dt < 0 ? 0 : 1;
  // 6 slices of 25 ms; 2–3 of the first five are dips, the brightness climbs through the rest
  const slice = Math.min(5, Math.floor(dt / 0.025));
  const ramp = 0.55 + 0.45 * (dt / IGNITE.sec);
  const dip = slice < 5 && hash(seed, slice) < (slice < 2 ? 0.55 : 0.35);
  return Math.max(IGNITE.floor, dip ? IGNITE.floor + 0.15 * hash(seed, slice + 11) : ramp);
}

/** unlit glass of a neon word that has not lit yet (opacity) */
export const UNLIT_OPACITY = 0.07;

/** film scratch through the hero: per 12 fps film frame, rare, lasts 2 frames */
export const SCRATCH = { chance: 0.035, frames: 2, fps: 12 } as const;

/**
 * The scratch on the hero at song time `t` (film material): null, or its x position as a
 * fraction 0..1 of the word and its strength. Deterministic per (seed, film frame).
 */
export function scratchAt(t: number, seed: number): { x: number; strength: number } | null {
  const fr = Math.floor(t * SCRATCH.fps);
  for (let k = 0; k < SCRATCH.frames; k++) {
    const f = fr - k;
    if (hash(seed ^ 0x5c4a7c, f) < SCRATCH.chance) return { x: 0.12 + 0.76 * hash(seed, f * 3 + 1), strength: k === 0 ? 1 : 0.6 };
  }
  return null;
}

/** film gate weave of the lyric (stage units at z = 0): same 12 fps steps and amplitude as the scene's */
export const WEAVE = { amp: 1.6, fps: 12 } as const;

export function gateWeave(t: number, seed: number): { x: number; y: number } {
  const fr = Math.floor(t * WEAVE.fps);
  return { x: (hash(seed ^ 0x6a7e, fr) - 0.5) * WEAVE.amp, y: (hash(seed ^ 0x77e1, fr) - 0.5) * WEAVE.amp };
}

/** rain-glass drip from a hero letter: rare (share of hero lines), its letter and start delay */
export const DRIP = { chance: 0.28, minLines: 4, lengthEm: 0.32, growSec: 1.4, holdSec: 1.2, delaySec: [0.35, 0.9] } as const;

/**
 * Does the hero of this line drip (glass material)? Deterministic; never two drips closer
 * than DRIP.minLines lines (checked against the previous candidate lines, so it is pure).
 */
export function dripFor(seed: number, lineIndex: number): { letter: number; delay: number } | null {
  const wants = (i: number) => i >= 0 && hash(seed ^ 0xd819, i) < DRIP.chance;
  if (!wants(lineIndex)) return null;
  // only the first of a run of candidates closer than minLines keeps its drip
  let i = lineIndex - 1;
  let gap = 1;
  while (gap < DRIP.minLines && i >= 0) {
    if (wants(i) && dripFor(seed, i)) return null;
    i--;
    gap++;
  }
  const [d0, d1] = DRIP.delaySec;
  return { letter: hash(seed, lineIndex * 7 + 3), delay: d0 + (d1 - d0) * hash(seed, lineIndex * 7 + 5) };
}
