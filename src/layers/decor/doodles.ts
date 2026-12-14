// Hand-drawn doodles (Stage 6E): motion marks, editorial annotation marks and small shapes drawn
// around a lyric word with the same Rough.js → ribbon pipeline as the followers (rough.ts).
// Pure data + maths, no three.js.
//
// Craft references (high-craft only): the hand-lettered / annotated music-video tradition
// (Jenny Holzer-style marked-up text, the scribbled annotations of editorial illustration and
// zine layouts), Spider-Verse hand-drawn FX (speed lines, impact bursts, vibration ticks drawn on
// twos), Saul Bass' rough cut marks, Lucky Peach / New Yorker editorial doodles. The rules they
// share and we keep:
//   • a mark points AT the word, it never sits ON the letters (the one exception, `strike`, is
//     drawn behind the glyphs — like the highlighter — and only on a negation word);
//   • one gesture per mark, drawn in the order a hand would draw it (reveal along the stroke),
//     boiling on twos (8–12 fps) so it reads as drawn, not as vector art;
//   • weight, roughness and boil rate come from the song's edit family (DOODLE_STYLE), so the same
//     doodle looks scratchy in a punk song and hair-thin in a dreamy one.
//
// Geometry is built in the target word's own plane (word units, origin = the word's glyph-box
// centre, y up), from clean shapes made of "elements" (an asterisk, one speed line, one ray …).
// `fitDoodle` tests every element's sampled centre line (+ stroke / roughness pad) against the
// letters of every other word (and the word itself, except `strike`) and the screen: elements
// that would touch a letter are dropped one by one (multi-element marks), or the next variant
// (other side / tighter) is tried; too few left → the doodle does not fit (null).
import rough from 'roughjs';
import type { Options } from 'roughjs/bin/core';
import type { MotionDirection } from '../../core/types';
import type { StyleFamily } from '../../plan/styleKit';
import { isTurkish } from '../../core/text/language';
import { normalizeWord } from '../../plan/stopwords';
import { isTurkishNegation } from '../../plan/turkishWords';
import type { Polyline, Pt } from './rough';
import { opsToPolylines, roughIcon } from './rough';
import type { Rect } from './placement';
import type { BandKind, PenRender } from './pens';

export const DOODLE_IDS = [
  'speed-lines', 'impact', 'shake', 'sound-waves', 'arrow', 'strike', 'double-underline', 'zigzag', 'brace',
  'asterisk', 'exclaim', 'twinkle', 'hearts', 'quotes', 'frame', 'rays', 'spiral', 'confetti',
  // package 11B (docs/genisletme-gorsel.md §5.2) — no assets, the same pipeline
  'tape-strip', 'redaction', 'basquiat-strike', 'quote-label', 'crop-marks', 'paint-drip', 'crown-scrawl', 'halo',
  'tally', 'proof-marks', 'torn-patch', 'lightning', 'motion-arcs', 'cloud-scribble', 'x-mark',
  'pointer-hand', 'sparkle-scrawl', 'film-strip',
] as const;
export type DoodleId = (typeof DOODLE_IDS)[number];

/**
 * How a doodle lives in time:
 *   draw      drawn on once (pen speed from the beat), stays, erased with the line;
 *   flash     drawn on fast at the hit, held ~1 beat, erased (motion marks: speed lines, impact);
 *   pulse     drawn and erased again every 2 beats (sound waves travelling out);
 *   sequence  its elements appear one per beat (twinkles, hearts, confetti), then stay.
 */
export type DoodleMode = 'draw' | 'flash' | 'pulse' | 'sequence';

export interface DoodleMeta {
  label: string;
  /** edit families it belongs to (schedule × familyAffinity) */
  families: StyleFamily[];
  /**
   * hug: tight around / under its own word (may share the line with a concept item on another
   * word); beside: takes free space next to the word (the line's only "beside" item);
   * line: around the whole line (quotes)
   */
  place: 'hug' | 'beside' | 'line';
  mode: DoodleMode;
  /** base weight without a trigger (0 = only when its trigger holds: negation, entrance …) */
  weight: number;
  /** look-alike group: two marks of one group never on the same / consecutive lines */
  group: 'under' | 'surround' | 'spark' | 'motion' | 'mark' | 'line' | 'through';
  /** hug the glyph ink (rest width) instead of the published box (which includes a held allowance) */
  ink?: boolean;
  /** drawn behind the word's own letters (strike-through) */
  through?: boolean;
  /** bouncy / celebratory: damped on negative lines */
  bright?: boolean;
  /**
   * package 11B: how far (× h) the mark may reach into its OWN word's box from the edges — a tape
   * corner, the top of a drip. Drawn under the letters; never on another word.
   */
  selfInset?: number;
  /** package 11B: the wide band texture of its band elements (tape, redaction bar, torn paper, paint drips) */
  band?: BandKind;
}

