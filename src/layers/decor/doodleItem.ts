// Doodle item (Stage 6E): one hand-drawn mark from doodles.ts on a lyric word. Built once per
// word (fit + Rough.js boil variants → ribbon meshes); every frame only picks the boil variant
// and the reveal / erase along the strokes from song time (seek-safe, no Rough.js per frame).
//
// It lives in the target word's own plane (setPlane), so it moves with track / journey cameras
// and world turns exactly like the word. Fitting tests the drawn shape against the letters of
// every word of the line (+ echo-grid copies, + the line's other decor item) and, for marks in
// free space, against the frame the line will be seen in (resting stage camera of a static line,
// the predicted tracking frame of a camera-led line).
import { Group } from 'three';
import { mixSeed } from '../../plan/PlanBuilder';
import { lineCameraMode } from '../shared/cameraMode';
import { boxPoint, type FocusBox, type WordFocus } from '../shared/focus';
import { getEase } from '../text/easing';
import {
  BAND_WIDTH, DOODLE_META, DOODLE_STYLE, fitDoodle, roughDoodle, strokeWidthFor, type DoodleFit, type DoodleGeo, type DoodleId, type DoodleStyle,
} from './doodles';
import { BAND_PEN, PEN_META, penRender, type PenId } from './pens';
import { contrastRatio, lchToSrgb, mixSrgb, srgbToLch, toLinear, type RGB } from '../shared/color';
import type { PaletteRoles } from '../shared/palette';
import {
  beatPos, drawInk, exitOf, followerInk, highlightInk, inkBox, landTime, setPlane, anchorIndex, trackFrame, type DecorItem, type ItemContext,
} from './items';
import { StrokeMesh } from './meshes';
import { glyphBox, rectInPlane, screenFade, screenRect, type Rect } from './placement';
import { BOIL_VARIANTS, type Polyline } from './rough';
import type { DecorCue } from './types';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeOutSoft = getEase('power2.out');
const easeIn = getEase('power2.in');

/** pen duration of a `draw` doodle, beats → [min, max] seconds */
const DRAW_BEATS: Partial<Record<DoodleId, [number, number, number]>> = {
  arrow: [1.6, 0.45, 0.9], frame: [1.5, 0.4, 0.85], spiral: [1.7, 0.5, 1], brace: [1.2, 0.35, 0.7], rays: [1.4, 0.4, 0.8],
  quotes: [0.9, 0.25, 0.5], asterisk: [0.6, 0.18, 0.35], exclaim: [0.7, 0.2, 0.4], shake: [0.5, 0.15, 0.3],
  // package 11B
  'tape-strip': [0.5, 0.14, 0.26], 'basquiat-strike': [0.4, 0.12, 0.25], 'quote-label': [1, 0.3, 0.55], 'crop-marks': [1.2, 0.35, 0.7],
  'paint-drip': [2, 0.6, 1.2], 'crown-scrawl': [0.9, 0.3, 0.55], halo: [0.8, 0.28, 0.5], 'proof-marks': [1.1, 0.3, 0.6],
  'torn-patch': [0.35, 0.1, 0.2], lightning: [0.5, 0.15, 0.3], 'motion-arcs': [0.8, 0.25, 0.5],
  'cloud-scribble': [1.6, 0.5, 0.95], 'x-mark': [0.5, 0.15, 0.3], 'pointer-hand': [1.4, 0.45, 0.8], 'film-strip': [1.5, 0.45, 0.85],
};

/** Redaction bar (Holzer): shown at least this long before its word, peeled off just before it is sung. */
const REDACT = { lead: 1.4, minShow: 0.35, draw: 0.22, peel: 0.17, clear: 0.03, renderOrder: 120 } as const;

/**
 * Paper of a torn patch behind a word: the cover's accent hue, low chroma, on the far side of
 * the text's lightness so the text reads on it (≥ 4.5 against text and hero).
 */
