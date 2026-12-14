// Hand-drawn strokes (Stage 5): Rough.js (MIT) turns clean shapes into sketchy pen strokes; here
// its op lists become polylines and then a ribbon mesh (triangle strips with per-vertex arc
// length), so a shader can reveal the strokes in drawing order ("drawn by hand", like
// stroke-dashoffset) and erase them, crisp at any camera zoom. Pure data, no three.js.
//
// "Boiling line": every shape is generated with BOIL_VARIANTS Rough.js seeds once; the mesh
// cycles through them at ~10 fps. No Rough.js call ever runs per frame.
import rough from 'roughjs';
import type { Options } from 'roughjs/bin/core';
import { ICON_BOX, iconPaths } from './icons';

export type Pt = [number, number];
export type Polyline = Pt[];

export const BOIL_VARIANTS = 3;
/** boil frame rate (12 fps animation-on-twos feel, a little calmer) */
export const BOIL_FPS = 10;

const gen = rough.generator();

/** Rough.js drawable ops → polylines (cubic Béziers sampled). */
export function opsToPolylines(sets: readonly { type: string; ops: readonly { op: string; data: number[] }[] }[], steps = 6): Polyline[] {
  const out: Polyline[] = [];
  for (const set of sets) {
    if (set.type !== 'path') continue;
    let cur: Polyline | null = null;
    let x = 0, y = 0;
    for (const { op, data } of set.ops) {
      if (op === 'move') {
        if (cur && cur.length > 1) out.push(cur);
        x = data[0]; y = data[1];
        cur = [[x, y]];
      } else if (op === 'lineTo') {
        x = data[0]; y = data[1];
        (cur ??= [[x, y]]).push([x, y]);
      } else if (op === 'bcurveTo') {
        const [x1, y1, x2, y2, x3, y3] = data;
        cur ??= [[x, y]];
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, u = 1 - t;
          const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
          cur.push([a * x + b * x1 + c * x2 + d * x3, a * y + b * y1 + c * y2 + d * y3]);
        }
        x = x3; y = y3;
      }
    }
    if (cur && cur.length > 1) out.push(cur);
  }
  return out;
}

const drawn = (d: { sets: unknown }) => opsToPolylines(d.sets as Parameters<typeof opsToPolylines>[0]);

/**
 * An icon redrawn by hand: polylines centred on the icon box, y up, in icon units (24 = box).
 * The roughness offsets are scaled to the tiny 24-unit box (Rough.js offsets are absolute).
 */
export function roughIcon(id: string, seed: number, roughness = 1): Polyline[] {
  const opts: Options = { seed: seed || 1, roughness, bowing: 0.6, maxRandomnessOffset: 0.32, curveStepCount: 7, preserveVertices: false };
  const polys: Polyline[] = [];
  for (const d of iconPaths(id)) polys.push(...drawn(gen.path(d, opts)));
  const h = ICON_BOX / 2;
  return polys.map((p) => p.map(([x, y]): Pt => [x - h, h - y]));
}

/** Small seeded PRNG local to shape building (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Radii of the hand-drawn loop around a word box of w × h: the ellipse clears the box corners
 * ((w/2)/rx)² + ((h/2)/ry)² ≤ ~0.9 for any aspect, so the pen never crosses the letters.
 */
export function circleRadii(w: number, h: number): [number, number] {
  return [0.64 * w + 0.22 * h, 0.9 * h];
}

/** Follower shapes around / under a word box of w × h centred on 0 (word units, y up). */
export function followerShape(
  kind: 'circle' | 'underline' | 'scribble' | 'brackets', w: number, h: number, seed: number,
  /** circle: explicit radii (fitted between the neighbours) and squareness (2 = ellipse, 4 = rounded box); brackets: gap to the letters, × h */
  opt: { radii?: [number, number]; gap?: number; squareness?: number } = {},
): Polyline[] {
  const r = prng(seed);
  switch (kind) {
    case 'circle': {
      // a marker loop: starts top-left, goes round ~1.1 turns so the ends overlap, slight tilt
      const [rx, ry] = opt.radii ?? circleRadii(w, h);
      const e = 2 / (opt.squareness ?? 2);
      const start = Math.PI * (0.55 + 0.2 * r());
      const turns = 1.08 + 0.08 * r();
      // tilt bounded so a wide loop's ends stay within ~0.06 h of level
      const tilt = (r() - 0.5) * Math.min(0.12, (0.12 * h) / rx);
      const pts: Pt[] = [];
      const n = 36;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = start - t * turns * Math.PI * 2;
        // the pen drifts out a little over the turn (it does not close perfectly) — in h, not × radius
        const d = (0.06 * t + 0.02 * Math.sin(a * 2 + r())) * h;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = Math.sign(ca) * Math.abs(ca) ** e * (rx + d), y = Math.sign(sa) * Math.abs(sa) ** e * (ry + d);
        pts.push([x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]);
      }
      return drawn(gen.curve(pts, { seed: seed || 1, roughness: 0.7, maxRandomnessOffset: 0.012 * h, disableMultiStroke: true }));
    }
    case 'underline': {
      const y = -h / 2 - 0.14 * h;
      const pts: Pt[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        pts.push([(-0.52 + 1.08 * t) * w, y + 0.05 * h * Math.sin(Math.PI * t) + (t - 0.5) * 0.06 * h]);
      }
      return drawn(gen.curve(pts, { seed: seed || 1, roughness: 0.8, maxRandomnessOffset: 0.03 * h, bowing: 1 }));
    }
    case 'scribble': {
      // back-and-forth marker strokes under the word, each pass a little lower
      const pts: Pt[] = [];
      const passes = 4;
      for (let i = 0; i <= passes; i++) {
        const y = -h / 2 - 0.1 * h - i * 0.07 * h;
        const left = -0.5 * w + (r() - 0.5) * 0.06 * w;
        const right = 0.5 * w + (r() - 0.5) * 0.06 * w;
        pts.push(i % 2 === 0 ? [left, y + 0.03 * h] : [right, y - 0.03 * h]);
      }
      return drawn(gen.linearPath(pts, { seed: seed || 1, roughness: 1.1, maxRandomnessOffset: 0.03 * h, bowing: 2, disableMultiStroke: true }));
    }
    case 'brackets': {
      // viewfinder corners, just outside the box
      const px = (opt.gap ?? 0.16) * h, py = (opt.gap ?? 0.16) * 0.875 * h;
      const x0 = -w / 2 - px, x1 = w / 2 + px, y0 = -h / 2 - py, y1 = h / 2 + py;
      const ax = Math.min(0.3 * w, 0.42 * h), ay = Math.min(0.42 * h, 0.3 * (y1 - y0));
      const corners: Pt[][] = [
        [[x0, y1 - ay], [x0, y1], [x0 + ax, y1]],
        [[x1 - ax, y1], [x1, y1], [x1, y1 - ay]],
        [[x1, y0 + ay], [x1, y0], [x1 - ax, y0]],
        [[x0 + ax, y0], [x0, y0], [x0, y0 + ay]],
      ];
      return corners.flatMap((c, i) => drawn(gen.linearPath(c, { seed: (seed + i) || 1, roughness: 0.6, maxRandomnessOffset: 0.02 * h, disableMultiStroke: true })));
    }
  }
}