export const DOODLE_META: Record<DoodleId, DoodleMeta> = {
  'speed-lines': { label: 'hız çizgileri', families: ['kinetic', 'raw'], place: 'hug', mode: 'flash', weight: 0, group: 'motion' },
  impact: { label: 'darbe', families: ['raw', 'kinetic'], place: 'hug', mode: 'flash', weight: 0.2, group: 'motion' },
  shake: { label: 'titreşim', families: ['raw', 'kinetic'], place: 'hug', mode: 'draw', weight: 0.15, group: 'motion' },
  'sound-waves': { label: 'ses dalgası', families: ['neon', 'kinetic', 'dreamy'], place: 'hug', mode: 'pulse', weight: 0.35, group: 'motion' },
  arrow: { label: 'ok', families: ['editorial', 'kinetic'], place: 'beside', mode: 'draw', weight: 0.8, group: 'mark' },
  strike: { label: 'üstü çizili', families: ['raw', 'editorial'], place: 'hug', mode: 'draw', weight: 0, group: 'through', ink: true, through: true },
  'double-underline': { label: 'çift alt çizgi', families: ['editorial', 'cinematic'], place: 'hug', mode: 'draw', weight: 0.9, group: 'under', ink: true },
  zigzag: { label: 'zikzak', families: ['raw', 'kinetic'], place: 'hug', mode: 'draw', weight: 0.8, group: 'under', ink: true },
  brace: { label: 'süslü parantez', families: ['editorial', 'cinematic'], place: 'hug', mode: 'draw', weight: 0.55, group: 'under', ink: true },
  asterisk: { label: 'yıldız imi', families: ['editorial'], place: 'beside', mode: 'draw', weight: 0.7, group: 'mark' },
  exclaim: { label: 'ünlem', families: ['raw', 'kinetic'], place: 'beside', mode: 'draw', weight: 0.45, group: 'mark', bright: true },
  twinkle: { label: 'parıltı', families: ['dreamy', 'neon', 'kinetic'], place: 'beside', mode: 'sequence', weight: 0.6, group: 'spark', bright: true },
  hearts: { label: 'kalpler', families: ['kinetic', 'dreamy'], place: 'beside', mode: 'sequence', weight: 0, group: 'spark', bright: true },
  quotes: { label: 'tırnak', families: ['editorial', 'cinematic'], place: 'line', mode: 'draw', weight: 0.5, group: 'line' },
  frame: { label: 'çerçeve', families: ['cinematic', 'editorial', 'neon'], place: 'hug', mode: 'draw', weight: 0.75, group: 'surround', ink: true },
  rays: { label: 'ışın', families: ['neon', 'kinetic'], place: 'hug', mode: 'draw', weight: 0.4, group: 'spark' },
  spiral: { label: 'spiral', families: ['dreamy'], place: 'beside', mode: 'draw', weight: 0.4, group: 'mark' },
  confetti: { label: 'konfeti', families: ['kinetic'], place: 'beside', mode: 'sequence', weight: 0, group: 'spark', bright: true },
  // ---- package 11B ----
  // Yeezus-era tape (Virgil Abloh / Joe Perez), zine collage: a strip stuck across the word's corner, under the letters
  'tape-strip': { label: 'bant', families: ['raw', 'editorial'], place: 'hug', mode: 'draw', weight: 0.3, group: 'mark', selfInset: 0.24, band: 'tape' },
  // Jenny Holzer's Redaction Paintings: the bar covers the word until it is sung, then peels off (never over a sung word)
  redaction: { label: 'sansür bandı', families: ['raw', 'editorial', 'cinematic'], place: 'hug', mode: 'draw', weight: 0, group: 'through', through: true, band: 'redact' },
  // Basquiat: "I cross out words so you will see them more" — one line through, the word stays readable
  'basquiat-strike': { label: 'Basquiat çizgisi', families: ['raw'], place: 'hug', mode: 'draw', weight: 0.15, group: 'through', ink: true, through: true },
  // Virgil Abloh's quotation marks: straight typographic quotes hugging the word + a caption rule
  'quote-label': { label: 'tırnaklı etiket', families: ['editorial', 'cinematic'], place: 'hug', mode: 'draw', weight: 0.3, group: 'surround', ink: true },
  // print production marks (M/M Paris, Saville's "show the making"): crop marks + a registration target
  'crop-marks': { label: 'kesim işaretleri', families: ['editorial', 'cinematic'], place: 'hug', mode: 'draw', weight: 0.4, group: 'surround', ink: true },
  // graffiti tag drips running from the letters' feet
  'paint-drip': { label: 'boya damlası', families: ['raw', 'kinetic'], place: 'hug', mode: 'draw', weight: 0.12, group: 'under', ink: true, selfInset: 0.24, band: 'drip' },
  // Basquiat's three-point crown (a generic crown scrawl, not a copy)
  'crown-scrawl': { label: 'taç', families: ['raw', 'kinetic'], place: 'hug', mode: 'draw', weight: 0, group: 'spark', ink: true },
  'halo': { label: 'hale', families: ['dreamy', 'cinematic', 'editorial'], place: 'hug', mode: 'draw', weight: 0, group: 'spark', ink: true },
  // prison-wall count: one mark per beat, the fifth slashes the bundle
  tally: { label: 'sayım çizgileri', families: ['editorial', 'raw'], place: 'beside', mode: 'sequence', weight: 0, group: 'line' },
  // proofreader's marks (Experimental Jetset's correction posters): caret + pilcrow
  'proof-marks': { label: 'düzelti işaretleri', families: ['editorial'], place: 'beside', mode: 'draw', weight: 0.3, group: 'mark' },
  // Jamie Reid / David Carson: the word printed on a torn scrap pasted into the line (paper behind the letters)
  'torn-patch': { label: 'yırtık kâğıt', families: ['raw'], place: 'hug', mode: 'draw', weight: 0.2, group: 'surround', through: true, band: 'patch' },
  lightning: { label: 'şimşek', families: ['kinetic', 'raw', 'neon'], place: 'beside', mode: 'draw', weight: 0.12, group: 'spark', bright: true },
  // comic motion arcs: the word sways
  'motion-arcs': { label: 'hareket yayları', families: ['kinetic'], place: 'hug', mode: 'draw', weight: 0.15, group: 'motion' },
  'cloud-scribble': { label: 'düşünce balonu', families: ['dreamy', 'editorial', 'kinetic'], place: 'beside', mode: 'draw', weight: 0.15, group: 'mark' },
  'x-mark': { label: 'çarpı', families: ['raw', 'editorial'], place: 'beside', mode: 'draw', weight: 0.12, group: 'mark' },
  // the printer's manicule ☞ (since the Middle Ages)
  'pointer-hand': { label: 'işaret eli', families: ['editorial', 'cinematic'], place: 'beside', mode: 'draw', weight: 0.25, group: 'mark' },
  'sparkle-scrawl': { label: 'kaba parıltı', families: ['kinetic', 'neon', 'raw'], place: 'beside', mode: 'sequence', weight: 0.25, group: 'spark', bright: true },
  'film-strip': { label: 'film şeridi', families: ['cinematic', 'editorial'], place: 'hug', mode: 'draw', weight: 0.08, group: 'surround', ink: true },
};

/** Per edit family: how the pen behaves (offsets / widths × the word's glyph height). */
export interface DoodleStyle {
  /** Rough.js roughness */
  rough: number;
  /** max random offset, × h */
  offset: number;
  /** stroke width, × h (clamped to 2…9 stage units) */
  width: number;
  /** boil frame rate */
  fps: number;
  /** Rough.js double stroke (scratchy re-trace) */
  multi: boolean;
  /** soft glow pass under the stroke (neon tubes) */
  halo: boolean;
  /** pen speed factor (draw durations ÷ speed) */
  speed: number;
}

export const DOODLE_STYLE: Record<StyleFamily, DoodleStyle> = {
  cinematic: { rough: 0.5, offset: 0.01, width: 0.034, fps: 8, multi: false, halo: false, speed: 0.85 },
  kinetic: { rough: 0.8, offset: 0.016, width: 0.058, fps: 12, multi: false, halo: false, speed: 1.3 },
  raw: { rough: 1.5, offset: 0.026, width: 0.062, fps: 12, multi: true, halo: false, speed: 1.4 },
  dreamy: { rough: 0.55, offset: 0.012, width: 0.03, fps: 6, multi: false, halo: false, speed: 0.75 },
  editorial: { rough: 0.9, offset: 0.015, width: 0.044, fps: 10, multi: false, halo: false, speed: 1 },
  neon: { rough: 0.3, offset: 0.007, width: 0.04, fps: 10, multi: false, halo: true, speed: 1 },
};

/** Stroke width (stage units) of the family's pen for a doodle; `pen` scales it (package 11B). */
export function strokeWidthFor(style: DoodleStyle, h: number, id?: DoodleId, pen?: PenRender): number {
  const k = id === 'strike' ? 1.5 : id === 'basquiat-strike' ? 1.25 : 1;
  const w = Math.min(9 * k, Math.max(2.6, style.width * h * k));
  return pen ? Math.min(12, Math.max(Math.min(3.2, 0.024 * h), 2.4, w * pen.width)) : w;
}

/** Band width (× h) of the band elements of a doodle. */
export const BAND_WIDTH: Partial<Record<DoodleId, number>> = {
  'tape-strip': 0.3, redaction: 1.2, 'paint-drip': 0.17, 'torn-patch': 1.32,
};

/** One gesture of a doodle (strokes drawn in order). */
export interface DoodleElement {
  strokes: Pt[][];
  /** smooth curve through the points (else straight segments) */
  curve: boolean;
  /** package 12B: a dense traced outline: a calm hand, or Rough.js would shake every sample point */
  traced?: boolean;
  /** package 11B: a wide band (BAND_WIDTH × h) drawn with the doodle's band texture, not the pen */
  band?: boolean;
}

/** Inputs of a doodle's geometry, all in the target word's plane. */
export interface DoodleGeo {
  /** target box (ink or published, see meta.ink): w × h centred on 0 */
  w: number;
  h: number;
  /** letters to keep clear of: the other words' glyph boxes (+ extras, + other decor) */
  others: Rect[];
  /** speed lines: the entrance's motion direction */
  dir?: MotionDirection;
  /** brace: the row run the target belongs to [x0, bottom, x1] */
  row?: [number, number, number];
  /** quotes: the first and the last word of the line */
  span?: { first: Rect; last: Rect };
}

export interface DoodleFit {
  id: DoodleId;
  elements: DoodleElement[];
  variant: number;
  /** clean bounds of the kept elements [x0, y0, x1, y1] */
  bounds: Rect;
  /** pieces were dropped to clear letters / the frame edge */
  partial: boolean;
}

