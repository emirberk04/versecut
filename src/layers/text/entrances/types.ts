// Entrance contract. An entrance is a PURE function of progress: it writes a pose, it never
// keeps state and never touches three.js / troika directly (escape hatch below). That is what
// makes seeking work and lets the same code serve as the exit.
import type { Object3D } from 'three';
import type { Text } from 'troika-three-text';
import type { MotionDirection, MotionMeta } from '../../../core/types';

/** Axis-aligned rect [minX, minY, maxX, maxY]. */
export type Rect = [number, number, number, number];

/**
 * Units: "word units" — the word is typeset at REF_FONT_SIZE, so 1 em = 100 units; the
 * layout's fontSize is applied as a scale outside of the pose. Offsets expressed relative to
 * `bounds` / `em` therefore look the same at any font size.
 */
export const REF_FONT_SIZE = 100;

/** What an entrance may animate. The TextLayer resets it to REST before every apply(). */
export interface Pose {
  /** offset from the rest position, word units */
  x: number;
  y: number;
  z: number;
  /** radians, around the word's anchor point (glyph: around the glyph's centre) */
  rotX: number;
  rotY: number;
  rotZ: number;
  /** around the anchor point */
  scaleX: number;
  scaleY: number;
  /** 0..1, multiplied with the layout's rest opacity */
  opacity: number;
  /**
   * Clip rect in the REST frame (word units, same space as `bounds`), or null. It stays put
   * while x / y / scale move the glyphs — exactly what a mask needs. (Rotation is not
   * compensated: the rect is axis-aligned in the word's own plane.)
   */
  clip: Rect | null;
  /** 0..1 mix towards white (flash) */
  whiten: number;
  /**
   * Blur radius in word units (1 em = 100), 0 = sharp. troika has no real blur: the TextLayer
   * approximates it with a soft "text-shadow" halo (outlineBlur) while fading the sharp fill
   * out. Keep it below ~0.3 em; the SDF range limits how far the halo can spread.
   */
  blur: number;
  /**
   * Stage 6: 0..1 "outline only" — 1 draws just the letter contour (troika inner stroke,
   * fill hidden), 0 the normal filled letter. Used by outline → fill entrances. Not combined
   * with `blur` (blur wins).
   */
  stroke: number;
  // ---- Paket 11A (docs/genisletme-hareket.md §7): shader-side masks and light. Optional: absent
  // = off, and resetPose clears them. Word-level only (a glyph pose's values are ignored). All
  // positions are in the REST frame like `clip` (they stay put while x / y / scale move the word).
  /** soft circular spotlight: only what it lights is visible (searchlight); null/absent = off */
  light?: { x: number; y: number; r: number } | null;
  /** hard (anti-aliased) circular mask: iris (Binder); null/absent = off */
  circleClip?: { x: number; y: number; r: number } | null;
  /** 0..1 ink not yet gathered: the letter is eaten from its edges by a noisy threshold (ink bloom, burn) */
  bleed?: number;
  /** writing light: letters left of `x` were just exposed and glow (`strength` 0..1); TextLayer adds the pen's point */
  glowHead?: { x: number; strength: number } | null;
  /** 0..1 electric corona on the halo pass (kirlian-burn; flickers on 24 fps steps) */
  corona?: number;
}

/**
 * Paket 11A: a flat bar the ENTRANCE draws (Saul Bass bars): an axis-aligned rect in the word's
 * REST frame, palette accent colour. Reset to invisible every frame; at rest every bar must be
 * gone (opacity 0) — bars never sit on a landed word.
 */
export interface BarTarget {
  index: number;
  rect: Rect;
  opacity: number;
}

export interface GlyphTarget {
  /** character index inside the word */
  index: number;
  char: string;
  pose: Pose;
  /** rect of this glyph in the word's rest frame (word units) */
  bounds: Rect;
  /** escape hatch: the glyph's troika mesh */
  text: Text;
}

export interface EchoTarget {
  index: number;
  pose: Pose;
}

/**
 * Stage 3b: an extra copy of ONE letter of a split word ("helllllo": the l multiplies). It sits
 * exactly on its source glyph at rest; its pose is relative to that rest position (in word
 * units, on top of the word pose) and is reset to INVISIBLE every frame.
 */
export interface DupeTarget {
  index: number;
  /** character index of the copied glyph */
  source: number;
  pose: Pose;
}