export function patchInk(r: PaletteRoles): RGB {
  const [, C, hue] = srgbToLch(r.accent);
  const textL = Math.max(srgbToLch(r.text)[0], srgbToLch(r.hero)[0]);
  const dark = textL > 0.6;
  const ok = (c: RGB) => Math.min(contrastRatio(r.text, c), contrastRatio(r.hero, c)) >= 4.5;
  let L = dark ? 0.3 : 0.93;
  let c = lchToSrgb([L, Math.min(0.05, C), hue]);
  for (let i = 0; i < 24 && !ok(c); i++) {
    L += dark ? -0.012 : 0.006;
    c = lchToSrgb([L, Math.min(0.05, C) * (1 - i / 24), hue]);
  }
  return c;
}

/** The row run of `word` (words sharing its line of type, contiguous): [x0, bottom, x1] in its plane. */
export function rowRun(self: Rect, others: readonly Rect[]): [number, number, number] {
  const h = self[3] - self[1];
  const same = others.filter((r) => Math.min(r[3], self[3]) - Math.max(r[1], self[1]) > 0.5 * Math.min(h, r[3] - r[1]));
  let [x0, y0, x1] = [self[0], self[1], self[2]];
  for (let grew = true; grew;) {
    grew = false;
    for (const r of same) {
      if (r[2] <= x0 && x0 - r[2] < 0.9 * h) { x0 = r[0]; y0 = Math.min(y0, r[1]); grew = true; }
      else if (r[0] >= x1 && r[0] - x1 < 0.9 * h) { x1 = r[2]; y0 = Math.min(y0, r[1]); grew = true; }
    }
  }
  return [x0, y0, x1];
}

const coplanar = (a: FocusBox, b: FocusBox) =>
  Math.abs(a.rotX - b.rotX) < 0.02 && Math.abs(a.rotY - b.rotY) < 0.02 && Math.abs(a.rotZ - b.rotZ) < 0.02 && Math.abs(a.z - b.z) < 1;

/** A thin line needs more contrast than a fill: the mark's ink, lifted towards the text until it reads (≥ 4.5:1). */
export function markInk(r: PaletteRoles, hugs: boolean): RGB {
  let c = hugs ? followerInk(r) : drawInk(r);
  for (let i = 0; i < 10 && contrastRatio(c, r.mid) < 4.5; i++) c = mixSrgb(c, r.text, 0.14);
  return c;
}

/** package 12D: a mark drawn round a word lower than this (box height, stage units) is drawn larger */
const MIN_MARK_H = 150;
/** tried in order: a roomier, bigger mark first, then the word's own scale */
const MARK_SCALES = [1.7, 1.4, 1.2];
/** marks laid on / under the letters themselves keep the word's own box */
const GLUED = new Set<DoodleId>([
  'strike', 'redaction', 'basquiat-strike', 'double-underline', 'zigzag', 'torn-patch', 'paint-drip', 'quotes', 'brace', 'speed-lines', 'tape-strip',
]);

/** Boxes to fit a mark round, biggest first: the word's box grown evenly on all sides. Pure. */
export function markBoxes<T extends { width: number; height: number }>(word: T, id: DoodleId, staticLine: boolean): T[] {
  if (!staticLine || GLUED.has(id)) return [word];
  const out: T[] = [];
  for (const k of MARK_SCALES) {
    const grow = Math.min(word.height * k, MIN_MARK_H) - word.height;
    if (grow > 0.1 * word.height) out.push({ ...word, width: word.width + grow, height: word.height + grow });
  }
  return [...out, word];
}

export class DoodleItem implements DecorItem {
  readonly object = new Group();
  readonly hugs: boolean;
  info = 'doodle';
  private stroke: StrokeMesh | null = null;
  /** package 11B: wide band elements (tape, redaction bar, torn paper, drips) */
  private bandMesh: StrokeMesh | null = null;
  /** the song's pen, captured when the mark is first built (it never changes on screen) */
  private pen: PenId | null = null;
  private fit: DoodleFit | null = null;
  private ends: number[] = [];
  private builtFor = -1;
  private box: WordFocus | null = null;
  private readonly cue: DecorCue;
  private readonly id: DoodleId;
  private readonly style: DoodleStyle;

  constructor(cue: DecorCue) {
    this.cue = cue;
    this.id = cue.doodle ?? 'double-underline';
    this.style = DOODLE_STYLE[cue.family ?? 'editorial'];
    this.hugs = DOODLE_META[this.id].place === 'hug';
  }