type R = () => number;

// ---- shape builders ------------------------------------------------------------------------

const arcPts = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 10): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as Pt;
  });

/** point on the superellipse ring |x/rx|^n + |y/ry|^n = 1 in direction th, and its outward normal */
function ring(rx: number, ry: number, n: number, th: number): { p: Pt; nrm: Pt } {
  const c = Math.cos(th), s = Math.sin(th);
  const e = 2 / n;
  const x = Math.sign(c) * Math.abs(c) ** e * rx, y = Math.sign(s) * Math.abs(s) ** e * ry;
  let nx = Math.sign(x) * Math.abs(x / rx) ** (n - 1) / rx, ny = Math.sign(y) * Math.abs(y / ry) ** (n - 1) / ry;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  return { p: [x, y], nrm: [nx, ny] };
}

const VARIANTS: Record<DoodleId, number> = {
  'speed-lines': 5, impact: 2, shake: 2, 'sound-waves': 2, arrow: 6, strike: 1, 'double-underline': 3, zigzag: 2, brace: 2,
  asterisk: 4, exclaim: 2, twinkle: 2, hearts: 2, quotes: 2, frame: 3, rays: 2, spiral: 4, confetti: 2,
  'tape-strip': 4, redaction: 1, 'basquiat-strike': 2, 'quote-label': 2, 'crop-marks': 3, 'paint-drip': 2, 'crown-scrawl': 3,
  halo: 2, tally: 4, 'proof-marks': 2, 'torn-patch': 2, lightning: 4, 'motion-arcs': 2, 'cloud-scribble': 4,
  'x-mark': 4, 'pointer-hand': 4, 'sparkle-scrawl': 2, 'film-strip': 2,
};

interface Built { elements: DoodleElement[]; minKeep: number }