/** Ribbon mesh data of polylines; arc = 0..1 along all strokes in drawing order. */
export interface RibbonData {
  position: Float32Array;
  /** per-vertex 2D miter direction (unit-ish; the vertex moves by nrm·side·width/2) */
  nrm: Float32Array;
  side: Float32Array;
  arc: Float32Array;
  /** 0..1 along the vertex's own stroke (for the pen taper) */
  tl: Float32Array;
  /** package 11B: distance along the drawing (input units, pen textures) and the vertex's stroke length */
  dist: Float32Array;
  slen: Float32Array;
  index: Uint32Array;
  /** total stroke length (input units) */
  length: number;
  /** bounds of the centre lines [minX, minY, maxX, maxY] */
  bounds: [number, number, number, number];
}

export function buildRibbon(polys: readonly Polyline[]): RibbonData {
  const strokes = polys.filter((p) => p.length >= 2);
  let total = 0;
  const lens = strokes.map((p) => {
    let l = 0;
    for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    total += l;
    return l;
  });
  const nv = strokes.reduce((s, p) => s + p.length * 2, 0);
  const position = new Float32Array(nv * 3);
  const nrm = new Float32Array(nv * 2);
  const side = new Float32Array(nv);
  const arc = new Float32Array(nv);
  const tl = new Float32Array(nv);
  const dist = new Float32Array(nv);
  const slen = new Float32Array(nv);
  const index: number[] = [];
  const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  let v = 0;
  let acc = 0;
  strokes.forEach((p, si) => {
    let along = 0;
    const base = v;
    for (let i = 0; i < p.length; i++) {
      if (i > 0) along += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      // segment directions around the vertex → miter
      const a = p[Math.max(0, i - 1)], b = p[i], c = p[Math.min(p.length - 1, i + 1)];
      let d0x = b[0] - a[0], d0y = b[1] - a[1];
      let d1x = c[0] - b[0], d1y = c[1] - b[1];
      const l0 = Math.hypot(d0x, d0y), l1 = Math.hypot(d1x, d1y);
      if (l0 > 1e-9) { d0x /= l0; d0y /= l0; } else { d0x = d1x / (l1 || 1); d0y = d1y / (l1 || 1); }
      if (l1 > 1e-9) { d1x /= l1; d1y /= l1; } else { d1x = d0x; d1y = d0y; }
      let tx = d0x + d1x, ty = d0y + d1y;
      const tlen = Math.hypot(tx, ty);
      if (tlen < 1e-6) { tx = d0x; ty = d0y; } else { tx /= tlen; ty /= tlen; }
      // normal of the averaged tangent, lengthened by the miter factor (capped)
      const nx = -ty, ny = tx;
      const dot = nx * -d0y + ny * d0x;
      const m = 1 / Math.max(0.5, Math.abs(dot) || 1);
      for (const s of [-1, 1]) {
        position[v * 3] = b[0]; position[v * 3 + 1] = b[1]; position[v * 3 + 2] = 0;
        nrm[v * 2] = nx * m; nrm[v * 2 + 1] = ny * m;
        side[v] = s;
        arc[v] = total > 0 ? (acc + along) / total : 0;
        tl[v] = lens[si] > 0 ? along / lens[si] : 0;
        dist[v] = acc + along;
        slen[v] = lens[si];
        v++;
      }
      bounds[0] = Math.min(bounds[0], b[0]); bounds[1] = Math.min(bounds[1], b[1]);
      bounds[2] = Math.max(bounds[2], b[0]); bounds[3] = Math.max(bounds[3], b[1]);
    }
    for (let i = 0; i < p.length - 1; i++) {
      const k = base + i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    acc += lens[si];
  });
  return { position, nrm, side, arc, tl, dist, slen, index: new Uint32Array(index), length: total, bounds };
}
