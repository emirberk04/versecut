// Decor items (Stage 5): one item per scheduled line cue. Every update is a pure function of the
// frame (song time, the line's Director state, the published word boxes, the palette); the only
// things an item keeps are caches (meshes, Lottie players, the slot it found for its line).
//
// Timing vocabulary:
//   • enters WITH its word ("pop"): the word's appearTime (emoji pop, drawing, burst) or the
//     moment the word is sung (followers), `out` easing;
//   • leaves with the line: the line's exit progress through an `in` easing;
//   • while the live camera pushes an item onto a word it fades (screenFade); pop / drawing /
//     bounce are only cropped by the screen edge, never faded for it (always visible).
import { Group, type Object3D } from 'three';
import type { BeatState, DirectorFrame, DirectorLine } from '../../core/types';
import { mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { sideAwayFrom, placeBeside } from '../background/textBox';
import { lineCameraMode } from '../shared/cameraMode';
import { contrastRatio, lchToSrgb, mixSrgb, srgbToLch, toLinear, type RGB } from '../shared/color';
import { boxPoint, type FocusBox, type LineFocus, type Vec3, type WordFocus } from '../shared/focus';
import type { PaletteRoles } from '../shared/palette';
import { getEase } from '../text/easing';
import type { EmojiLibrary } from './emoji';
import { LottiePlayer } from './emoji';
import { DECOR_ORDER, EmojiParticles, Highlighter, ScreenSprite, StrokeMesh, SymbolField, WorldSprite, type SymbolInstance } from './meshes';
import {
  CAMERA_LED_PREF, glyphBox, NO_EDGE_FADE, placeBesideWord, rectInPlane, screenFade, screenRect, toPlane, type Placement, type Rect,
} from './placement';
import { BOIL_VARIANTS, followerShape, roughIcon } from './rough';
import { STICKER_SPAN, isLineSticker, rgbHue, type StickerArt, type StickerLibrary } from './stickers';
import type { DecorCue, FollowerId } from './types';
import { penRender, type PenId, type PenRender } from './pens';

export type Project = (p: Vec3) => [number, number] | null;

export interface ItemContext {
  frame: DirectorFrame;
  dl: DirectorLine;
  cue: DecorCue;
  line: LineFocus;
  roles: PaletteRoles;
  /** world → screen with the live camera (the last drawn frame's matrices) */
  live: Project;
  /** world → screen with the resting stage camera (layout composition) */
  rest: Project;
  aspect: number;
  /** live screen rects of the line's words shown so far (+ the next one) */
  wordRects: Rect[];
  /** smoothed screen box of the shown lyric [cx, cy, hx, hy] */
  textBox: readonly number[];
  /** lyric box as of the section start (stable side decisions) */
  sectionBox: readonly number[];
  /** 0..1: another layer owns the big moment → big decor steps back */
  calm: number;
  /** package 3: × alpha of every item (payoff anticipation: the decor clears before the hit); absent = 1 */
  dim?: number;
  beat: BeatState;
  /**
   * Stage 6E: world boxes taken by the line's other decor item this frame (a doodle hugging a
   * word, a follower): a "beside" item treats them like words and never lands on them.
   */
  obstacles: FocusBox[];
  /** package 11B: the song's pen (pens.ts); items capture it when they are built */
  pen?: PenId;
}

/**
 * Pen of a follower / concept drawing: the song's pen, tamed (followers are fitted for the
 * family's width — a sprayed or charcoal ring must not grow onto the letters).
 */
export function tamePen(id: PenId | undefined): PenRender {
  const p = penRender(id);
  return { ...p, width: Math.min(1.2, p.width), spread: Math.min(1.5, p.spread) };
}

export interface DecorItem {
  readonly object: Object3D;
  /** short debug description ("pop 🔥 right") */
  info: string;
  update(c: ItemContext): void;
  dispose(): void;
  /** Stage 6E: world box this item takes (shared with the line's other item), null = nothing yet */
  occupied?(): FocusBox | null;
  /** Stage 6E: placed first (hugs its word) — the other item of the line avoids it */
  readonly hugs?: boolean;
}

// ---- helpers ------------------------------------------------------------------------------

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = getEase('expo.out');
const easeOutSoft = getEase('power2.out');
const easeIn = getEase('power2.in');
const backOut = getEase('back.out(2.2)');
const sineInOut = getEase('sine.inOut');

/** package 12D: a word set smaller than this (cap height, stage units) makes a mark round it a speck */
export const MIN_ANCHOR_CAP = 90;
/** the smallest emoji / drawing / sticker beside a word, stage units (the frame is 1000 high) */
export const MIN_BESIDE = 92;
/** marks that mean their own word: they never move to another one */
const OWN_WORD = new Set<string>(['strike', 'redaction']);

/**
 * The word a hugging mark (doodle, follower) is drawn on. On a static line whose target word is set
 * small, the mark moves to the line's big word: the hero when it is clearly bigger, else the biggest
 * word. Camera-led lines frame each word as it is sung, so the target stays. Pure in the rest layout.
 */
export function anchorIndex(c: Pick<ItemContext, 'cue' | 'dl'> & { line: LineFocus }): number {
  const wi = targetIndex(c);
  const w = c.line.words[wi];
  if (!w || c.cue.pinned || OWN_WORD.has(c.cue.doodle ?? '') || capOf(w) >= MIN_ANCHOR_CAP || lineCameraMode(c.dl) !== 'static') return wi;
  const ok = (x: WordFocus | undefined) => {
    if (!x || capOf(x) < 1.35 * capOf(w)) return false;
    const v = c.dl.words[x.wordIndex]?.vocal;
    return !v || ((v.style === 'held' || v.style === 'melisma') && v.strength < 0.45);
  };
  const hero = c.line.words.find((x) => x.isHero) ?? c.line.words[c.dl.heroWordIndex];
  if (ok(hero)) return hero.wordIndex;
  const big = c.line.words.reduce((a, b) => (capOf(b) > capOf(a) ? b : a), w);
  return ok(big) ? big.wordIndex : wi;
}

/** Size of something placed beside its word: never a speck on a static line. */
export function besideSize(c: Pick<ItemContext, 'dl'>, size: number): number {
  return lineCameraMode(c.dl) === 'static' ? Math.max(size, MIN_BESIDE) : size;
}

export function targetIndex(c: Pick<ItemContext, 'cue' | 'dl'> & { line?: LineFocus }): number {
  if (c.cue.wordIndex >= 0) return c.cue.wordIndex;
  // the hero the text layer actually set (its layout may have been built before the live hero resolved)
  return c.line?.words.find((w) => w.isHero)?.wordIndex ?? c.dl.heroWordIndex;
}

export const capOf = (w: FocusBox) => w.capHeight ?? w.height * 0.7;

/**
 * When decor attached to a word may start: with the word, but not before its entrance has
 * mostly landed (a big hero entrance flies in from far away; the decor waits at the rest spot).
 */
export function landTime(dw: { appearTime: number; entrance: { durationSec: number } }, extra = 0): number {
  return dw.appearTime + 0.7 * dw.entrance.durationSec + extra;
}

/**
 * exit 0..1 of the line through an `in` ease. Stage 6D: when the line leaves through a
 * line-to-line transition the decor is gone in the first 40 % of the window, before the
 * transition's big motion and the in-line take the frame (one big thing at a time; no doodle
 * left orphaned while its words fly off).
 */
export const exitOf = (dl: DirectorLine) => {
  if (dl.transition?.role === 'out') return easeIn(clamp01(dl.transition.progress / 0.4));
  return dl.phase === 'exit' ? easeIn(clamp01(dl.exitProgress)) : 0;
};

export function setPlane(obj: Object3D, w: FocusBox, x: number, y: number): void {
  const [px, py, pz] = boxPoint(w, x, y);
  obj.position.set(px, py, pz);
  obj.rotation.set(w.rotX, w.rotY, w.rotZ);
}

/** Corners (world) of an axis-aligned square / rect in a word's plane. */
export function planeRectCorners(w: FocusBox, r: Rect): Vec3[] {
  return [boxPoint(w, r[0], r[1]), boxPoint(w, r[2], r[1]), boxPoint(w, r[2], r[3]), boxPoint(w, r[0], r[3])];
}

/** Line ink of drawings: light and readable on the background. */
/** the three inks an emoji is printed in: the ground's own shade, the song's accent, its light */
export function emojiInks(r: PaletteRoles): { dark: RGB; mid: RGB; light: RGB } {
  const ink = drawInk(r);
  return { dark: toLinear(mixSrgb(r.deep, r.mid, 0.35)), mid: toLinear(mixSrgb(r.accent, ink, 0.25)), light: toLinear(mixSrgb(ink, r.text, 0.3)) };
}

export function drawInk(r: PaletteRoles): RGB {
  for (const c of [r.glow, r.accent]) if (contrastRatio(c, r.deep) >= 3.5) return c;
  return r.text;
}

/** Ink of the followers: the palette's accent when it reads on the background. */
export function followerInk(r: PaletteRoles): RGB {
  for (const c of [r.accent, r.glow]) if (contrastRatio(c, r.mid) >= 2.6) return c;
  return r.text;
}

/**
 * Highlighter ink: a saturated marker, never a grey slab. The palette colour (accent / glow /
 * hero) whose hue stands furthest from the background, pushed to a mid lightness and real chroma;
 * then only its lightness moves — away from the text colour — until the text reads on it (≥ 3:1).
 */
export function highlightInk(r: PaletteRoles): RGB {
  const bg = srgbToLch(r.deep);
  const hueGap = (c: RGB) => {
    const [, C, h] = srgbToLch(c);
    const d = Math.abs(((h - bg[2] + 540) % 360) - 180) / 180; // 0..1 (degrees)
    return C < 0.03 ? 0 : d * Math.min(1, C / 0.08);
  };
  const src = [r.accent, r.glow, r.hero].reduce((best, c) => (hueGap(c) > hueGap(best) + 0.05 ? c : best), r.accent);
  const [L0, C0, hue] = srgbToLch(src);
  const textL = Math.max(srgbToLch(r.text)[0], srgbToLch(r.hero)[0]);
  const dark = textL > 0.6; // light text → a mid-dark marker under it
  let L = dark ? Math.min(0.64, Math.max(0.5, L0)) : Math.max(0.78, L0);
  const C = Math.max(C0, 0.15);
  const ok = (x: RGB) => Math.min(contrastRatio(r.text, x), contrastRatio(r.hero, x)) >= 3;
  let c = lchToSrgb([L, C, hue]);
  for (let i = 0; i < 20 && !ok(c); i++) {
    L += dark ? -0.02 : 0.02;
    c = lchToSrgb([L, C, hue]);
  }
  return c;
}

/**
 * Slot search for a square item beside the target word, against every word of the line.
 * `live`: test the slot against the live camera's frame (a camera tight on the word leaves
 * little room: a smaller item tucked near the word, down to 45 %, beats nothing). Otherwise the
 * resting stage view (static lines) or the predicted tracking frame (camera-led lines).
 */
function findSlot(c: ItemContext, wi: number, size: number, live = false): { slot: Placement; box: WordFocus } | null {
  const word = c.line.words[wi];
  if (!word) return null;
  // the full box, held allowance included: placed against the rest width, the item was faded out by
  // its own word as soon as a held note opened the letters (package 12D)
  const target = glyphBox(word);
  const words: FocusBox[] = [...c.line.words.map((w) => (w === word ? target : glyphBox(w))), ...c.obstacles];
  const staticLine = lineCameraMode(c.dl) === 'static';
  const project = live ? c.live : staticLine ? c.rest : trackFrame(word, c.aspect);
  const slot = placeBesideWord(target, words, size, {
    project, aspect: c.aspect, jitter: (c.cue.seed % 997) / 997, minScale: live ? 0.45 : 0.6, margin: live ? 0.025 : 0.03,
    prefer: staticLine ? undefined : CAMERA_LED_PREF,
  });
  return slot && { slot, box: target };
}

/**
 * Slot of a pop / drawing: re-chosen against the live camera until the item has appeared (and
 * for its first `settle` seconds, while it is still tiny), then kept. Falls back to the
 * predicted frame when the live view has no room (it may then fade at the edge).
 */
class SlotChooser {
  found: { slot: Placement; box: WordFocus } | null = null;
  private locked = false;
  private planned: { slot: Placement; box: WordFocus } | null | undefined;

  get(c: ItemContext, wi: number, size: number, since: number, settle: number): { slot: Placement; box: WordFocus } | null {
    if (this.locked) return this.found;
    if (this.planned === undefined) this.planned = findSlot(c, wi, size);
    const staticLine = lineCameraMode(c.dl) === 'static';
    const live = staticLine ? null : findSlot(c, wi, size, true);
    this.found = live ?? this.planned;
    if (since >= settle || staticLine) this.locked = since >= settle;
    return this.found;
  }
}

/**
 * The view a camera-led line (track / journey) shows while its word is sung: centred on the word,
 * its capitals filling ~38 % of the screen height (CameraLayer framing 30–45 %). Deterministic
 * stand-in for the live camera when choosing a slot, so the item is not placed off that frame.
 */
export function trackFrame(target: FocusBox, aspect: number): Project {
  // the camera never crops the word: a wide word is framed by its width
  const screenH = Math.max(capOf(target) / 0.38, target.width / (aspect * 0.86), target.height / 0.8);
  return (p) => {
    const [u, v] = toPlane(target, p);
    return [u / screenH, v / screenH];
  };
}

export function heroCap(c: ItemContext): number {
  const h = c.line.words[c.dl.heroWordIndex] ?? c.line.words[targetIndex(c)];
  return h ? capOf(h) : 80;
}

// ---- emoji pop ----------------------------------------------------------------------------

/** Animated emoji popping into free space beside its word, 40–70 % of the hero's height. */
export class EmojiPopItem implements DecorItem {
  readonly object = new Group();
  info = 'pop';
  private player: LottiePlayer | null = null;
  private sprite: WorldSprite | null = null;
  private readonly slots = new SlotChooser();
  private readonly lib: EmojiLibrary;
  private readonly emoji: string;

  constructor(lib: EmojiLibrary, emoji: string) {
    this.lib = lib;
    this.emoji = emoji;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    const wi = targetIndex(c);
    const word = c.line.words[wi];
    const dw = c.dl.words[wi];
    if (!word || !dw) return;
    if (!this.player) {
      const json = this.lib.get(this.emoji);
      if (!json) return;
      this.player = new LottiePlayer(json, 256);
      this.sprite = new WorldSprite(this.player.texture);
      this.object.add(this.sprite.mesh);
    }
    const t = c.frame.time;
    const since = t - landTime(dw);
    // 40–70 % of the hero's height (the Noto art fills ~85 % of its canvas)
    const size = besideSize(c, Math.min(heroCap(c) * (0.4 + 0.3 * c.cue.intensity), capOf(word) * 1.5)) / 0.85;
    const found = this.slots.get(c, wi, size, since, 0.12);
    this.info = `pop ${this.emoji} ${found ? `${found.slot.slot} ×${(found.slot.size / size).toFixed(2)}` : 'no room'}`;
    if (!found || !this.sprite) return;
    const { slot, box } = found;
    if (since < 0) return;
    const p = clamp01(since / 0.5);
    const exit = exitOf(c.dl);
    const scale = backOut(p) * (1 - 0.6 * exit);
    const s = slot.size * scale;
    const bob = Math.sin((2 * Math.PI * t) / (2 * c.beat.beatSec)) * 0.03 * slot.size;
    const side = slot.x >= 0 ? 1 : -1;
    setPlane(this.object, box, slot.x, slot.y + bob * p);
    this.object.rotateZ(side * -0.35 * (1 - easeOut(p)) + Math.sin(t * 1.7 + c.cue.seed) * 0.04);
    this.sprite.mesh.scale.set(s, s, 1);
    const r: Rect = [slot.x - slot.size / 2, slot.y - slot.size / 2, slot.x + slot.size / 2, slot.y + slot.size / 2];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, planeRectCorners(box, r)), c.wordRects, c.aspect, 0.01, NO_EDGE_FADE);
    this.sprite.inks(emojiInks(c.roles));
    this.sprite.alpha = clamp01(p * 3) * (1 - exit) * fade;
    this.object.visible = this.sprite.mesh.visible;
    if (this.object.visible) this.player.renderAt(since, 24);
  }

  dispose(): void {
    this.sprite?.dispose();
    this.player?.dispose();
    this.object.removeFromParent();
  }
}