/** The clean geometry of variant `v` (null: the variant does not apply). */
export function buildDoodle(id: DoodleId, g: DoodleGeo, r: R, v: number): Built | null {
  const { w, h } = g;
  const hw = w / 2, hh = h / 2;
  switch (id) {
    case 'speed-lines': {
      // trailing streaks on the side the word came FROM (motion 'left' = came from the right)
      const d = g.dir ?? 'right';
      const els: DoodleElement[] = [];
      if (v >= 3) {
        // no room on the trailing side (a neighbour sits there): streaks along the top and bottom
        // edges, parallel to the motion, trailing off past the word (manga speed lines)
        const k = v === 3 ? 1 : 0.6;
        if (d === 'left' || d === 'right' || d === 'in' || d === 'out') {
          const s = d === 'left' ? 1 : -1;
          for (const [y0, x0] of [[hh + 0.16 * h, 0.05], [hh + 0.3 * h, 0.25], [-hh - 0.16 * h, 0.12], [-hh - 0.3 * h, 0.3]] as const) {
            const x = s * x0 * w;
            const len = (0.35 * w + (0.4 + 0.4 * r()) * h) * k;
            els.push({ strokes: [[[x, y0 + (r() - 0.5) * 0.03 * h], [x + s * len, y0 + (r() - 0.5) * 0.03 * h]]], curve: false });
          }
        } else {
          const s = d === 'up' ? -1 : 1;
          for (const [x0, y0] of [[hw + 0.16 * h, 0.05], [hw + 0.3 * h, 0.25], [-hw - 0.16 * h, 0.12], [-hw - 0.3 * h, 0.3]] as const) {
            const y = s * y0 * h;
            const len = (0.5 + 0.4 * r()) * h * k;
            els.push({ strokes: [[[x0 + (r() - 0.5) * 0.03 * h, y], [x0 + (r() - 0.5) * 0.03 * h, y + s * len]]], curve: false });
          }
        }
        return { elements: els, minKeep: 2 };
      }
      const scale = [1, 0.65, 0.42][v];
      if (d === 'left' || d === 'right' || d === 'in' || d === 'out') {
        const s = d === 'left' ? 1 : -1;
        const ys = [0.3, 0.06, -0.2, -0.38];
        ys.forEach((y0, i) => {
          const near = hw + (0.2 + 0.08 * r()) * h;
          const len = (0.7 + 0.8 * r()) * h * scale * (i === 1 ? 1.25 : 1);
          const y = (y0 + (r() - 0.5) * 0.05) * h;
          els.push({ strokes: [[[s * near, y], [s * (near + len), y + (r() - 0.5) * 0.04 * h]]], curve: false });
        });
      } else {
        const s = d === 'up' ? -1 : 1; // rising word: lines below it
        const xs = [-0.32, -0.06, 0.2, 0.38];
        xs.forEach((x0, i) => {
          const near = hh + (0.16 + 0.06 * r()) * h;
          const len = (0.5 + 0.6 * r()) * h * scale * (i === 1 ? 1.2 : 1);
          const x = x0 * w + (r() - 0.5) * 0.05 * h;
          els.push({ strokes: [[[x, s * near], [x + (r() - 0.5) * 0.04 * h, s * (near + len)]]], curve: false });
        });
      }
      return { elements: els, minKeep: 2 };
    }
    case 'impact': {
      // action burst: jagged radial strokes on a rounded-box ring, irregular lengths and gaps
      const n = 13 + Math.floor(r() * 4);
      const out = [0.3, 0.22][v];
      const rx = hw + out * h, ry = hh + out * h;
      const els: DoodleElement[] = [];
      for (let i = 0; i < n; i++) {
        if (r() < 0.18) continue; // gaps
        const th = (2 * Math.PI * (i + 0.35 * (r() - 0.5))) / n;
        const { p, nrm } = ring(rx, ry, 4, th);
        const len = (0.18 + 0.32 * r()) * h * (i % 3 === 0 ? 1.35 : 1);
        els.push({ strokes: [[p, [p[0] + nrm[0] * len, p[1] + nrm[1] * len]]], curve: false });
      }
      return { elements: els, minKeep: Math.ceil(n * 0.4) };
    }
    case 'shake': {
      // vibration ticks: "(( word ))" — two short arcs each side
      const els: DoodleElement[] = [];
      const gap = [0.16, 0.1][v];
      for (const s of [1, -1]) {
        for (let k = 0; k < 2; k++) {
          const x = s * (hw + (gap + 0.15 * k) * h);
          const half = (0.27 - 0.06 * k) * h;
          els.push({ strokes: [[[x - s * 0.035 * h, half], [x + s * 0.035 * h, 0], [x - s * 0.035 * h, -half]]], curve: true });
        }
      }
      return { elements: els, minKeep: 2 };
    }
    case 'sound-waves': {
      const s = v === 0 ? 1 : -1;
      const cx = s * (hw + 0.04 * h), cy = 0.04 * h;
      const els: DoodleElement[] = [0, 1, 2].map((k) => {
        const rr = (0.3 + 0.2 * k) * h;
        const a = 0.6 - 0.08 * k;
        const pts = arcPts(cx, cy, rr, rr, -a, a, 8).map(([x, y]): Pt => [s > 0 ? x : 2 * cx - x, y]);
        return { strokes: [pts], curve: true };
      });
      return { elements: els, minKeep: 3 };
    }
    case 'arrow': {
      // from free space to the word: curved shaft + a two-stroke head, tip ~0.17 h off the letters
      const slots: [number, number, number, number][] = [
        // tip x, tip y, tail dx, tail dy (× h)
        [Math.min(0.55 * hw, hw - 0.2 * h), hh + 0.17 * h, 0.75, 0.85],
        [-Math.min(0.55 * hw, hw - 0.2 * h), hh + 0.17 * h, -0.75, 0.85],
        [hw + 0.17 * h, 0.08 * h, 1.15, 0.5],
        [-hw - 0.17 * h, 0.08 * h, -1.15, 0.5],
        [Math.min(0.55 * hw, hw - 0.2 * h), -hh - 0.17 * h, 0.75, -0.85],
        [-Math.min(0.55 * hw, hw - 0.2 * h), -hh - 0.17 * h, -0.75, -0.85],
      ];
      const [tx, ty, dx, dy] = slots[v];
      const T: Pt = [tx, ty];
      const S: Pt = [tx + dx * h, ty + dy * h];
      const len = Math.hypot(S[0] - T[0], S[1] - T[1]);
      const bend = (r() < 0.5 ? 1 : -1) * 0.25 * len;
      const nx = -(T[1] - S[1]) / len, ny = (T[0] - S[0]) / len;
      const C: Pt = [(S[0] + T[0]) / 2 + nx * bend, (S[1] + T[1]) / 2 + ny * bend];
      const shaft: Pt[] = Array.from({ length: 11 }, (_, i) => {
        const t = i / 10, u = 1 - t;
        return [u * u * S[0] + 2 * u * t * C[0] + t * t * T[0], u * u * S[1] + 2 * u * t * C[1] + t * t * T[1]] as Pt;
      });
      // head along the arrival tangent
      let ax = T[0] - C[0], ay = T[1] - C[1];
      const al = Math.hypot(ax, ay) || 1;
      ax /= al; ay /= al;
      const hl = 0.24 * h;
      const head = (sgn: number): Pt[] => {
        const a = Math.PI - sgn * 0.5;
        const c = Math.cos(a), s = Math.sin(a);
        return [[T[0] + (ax * c - ay * s) * hl, T[1] + (ax * s + ay * c) * hl], T];
      };
      return { elements: [{ strokes: [shaft], curve: true }, { strokes: [head(1), head(-1)], curve: false }], minKeep: 2 };
    }
    case 'strike': {
      const over = 0.06 * w + 0.08 * h;
      const y = (0.02 + 0.04 * r()) * h;
      const tilt = (r() - 0.35) * 0.08 * h;
      const strokes: Pt[][] = [[[-hw - over, y - tilt], [0, y + 0.01 * h], [hw + over * 0.8, y + tilt]]];
      return { elements: [{ strokes, curve: true }], minKeep: 1 };
    }
    case 'double-underline': {
      const [a, b] = [[0.13, 0.28], [0.1, 0.22], [0.2, 0.37]][v];
      const l1: Pt[] = [[-0.52 * w, -hh - a * h + 0.02 * h], [0, -hh - a * h - 0.015 * h], [0.53 * w, -hh - a * h + 0.01 * h]];
      const l2: Pt[] = [[-0.4 * w, -hh - b * h], [0.05 * w, -hh - b * h - 0.02 * h], [0.5 * w, -hh - b * h + 0.015 * h]];
      return { elements: [{ strokes: [l1], curve: true }, { strokes: [l2], curve: true }], minKeep: 2 };
    }
    case 'zigzag': {
      const amp = [0.075, 0.05][v] * h;
      const y = -hh - (0.17 + (v ? 0 : 0.02)) * h;
      const step = 0.24 * h;
      const n = Math.max(4, Math.ceil((1.04 * w) / step));
      const pts: Pt[] = Array.from({ length: n + 1 }, (_, i) => [-0.52 * w + (1.04 * w * i) / n, y + (i % 2 ? -amp : amp)] as Pt);
      return { elements: [{ strokes: [pts], curve: false }], minKeep: 1 };
    }
    case 'brace': {
      const [x0, yb, x1] = g.row ?? [-hw, -hh, hw];
      const d = [0.24, 0.17][v] * h;
      const top = yb - 0.1 * h;
      const mid = (x0 + x1) / 2;
      const k = Math.min(0.14 * h, (x1 - x0) / 6);
      const left: Pt[] = [[x0, top], [x0 + k * 0.6, top - d * 0.45], [x0 + k * 1.4, top - d * 0.5], [mid - k * 0.9, top - d * 0.52], [mid, top - d]];
      const right: Pt[] = [[mid, top - d], [mid + k * 0.9, top - d * 0.52], [x1 - k * 1.4, top - d * 0.5], [x1 - k * 0.6, top - d * 0.45], [x1, top]];
      return { elements: [{ strokes: [left], curve: true }, { strokes: [right], curve: true }], minKeep: 2 };
    }
    case 'asterisk': {
      const s = 0.17 * h;
      const centres: Pt[] = [
        [hw + 0.24 * h, hh - 0.02 * h], [hw + 0.04 * h, hh + 0.26 * h], [-hw - 0.24 * h, hh - 0.02 * h], [-hw - 0.04 * h, hh + 0.26 * h],
      ];
      const [cx, cy] = centres[v];
      const rot = r() * Math.PI;
      const strokes: Pt[][] = [0, 1, 2].map((k) => {
        const a = rot + (k * Math.PI) / 3;
        return [[cx - Math.cos(a) * s, cy - Math.sin(a) * s], [cx + Math.cos(a) * s, cy + Math.sin(a) * s]];
      });
      return { elements: [{ strokes, curve: false }], minKeep: 1 };
    }
    case 'exclaim': {
      const s = v === 0 ? 1 : -1;
      const n = 1 + Math.floor(r() * 2.2);
      const els: DoodleElement[] = [];
      for (let k = 0; k < n; k++) {
        const x = s * (hw + (0.24 + 0.2 * k) * h);
        const lean = 0.05 * h;
        const stem: Pt[] = [[x + lean, 0.42 * h], [x, -0.12 * h]];
        const dr = 0.04 * h, dy = -0.3 * h;
        const dot: Pt[] = Array.from({ length: 7 }, (_, i) => [x - lean * 0.2 + dr * Math.cos((i / 6) * 2 * Math.PI), dy + dr * Math.sin((i / 6) * 2 * Math.PI)] as Pt);
        els.push({ strokes: [stem], curve: false }, { strokes: [dot], curve: true });
      }
      return { elements: els, minKeep: els.length };
    }
    case 'twinkle':
    case 'hearts':
    case 'confetti': {
      // small elements on free spots around the word (upper half first), culled one by one
      const els: DoodleElement[] = [];
      const cands = id === 'confetti' ? 14 : 9;
      const outBase = v === 0 ? 0.32 : 0.22;
      for (let i = 0; i < cands; i++) {
        const th = id === 'confetti' ? (2 * Math.PI * (i + r() * 0.6)) / cands : Math.PI * (0.05 + 0.9 * ((i + 0.5 * r()) / cands)) + (i % 3 === 2 ? Math.PI : 0);
        const out = (outBase + (id === 'confetti' ? 0.75 : 0.35) * r()) * h;
        const { p } = ring(hw + out, hh + out, 3, th);
        const [cx, cy] = p;
        if (id === 'twinkle') {
          const R0 = (0.13 + 0.08 * r()) * h;
          const pts: Pt[] = [];
          for (let k = 0; k <= 8; k++) {
            const a = (k * Math.PI) / 4 + Math.PI / 2;
            const rr = k % 2 === 0 ? R0 : 0.22 * R0;
            pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
          }
          els.push({ strokes: [pts], curve: false });
        } else if (id === 'hearts') {
          const sc = (0.011 + 0.004 * r()) * h;
          const tilt = (r() - 0.5) * 0.5;
          const pts: Pt[] = Array.from({ length: 17 }, (_, k) => {
            const t = (k / 16) * 2 * Math.PI;
            const x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
            return [cx + sc * (x * Math.cos(tilt) - y * Math.sin(tilt)), cy + sc * (x * Math.sin(tilt) + y * Math.cos(tilt))] as Pt;
          });
          els.push({ strokes: [pts], curve: true });
        } else {
          const kind = Math.floor(r() * 3);
          const a = r() * Math.PI;
          const L = (0.1 + 0.06 * r()) * h;
          if (kind === 0) els.push({ strokes: [[[cx - Math.cos(a) * L, cy - Math.sin(a) * L], [cx + Math.cos(a) * L, cy + Math.sin(a) * L]]], curve: false });
          else if (kind === 1) {
            const c = Math.cos(a), s = Math.sin(a);
            const z: Pt[] = [-1, -0.33, 0.33, 1].map((u, k) => [cx + c * u * L - s * (k % 2 ? 0.5 : -0.5) * 0.5 * L, cy + s * u * L + c * (k % 2 ? 0.5 : -0.5) * 0.5 * L] as Pt);
            els.push({ strokes: [z], curve: false });
          } else {
            const rr = 0.055 * h;
            els.push({ strokes: [Array.from({ length: 8 }, (_, k) => [cx + rr * Math.cos((k / 7) * 2 * Math.PI), cy + rr * Math.sin((k / 7) * 2 * Math.PI)] as Pt)], curve: true });
          }
        }
      }
      return { elements: els, minKeep: id === 'confetti' ? 4 : 2 };
    }
    case 'quotes': {
      if (!g.span) return null;
      const { first, last } = g.span;
      const s = [0.42, 0.32][v] * h;
      const mark = (x: number, y: number, open: boolean): Pt[][] => [0, 1].map((k) => {
        const ox = x + (open ? -1 : 1) * k * 0.34 * s;
        // a tapered comma: blob at the top for an opening quote, at the bottom for a closing one
        const pts: Pt[] = open
          ? [[ox + 0.12 * s, y], [ox - 0.06 * s, y - 0.3 * s], [ox, y - 0.6 * s], [ox + 0.1 * s, y - 0.55 * s]]
          : [[ox - 0.1 * s, y - 0.05 * s], [ox, y - 0.02 * s], [ox + 0.06 * s, y - 0.3 * s], [ox - 0.12 * s, y - 0.6 * s]];
        return pts;
      });
      const open = mark(first[0] - 0.2 * h, first[3] + 0.05 * h, true);
      const close = mark(last[2] + 0.2 * h, last[3] + 0.05 * h, false);
      return { elements: [{ strokes: open, curve: true }, { strokes: close, curve: true }], minKeep: 2 };
    }
    case 'frame': {
      const gap = [0.2, 0.14, 0.09][v] * h;
      const x0 = -hw - gap, x1 = hw + gap, y0 = -hh - gap * 0.9, y1 = hh + gap * 0.9;
      const o = 0.13 * h;
      const j = () => (r() - 0.5) * 0.03 * h;
      return {
        elements: [
          { strokes: [[[x0 - o, y1 + j()], [x1 + o * 0.5, y1 + j()]]], curve: false },
          { strokes: [[[x1 + j(), y1 + o * 0.6], [x1 + j(), y0 - o]]], curve: false },
          { strokes: [[[x1 + o * 0.4, y0 + j()], [x0 - o * 0.7, y0 + j()]]], curve: false },
          { strokes: [[[x0 + j(), y0 - o * 0.5], [x0 + j(), y1 + o]]], curve: false },
        ],
        minKeep: 4,
      };
    }
    case 'rays': {
      const n = 14;
      const out = [0.3, 0.22][v] * h;
      const els: DoodleElement[] = [];
      for (let i = 0; i < n; i++) {
        const th = (2 * Math.PI * i) / n + 0.11;
        const { p, nrm } = ring(hw + out, hh + out, 3, th);
        const len = (i % 2 ? 0.17 : 0.28) * h;
        els.push({ strokes: [[p, [p[0] + nrm[0] * len, p[1] + nrm[1] * len]]], curve: false });
      }
      return { elements: els, minKeep: 6 };
    }
    case 'spiral': {
      const R0 = 0.34 * h;
      const centres: Pt[] = [[hw + 0.25 * h + R0, 0.06 * h], [hw - 0.1 * h, hh + 0.2 * h + R0], [-hw - 0.25 * h - R0, 0.06 * h], [-hw + 0.1 * h, hh + 0.2 * h + R0]];
      const [cx, cy] = centres[v];
      const turns = 2.4;
      const a0 = r() * 2 * Math.PI;
      const pts: Pt[] = Array.from({ length: 41 }, (_, i) => {
        const t = i / 40;
        const a = a0 + t * turns * 2 * Math.PI;
        const rr = R0 * (0.1 + 0.9 * t);
        return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)] as Pt;
      });
      return { elements: [{ strokes: [pts], curve: true }], minKeep: 1 };
    }
    default:
      return buildMark(id, g, r, v);
  }
}