  occupied(): FocusBox | null {
    if (!this.fit || !this.box || !this.object.visible) return null;
    const [x0, y0, x1, y1] = this.fit.bounds;
    const pad = 0.1 * this.box.height;
    const [x, y, z] = boxPoint(this.box, (x0 + x1) / 2, (y0 + y1) / 2);
    return { ...this.box, x, y, z, width: x1 - x0 + 2 * pad, height: y1 - y0 + 2 * pad };
  }

  private build(c: ItemContext, wi: number, raw: WordFocus): void {
    this.stroke?.dispose();
    this.stroke = null;
    this.bandMesh?.dispose();
    this.bandMesh = null;
    this.fit = null;
    this.pen ??= c.pen ?? 'plain';
    this.builtFor = wi;
    const meta = DOODLE_META[this.id];
    const boxes = markBoxes(meta.ink ? inkBox(raw) : glyphBox(raw), this.id, lineCameraMode(c.dl) === 'static');
    for (const word of boxes) if (this.fitIn(c, wi, raw, word, word === boxes[boxes.length - 1])) return;
  }

  private fitIn(c: ItemContext, wi: number, raw: WordFocus, word: WordFocus, last: boolean): boolean {
    const meta = DOODLE_META[this.id];
    this.box = word;
    const others: Rect[] = [
      ...c.line.words.filter((w) => w.wordIndex !== wi).map((w) => rectInPlane(word, glyphBox(w))),
      ...(c.line.extras ?? []).map((b) => rectInPlane(word, b)),
      ...c.obstacles.map((b) => rectInPlane(word, b)),
    ];
    const self: Rect = [-word.width / 2, -word.height / 2, word.width / 2, word.height / 2];
    const geo: DoodleGeo = { w: word.width, h: word.height, others, dir: this.cue.dir };
    if (this.id === 'brace') geo.row = rowRun(self, c.line.words.filter((w) => w.wordIndex !== wi).map((w) => rectInPlane(word, glyphBox(w))));
    if (this.id === 'quotes') {
      const ws = c.line.words;
      if (ws.length && ws.every((w) => coplanar(w, word))) {
        const r = (w: WordFocus) => (w.wordIndex === wi ? self : rectInPlane(word, glyphBox(w)));
        // first / last word on the page: top-left and bottom-right of the line
        const rects = ws.map(r);
        const first = rects.reduce((a, b) => (b[3] > a[3] + 0.3 * word.height || (Math.abs(b[3] - a[3]) <= 0.3 * word.height && b[0] < a[0]) ? b : a));
        const last = rects.reduce((a, b) => (b[1] < a[1] - 0.3 * word.height || (Math.abs(b[1] - a[1]) <= 0.3 * word.height && b[2] > a[2]) ? b : a));
        geo.span = { first, last };
      }
    }
    // marks in free space stay inside the frame the line is seen in
    let visible: ((p: [number, number]) => boolean) | undefined;
    if (meta.place !== 'hug') {
      // static line: the resting stage frame; camera-led: the tracking frame, loosely (the camera
      // eases out to the whole line at the end, and a tight frame would leave no room at all)
      const staticLine = lineCameraMode(c.dl) === 'static';
      const project = staticLine ? c.rest : trackFrame(word, c.aspect);
      const k = staticLine ? 1 : 1.6, m = 0.02;
      visible = ([x, y]) => {
        const s = project(boxPoint(word, x, y));
        return !!s && Math.abs(s[0]) < k * (c.aspect / 2 - m) && Math.abs(s[1]) < k * (0.5 - m);
      };
    }
    const fit = fitDoodle(this.id, geo, { style: this.style, seed: this.cue.seed, visible, drift: this.id === 'hearts' ? 0.06 : 0, pen: penRender(this.pen ?? 'plain') });
    // a bigger mark must be complete; only the word's own scale may lose pieces
    if (!last && (!fit || (fit.partial && meta.mode !== 'sequence'))) return false;
    if (!fit) {
      this.info = `doodle ${this.id} on "${raw.text}" no room`;
      return false;
    }
    this.fit = fit;
    const variants: Polyline[][] = [];
    const bands: Polyline[][] = [];
    for (let i = 0; i < BOIL_VARIANTS; i++) {
      const r = roughDoodle(fit, this.style, word.height, mixSeed(this.cue.seed, 0xd0, i));
      variants.push(r.polys);
      bands.push(r.bands);
      if (i === 0) this.ends = r.ends;
    }
    if (variants[0].length) {
      this.stroke = new StrokeMesh(variants, { halo: this.style.halo });
      this.object.add(this.stroke.group);
    }
    if (bands[0].length) {
      this.bandMesh = new StrokeMesh(bands);
      this.object.add(this.bandMesh.group);
    }
    this.info = `doodle ${this.id} on "${raw.text}" v${fit.variant}${fit.elements.length > 1 ? ` ×${fit.elements.length}` : ''} (${this.cue.family ?? 'editorial'} hand, ${PEN_META[this.pen ?? 'plain'].label})`;
    return true;
  }

