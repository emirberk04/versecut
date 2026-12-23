// Background scene contract (Stage 4). A scene is the 4-layer stack of docs "Arka plan sistemi":
//   1. base shader   — full-screen field (GLSL function `vec3 sceneColor(vec2 p)`), rendered at a
//                      reduced resolution into a render target (backgrounds are soft) and upscaled
//   2. particles     — instanced sprites, positions computed analytically on the GPU from `travel`
//   3. motif objects — a few larger sprites; their kind follows the song's motif concept when it has one
//   4. depth fog     — shared by every scene (BackgroundLayer): darkens / flattens towards `deep`
//                      behind the text so the text always keeps its contrast
// Scenes are data + GLSL + small pure functions; the GPU plumbing is shared (../gpu). To add a
// scene: create ./myScene.ts exporting a SceneDef, register it in ./index.ts, add it to the
// selection table in ../selectScene.ts. background.test.ts checks every registered scene.
import type { Texture } from 'three';
import type { DirectorFrame, Plan } from '../../../core/types';
import type { SceneStory } from '../story';
import type { StyleFamily } from '../../../plan/styleKit';
import type { PaletteRole } from '../../shared/palette';

export type SceneId =
  | 'gradient' | 'nebula' | 'starfield' | 'rain-glass'
  // Stage 4b: graphic styles (print, paper, line, type)
  | 'halftone' | 'riso' | 'cut-paper' | 'op-art' | 'type-wall'
  // Stage 4c: more graphic styles (film, dither, silhouette, emissive lines)
  | 'film-grit' | 'dither' | 'double-exposure' | 'glow-lines'
  // Stage 6: the kinetic family's scene (visual music)
  | 'metaball'
  // Package 11D: the master-reference scenes (docs/genisletme-gorsel.md §2)
  | 'void-light' | 'tape-minimal' | 'pulsar-ridges' | 'charcoal-palimpsest' | 'title-list' | 'ink-water'
  | 'musica-viva' | 'glacier' | 'word-map' | 'cel-sky' | 'wrapped-shapes' | 'color-code'
  // Package 12C: docs/genisletme-motive.md (stage, water, candles, sky, object)
  | 'stage-led' | 'caustics' | 'candlelit' | 'eclipse-totality' | 'chrome-relic';

/** Per-song seeded variation of a scene (selectScene.varyScene). */
export interface SceneVariation {
  /** hue rotation of the background roles, degrees (small: the palette stays the cover's) */
  hue: number;
  /** particle density multiplier */
  density: number;
  /** motion speed multiplier */
  speed: number;
  /** domain-warp / feature scale multiplier */
  warp: number;
  /** free seeded numbers 0..1 the scene uses for its own layout (point arrangement, angles…) */
  r: [number, number, number, number];
}

/**
 * Everything a scene reacts to this frame (background/drive.ts). Already smoothed and
 * already scaled by the "one big thing at a time" calm factor — scenes just use it.
 */
export interface SceneDrive {
  /** song seconds */
  time: number;
  /** accumulated motion: song time weighted by speed (RMS, section level); never jumps backwards while playing */
  travel: number;
  /** song energy 0..1 (mood; 0.4 before it is known) */
  energy: number;
  /** section intensity 0..1: intro ≈ .45, verse ≈ .55, chorus ≈ .8, last chorus 1, breaths lower */
  level: number;
  /** palette warmth 0..1 (verse cool → chorus warm) */
  warm: number;
  /** slow bass swell 0..1 */
  bass: number;
  /** the kick drum 0..1: it moves the scene (../../../core/audio/parts.ts) */
  pulse: number;
  /** the snare 0..1: it cuts */
  snare: number;
  /** a hero word was just sung (envelope) 0..1 */
  spark: number;
  treble: number;
  /** 0..1: another layer owns the big moment (bigMove owner / high trauma) */
  calm: number;
  /** 0..1 text on screen (fog scrim; graphic scenes also thin out behind it) */
  text: number;
  /** beats on the song timeline, even numbers on the snare; meaningful only when beatLocked = 1 */
  beat: number;
  /** 1 with a locked live beat grid, else 0 (graphic scenes then step on song time instead) */
  beatLocked: number;
  /** the lyric on screen, smoothed (../textBox.ts): centre x/y, half w/h, screen heights */
  textBox: [number, number, number, number];
  /** the lyric box as of the current section (changes only at section cuts): layout decisions */
  textBoxSection: [number, number, number, number];
  /** screen width / height */
  aspect: number;
  /** the scene's story over the song (../story.ts): how much is happening, what has piled up, the resolution, the hush */
  story: SceneStory;
}

export type ParticleMode =
  | 'dust'     // slow drifting motes; lift > 0 turns them into rising embers (chorus)
  | 'flow'     // stars streaming towards the camera
  | 'rain'     // thin falling streaks far behind
  | 'snow'     // slow falling flakes with sway
  | 'bokeh'    // large out-of-focus light discs, slow drift
  | 'twinkle'  // fixed points of light that twinkle
  | 'shoot';   // rare shooting stars

export interface ParticleSpec {
  mode: ParticleMode;
  /** instances allocated (density can only lower the visible share) */
  count: number;
  /** diameter range, fraction of the screen height at depth 1 */
  size: [number, number];
  opacity: number;
  /** each particle mixes these two palette roles by a per-particle random */
  colors: [PaletteRole, PaletteRole];
  /** motion speed multiplier */
  speed: number;
  /** share of the particles there at a tide 0 and 1 (story): rain that starts as a drizzle. Absent = always all */
  tide?: [number, number];
  /** 'dust' only: how far warmth turns the drift into rising embers (0..1) */
  lift?: number;
  /** streak stretch along motion (flow / rain / shoot) */
  streak?: number;
}