/** circle-ish closed loop (n points, ~1.08 turns so the ends overlap like a hand-drawn ring) */
const loop = (cx: number, cy: number, rx: number, ry: number, a0: number, n = 18, turns = 1.08): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + (i / n) * turns * 2 * Math.PI;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as Pt;
  });

const mirrorX = (pts: Pt[], s: number): Pt[] => (s > 0 ? pts : pts.map(([x, y]): Pt => [-x, y]));

/** Package 11B marks (docs/genisletme-gorsel.md §5.2). Same contract as buildDoodle. */
function buildMark(id: DoodleId, g: DoodleGeo, r: R, v: number): Built | null {
  const { w, h } = g;
  const hw = w / 2, hh = h / 2;
  switch (id) {
    case 'tape-strip': {
      // a strip laid across a corner, perpendicular to the corner's bisector (it never crosses into
      // the letters further than its own half width — under them, see-through)
      const L = Math.min(1.05 * h, 0.45 * w + 0.55 * h) * (v >= 2 ? 0.9 : 1);
      const strip = (sx: number, sy: number): DoodleElement => {
        const cx = sx * hw + sx * 0.03 * h, cy = sy * hh + sy * 0.03 * h;
        // direction ⟂ (sx, sy); a little off the exact diagonal, like a hand
        const a = Math.atan2(-sx, sy) + (r() - 0.5) * 0.3;
        const dx = (Math.cos(a) * L) / 2, dy = (Math.sin(a) * L) / 2;
        return { strokes: [[[cx - dx, cy - dy], [cx + dx, cy + dy]]], curve: false, band: true };
      };
      const sets: [number, number][][] = [[[-1, 1], [1, -1]], [[1, 1], [-1, -1]], [[-1, 1]], [[1, 1]]];
      return { elements: sets[v].map(([sx, sy]) => strip(sx, sy)), minKeep: 1 };
    }
    case 'redaction': {
      // the bar over the letters (ink box), a hair past both ends
      const over = 0.06 * h;
      const tilt = (r() - 0.5) * 0.04 * h;
      return { elements: [{ strokes: [[[-hw - over, -0.02 * h - tilt], [hw + over, -0.02 * h + tilt]]], curve: false, band: true }], minKeep: 1 };
    }
    case 'basquiat-strike': {
      // one fast line through the upper middle, overshooting, the end flicked up; a second pass on v1
      const y = (0.12 + 0.06 * r()) * h;
      const t = (r() - 0.4) * 0.07 * h;
      const main: Pt[] = [[-hw - 0.12 * h, y - t], [hw + 0.08 * h, y + t], [hw + 0.2 * h, y + t + 0.07 * h]];
      const els: DoodleElement[] = [{ strokes: [main], curve: false }];
      if (v === 1) els.push({ strokes: [[[-hw - 0.05 * h, y - 0.13 * h], [hw * 0.4, y - 0.1 * h + t]]], curve: false });
      return { elements: els, minKeep: els.length };
    }
    case 'quote-label': {
      // straight typographic quotes (two ticks each side, at cap height) + a caption rule below
      const gx = [0.2, 0.15][v] * h;
      const tick = 0.26 * h, sp = 0.1 * h;
      const ticks = (x0: number): Pt[][] => [0, 1].map((k) => [[x0 + k * sp + 0.02 * h, hh + 0.04 * h], [x0 + k * sp, hh + 0.04 * h - tick]]);
      const left = ticks(-hw - gx - sp);
      const right = ticks(hw + gx);
      const rule = Math.min(0.75 * w, 1.6 * h);
      const ry = -hh - 0.22 * h;
      const label: Pt[] = [[-hw, ry], [-hw + rule, ry - 0.008 * h], [-hw + rule, ry - 0.12 * h]];
      return { elements: [{ strokes: left, curve: false }, { strokes: right, curve: false }, { strokes: [label], curve: false }], minKeep: 2 };
    }
    case 'crop-marks': {
      const gap = [0.22, 0.16, 0.12][v] * h;
      const L = 0.3 * h;
      const els: DoodleElement[] = [];
      for (const [sx, sy] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
        const x = sx * hw, y = sy * hh;
        els.push({
          strokes: [
            [[x + sx * gap, y], [x + sx * (gap + L), y]],
            [[x, y + sy * gap], [x, y + sy * (gap + L)]],
          ],
          curve: false,
        });
      }
      // registration target on the right
      const cx = hw + gap + 0.36 * h, rr = 0.11 * h;
      els.push({ strokes: [loop(cx, 0, rr, rr, r() * 6, 14, 1.02), [[cx - 1.6 * rr, 0], [cx + 1.6 * rr, 0]], [[cx, -1.6 * rr], [cx, 1.6 * rr]]], curve: false });
      return { elements: els, minKeep: 3 };
    }
    case 'paint-drip': {
      // paint running from the letters' feet (drawn in the letters' own colour, from just inside
      // them): the band texture narrows it to a run with a bead at the tip
      const n = Math.min(4, Math.max(2, Math.round(w / (1.1 * h)) + (v === 0 ? 1 : 0)));
      const els: DoodleElement[] = [];
      for (let k = 0; k < n; k++) {
        const x = -0.44 * w + (0.88 * w * (k + 0.15 + 0.7 * r())) / n;
        const len = (v === 0 ? 0.34 + 0.6 * r() * r() : 0.26 + 0.2 * r()) * h;
        els.push({ strokes: [[[x, -hh + 0.1 * h], [x, -hh - len]]], curve: false, band: true });
      }
      return { elements: els, minKeep: 1 };
    }
    case 'crown-scrawl': {
      const cw = Math.min(0.7 * w, 0.95 * h) + 0.15 * h;
      const cx = [0, -hw + cw / 2, hw - cw / 2][v];
      const yb = hh + 0.2 * h, ht = 0.4 * h;
      const x0 = cx - cw / 2, x1 = cx + cw / 2;
      const j = () => (r() - 0.5) * 0.04 * h;
      const pts: Pt[] = [
        [x0, yb], [x0 + j(), yb + ht], [x0 + cw * 0.27, yb + ht * 0.45 + j()], [cx + j(), yb + ht * 1.12],
        [x1 - cw * 0.27, yb + ht * 0.45 + j()], [x1 + j(), yb + ht], [x1, yb], [x0 - 0.03 * h, yb + 0.01 * h],
      ];
      return { elements: [{ strokes: [pts], curve: false }], minKeep: 1 };
    }
    case 'halo': {
      const rx = Math.min(0.42 * w, 0.85 * h) + 0.1 * h;
      const cx = v === 0 ? 0 : -0.2 * w;
      const pts = loop(cx, hh + 0.28 * h, rx * (v ? 0.85 : 1), 0.1 * h, Math.PI * (0.6 + 0.2 * r()), 22, 1.1);
      const tilt = (r() - 0.5) * 0.16;
      return { elements: [{ strokes: [pts.map(([x, y]): Pt => [x, y + (x - cx) * tilt])], curve: true }], minKeep: 1 };
    }
    case 'tally': {
      // beside the word's end (v0 / v1), or smaller above its end (v2 / v3)
      const s = v % 2 === 0 ? 1 : -1;
      const k = v < 2 ? 1 : 0.7;
      const x0 = v < 2 ? (s > 0 ? hw + 0.3 * h : -hw - 0.75 * h) : s > 0 ? hw - 0.45 * k * h : -hw;
      const yc = v < 2 ? 0 : hh + 0.24 * h + 0.31 * k * h;
      const els: DoodleElement[] = [];
      for (let i = 0; i < 4; i++) {
        const x = x0 + i * 0.15 * k * h + (r() - 0.5) * 0.02 * h;
        els.push({ strokes: [[[x + 0.02 * h, yc + 0.31 * k * h], [x - 0.01 * h, yc - 0.31 * k * h]]], curve: false });
      }
      els.push({ strokes: [[[x0 - 0.1 * k * h, yc - 0.2 * k * h], [x0 + 0.55 * k * h, yc + 0.22 * k * h]]], curve: false });
      return { elements: els, minKeep: 5 };
    }
    case 'proof-marks': {
      const s = v === 0 ? 1 : -1;
      // insertion caret under the word's opposite end
      const cx = -s * (hw - Math.min(0.25 * w, 0.4 * h));
      const caret: Pt[] = [[cx - 0.11 * h, -hh - 0.38 * h], [cx, -hh - 0.18 * h], [cx + 0.11 * h, -hh - 0.38 * h]];
      // margin pilcrow beside the word
      const px = s > 0 ? hw + 0.36 * h : -hw - 0.36 * h - 0.14 * h;
      const bowl = loop(px, 0.17 * h, 0.1 * h, 0.12 * h, -Math.PI / 2, 10, 0.55).map(([x, y]): Pt => [px - (x - px), y]);
      const pil: Pt[][] = [[[px, 0.3 * h], [px, -0.28 * h]], [[px + 0.1 * h, 0.3 * h], [px + 0.1 * h, -0.28 * h]], [[px + 0.14 * h, 0.3 * h], [px - 0.02 * h, 0.3 * h]], bowl];
      return { elements: [{ strokes: pil, curve: false }, { strokes: [caret], curve: false }], minKeep: 1 };
    }
    case 'torn-patch': {
      const over = [0.22, 0.14][v] * h;
      const tilt = (r() - 0.5) * 0.06 * h;
      return { elements: [{ strokes: [[[-hw - over, -0.03 * h - tilt], [hw + over, -0.03 * h + tilt]]], curve: false, band: true }], minKeep: 1 };
    }
    case 'lightning': {
      // beside the word (v0 / v1), or a smaller bolt striking down onto its end from above (v2 / v3)
      const s = v % 2 === 0 ? 1 : -1;
      const H = (v < 2 ? 1.0 : 0.7) * h;
      const cx = v < 2 ? s * (hw + 0.32 * h + 0.24 * H) : s * (hw - 0.1 * h);
      const cy = v < 2 ? 0.02 * h : hh + 0.26 * h + H / 2;
      const bolt: Pt[] = [[0.1, 0.5], [-0.18, -0.02], [0, -0.02], [-0.12, -0.5], [0.22, 0.08], [0.03, 0.08], [0.24, 0.5], [0.08, 0.5]]
        .map(([x, y]): Pt => [cx + s * x * H, cy + y * H]);
      return { elements: [{ strokes: [bolt], curve: false }], minKeep: 1 };
    }
    case 'motion-arcs': {
      // sway arcs off the upper ends of the word (a pendulum's trail), two per side
      const R = [0.62, 0.52][v] * h;
      const els: DoodleElement[] = [];
      for (const s of [1, -1]) {
        for (let k = 0; k < 2; k++) {
          const rr = R + k * 0.2 * h;
          const a0 = (0.2 + 0.05 * k) , a1 = (1.25 - 0.1 * k);
          els.push({ strokes: [mirrorX(arcPts(hw, 0, rr, rr, a0, a1, 8), s)], curve: true });
        }
      }
      return { elements: els, minKeep: 2 };
    }
    case 'cloud-scribble': {
      // a thought balloon beside the word: scalloped cloud with "…" inside, bubbles stepping down
      // to the word's corner (above-right / above-left, else level with it on either side)
      const s = v % 2 === 0 ? 1 : -1;
      const above = v < 2;
      const rx = 0.52 * h, ry = 0.34 * h;
      const cx = s * (above ? hw + 0.1 * h + rx * 0.7 : hw + 0.5 * h + rx), cy = above ? hh + 0.38 * h + ry : 0.12 * h;
      const n = 8;
      const a0 = r() * 0.6;
      // round puffs meeting in cusps: each scallop is an arc over its chord
      const knots = Array.from({ length: n }, (_, i): Pt => {
        const t = a0 + (2 * Math.PI * (i + 0.28 * (r() - 0.5))) / n;
        return [cx + 0.9 * rx * Math.cos(t), cy + 0.88 * ry * Math.sin(t)];
      });
      const pts: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const A = knots[i], B = knots[(i + 1) % n];
        const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
        const c = Math.hypot(B[0] - A[0], B[1] - A[1]) / 2;
        const ux = (A[0] - mx) / c, uy = (A[1] - my) / c;
        // outward normal of the chord
        const out = -uy * (mx - cx) + ux * (my - cy) < 0 ? -1 : 1;
        for (let k = 0; k < 8; k++) {
          const along = c * Math.cos((k / 8) * Math.PI), over = out * 0.82 * c * Math.sin((k / 8) * Math.PI);
          pts.push([mx + ux * along - uy * over, my + uy * along + ux * over]);
        }
      }
      pts.push(pts[0], pts[1]);
      // bubbles from the balloon's lower inner edge towards the word
      const ex = cx - s * rx * 0.75, ey = cy - ry * 0.95;
      const tx = s * (hw + 0.12 * h), ty = above ? hh + 0.12 * h : 0;
      const b1: Pt = [ex + (tx - ex) * 0.38, ey + (ty - ey) * 0.38];
      const b2: Pt = [ex + (tx - ex) * 0.75, ey + (ty - ey) * 0.75];
      const dots: Pt[][] = [-1, 0, 1].map((k) => loop(cx + k * 0.17 * h, cy, 0.025 * h, 0.025 * h, 0, 6, 1));
      return {
        elements: [
          { strokes: [pts], curve: false, traced: true },
          { strokes: [loop(b1[0], b1[1], 0.07 * h, 0.06 * h, 0, 10, 1.05), loop(b2[0], b2[1], 0.045 * h, 0.04 * h, 1, 8, 1.05)], curve: true },
          { strokes: dots, curve: true },
        ],
        minKeep: 3,
      };
    }
    case 'x-mark': {
      const S = 0.24 * h;
      const centres: Pt[] = [[hw + 0.34 * h, 0.02 * h], [-hw - 0.34 * h, 0.02 * h], [hw + 0.08 * h, hh + 0.36 * h], [-hw - 0.08 * h, hh + 0.36 * h]];
      const [cx, cy] = centres[v];
      const j = () => (r() - 0.5) * 0.06 * h;
      return {
        elements: [{ strokes: [[[cx - S, cy + S + j()], [cx + S * 1.1, cy - S]], [[cx + S, cy + S], [cx - S * 1.05 + j(), cy - S * 1.1]]], curve: false }],
        minKeep: 1,
      };
    }
    case 'pointer-hand': {
      // ☞ pointing at the word (OpenMoji's manicule line, retraced): from the left / right, or from
      // above pointing down at it
      const down = v >= 2;
      const s = v === 1 ? -1 : 1;
      const size = (down ? 0.86 : 1.05) * h;
      const k = size / 21;
      const polys = roughIcon('om-1f449', 1 + Math.floor(r() * 9999), 0.35);
      const tipX = Math.max(...polys.flat().map(([x]) => x)), tipY = 2.2;
      const tip: Pt = down ? [(v === 2 ? -1 : 1) * Math.min(0.3 * w, hw - 0.1 * h), hh + 0.2 * h] : [-s * (hw + 0.2 * h), 0];
      const strokes = polys.map((pl) => pl.map(([x, y]): Pt => {
        const a = (x - tipX) * k, b = (y - tipY) * k;
        return down ? [tip[0] + (v === 2 ? 1 : -1) * b, tip[1] - a] : [tip[0] + s * a, tip[1] + b];
      }));
      return { elements: [{ strokes, curve: false, traced: true }], minKeep: 1 };
    }
    case 'sparkle-scrawl': {
      // ✦ four long points with sides curving in, one large beside the word, 1–2 small near it
      const els: DoodleElement[] = [];
      const outBase = v === 0 ? 0.36 : 0.26;
      for (let i = 0; i < 6; i++) {
        // far apart from each other: the order hops around the arc
        const th = Math.PI * (0.1 + 0.8 * (([0, 3, 5, 1, 4, 2][i] + 0.4 * r()) / 6));
        const R0 = (i === 0 ? 0.36 : 0.17 + 0.06 * r()) * h;
        const out = (outBase + 0.25 * r()) * h + R0 * 0.6;
        const { p } = ring(hw + out, hh + out, 3, th);
        const [cx, cy] = p;
        const rot = (r() - 0.5) * 0.24;
        // tall: the upright points reach further than the side ones
        const tipAt = (k: number): Pt => {
          const a = Math.PI / 2 + (k * Math.PI) / 2 + rot, rr = R0 * (k % 2 ? 0.72 : 1);
          return [Math.cos(a) * rr, Math.sin(a) * rr];
        };
        const pts: Pt[] = [];
        for (let k = 0; k < 4; k++) {
          const A = tipAt(k), B = tipAt(k + 1);
          // quadratic with the control point near the centre: a concave side
          const c: Pt = [(A[0] + B[0]) * 0.07, (A[1] + B[1]) * 0.07];
          for (let q = 0; q < 7; q++) {
            const t = q / 7, u = 1 - t;
            pts.push([cx + u * u * A[0] + 2 * u * t * c[0] + t * t * B[0], cy + u * u * A[1] + 2 * u * t * c[1] + t * t * B[1]]);
          }
        }
        pts.push(pts[0], pts[1]);
        els.push({ strokes: [pts], curve: false, traced: true });
      }
      return { elements: els, minKeep: 1 };
    }
    case 'film-strip': {
      const gap = [0.18, 0.13][v] * h;
      const band = [0.22, 0.17][v] * h;
      const x0 = -hw - 0.32 * h, x1 = hw + 0.32 * h;
      const yi = hh + gap, yo = yi + band;
      const j = () => (r() - 0.5) * 0.015 * h;
      const edges = (sy: number): DoodleElement => ({ strokes: [[[x0, sy * yi + j()], [x1, sy * yi + j()]], [[x0, sy * yo + j()], [x1, sy * yo + j()]]], curve: false });
      const holes = (sy: number): DoodleElement => {
        const n = Math.max(4, Math.min(14, Math.floor((x1 - x0) / (0.26 * h))));
        const sz = Math.min(0.09 * h, band * 0.45);
        const strokes: Pt[][] = [];
        for (let k = 0; k < n; k++) {
          const cx = x0 + ((x1 - x0) * (k + 0.5)) / n, cy = sy * (yi + band / 2);
          strokes.push([[cx - sz / 2, cy - sz / 2], [cx + sz / 2, cy - sz / 2], [cx + sz / 2, cy + sz / 2], [cx - sz / 2, cy + sz / 2], [cx - sz / 2, cy - sz / 2]]);
        }
        return { strokes, curve: false };
      };
      const dividers: DoodleElement = { strokes: [[[x0 + 0.1 * h, yi], [x0 + 0.1 * h, -yi]], [[x1 - 0.1 * h, yi], [x1 - 0.1 * h, -yi]]], curve: false };
      return { elements: [edges(1), edges(-1), dividers, holes(1), holes(-1)], minKeep: 5 };
    }
    default:
      return null;
  }
}