  update(c: ItemContext): void {
    this.object.visible = false;
    let wi = anchorIndex(c);
    // the live hero is a word with its own vocal treatment: back to the planned hero
    const v = c.dl.words[wi]?.vocal?.style;
    if (this.cue.wordIndex < 0 && (v === 'spelled' || v === 'stutter' || v === 'shout')) wi = Math.max(0, c.dl.plan.heroWordIndex);
    const raw = c.line.words[wi];
    const lw = c.dl.line.words[wi];
    const dw = c.dl.words[wi];
    if (!raw || !lw || !dw) return;
    if (this.builtFor !== wi) this.build(c, wi, raw);
    const word = this.box;
    if ((!this.stroke && !this.bandMesh) || !this.fit || !word) return;
    const t = c.frame.time;
    const h = word.height;
    const beat = clamp(c.beat.beatSec, 0.25, 0.8);
    const speed = this.style.speed;
    // a line-to-line transition takes the words at once (shatter, push …): the marks around them
    // are wiped in its first fifth, before the letters fly
    const tr = c.dl.transition;
    const exit = tr?.role === 'out' ? easeIn(clamp01(tr.progress / 0.2)) : exitOf(c.dl);
    const meta = DOODLE_META[this.id];
    let reveal = 0, erase = exit, alpha = 0.95;
    let ox = 0, oy = 0;
    if (this.id === 'redaction') {
      // over the letters until the word is sung: drawn when the word is (about to be) on screen,
      // peeled off just before it is sung — a sung word is never covered
      const line0 = c.dl.words[0]?.appearTime ?? lw.start;
      const start = Math.max(line0, lw.start - REDACT.lead);
      if (lw.start - REDACT.clear - start < REDACT.minShow) return;
      if (t < start || t >= lw.start - REDACT.clear) return;
      reveal = easeOutSoft(clamp01((t - start) / REDACT.draw));
      erase = Math.max(exit, easeIn(clamp01((t - (lw.start - REDACT.clear - REDACT.peel)) / REDACT.peel)));
      alpha = 0.97;
    } else switch (meta.mode) {
      case 'draw': {
        const start = Math.max(lw.start - 0.03, landTime(dw));
        if (t < start) return;
        const [b, lo, hi] = DRAW_BEATS[this.id] ?? [1, 0.28, 0.6];
        // a mark on the line's last word must be finished well before the line leaves
        const room = Math.max(0.18, 0.7 * (c.dl.line.end - start));
        const dur = Math.min(room, this.id === 'strike' ? clamp(lw.end - lw.start, 0.22, 0.7) : clamp((b * beat) / speed, lo, hi));
        reveal = easeOutSoft(clamp01((t - start) / dur));
        if (this.id === 'shake') {
          // vibration: the ticks jitter on twos
          const k = Math.floor(t * 12);
          ox = Math.sin(k * 2.39) * 0.014 * h;
        }
        if (this.id === 'strike') alpha = 0.9;
        break;
      }
      case 'flash': {
        // motion marks belong to the arrival: drawn as the word brakes, gone a beat later
        const start = this.id === 'speed-lines' ? dw.appearTime + 0.3 * dw.entrance.durationSec : landTime(dw, 0.1 * dw.entrance.durationSec);
        if (t < start) return;
        const since = t - start;
        reveal = clamp01(since / 0.12);
        const hold = clamp(beat, 0.3, 0.6);
        erase = Math.max(exit, easeIn(clamp01((since - 0.12 - hold) / 0.3)));
        if (erase >= 1) return;
        break;
      }
      case 'pulse': {
        const start = Math.max(lw.start - 0.03, landTime(dw));
        if (t < start) return;
        // waves travel out every 2 beats (on the grid when it is locked)
        const u = c.beat.locked ? (beatPos(t, c.beat) - beatPos(start, c.beat)) / 2 : (t - start) / (2 * beat);
        const ph = u - Math.floor(u);
        reveal = Math.min(1, ph * 1.7);
        erase = Math.max(exit, ph * 1.7 - 0.75);
        alpha *= 1 - exit;
        break;
      }
      case 'sequence': {
        const start = Math.max(lw.start - 0.03, landTime(dw));
        if (t < start) return;
        // one element per beat, each drawn quickly
        const step = Math.min(beat / Math.max(0.8, speed), Math.max(0.12, (0.8 * (c.dl.line.end - start)) / Math.max(1, this.ends.length)));
        const n = this.ends.length;
        const k = Math.min(n - 1, Math.floor((t - start) / step));
        const within = clamp01(((t - start) - k * step) / Math.min(0.2, step * 0.6));
        const a0 = k > 0 ? this.ends[k - 1] : 0;
        reveal = a0 + (this.ends[k] - a0) * easeOutSoft(within);
        if (this.id === 'hearts') oy = 0.05 * h * easeOutSoft(clamp01((t - start) / 2.5));
        break;
      }
    }
    setPlane(this.object, word, ox, oy);
    // a mark lives as long as its word is on screen (like the followers)
    const own: Rect = [-word.width / 2, -h / 2, word.width / 2, h / 2];
    const corners = [boxPoint(word, own[0], own[1]), boxPoint(word, own[2], own[1]), boxPoint(word, own[2], own[3]), boxPoint(word, own[0], own[3])];
    const fade = (c.dim ?? 1) * screenFade(screenRect(c.live, corners), [], c.aspect, 0, [0.5, 0.85]);
    const hugInk = meta.place === 'hug';
    const neon = this.style.halo;
    const ink = toLinear(neon ? drawInk(c.roles) : markInk(c.roles, hugInk));
    const pen = penRender(this.pen);
    // the family's width, the pen scales it (clamped like the fit's pad)
    const width = strokeWidthFor(this.style, h, this.id, pen) / pen.width;
    this.stroke?.set({
      reveal, erase, alpha: alpha * fade, width, color: ink, time: t, fps: this.style.fps * (this.id === 'shake' ? 1.6 : 1),
      pen, penSeed: this.cue.seed,
      ...(neon ? { halo: { width: 3.6, alpha: 0.3, color: toLinear(mixSrgb(c.roles.glow, c.roles.accent, 0.4)) } } : {}),
    });
    if (this.bandMesh && meta.band) {
      const kind = meta.band;
      const band = kind === 'redact' ? c.roles.text : kind === 'patch' ? patchInk(c.roles)
        : kind === 'drip' ? (raw.isHero ? c.roles.hero : c.roles.text) : highlightInk(c.roles);
      const bandAlpha = kind === 'tape' ? 0.95 : 1 / Math.max(alpha, 0.9); // paint, paper and the bar are opaque
      this.bandMesh.set({
        reveal, erase, alpha: alpha * fade * bandAlpha, width: (BAND_WIDTH[this.id] ?? 0.3) * h, color: toLinear(band), time: t, fps: this.style.fps,
        pen: BAND_PEN[kind], penSeed: this.cue.seed, ...(kind === 'redact' ? { renderOrder: REDACT.renderOrder } : {}),
      });
    }
    this.object.visible = fade > 0.002 && reveal > erase;
  }

  dispose(): void {
    this.stroke?.dispose();
    this.bandMesh?.dispose();
    this.object.removeFromParent();
  }
}