// ---- die-cut sticker (package 12B) ------------------------------------------------------------

/** paper of the stickers: white leaning to the lyric's own light tone; on light paper plain white */
export function stickerPaper(r: PaletteRoles): RGB {
  const onPaper = srgbToLch(r.deep)[0] > srgbToLch(r.text)[0];
  return onPaper ? [1, 1, 1] : mixSrgb([0.97, 0.965, 0.95], r.text, 0.25);
}

/** ink of a line sticker: the song's accent, darkened until it reads on the sticker's paper */
export function stickerInk(r: PaletteRoles, paper: RGB): RGB {
  const [, C, h] = srgbToLch(r.accent);
  for (let L = 0.5; L > 0.12; L -= 0.03) {
    const c = lchToSrgb([L, Math.min(C, 0.17), h]);
    if (contrastRatio(c, paper) >= 5) return c;
  }
  return [0.08, 0.08, 0.09];
}

/** how far the art's hue is from the nearest coloured palette role (radians; 0 for colourless art / palettes) */
export function stickerClash(hue: number | null, r: PaletteRoles): number {
  if (hue === null) return 0;
  let best = Infinity;
  for (const c of [r.accent, r.glow, r.mid, r.hero]) {
    if (srgbToLch(c)[1] < 0.05) continue;
    const d = Math.abs(hue - rgbHue(c)) % (2 * Math.PI);
    best = Math.min(best, d > Math.PI ? 2 * Math.PI - d : d);
  }
  return best === Infinity ? 0 : best;
}