// ---- fitting ---------------------------------------------------------------------------------

/** Sample points along a stroke's centre line, spacing ≤ step. */
export function sampleStroke(pts: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) { out.push(pts[0]); continue; }
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  return out;
}

const inRect = (p: Pt, r: Rect, pad: number) => p[0] > r[0] - pad && p[0] < r[2] + pad && p[1] > r[1] - pad && p[1] < r[3] + pad;

export interface FitOptions {
  style: DoodleStyle;
  seed: number;
  /** plane point → on screen? (cull elements that would sit off screen); absent = no check */
  visible?: (p: Pt) => boolean;
  /** extra clearance (× h) for marks that drift (hearts float) */
  drift?: number;
  /** package 11B: the song's pen (wider / sprayed lines need more air) */
  pen?: PenRender;
}

/** Clearance a stroke needs from any letter: half its width, the pen's wobble, a hair of air. */
export function doodlePad(style: DoodleStyle, h: number, id: DoodleId, pen?: PenRender): number {
  return (strokeWidthFor(style, h, id, pen) * (pen?.spread ?? 1)) / 2 + style.offset * Math.max(1, style.rough) * 1.6 * h + 0.035 * h;
}

/** Half extent (stage units) of a band across its centre line . */
export function bandHalf(id: DoodleId, h: number): number {
  return ((BAND_WIDTH[id] ?? 0.3) * h) / 2;
}