export interface SceneMeta {
  id: SceneId;
  label: string;
  /** what the scene is for (docs table "Ruh hali") */
  mood: string;
  /** render-target scale of the base shader (fraction of the drawing buffer) */
  resolution: number;
  /** long-side cap of the RT in px (default gpu/BaseField RT_MAX); crisp patterns need more */
  rtMax?: number;
  /**
   * multiplier of the shared depth fog's always-on part (default 1). Flat graphic scenes whose
   * colours are already kept under the ceiling use less, so solid paper does not go grey.
   * There is no text scrim: nothing darkens behind the lyric (user, 11 Dec 2026).
   */
  fog?: number;
  /**
   * Stage 6D: the scene prints its own light-paper version (reads u_paper 0..1; behind the
   * lyric every tone stays at or above paperFloorL(), the paper ceiling the dark ink's contrast
   * is measured against — paperGuard()). Others are mapped to paper by the composite
   * (palette.ts toPaper), which inverts lightness: fine for soft fields, wrong for shadows and
   * for prints that should keep full-strength inks.
   */
  paperNative?: boolean;
  /**
   * package 12C: the picture has an up (floor, horizon, falling water, things that stand): after a
   * world-turn transition it is shown upright for the new direction (gpu/view.ts uprightTurn).
   */
  upright?: boolean;
  /** package 22: where this scene's light comes from now: [x, y, strength 0..1] in screen heights. Absent = a key light from the upper left */
  light?: (d: SceneDrive, p: { a: readonly number[]; b: readonly number[] }) => [number, number, number];
  /** Stage 6: edit families (src/plan/styleKit.ts); selectScene leans mildly towards the song's kit */
  families?: StyleFamily[];
  /**
   * Package 6A, graphic scenes that change state with a HARD cut (plate swap, re-cut, jump): the
   * state key read from this frame's params() output and the estimated full-frame relative
   * luminance change of one cut. The background reports each key change to the flash governor
   * (src/director/flashGovernor.ts) as a committed event; the attenuable flashes yield to it.
   */
  cut?: { key: (p: { a: readonly number[]; b: readonly number[] }) => number; delta: number };
}

/** What a scene texture is built from (SceneDef.texture). */
export interface SceneTextureInput {
  /** the song's plan (null before it arrives / without lyrics) */
  plan: Plan | null;
  /** song seed */
  seed: number;
  /** package 11D: the track's names (title-list); absent before a track / in tests */
  track?: { title: string; artist: string; album: string } | null;
}

/** numbers a live scene may write per frame (the `u_live[]` uniform) */
export const LIVE_FLOATS = 40;

/** What a scene's live helper sees each frame (SceneDef.live). */
export interface SceneLiveInput {
  frame: DirectorFrame;
  drive: SceneDrive;
  plan: Plan | null;
  seed: number;
  variation: SceneVariation;
  track: { title: string; artist: string; album: string } | null;
  /** the album cover as a GPU texture (CoverStore), null without artwork */
  cover: Texture | null;
}

/**
 * Package 11D: per-instance helper of a scene that shows DATA a pure params() cannot carry —
 * the live spectrum history (pulsar-ridges), a schedule from the plan (charcoal-palimpsest), the
 * title's letters (color-code). update() runs once per frame before the RT is drawn and writes
 * up to LIVE_FLOATS numbers (`u_live[]`); `texture` (optional) is bound as `u_dyn`. A helper
 * must stay seek-safe: honour frame.jumped, derive what it can from song time.
 */
export interface SceneLive {
  update(input: SceneLiveInput, out: Float32Array): void;
  /** bound as u_dyn after update(); null = 1×1 black */
  texture?: Texture | null;
  dispose(): void;
}

/** A texture a scene samples as `u_tex` (described by `u_texInfo`). */
export interface SceneTexture {
  /** Canvas2D (or any TexImageSource) — uploaded once, mipmapped; null = not ready yet (black) */
  image: TexImageSource | null;
  /** flip on upload (default true; false for an ImageBitmap that was created flipped) */
  flipY?: boolean;
  /** the image belongs to a cache: the scene must not close / free it */
  shared?: boolean;
  /** scene-defined numbers, become the `u_texInfo` uniform */
  info: [number, number, number, number];
  /** resolves when a better version can be built (e.g. a web font finished loading): rebuild then */
  ready?: Promise<unknown>;
}

export interface SceneDef {
  meta: SceneMeta;
  /**
   * GLSL defining `vec3 sceneColor(vec2 p)`: p in screen-height units (y −0.5..0.5 on screen,
   * x scaled by the aspect), already moved by the camera parallax. Output: LINEAR colour,
   * kept below the palette's background ceiling except small accents. Available uniforms /
   * helpers: see ../glsl.ts (u_deep/u_mid/u_accent/u_glow, OKLab versions, u_a/u_b from params(),
   * drive values, noise).
   */
  fragment: string;
  /** scene-specific uniforms u_a / u_b (pure; tested) */
  params(d: SceneDrive, v: SceneVariation): { a: [number, number, number, number]; b: [number, number, number, number] };
  particles(v: SceneVariation): ParticleSpec;
  /** motif objects when the song has no motif concept that maps to one (../motifs.ts) */
  motifs(v: SceneVariation): ParticleSpec;
  /**
   * Optional texture (`u_tex`), built by BackgroundLayer when the instance is created and again
   * whenever the plan changes; disposed with the instance. Returns null outside the browser.
   */
  texture?(input: SceneTextureInput): SceneTexture | null;
  /** start preparing the texture early (when the plan arrives), so creating the scene is cheap */
  prepareTexture?(input: SceneTextureInput): void;
  /** package 11D: per-instance live data helper (u_live[] / u_dyn); null outside the browser is fine */
  live?(): SceneLive | null;
}
