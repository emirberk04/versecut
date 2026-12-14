// Song emblem on screen (see emblem.ts for the choice, the arc states and the schedule).
//
// One StrokeMesh per appearance (the state's strokes × BOIL_VARIANTS, built once when the
// appearance first shows), drawn in the song kit's pen. It is SCREEN-locked: placed in screen
// heights like the silhouettes (beside the lyric box, on the side away from it), so a camera
// tracking a word does not throw it out of frame — every mesh rebuilds its world matrix from
// the camera that renders it (onBeforeRender), never a frame late.
//
// Per frame (pure in song time): reveal along the strokes from `start` to `drawEnd`, erase over
// the last `eraseSec` before `end`; alpha fades if the camera pushes a word onto it (screenFade
// against the live word rects) or, for the big peak drawing, while another layer owns the big
// moment (calm).
import { wallNow } from '../../core/clock';
import { DataTexture, Group, Matrix4, Mesh, type Camera, type PerspectiveCamera } from 'three';
import { contrastRatio, mixSrgb, toLinear } from '../shared/color';
import type { PaletteRoles } from '../shared/palette';
import { placeBeside } from '../background/textBox';
import { getEase } from '../text/easing';
import { DOODLE_STYLE, type DoodleStyle } from './doodles';
import { emblemExtent, emblemLanguageMarks, emblemPolys, type EmblemAppearance, type EmblemLanguage } from './emblem';
import { BAND_PEN, PEN_META, type PenId } from './pens';
import { drawInk, highlightInk, tamePen } from './items';
import { DECOR_ORDER, StrokeMesh, WorldSprite } from './meshes';
import { screenFade, type Rect } from './placement';
import { BOIL_VARIANTS, type Polyline } from './rough';
import type { StyleFamily } from '../../plan/styleKit';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutSoft = getEase('power2.out');
const easeInOut = getEase('sine.inOut');
/** distance in front of the camera the screen-locked plane sits at (any depth works: no depth test) */
const DEPTH = 500;
/** the light pool's diameter (× the drawing's extent) */
const POOL = 2.6;

export interface EmblemFrame {
  time: number;
  aspect: number;
  roles: PaletteRoles;
  /** smoothed shown-lyric box and the section-latched one [cx, cy, hx, hy] (screen heights) */
  textBox: readonly number[];
  sectionBox: readonly number[];
  /** live screen rects of every word on screen */
  wordRects: Rect[];
  /** 0..1: another layer owns the big moment */
  calm: number;
  /** package 3: × alpha (payoff anticipation), 0..1 swell of a payoff hit; absent = 1 / 0 */
  dim?: number;
  pulse?: number;
  /** the frame is a seek / jump (snap, no smoothing) */
  jumped: boolean;
  /**
   * Package 2A: the instrumental moment playing now (src/layers/shared/coverStore.ts momentAt),
   * when it is this appearance's: shot index / 0..1 through the shot (redrawn on every shot)
   */
  moment?: { key: number; shot: number; shotT: number; frozen: boolean } | null;
  /** package 12B (11C frame rules): the picture is cut to black / holding still / the title drop has the screen */
  dark?: boolean;
  held?: boolean;
  clear?: boolean;
}

export interface Spot { x: number; y: number; size: number; side: number; where: string }

const overlaps = (a: Rect, b: Rect, pad: number) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
const boxRect = (b: readonly number[]): Rect => [b[0] - b[2], b[1] - b[3], b[0] + b[2], b[1] + b[3]];

/** the spot keeps clear of every word on screen (hard rule) */
export function spotClear(r: Rect, words: readonly Rect[], pad = 0.03): boolean {
  return !words.some((w) => overlaps(r, w, pad));
}

/**
 * Where the emblem goes (pure): beside the line's box on the preferred side, the other side,
 * beside the words shown so far, or a corner — the largest one clear of every word on screen,
 * preferring spots that also keep off the words still to come (shown box incl. the next word,
 * the whole line's box) and the preferred side.
 * None clear → the first candidate (the caller fades it out: it is never drawn over a glyph).
 */