const STICKER_PRESS_SEC = 0.26;

/**
 * A die-cut sticker: the hand brings it in slightly large, presses it flat (a touch of give) and
 * it stays put, at its own small tilt: no bob, no loop, it is glued to the frame. When the line
 * leaves, a corner lifts and it peels off along a fold.
 */
export class StickerItem implements DecorItem {
  readonly object = new Group();
  info = 'sticker';
  private sprite: WorldSprite | null = null;
  private art: StickerArt | null = null;
  private id = '';
  private readonly slots = new SlotChooser();
  private readonly lib: StickerLibrary;
  private readonly ids: readonly string[];

  constructor(lib: StickerLibrary, ids: readonly string[]) {
    this.lib = lib;
    this.ids = ids;
  }

  /** colour or line: the kit decides (editorial prints one ink), a colour far from the palette yields to the line */
  private choose(c: ItemContext): StickerArt | null {
    const color = this.ids.find((i) => !isLineSticker(i));
    const line = this.ids.find(isLineSticker);
    const ca = color ? this.lib.get(color) : null;
    const la = line ? this.lib.get(line) : null;
    if (ca === undefined || la === undefined) return null;
    const clash = ca ? stickerClash(ca.hue, c.roles) : 0;
    const wantLine = c.cue.family === 'editorial' || (c.cue.family !== 'kinetic' && c.cue.seed % 3 === 0) || clash > 1.2;
    const art = (wantLine && la) || ca || la;
    this.id = (art === la ? line : color) ?? '';
    return art ?? null;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    const wi = targetIndex(c);
    const word = c.line.words[wi];
    const dw = c.dl.words[wi];
    if (!word || !dw) return;
    if (!this.art) {
      this.art = this.choose(c);
      if (!this.art) return;
      this.sprite = new WorldSprite(this.art.texture);
      this.object.add(this.sprite.mesh);
    }
    const t = c.frame.time;
    const since = t - landTime(dw);
    const size = besideSize(c, Math.min(heroCap(c) * (0.62 + 0.3 * c.cue.intensity), capOf(word) * 1.7));
    const found = this.slots.get(c, wi, size, since, 0.05);
    this.info = `sticker ${this.id} ${found ? `${found.slot.slot} ×${(found.slot.size / size).toFixed(2)}` : 'no room'}`;
    if (!found || !this.sprite || since < 0) return;
    const { slot, box } = found;
    const p = clamp01(since / STICKER_PRESS_SEC);
    const exit = exitOf(c.dl);
    // down fast, squeezed a little on contact, settled
    const down = easeOut(clamp01(p / 0.6));
    const give = Math.sin(Math.PI * clamp01((p - 0.35) / 0.65)) * 0.045;
    const side = slot.x >= 0 ? 1 : -1;
    const tilt = side * -(0.07 + 0.09 * ((c.cue.seed % 89) / 89));
    const s = (slot.size / STICKER_SPAN) * (1 + 0.28 * (1 - down) - give + 0.05 * exit);
    setPlane(this.object, box, slot.x + side * 0.05 * slot.size * exit, slot.y + 0.08 * slot.size * exit);
    this.object.rotateZ(tilt + side * 0.1 * (1 - down));
    this.sprite.mesh.scale.set(s, s, 1);
    // peeled from the lower outer corner; the fold runs past the middle, then the hand takes it off
    const [nx, ny] = [side * 0.6, -0.8];
    const reach = STICKER_SPAN * 0.62;
    const fold = exit > 0 ? reach - exit * 1.25 * reach : 2;
    const paper = stickerPaper(c.roles);
    this.sprite.sticker({
      paper: toLinear(paper), ink: toLinear(stickerInk(c.roles, paper)), mid: toLinear(mixSrgb(c.roles.accent, stickerInk(c.roles, paper), 0.25)), line: this.art.line, sat: 0,
      lift: Math.max(1 - down, 0.5 * exit), fold: [nx, ny, fold],
    });
    const r: Rect = [slot.x - slot.size / 2, slot.y - slot.size / 2, slot.x + slot.size / 2, slot.y + slot.size / 2];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, planeRectCorners(box, r)), c.wordRects, c.aspect, 0.01, NO_EDGE_FADE);
    this.sprite.alpha = clamp01(p * 5) * (1 - clamp01((exit - 0.7) / 0.3)) * fade;
    this.object.visible = this.sprite.mesh.visible;
  }

  dispose(): void {
    this.sprite?.dispose();
    this.object.removeFromParent();
  }
}