/** Sample points covering a band: the centre line and lines offset ±half across it. */
export function sampleBand(pts: readonly Pt[], half: number, step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
    for (const k of [-1, -0.5, 0, 0.5, 1]) {
      out.push(...sampleStroke([[x0 + nx * half * k, y0 + ny * half * k], [x1 + nx * half * k, y1 + ny * half * k]], step));
    }
  }
  return out;
}

/**
 * The first variant of `id` whose kept elements clear every letter. Null when none fits.
 * Deterministic for (geo, seed).
 */
export function fitDoodle(id: DoodleId, g: DoodleGeo, opts: FitOptions): DoodleFit | null {
  const meta = DOODLE_META[id];
  const h = g.h;
  const pad = doodlePad(opts.style, h, id, opts.pen) + (opts.drift ?? 0) * h;
  // the word's own box (a mark may reach `selfInset` into it from the edges, under the letters)
  const si = (meta.selfInset ?? 0) * h;
  const self: Rect = [-g.w / 2 + si, -h / 2 + si, g.w / 2 - si, h / 2 - si];
  const step = 0.05 * h;
  const bHalf = bandHalf(id, h);
  const bPad = 0.03 * h;
  for (let v = 0; v < VARIANTS[id]; v++) {
    const built = buildDoodle(id, g, prngOf(opts.seed + v * 7919), v);
    if (!built) continue;
    const kept = built.elements.filter((e) => {
      const pd = e.band ? bPad : pad;
      for (const s of e.strokes) {
        for (const p of e.band ? sampleBand(s, bHalf, step) : sampleStroke(s, step)) {
          if (!meta.through && inRect(p, self, pd * 0.8)) return false;
          if (g.others.some((o) => inRect(p, o, pd))) return false;
          if (opts.visible && !opts.visible(p)) return false;
        }
      }
      return true;
    });
    if (kept.length < built.minKeep || kept.length === 0) continue;
    // sequence marks: at most a handful (fewer and better placed)
    const cap = id === 'twinkle' || id === 'hearts' || id === 'sparkle-scrawl' ? 3 : id === 'confetti' ? 8 : kept.length;
    const elements = kept.slice(0, cap);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of elements) {
      const grow = e.band ? bHalf : 0;
      for (const s of e.strokes) for (const [x, y] of s) {
        x0 = Math.min(x0, x - grow); y0 = Math.min(y0, y - grow); x1 = Math.max(x1, x + grow); y1 = Math.max(y1, y + grow);
      }
    }
    return { id, elements, variant: v, bounds: [x0, y0, x1, y1], partial: kept.length < built.elements.length };
  }
  return null;
}