export function pickEmblemSpot(p: {
  lineBox: readonly number[]; shownBox: readonly number[]; wordRects: readonly Rect[]; side: number; aspect: number; size: number; y: number; big: boolean;
}): Spot {
  const cands: Spot[] = [];
  const add = (s: { x: number; y: number; size: number; band?: string }, side: number, where: string) =>
    cands.push({ x: s.x, y: s.y, size: s.size, side, where: s.band ? `${s.band}-${sd2(side)}` : where });
  const sd2 = (sd: number) => (sd < 0 ? 'left' : 'right');
  for (const sd of [p.side, -p.side]) add(emblemPlace(p.lineBox, sd, p.aspect, p.size, p.y, p.big), sd, sd2(sd));
  for (const sd of [p.side, -p.side]) add(emblemPlace(p.shownBox, sd, p.aspect, p.size, p.y, p.big), sd, `${sd2(sd)} of words`);
  const cs = Math.min(p.size, 0.3);
  for (const sy of [1, -1]) for (const sd of [p.side, -p.side]) {
    add({ x: sd * (p.aspect / 2 - MARGIN - cs / 2), y: sy * (0.5 - MARGIN - cs / 2), size: cs }, sd, `${sy > 0 ? 'top' : 'bottom'}-${sd < 0 ? 'left' : 'right'}`);
  }
  const line = boxRect(p.lineBox);
  let best: Spot | null = null;
  let bestScore = -Infinity;
  cands.forEach((c, i) => {
    if (c.size < 0.55 * p.size && c.size < 0.12) return;
    const r: Rect = [c.x - c.size / 2, c.y - c.size / 2, c.x + c.size / 2, c.y + c.size / 2];
    if (!spotClear(r, p.wordRects)) return;
    // softer: keep off the words still to come (shown box + next word, the whole line's box)
    const score = c.size / p.size + (overlaps(r, boxRect(p.shownBox), 0.02) ? 0 : 0.6) + (overlaps(r, line, 0.02) ? 0 : 0.3)
      + (c.side === p.side ? 0.2 : 0) - 0.01 * i;
    if (score > bestScore) { bestScore = score; best = c; }
  });
  return best ?? cands[0];
}

/** screen margin kept by the emblem (screen heights) and its gap to the lyric box */
const MARGIN = 0.05;
const PAD = 0.05;

/**
 * Where the emblem sits (screen heights, centre 0): beside the lyric box on `side`, as large as
 * fits up to `size`; when the box leaves too little room at the side (a tracked line filling the
 * width) the band above or below the box, in the corner of `side`. Never inside the box (+ PAD).
 * Pure (tests).
 */
export function emblemPlace(
  box: readonly [number, number, number, number] | readonly number[], side: number, aspect: number, size: number, y: number, big: boolean,
): { x: number; y: number; size: number; band?: 'above' | 'below' } {
  const [cx, cy, hx, hy] = box;
  const p = placeBeside(box as [number, number, number, number], side, aspect, 0.5, size, { minScale: size * 0.55, bleed: big ? 0.04 : -MARGIN, pad: PAD });
  const clampY = (s: number, v: number) => Math.max(-0.5 + s / 2 + MARGIN, Math.min(0.5 - s / 2 - MARGIN, v));
  const sideFits = side * cx + hx + PAD + p.scale <= aspect / 2 + (big ? 0.04 : -MARGIN) + 1e-6;
  if (sideFits && p.scale >= 0.85 * size) return { x: p.x, y: clampY(p.scale, y), size: p.scale };
  const above = 0.5 - MARGIN - (cy + hy + PAD);
  const below = cy - hy - PAD - (-0.5 + MARGIN);
  const band = Math.max(above, below);
  const vs = Math.min(size, band);
  if (vs > (sideFits ? p.scale : 0) && vs >= 0.55 * size) {
    const vy = above >= below ? cy + hy + PAD + vs / 2 : cy - hy - PAD - vs / 2;
    // aligned with the box's edge on `side` (a mark above / below the line's start or end), on screen
    const lim = aspect / 2 - MARGIN - vs / 2;
    return { x: Math.max(-lim, Math.min(lim, cx + side * (hx - vs / 2))), y: vy, size: vs, band: above >= below ? 'above' : 'below' };
  }
  // squeezed: the inner edge still clears the box, the caller fades it
  return { x: p.x, y: clampY(p.scale, y), size: sideFits ? p.scale : Math.min(p.scale, 0.55 * size) };
}