// ---- hand-drawn drawing ---------------------------------------------------------------------

/** Concept icon redrawn by hand next to its word: drawn in, boiling, erased with the line. */
export class DrawingItem implements DecorItem {
  readonly object = new Group();
  info = 'drawing';
  private stroke: StrokeMesh | null = null;
  private pen: PenRender | null = null;
  private readonly slots = new SlotChooser();
  private readonly icon: string;

  constructor(icon: string) {
    this.icon = icon;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    const wi = targetIndex(c);
    const word = c.line.words[wi];
    const lw = c.dl.line.words[wi];
    if (!word || !lw) return;
    if (!this.stroke) {
      const variants = Array.from({ length: BOIL_VARIANTS }, (_, i) => roughIcon(this.icon, mixSeed(c.cue.seed, i), 1.1));
      this.stroke = new StrokeMesh(variants);
      this.object.add(this.stroke.group);
      this.pen = tamePen(c.pen);
    }
    const t = c.frame.time;
    // the pen starts as the word is sung and draws at a steady hand speed
    const dwd = c.dl.words[wi];
    const start = Math.max(lw.start - 0.05, dwd ? landTime(dwd) : -Infinity);
    const size = besideSize(c, Math.min(heroCap(c) * (0.85 + 0.3 * c.cue.intensity), capOf(word) * 1.8));
    const found = this.slots.get(c, wi, size, t - start, 0.1);
    this.info = `drawing ${this.icon} ${found ? `${found.slot.slot} ×${(found.slot.size / size).toFixed(2)}` : 'no room'}`;
    if (!found) return;
    const { slot, box } = found;
    const dur = Math.min(1.1, Math.max(0.55, 1.6 * c.beat.beatSec));
    if (t < start) return;
    const reveal = easeOutSoft(clamp01((t - start) / dur));
    const exit = exitOf(c.dl);
    const scale = slot.size / 22; // Tabler art spans ~22 of its 24 units
    const side = slot.x >= 0 ? 1 : -1;
    setPlane(this.object, box, slot.x, slot.y);
    this.object.rotateZ(side * -0.08 + ((c.cue.seed % 100) / 100 - 0.5) * 0.12);
    this.stroke.group.scale.setScalar(scale);
    const r: Rect = [slot.x - slot.size / 2, slot.y - slot.size / 2, slot.x + slot.size / 2, slot.y + slot.size / 2];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, planeRectCorners(box, r)), c.wordRects, c.aspect, 0.01, NO_EDGE_FADE);
    const width = Math.min(7, Math.max(2.2, heroCap(c) * 0.05)) / scale;
    this.stroke.set({ reveal, erase: exit, alpha: 0.95 * fade, width, color: toLinear(drawInk(c.roles)), time: t, pen: this.pen ?? undefined, penSeed: c.cue.seed });
    this.object.visible = fade > 0.002;
  }

  dispose(): void {
    this.stroke?.dispose();
    this.object.removeFromParent();
  }
}

// ---- big silhouette ---------------------------------------------------------------------------