/** mulberry32 */
function prngOf(seed: number): R {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- rough strokes ---------------------------------------------------------------------------

const gen = rough.generator();

/**
 * The fitted elements as sketchy polylines (one Rough.js pass per stroke, a fixed seed per
 * boil variant). Element order = drawing order. Also returns where each element ends along the
 * drawing (0..1, by clean length) for marks that appear one element per beat. Band elements
 * (package 11B) come back separately: a calmer hand (they are laid, not scribbled), drawn with
 * the band texture in their own mesh.
 */
export function roughDoodle(fit: DoodleFit, style: DoodleStyle, h: number, seed: number): { polys: Polyline[]; ends: number[]; bands: Polyline[] } {
  const polys: Polyline[] = [];
  const bands: Polyline[] = [];
  const lens: number[] = [];
  fit.elements.forEach((e, ei) => {
    let len = 0;
    e.strokes.forEach((s, si) => {
      for (let i = 1; i < s.length; i++) len += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
      const opts: Options = {
        seed: ((seed + ei * 131 + si * 17) >>> 0) % 2147483646 + 1,
        roughness: e.band ? 0.25 : e.traced ? 0.4 * style.rough : style.rough, bowing: e.band || e.traced ? 0.2 : 0.7,
        maxRandomnessOffset: (e.band ? 0.004 : (e.traced ? 0.35 : 1) * style.offset) * h,
        disableMultiStroke: e.band || !style.multi, preserveVertices: false,
      };
      // (a dense outline goes through the curve builder too: one stroke, not a bead per segment)
      const d = (e.curve || e.traced) && s.length >= 3 ? gen.curve(s as [number, number][], opts) : gen.linearPath(s as [number, number][], opts);
      (e.band ? bands : polys).push(...opsToPolylines(d.sets as Parameters<typeof opsToPolylines>[0]));
    });
    lens.push(len * (style.multi && !e.band ? 2 : 1));
  });
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  const ends = lens.map((l) => (acc += l) / total);
  return { polys, ends, bands };
}

// ---- meaning -----------------------------------------------------------------------------------

const NEGATIONS = new Set([
  'not', 'never', 'no', 'nothing', 'nobody', 'nowhere', 'none', 'neither', 'nor', 'cannot',
  "don't", "can't", "won't", "ain't", "isn't", "wasn't", "aren't", "weren't", "didn't", "doesn't",
  "couldn't", "wouldn't", "shouldn't", "haven't", "hasn't", "hadn't", 'dont', 'cant', 'wont', 'aint',
]);

/** A negation word ("not", "never", "nobody", "can't" …): the one place a strike-through belongs. */
export function isNegation(text: string): boolean {
  if (isTurkish(text)) return isTurkishNegation(normalizeWord(text));
  const n = text.toLowerCase().replace(/[’‘`]/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '');
  return NEGATIONS.has(n);
}

/** Entrances that travel in from a side (speed lines trail them). */
export const SLIDING_ENTRANCES = new Set(['slide-blur', 'slice-in', 'echo-trail', 'drop-bounce', 'rise-tilt', 'spin-in', 'turn-y']);
/** Entrances that land with a hit (impact burst at the landing). */
export const HIT_ENTRANCES = new Set(['zoom-punch', 'from-behind-camera', 'from-afar', 'elastic-pop', 'drop-bounce', 'spin-in']);
/** Transitions whose in-line arrives with directional motion. */
export const SLIDING_TRANSITIONS = new Set(['push', 'ticker']);