export class EmblemItem {
  readonly object = new Group();
  info = 'emblem';
  private stroke: StrokeMesh | null = null;
  /** package 11B: tape strips of the `tape` motif language */
  private tape: StrokeMesh | null = null;
  private tapeWidth = 0;
  /** package 12B: the pool of light of the `light` language */
  private pool: WorldSprite | null = null;
  private poolMap: DataTexture | null = null;
  /** the pen started while the screen was black: the reopen cuts to the finished drawing */
  private cutIn = false;
  private seen = false;
  /** strokes' extent in icon units (rays / second pass reach past the 22-unit art) */
  private extent = 22;
  private spot: Spot | null = null;
  /** smoothed visibility (wall clock) */
  private vis = 0;
  private lastNow = 0;
  private readonly a: EmblemAppearance;
  private readonly style: DoodleStyle;
  private readonly family: StyleFamily;
  /** package 11B: the song's pen and the emblem's motif language */
  private readonly pen: PenId;
  private readonly language: EmblemLanguage;
  /** screen placement of this frame: centre (screen heights), size (screen heights), rotation */
  private readonly screen = { x: 0, y: 0, size: 0.2, rot: 0 };
  private readonly local = new Matrix4();
  private readonly tmp = new Matrix4();

  constructor(a: EmblemAppearance, family: StyleFamily, pen: PenId = 'plain', language: EmblemLanguage = 'drawing') {
    this.a = a;
    this.family = family;
    this.pen = pen;
    this.language = language;
    this.style = DOODLE_STYLE[family];
    this.object.visible = false;
  }

  get appearance(): EmblemAppearance {
    return this.a;
  }