/** A big, dim, palette-tinted emoji on the free side of the screen, carved out around the lyric. */
export class SilhouetteItem implements DecorItem {
  readonly object = new Group();
  info = 'silhouette';
  private player: LottiePlayer | null = null;
  private sprite: ScreenSprite | null = null;
  private readonly lib: EmojiLibrary;
  private readonly emoji: string;

  constructor(lib: EmojiLibrary, emoji: string) {
    this.lib = lib;
    this.emoji = emoji;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    if (!this.player) {
      const json = this.lib.get(this.emoji);
      if (!json) return;
      this.player = new LottiePlayer(json, 512);
      this.sprite = new ScreenSprite(this.player.texture, DECOR_ORDER.silhouette);
      this.object.add(this.sprite.mesh);
    }
    if (!this.sprite) return;
    const t = c.frame.time;
    const first = c.dl.words[0];
    if (!first) return;
    const since = t - first.appearTime;
    if (since < 0) return;
    const r = rng(c.cue.seed);
    const seededSide = r() < 0.5 ? -1 : 1;
    const box = c.sectionBox as unknown as [number, number, number, number];
    const side = sideAwayFrom(box, seededSide);
    const place = placeBeside(box, side, c.aspect, 0.5, 0.86, { minScale: 0.35, bleed: 0.06 });
    const lineEnd = c.dl.line.words[c.dl.line.words.length - 1]?.end ?? t + 4;
    const lineDur = Math.max(1, lineEnd - (first.appearTime));
    const drift = 1 + 0.06 * clamp01(since / lineDur);
    const size = place.scale * drift;
    const y = (r() - 0.45) * 0.12;
    const inA = sineInOut(clamp01(since / 0.9));
    const exit = exitOf(c.dl);
    const squeezed = place.scale <= 0.36 ? 0.5 : 1;
    const alpha = (0.2 + 0.1 * c.cue.intensity) * inA * (1 - exit) * (1 - 0.8 * c.calm) * squeezed;
    const ink = mixSrgb(c.roles.glow, c.roles.accent, 0.35);
    this.sprite.set({
      center: [place.x, y], size, rot: Math.sin(t * 0.35 + c.cue.seed) * 0.03 + side * 0.05, aspect: c.aspect, alpha,
      tint: 0.88, dark: toLinear(c.roles.deep), light: toLinear(ink), textBox: c.textBox, keepPad: 0.05,
    });
    this.object.visible = alpha > 0.002;
    // slow stop-motion (12 fps) keeps the big shape calm
    if (this.object.visible) this.player.renderAt(since * 0.6, 12);
    this.info = `silhouette ${this.emoji} ${side < 0 ? 'left' : 'right'} ×${place.scale.toFixed(2)}${c.calm > 0.05 ? ` calm ${c.calm.toFixed(2)}` : ''}`;
  }

  dispose(): void {
    this.sprite?.dispose();
    this.player?.dispose();
    this.object.removeFromParent();
  }
}

// ---- emoji particles ----------------------------------------------------------------------------

export class ParticlesItem implements DecorItem {
  readonly object = new Group();
  info = 'particles';
  private player: LottiePlayer | null = null;
  private particles: EmojiParticles | null = null;
  private readonly lib: EmojiLibrary;
  private readonly emoji: string;
  private readonly mode: 'burst' | 'rain' | 'rise';

  constructor(lib: EmojiLibrary, emoji: string, mode: 'burst' | 'rain' | 'rise') {
    this.lib = lib;
    this.emoji = emoji;
    this.mode = mode;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    const wi = targetIndex(c);
    const word = c.line.words[wi];
    const dw = c.dl.words[wi];
    if (!word || !dw) return;
    if (!this.player) {
      const json = this.lib.get(this.emoji);
      if (!json) return;
      // one still frame is enough for a swarm (one texture, no per-frame Lottie work)
      this.player = new LottiePlayer(json, 128);
      this.player.renderFraction(0.3);
      const count = this.mode === 'burst' ? 12 + Math.round(4 * c.cue.intensity) : this.mode === 'rain' ? (c.cue.big ? 18 + Math.round(8 * c.cue.intensity) : 9 + Math.round(3 * c.cue.intensity)) : c.cue.big ? 12 : 7;
      this.particles = new EmojiParticles(this.player.texture, this.mode, count, rng(c.cue.seed));
      this.object.add(this.particles.mesh);
    }
    if (!this.particles) return;
    const t = c.frame.time;
    const t0 = this.mode === 'burst' ? landTime(dw) : c.dl.words[0].appearTime;
    const since = t - t0;
    if (since < 0) return;
    const rect = screenRect(c.live, [boxPoint(word, -word.width / 2, -word.height / 2), boxPoint(word, word.width / 2, word.height / 2), boxPoint(word, -word.width / 2, word.height / 2), boxPoint(word, word.width / 2, -word.height / 2)]);
    const origin: [number, number] = rect ? [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2] : [0, 0];
    const half: [number, number] = rect ? [(rect[2] - rect[0]) / 2, (rect[3] - rect[1]) / 2] : [0.1, 0.05];
    const lineEnd = c.dl.line.words[c.dl.line.words.length - 1]?.end ?? t0 + 3;
    const exit = exitOf(c.dl);
    const big = c.cue.big;
    this.particles.set({
      time: since, dur: Math.min(3.2, Math.max(1, lineEnd - t0 - 1)), aspect: c.aspect,
      size: this.mode === 'burst' ? 0.055 : 0.06, origin, originHalf: half, count: 99, exit,
      alpha: big ? 1 - 0.85 * c.calm : 1, textBox: c.textBox, keepPad: 0.03, inks: emojiInks(c.roles),
    });
    this.object.visible = true;
    this.info = `${this.mode} ${this.emoji}${big && c.calm > 0.05 ? ` calm ${c.calm.toFixed(2)}` : ''}`;
  }

  dispose(): void {
    this.particles?.dispose();
    this.player?.dispose();
    this.object.removeFromParent();
  }
}

// ---- followers ------------------------------------------------------------------------------------

/**
 * The letters a follower hugs: the glyph box at its rest width (a held word's opening allowance
 * is not ink — the published `width` includes it for the camera and the keep-outs).
 */
export function inkBox(w: WordFocus): WordFocus {
  const g = glyphBox(w);
  return w.restWidth && w.restWidth < g.width ? { ...g, width: w.restWidth } : g;
}