export interface WordTarget {
  pose: Pose;
  /** rect of the whole word in the rest frame: x from the advance width, y from descender to ascender */
  bounds: Rect;
  width: number;
  height: number;
  /** REF_FONT_SIZE (1 em in word units) */
  em: number;
  text: string;
  isHero: boolean;
  /** index of the word in its line / number of words in the line (for staggers) */
  index: number;
  count: number;
  /**
   * Per-letter targets — only when the entrance's meta has `perGlyph: true`, else null.
   * Glyph poses are applied on top of the word pose; in glyph mode a word-level `clip` is
   * ignored (set `glyph.pose.clip` instead).
   */
  glyphs: GlyphTarget[] | null;
  /**
   * Stage 3b: ghost copies of the whole word (vocal treatments: held resonance, stutter
   * repeats), drawn behind the word and moving with the word pose. Their poses are relative to
   * the word and reset to INVISIBLE (rest pose with opacity 0) every frame. Absent / null for
   * words without a vocal treatment that asks for echoes.
   */
  echoes?: EchoTarget[] | null;
  /** Stage 3b: letter copies (held 'multiply' treatment); absent / null when not built */
  dupes?: DupeTarget[] | null;
  /**
   * Stage 6: whole-word copies owned by the ENTRANCE (meta.copies): echo trails, slices.
   * Separate from the vocal `echoes`, so a vocal treatment never fights an entrance. Poses are
   * relative to the word, reset to invisible every frame; `clip` is honoured (word rest frame).
   */
  copies?: EchoTarget[] | null;
  /** Paket 11A: the entrance's flat bars (meta.bars); absent / null when not built */
  bars?: BarTarget[] | null;
  /**
   * Escape hatch for effects the pose cannot express (troika outline / stroke, custom
   * uniforms…). Nothing here is reset for you: set what you touch on EVERY apply() call.
   * `mesh` is the whole-word troika Text (hidden in glyph mode), `object` the group the pose drives.
   */
  mesh: Text;
  object: Object3D;
}

export interface EntranceParams {
  /** planned length in beats and the same in seconds at the current tempo (informative: progress is already normalised) */
  durationBeats: number;
  durationSec: number;
  /** 0..1 — the same entrance plays soft in a calm verse and hard in a chorus */
  intensity: number;
  direction: MotionDirection;
  /** GSAP ease name overriding the entrance's default, or null */
  easing: string | null;
  /** 'in' = entering, 'out' = the line is leaving (progress then runs 1 → 0) */
  phase: 'in' | 'out';
  /**
   * Paket 11A (syllable-step), optional: the word's REAL sung syllables (LRCLIB fragments) as
   * progress points: `at` = progress where the syllable starts rising, `from` = its first character
   * index. Only given for word-synced lyrics; absent → the entrance's own fallback.
   */
  syllables?: { at: number; from: number }[];
  /** deterministic per word (plan variantSeed mixed with the word index) — use rng(seed) for randomness */
  seed: number;
}

export interface Entrance {
  /**
   * Write the pose for `progress`: 0 = not there yet, 1 = at rest. `progress` is LINEAR;
   * apply your easing here (default per the catalog, `params.easing` overrides).
   * Exits call this with progress running from 1 down to 0 and phase 'out'.
   * Must be pure: same arguments → same pose. At progress 1 leave the pose at rest.
   */
  apply(target: WordTarget, progress: number, params: EntranceParams): void;
}

export interface EntranceMeta extends MotionMeta {
  /** ask the TextLayer to split the word into per-letter meshes (costs one mesh per letter) */
  perGlyph?: boolean;
  /** the entrance animates the hero's scale itself; TextLayer then skips its generic hero settle */
  ownsScale?: boolean;
  /** catalog name, for the debug panel */
  label?: string;
  /** Stage 6: number of whole-word copies the entrance animates (WordTarget.copies) */
  copies?: number;
  /** Paket 11A: number of flat bars the entrance draws (WordTarget.bars), ≤ 6 */
  bars?: number;
}

export function restPose(): Pose {
  return { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0, scaleX: 1, scaleY: 1, opacity: 1, clip: null, whiten: 0, blur: 0, stroke: 0 };
}

export function resetPose(p: Pose): void {
  p.x = p.y = p.z = 0;
  p.rotX = p.rotY = p.rotZ = 0;
  p.scaleX = p.scaleY = 1;
  p.opacity = 1;
  p.clip = null;
  p.whiten = 0;
  p.blur = 0;
  p.stroke = 0;
  if (p.light !== undefined) p.light = undefined;
  if (p.circleClip !== undefined) p.circleClip = undefined;
  if (p.bleed !== undefined) p.bleed = undefined;
  if (p.glowHead !== undefined) p.glowHead = undefined;
  if (p.corona !== undefined) p.corona = undefined;
}