  private build(): void {
    const variants: Polyline[][] = [];
    const tapes: Polyline[][] = [];
    let base: Polyline[] = [];
    for (let i = 0; i < BOIL_VARIANTS; i++) {
      const polys = emblemPolys(this.a.icon, this.a.state.ops, this.a.seed, Math.max(0.6, this.style.rough), i);
      // the motif language around the image (bounds of the base state: the marks stay put across states)
      if (i === 0) base = polys;
      const sign = this.language === 'list' ? emblemPolys(this.a.icon, ['outline'], this.a.seed, Math.max(0.6, this.style.rough), i) : base;
      const lang = emblemLanguageMarks(this.language, sign, this.a.seed, i, polys);
      variants.push(this.language === 'list' ? lang.strokes : [...polys, ...lang.strokes]);
      tapes.push(lang.tape);
      this.tapeWidth = lang.tapeWidth;
    }
    this.extent = Math.max(18, emblemExtent([...variants[0], ...tapes[0]]));
    this.stroke = new StrokeMesh(variants, { halo: this.style.halo });
    if (tapes[0].length) this.tape = new StrokeMesh(tapes);
    if (this.language === 'light') {
      this.poolMap = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      this.poolMap.needsUpdate = true;
      this.pool = new WorldSprite(this.poolMap);
      const m = this.pool.mesh;
      m.renderOrder = DECOR_ORDER.silhouette;
      m.matrixAutoUpdate = false;
      m.onBeforeRender = (_r, _s, camera: Camera) => this.lockToScreen(m, camera, POOL * this.extent);
      this.object.add(m);
    }
    for (const m of [this.stroke, this.tape]) {
      if (!m) continue;
      m.group.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.renderOrder = this.a.big ? DECOR_ORDER.silhouette + 1 : DECOR_ORDER.stroke;
        o.matrixAutoUpdate = false;
        o.onBeforeRender = (_r, _s, camera: Camera) => this.lockToScreen(o, camera);
      });
      this.object.add(m.group);
    }
  }

  /** world matrix = camera × (screen placement at DEPTH): the plane faces the camera, sized in screen heights */
  private lockToScreen(mesh: Mesh, camera: Camera, quad = 1): void {
    const cam = camera as PerspectiveCamera;
    const k = 2 * DEPTH * Math.tan(((cam.fov ?? 40) * Math.PI) / 360); // world units per screen height at DEPTH
    const s = (quad * this.screen.size * k) / this.extent;
    const c = Math.cos(this.screen.rot), sn = Math.sin(this.screen.rot);
    this.local.set(
      s * c, -s * sn, 0, this.screen.x * k,
      s * sn, s * c, 0, this.screen.y * k,
      0, 0, s, -DEPTH,
      0, 0, 0, 1,
    );
    mesh.matrixWorld.multiplyMatrices(this.tmp.copy(camera.matrixWorld), this.local);
  }

  update(f: EmblemFrame): void {
    this.object.visible = false;
    const a = this.a;
    const t = f.time;
    if (t < a.start || t >= a.end) return;
    // Package 2A: a moment appearance shows only while its instrumental moment is live
    const mo = a.moment !== undefined ? (f.moment && f.moment.key === a.moment ? f.moment : null) : null;
    if (a.moment !== undefined && !mo) return;
    if (!this.stroke) this.build();
    if (!this.stroke) return;
    const since = t - a.start;
    if (!this.seen || f.jumped) {
      this.seen = true;
      this.cutIn = !!f.dark && since < a.drawEnd - a.start;
    }
    // the spot: searched until the pen is under way, then kept; moved only while it is invisible
    // (words of a tracked line drifted onto it), so the image never jumps in view
    const spotRect = (s: Spot) => [s.x - s.size / 2, s.y - s.size / 2, s.x + s.size / 2, s.y + s.size / 2] as Rect;
    const blocked = !!this.spot && !spotClear(spotRect(this.spot), f.wordRects);
    if (mo && !f.wordRects.length) {
      // the screen is empty: the emblem takes the centre of the frame (a touch off to its side)
      this.spot = { x: a.side * 0.04 * f.aspect, y: a.y, size: Math.min(a.size, 0.8), side: a.side, where: 'centre' };
    } else if (!this.spot || since < 0.15 || (blocked && this.vis < 0.05) || f.jumped) {
      this.spot = pickEmblemSpot({
        lineBox: f.sectionBox, shownBox: f.textBox, wordRects: f.wordRects, side: this.spot?.side ?? a.side, aspect: f.aspect, size: a.size, y: a.y, big: a.big,
      });
    }
    const spot = this.spot;
    // squeezed below what still reads as the drawing (a big peak may settle for a corner) → fade
    const need = Math.min(0.7 * a.size, 0.28);
    const squeezed = clamp01((spot.size - 0.75 * need) / (0.25 * need));
    // a slow breath of scale (quiet, never a bounce)
    const grow = 1 + (a.big ? 0.05 : 0.025) * easeInOut(clamp01(since / Math.max(1, a.end - a.start)));
    this.screen.size = spot.size * grow;
    this.screen.x = spot.x;
    this.screen.y = spot.y;
    this.screen.rot = spot.side * -0.05 + ((a.seed % 100) / 100 - 0.5) * 0.1;

    let reveal = easeOutSoft(clamp01(since / Math.max(0.05, a.drawEnd - a.start)));
    if (this.cutIn) reveal = 1;
    let erase = easeInOut(clamp01((t - (a.end - a.eraseSec)) / a.eraseSec));
    if (mo && mo.shot > 0) {
      // redrawn on the beat: every shot the pen goes over it again, a little turned / rescaled (hard step)
      const h = ((Math.imul(a.seed ^ (mo.shot * 0x9e3779b1), 0x85ebca6b) >>> 0) % 1000) / 1000;
      this.screen.rot += (h - 0.5) * 0.14;
      this.screen.size *= mo.shot % 2 ? 1.04 : 0.97;
      reveal = easeOutSoft(clamp01(mo.shotT / 0.45));
    }
    if (mo && !mo.frozen) erase = Math.max(erase, easeInOut(clamp01((mo.shotT - 0.88) / 0.12)) * (t < a.end - a.eraseSec - 0.3 ? 1 : 0));
    if (f.pulse) this.screen.size *= 1 + 0.14 * f.pulse;
    const half = this.screen.size / 2;
    const rect: Rect = [this.screen.x - half, this.screen.y - half, this.screen.x + half, this.screen.y + half];
    const fade = screenFade(rect, f.wordRects, f.aspect, 0.015, [2, 3]);
    // a word coming near: the image steps out quickly (and moves while unseen), comes back gently;
    // a word ON it: gone at once (screenFade). Wall clock: a paused frame still settles.
    const now = wallNow() / 1000;
    const wall = this.lastNow ? Math.min(0.1, Math.max(0, now - this.lastNow)) : 0;
    this.lastNow = now;
    const target = spotClear(rect, f.wordRects) && !f.clear ? fade : 0;
    this.vis = f.held ? this.vis : f.jumped || f.dark ? target : this.vis + (target - this.vis) * (1 - Math.exp(-(target < this.vis ? 10 : 3) * wall));
    const calm = a.big ? 1 - 0.8 * f.calm : 1;
    // package 3: the emblem clears with the rest before a payoff and swells once on the hit
    const pulse = f.pulse ?? 0;
    const alpha = Math.min(1, a.alpha * (1 + 0.6 * pulse)) * Math.min(fade, this.vis) * calm * squeezed * (f.dim ?? 1);
    // stroke width: the kit's pen in stage units (1000 = screen height), → icon units
    const wStage = Math.min(a.big ? 11 : 8, Math.max(this.pen === 'ballpoint' ? 3.6 : 2.6, this.style.width * 0.55 * this.screen.size * 1000));
    const width = ((this.language === 'list' ? 0.85 : 1) * wStage * this.extent) / (1000 * this.screen.size);
    const ink = toLinear(drawInk(f.roles));
    this.stroke.set({
      reveal, erase, alpha, width, color: ink, time: t, fps: this.style.fps, pen: tamePen(this.pen), penSeed: a.seed,
      ...(this.style.halo ? { halo: { width: 3.4, alpha: 0.28, color: toLinear(mixSrgb(f.roles.glow, f.roles.accent, 0.4)) } } : {}),
    });
    // tape goes on after the drawing is down, comes off with it
    this.tape?.set({
      reveal: clamp01((reveal - 0.7) / 0.3), erase, alpha: alpha * 0.95, width: this.tapeWidth, color: toLinear(highlightInk(f.roles)), time: t,
      fps: this.style.fps, pen: BAND_PEN.tape, penSeed: a.seed,
    });
    if (this.pool) {
      // one lamp: it comes up with the pen and dies last; on light paper it is the paper lit white
      const paper = contrastRatio(f.roles.deep, [0, 0, 0]) > contrastRatio(f.roles.deep, [1, 1, 1]);
      this.pool.glow(paper ? [1, 1, 1] : toLinear(mixSrgb(f.roles.glow, f.roles.accent, 0.45)), paper ? 1 : 0.3);
      this.pool.alpha = alpha * (paper ? 0.6 : 0.5) * easeOutSoft(clamp01(since / 0.9)) * (1 - erase);
    }
    this.object.visible = alpha > 0.002 && reveal > erase;
    this.info = `emblem ${a.stage} "${a.state.label}" (${a.state.ops.join('+')}) ${spot.where} ×${this.screen.size.toFixed(2)}${a.big ? ' [big]' : ''}${a.inGap ? ' gap' : ''}${mo ? ` moment shot ${mo.shot}${mo.frozen ? ' (frozen)' : ''}` : ''}${alpha < 0.01 ? ' (hidden: no room)' : ''}${f.calm > 0.05 && a.big ? ` calm ${f.calm.toFixed(2)}` : ''} · ${this.family} hand, ${PEN_META[this.pen].label}${this.language !== 'drawing' ? ` · ${this.language}` : ''}`;
  }

  dispose(): void {
    this.stroke?.dispose();
    this.tape?.dispose();
    this.pool?.dispose();
    this.poolMap?.dispose();
    this.object.removeFromParent();
  }
}