/** How a follower is drawn on its word once fitted between the neighbours. */
export interface FollowerFit {
  kind: FollowerId;
  /** circle / orbit: loop radii in the word's plane */
  radii?: [number, number];
  /** circle: superellipse exponent (2 = ellipse … 4.5 = rounded box) */
  squareness?: number;
  /** brackets: gap to the letters × h */
  gap?: number;
  /** sparkles: angles (radians) of the free spots on the ring around the word */
  spots?: number[];
}

type Pt2 = [number, number];


/** Point on the ring just outside the box, in direction `th` (sparkles). */
export function ringPoint(w: number, h: number, th: number, out = 0.2): Pt2 {
  const ex = w / 2 + out * h, ey = h / 2 + out * h;
  const cx = Math.cos(th), cy = Math.sin(th);
  const k = 1 / Math.max(Math.abs(cx) / ex, Math.abs(cy) / ey);
  return [cx * k, cy * k];
}

/**
 * Loops around a w × h box that clear its corners by `m·h`: superellipses |x/rx|^n + |y/ry|^n = 1
 * from round (n = 2) to a rounded box (n = 4, hugs a wide word in a row), each from tight to
 * wide (a stacked layout leaves room at the sides, a single row above and below).
 */
function loops(w: number, h: number, m: number, squares: readonly number[] = [2, 3, 4.5]): { radii: [number, number]; n: number }[] {
  const hw = w / 2 + m * h, hh = h / 2 + m * h;
  const out: { radii: [number, number]; n: number }[] = [];
  for (const n of squares) {
    for (const gx of [0.3, 0.16, 0.5, 0.1, 0.8]) {
      const rx = hw + gx * h;
      const rest = 1 - (hw / rx) ** n;
      if (rest <= 0.01) continue;
      const ry = hh / rest ** (1 / n);
      if (ry <= h / 2 + 1.2 * h) out.push({ radii: [rx, ry], n });
    }
  }
  return out;
}

function loopPts(rx: number, ry: number, n: number, k = 48): Pt2[] {
  const e = 2 / n;
  return Array.from({ length: k }, (_, i) => {
    const a = (2 * Math.PI * i) / k;
    const c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.abs(c) ** e * rx, Math.sign(s) * Math.abs(s) ** e * ry] as Pt2;
  });
}

/**
 * Fit a follower of `kind` on word `w` (its ink box) so that no part of it touches the letters
 * of any other word of the line (`others`: their glyph boxes). Surround shapes are tested by
 * sampling the drawn shape itself (not its bounding box: the corners of a circle's box are
 * empty), trying tighter variants before giving up. Null when nothing of this kind fits.
 */
export function fitFollower(kind: FollowerId, w: WordFocus, others: readonly WordFocus[]): FollowerFit | null {
  const rects = others.filter((o) => o.wordIndex !== w.wordIndex || o.lineIndex !== w.lineIndex).map((o) => rectInPlane(w, o));
  const h = w.height, W = w.width, hw = W / 2, hh = h / 2;
  const hit = (pts: readonly Pt2[], pad: number) => pts.some(([x, y]) => rects.some((r) => x > r[0] - pad && x < r[2] + pad && y > r[1] - pad && y < r[3] + pad));
  // a loop round one word must not swallow the middle of another ("is" inside the ring round "falling")
  const swallows = (rx: number, ry: number) => rects.some((r) => ((r[0] + r[2]) / 2 / rx) ** 2 + ((r[1] + r[3]) / 2 / ry) ** 2 < 1);
  switch (kind) {
    case 'circle': {
      // the pen drifts out up to ~0.08 h over the loop: test the outer pass
      const d = 0.08 * h;
      for (const { radii: [rx, ry], n } of loops(W, h, 0.06)) {
        if (!swallows(rx + d, ry + d) && !hit(loopPts(rx + d, ry + d, n), 0.04 * h)) return { kind, radii: [rx, ry], squareness: n };
      }
      return null;
    }
    case 'orbit': {
      // dots ≈ 0.17 h across: the path keeps 0.12 h off the corners, 0.09 h off the neighbours
      for (const { radii: [rx, ry], n } of loops(W, h, 0.12, [2, 3])) {
        if (!swallows(rx, ry) && !hit(loopPts(rx, ry, n), 0.09 * h)) return { kind, radii: [rx, ry], squareness: n };
      }
      return null;
    }
    case 'underline': {
      const pts: Pt2[] = [];
      for (let i = 0; i <= 10; i++) for (const y of [-hh - 0.06 * h, -hh - 0.24 * h]) pts.push([(-0.54 + 1.12 * (i / 10)) * W, y]);
      return hit(pts, 0.03 * h) ? null : { kind };
    }
    case 'scribble': {
      const pts: Pt2[] = [];
      for (let i = 0; i <= 10; i++) for (const y of [-hh - 0.07 * h, -hh - 0.45 * h]) pts.push([(-0.54 + 1.08 * (i / 10)) * W, y]);
      return hit(pts, 0.03 * h) ? null : { kind };
    }
    case 'brackets': {
      for (const gap of [0.16, 0.1, 0.06]) {
        const px = gap * h, py = gap * 0.875 * h;
        const x0 = -hw - px, x1 = hw + px, y0 = -hh - py, y1 = hh + py;
        const ax = Math.min(0.3 * W, 0.42 * h), ay = Math.min(0.42 * h, 0.3 * (y1 - y0));
        const pts: Pt2[] = [];
        for (const [cx, cy, sx, sy] of [[x0, y1, 1, -1], [x1, y1, -1, -1], [x1, y0, -1, 1], [x0, y0, 1, 1]] as const) {
          for (let i = 0; i <= 4; i++) { pts.push([cx + sx * ax * (i / 4), cy]); pts.push([cx, cy + sy * ay * (i / 4)]); }
        }
        if (!hit(pts, 0.04 * h)) return { kind, gap };
      }
      return null;
    }
    case 'sparkles': {
      const spots: number[] = [];
      for (let i = 0; i < 16; i++) {
        const th = (2 * Math.PI * i) / 16 + 0.2;
        const [x, y] = ringPoint(W, h, th, 0.25);
        if (!hit([[x, y]], 0.24 * h)) spots.push(th);
      }
      return spots.length >= 3 ? { kind, spots } : null;
    }
    case 'bounce': {
      // single row only: a dot hopping between stacked rows would cut through the letters
      // (one row = every word's letters share some height with this word's, sizes may differ)
      return rects.every((r) => r[1] < hh - 0.1 * h && r[3] > -hh + 0.1 * h) ? { kind } : null;
    }
    case 'highlighter':
      return { kind }; // behind its own letters only
  }
}

const FALLBACK: Record<FollowerId, FollowerId[]> = {
  circle: ['brackets', 'underline', 'sparkles', 'highlighter'],
  orbit: ['sparkles', 'circle', 'underline', 'highlighter'],
  underline: ['scribble', 'brackets', 'highlighter'],
  scribble: ['underline', 'brackets', 'highlighter'],
  brackets: ['circle', 'underline', 'highlighter'],
  sparkles: ['orbit', 'brackets', 'underline', 'highlighter'],
  bounce: ['underline', 'sparkles', 'highlighter'],
  highlighter: [],
};

/** The wanted follower when it fits, else the first fallback that does (highlighter always does). */
export function resolveFollower(kind: FollowerId, w: WordFocus, others: readonly WordFocus[]): FollowerFit {
  for (const k of [kind, ...FALLBACK[kind]]) {
    const f = fitFollower(k, w, others);
    if (f) return f;
  }
  return { kind: 'highlighter' };
}

/** Absolute beat position (song time / grid) for twinkles. */
export function beatPos(t: number, beat: BeatState): number {
  return beat.locked ? beat.index + beat.phase : t / beat.beatSec;
}

/** Tracking symbol on a word (the hero, or a concept word): circle, underline, highlighter, … */
export class FollowerItem implements DecorItem {
  readonly object = new Group();
  readonly hugs = true;
  info = 'follower';
  private occ: FocusBox | null = null;
  private stroke: StrokeMesh | null = null;
  private symbols: SymbolField | null = null;
  private hl: Highlighter | null = null;
  private fit: FollowerFit | null = null;
  private builtFor = -1;
  private pen: PenRender | null = null;
  private readonly wanted: FollowerId;

  constructor(wanted: FollowerId) {
    this.wanted = wanted;
  }

  private build(c: ItemContext, wi: number, word: WordFocus): void {
    this.stroke?.dispose(); this.stroke = null;
    this.symbols?.dispose(); this.symbols = null;
    this.hl?.dispose(); this.hl = null;
    this.builtFor = wi;
    this.pen ??= tamePen(c.pen);
    // the line's other words at rest (focus boxes are rest placements, not the entrance motion)
    const fit = resolveFollower(this.wanted, word, c.line.words.filter((w) => w.wordIndex !== wi).map(glyphBox));
    this.fit = fit;
    const kind = fit.kind;
    this.info = `follower ${kind}${kind !== this.wanted ? ` (wanted ${this.wanted})` : ''} on "${word.text}"`;
    if (kind === 'circle' || kind === 'underline' || kind === 'scribble' || kind === 'brackets') {
      const variants = Array.from({ length: BOIL_VARIANTS }, (_, i) => followerShape(kind, word.width, word.height, mixSeed(c.cue.seed, 0xf0, i), { radii: fit.radii, gap: fit.gap, squareness: fit.squareness }));
      this.stroke = new StrokeMesh(variants);
      this.object.add(this.stroke.group);
    } else if (kind === 'highlighter') {
      this.hl = new Highlighter(c.cue.seed);
      this.object.add(this.hl.mesh);
    } else {
      this.symbols = new SymbolField(8);
      this.object.add(this.symbols.mesh);
    }
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    const wi = anchorIndex(c);
    const raw = c.line.words[wi];
    const lw = c.dl.line.words[wi];
    if (!raw || !lw) return;
    // followers hug the letters (glyph box at rest width), not the line-height / held allowance box
    const word = inkBox(raw);
    if (this.builtFor !== wi) this.build(c, wi, word);
    // what the follower takes around its word (a "beside" doodle of the line keeps off it)
    const hh = word.height, k = this.fit?.kind;
    this.occ = k === 'bounce' ? null : {
      ...word,
      ...(k === 'underline' || k === 'scribble' || k === 'highlighter'
        ? (() => { const [x, y, z] = boxPoint(word, 0, -0.2 * hh); return { x, y, z, width: word.width + 0.2 * hh, height: 1.45 * hh }; })()
        : { width: (this.fit?.radii ? 2 * this.fit.radii[0] : word.width + 0.5 * hh) + 0.25 * hh, height: (this.fit?.radii ? 2 * this.fit.radii[1] : 1.5 * hh) + 0.25 * hh }),
    };
    const t = c.frame.time;
    const exit = exitOf(c.dl);
    const h = word.height;
    const fit = this.fit!;
    const kind = fit.kind;
    const ink = toLinear(followerInk(c.roles));
    const width = Math.min(10, Math.max(2.5, h * 0.06));
    const dwf = c.dl.words[wi];
    const start = Math.max(lw.start - 0.03, dwf ? landTime(dwf) : -Infinity);
    const since = t - start;
    if (kind === 'bounce') {
      this.updateBounce(c, ink, exit);
      return;
    }
    if (since < 0) return;
    // a follower lives as long as its word is on screen: it may run past the frame edge with
    // the camera tight on the word, it only goes when the word itself leaves the frame
    const own: Rect = [-word.width / 2, -h / 2, word.width / 2, h / 2];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, planeRectCorners(word, own)), [], c.aspect, 0, [0.5, 0.85]);
    setPlane(this.object, word, 0, 0);
    if (this.stroke) {
      const dur = kind === 'circle' ? Math.min(0.7, Math.max(0.35, 1.2 * c.beat.beatSec))
        : kind === 'scribble' ? Math.min(0.8, Math.max(0.45, 1.4 * c.beat.beatSec)) : Math.min(0.5, Math.max(0.28, 0.9 * c.beat.beatSec));
      if (kind === 'brackets') {
        // viewfinder: corners snap onto the word
        const p = easeOut(clamp01(since / 0.32));
        this.stroke.group.scale.setScalar((1.35 - 0.35 * p) * (1 + 0.2 * exit));
        this.stroke.set({ reveal: 1, alpha: p * (1 - exit) * fade, width, color: ink, time: t, pen: this.pen ?? undefined, penSeed: c.cue.seed });
      } else {
        this.stroke.group.scale.setScalar(1);
        this.stroke.set({ reveal: easeOutSoft(clamp01(since / dur)), erase: exit, alpha: 0.95 * fade, width, color: ink, time: t, pen: this.pen ?? undefined, penSeed: c.cue.seed });
      }
      this.object.visible = fade > 0.002;
      return;
    }
    if (this.hl) {
      // a marker swipe across the letters as the word is sung, ending at its edges (± a hair)
      const dur = Math.min(0.6, Math.max(0.25, lw.end - lw.start));
      // the band covers the lower ~¾ of the letters and runs a little past the baseline and the
      // word's ends (thick display letters hide a band that stays inside them)
      const bw = word.width + 0.16 * h, bh = h * 0.86;
      this.hl.mesh.scale.set(bw, bh, 1);
      this.hl.mesh.position.set(0, -0.2 * h, 0);
      this.hl.mesh.rotation.set(0, 0, ((c.cue.seed % 7) - 3) * 0.006);
      this.hl.set({ reveal: easeOutSoft(clamp01(since / dur)), alpha: (1 - exit) * fade, color: toLinear(highlightInk(c.roles)), aspect: bw / bh });
      this.object.visible = fade > 0.002;
      return;
    }
    if (this.symbols) {
      const inA = easeOut(clamp01(since / 0.45)) * (1 - exit) * fade;
      const items: SymbolInstance[] = [];
      if (kind === 'orbit') {
        const [a, b] = fit.radii ?? [word.width * 0.75 + 0.12 * h, h * 0.75 + 0.12 * h];
        // one turn per two bars, a lead dot and a fading tail
        const th0 = (2 * Math.PI * t) / (8 * c.beat.beatSec) + c.cue.seed;
        [0, 0.16, 0.3, 0.42].forEach((d, i) => {
          const th = th0 - d;
          // the object already sits in the word's plane (setPlane): plane-local coordinates
          const e = 2 / (fit.squareness ?? 2), ct = Math.cos(th), st = Math.sin(th);
          const x = Math.sign(ct) * Math.abs(ct) ** e * a, y = Math.sign(st) * Math.abs(st) ** e * b, z = 0;
          items.push({ x, y, z, size: h * (0.17 - i * 0.03), kind: 0, alpha: inA * (1 - i * 0.22) });
        });
      } else {
        // sparkles: glints on the free spots of the ring around the letters, each on its own beat
        const spots = fit.spots ?? [0, 1.6, 3.1, 4.7];
        const bp = beatPos(t, c.beat);
        for (let i = 0; i < 6; i++) {
          const cycle = Math.floor((bp + i * 0.33) / 2);
          const local = ((bp + i * 0.33) / 2) % 1;
          const r = rng(mixSeed(c.cue.seed, i, cycle));
          const th = spots[Math.floor(r() * spots.length)] + (r() - 0.5) * 0.15;
          const [px, py] = ringPoint(word.width, h, th, 0.2 + 0.1 * r());
          const x = px, y = py, z = 0;
          const flash = local < 0.6 ? Math.sin((Math.PI * local) / 0.6) : 0;
          items.push({ x, y, z, size: h * (0.3 + 0.16 * r()) * (0.45 + 0.55 * flash), kind: 1, alpha: inA * Math.sqrt(flash), rot: local * 0.8 });
        }
      }
      this.symbols.set(items, ink, toLinear(c.roles.hero));
      this.object.visible = true;
    }
  }

  occupied(): FocusBox | null {
    return this.occ;
  }

  /** A dot hopping word to word above the line, landing on each word as it is sung. */
  private updateBounce(c: ItemContext, ink: RGB, exit: number): void {
    if (!this.symbols) return;
    const words = c.line.words.map((w) => glyphBox(w));
    const lws = c.dl.line.words;
    const t = c.frame.time;
    const hero = c.line.words[c.dl.heroWordIndex] ?? words[0];
    const r = 0.085 * capOf(hero);
    const top = (k: number): Vec3 => {
      const w = words[k];
      return boxPoint(w, 0, w.height / 2 + 0.12 * w.height + r);
    };
    const n = Math.min(words.length, lws.length);
    if (n === 0 || t < lws[0].start - 0.45) return;
    let pos: Vec3;
    let squash = 1;
    if (t < lws[0].start) {
      // drop in from above onto the first word
      const u = 1 - (lws[0].start - t) / 0.45;
      const p0 = top(0);
      const fall = (1 - u * u) * 2.2 * capOf(hero);
      pos = [p0[0], p0[1] + fall, p0[2]];
    } else {
      let k = 0;
      while (k + 1 < n && lws[k + 1].start <= t) k++;
      const a = top(k);
      if (k + 1 < n) {
        const b = top(k + 1);
        const span = Math.max(0.05, lws[k + 1].start - lws[k].start);
        const u = clamp01((t - lws[k].start) / span);
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const hgt = (0.5 * capOf(hero) + 0.15 * d) * Math.min(1, span / 0.25);
        const arc = 4 * u * (1 - u) * hgt;
        pos = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + arc, a[2] + (b[2] - a[2]) * u];
        squash = 1 - 0.35 * Math.exp(-u * 18);
      } else {
        const u = t - lws[k].start;
        squash = 1 - 0.35 * Math.exp(-u * 18);
        pos = a;
      }
    }
    pos = [pos[0], pos[1] - r * (1 - squash), pos[2]];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, [[pos[0] - r, pos[1] - r, pos[2]], [pos[0] + r, pos[1] + r, pos[2]]]), [], c.aspect, 0.01, NO_EDGE_FADE);
    this.symbols.set([{ x: pos[0], y: pos[1], z: pos[2], size: 2 * r, kind: 0, alpha: (1 - exit) * fade, squash }], ink, ink);
    this.object.visible = true;
  }

  dispose(): void {
    this.stroke?.dispose();
    this.symbols?.dispose();
    this.hl?.dispose();
    this.object.removeFromParent();
  }
}

export function createItem(cue: DecorCue, lib: EmojiLibrary, stickers?: StickerLibrary): DecorItem | null {
  switch (cue.kind) {
    case 'emoji-pop': return cue.emoji ? new EmojiPopItem(lib, cue.emoji) : null;
    case 'silhouette': return cue.emoji ? new SilhouetteItem(lib, cue.emoji) : null;
    case 'emoji-particles': return cue.emoji ? new ParticlesItem(lib, cue.emoji, cue.particles ?? 'burst') : null;
    case 'sticker': return cue.sticker?.length && stickers ? new StickerItem(stickers, cue.sticker) : null;
    case 'drawing': return cue.drawing ? new DrawingItem(cue.drawing) : null;
    case 'follower': {
      const it = new FollowerItem(cue.follower ?? 'underline');
      it.object.visible = false;
      return it;
    }
    case 'doodle':
      return null; // DoodleItem (doodleItem.ts), created by the layer
  }
}
