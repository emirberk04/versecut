// Last pass over a layout: no word's ink may sit on another word's ink. Layouts space their rows
// from font metrics, but an accent script or old-style italic swings far outside its advance box
// (a "d" that starts left of its origin, an "f" that dives under the baseline), so a hero could
// land on its neighbour. Pure. Works on the measured ink (LayoutWord.ink / inkX) of flat words;
// words that orbit or stand in depth are left alone.
//
//   1. neighbours on one baseline: the later word (and everything after it in the row) moves right;
//   2. row over row: the lower row and every row under it move down;
//   3. a static composition that grew past the screen is scaled back into it as a whole.
//
// A tilted composition is solved in its own frame (all words share one angle within TILT).
import type { LayoutInput, LayoutResult, LayoutWord, WordPlacement } from './types';

/** air kept between two inks, × the smaller font size */
const AIR_X = 0.06;
const AIR_Y = 0.045;
/** words whose angles differ more than this are not one set of rows */
const TILT = 0.02;
/** two baselines closer than this × font size are one row */
const SAME_ROW = 0.12;
const SAFE: [number, number] = [0.94, 0.92];

interface Box { i: number; p: WordPlacement; x: number; y: number; l: number; r: number; b: number; t: number }

/** ink box around the word's baseline origin, in the composition's frame */
function box(i: number, p: WordPlacement, w: LayoutWord, input: LayoutInput, cos: number, sin: number): Box {
  const fs = p.fontSize;
  const cap = input.font.capHeight;
  const ax = p.anchor?.x ?? 0.5;
  const ay = p.anchor?.y ?? 0.5;
  // anchor point in the frame, then the baseline origin of the slot
  const x = p.x * cos + p.y * sin - ax * w.emWidth * fs;
  const y = -p.x * sin + p.y * cos - ay * cap * fs;
  const rest = w.restEmWidth ?? w.emWidth;
  const inset = (w.emWidth - rest) / 2;
  const [x0, x1] = w.inkX ?? [0, rest];
  const [b, t] = w.ink ?? [0, cap];
  return { i, p, x, y, l: x + (inset + x0) * fs, r: x + (inset + x1) * fs, b: y + b * fs, t: y + t * fs };
}

type Pt = [number, number];
/** ink corners of a word standing at its own angle */
function corners(p: WordPlacement, w: LayoutWord, input: LayoutInput): Pt[] {
  const c = Math.cos(p.rotation ?? 0), s = Math.sin(p.rotation ?? 0);
  const b = box(0, { ...p, x: 0, y: 0 }, w, input, 1, 0);
  return ([[b.l, b.b], [b.r, b.b], [b.r, b.t], [b.l, b.t]] as Pt[]).map(([x, y]) => [p.x + x * c - y * s, p.y + x * s + y * c]);
}

/**
 * Words at different angles (scattered / stamped compositions) have no rows: overlapping pairs
 * are pushed apart along the shortest way out, the smaller word giving way.
 */
function separateLoose(result: LayoutResult, input: LayoutInput): LayoutResult {
  const ps = result.words.map((p) => ({ ...p }));
  let moved = false;
  for (let it = 0; it < 12; it++) {
    let any = false;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const A = corners(ps[i], input.words[i], input), B = corners(ps[j], input.words[j], input);
      let best = Infinity, ax: Pt = [0, 0];
      for (const q of [A, B]) for (const e of [0, 1]) {
        const dx = q[e + 1][0] - q[e][0], dy = q[e + 1][1] - q[e][1], l = Math.hypot(dx, dy) || 1;
        const n: Pt = [dx / l, dy / l];
        const span = (k: Pt[]) => { const d = k.map((p) => p[0] * n[0] + p[1] * n[1]); return [Math.min(...d), Math.max(...d)]; };
        const [a0, a1] = span(A), [b0, b1] = span(B);
        const o = Math.min(a1 - b0, b1 - a0);
        if (o <= 0) { best = 0; break; }
        if (o < best) { best = o; ax = a0 + a1 > b0 + b1 ? [-n[0], -n[1]] : n; }
      }
      if (best <= 0.5 || best === Infinity) continue;
      any = moved = true;
      const push = best + AIR_Y * Math.min(ps[i].fontSize, ps[j].fontSize);
      const share = ps[j].fontSize / (ps[i].fontSize + ps[j].fontSize);
      ps[i].x -= ax[0] * push * share; ps[i].y -= ax[1] * push * share;
      ps[j].x += ax[0] * push * (1 - share); ps[j].y += ax[1] * push * (1 - share);
    }
    if (!any) break;
  }
  if (!moved) return result;
  if ((input.cameraMode ?? 'static') !== 'static') return { ...result, words: ps };
  const all = ps.flatMap((p, i) => corners(p, input.words[i], input));
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const W = input.viewport.width * SAFE[0], H = input.viewport.height * SAFE[1];
  const k = Math.min(1, W / (x1 - x0), H / (y1 - y0));
  const slide = (lo: number, hi: number, lim: number) => (hi > lim ? lim - hi : lo < -lim ? -lim - lo : 0);
  const cx = slide(x0 * k, x1 * k, W / 2), cy = slide(y0 * k, y1 * k, H / 2);
  return { ...result, words: ps.map((p) => ({ ...p, x: p.x * k + cx, y: p.y * k + cy, fontSize: p.fontSize * k })) };
}

export function separateWords(result: LayoutResult, input: LayoutInput): LayoutResult {
  const ps = result.words;
  if (ps.length < 2 || result.rule) return result;
  if (ps.some((p) => !p || p.orbit || p.rotX || p.rotY || Math.abs(p.z ?? 0) > 1 || p.plate)) return result;
  const a = ps[0].rotation ?? 0;
  if (ps.some((p) => Math.abs((p.rotation ?? 0) - a) > TILT)) return separateLoose(result, input);
  const cos = Math.cos(a), sin = Math.sin(a);
  const boxes = ps.map((p, i) => box(i, p, input.words[i], input, cos, sin));
  // rows by baseline, top → bottom
  const rows: Box[][] = [];
  for (const b of [...boxes].sort((p, q) => q.y - p.y || p.x - q.x)) {
    const row = rows.find((r) => Math.abs(r[0].y - b.y) < SAME_ROW * Math.min(r[0].p.fontSize, b.p.fontSize));
    if (row) row.push(b); else rows.push([b]);
  }
  let moved = false;
  const shift = (b: Box, dx: number, dy: number) => { b.x += dx; b.l += dx; b.r += dx; b.y += dy; b.b += dy; b.t += dy; };
  for (const row of rows) {
    row.sort((p, q) => p.x - q.x);
    for (let k = 1; k < row.length; k++) {
      const p = row[k - 1], q = row[k];
      if (Math.min(p.t, q.t) <= Math.max(p.b, q.b)) continue;
      const need = p.r + AIR_X * Math.min(p.p.fontSize, q.p.fontSize) - q.l;
      if (need > 0.01) { moved = true; for (let j = k; j < row.length; j++) shift(row[j], need, 0); }
    }
  }
  for (let k = 1; k < rows.length; k++) {
    let need = 0;
    for (let up = 0; up < k; up++) for (const p of rows[up]) for (const q of rows[k]) {
      if (Math.min(p.r, q.r) <= Math.max(p.l, q.l)) continue;
      need = Math.max(need, q.t + AIR_Y * Math.min(p.p.fontSize, q.p.fontSize) - p.b);
    }
    if (need > 0.01) { moved = true; for (let j = k; j < rows.length; j++) for (const b of rows[j]) shift(b, 0, -need); }
  }
  if (!moved) return result;

  // keep the composition where it was: its centre stays on the old one, then it is fitted
  const before = ps.map((p, i) => box(i, p, input.words[i], input, cos, sin));
  const mid = (bs: Box[]) => [
    (Math.min(...bs.map((b) => b.l)) + Math.max(...bs.map((b) => b.r))) / 2,
    (Math.min(...bs.map((b) => b.b)) + Math.max(...bs.map((b) => b.t))) / 2,
  ];
  const [ox, oy] = mid(before);
  const [nx, ny] = mid(boxes);
  for (const b of boxes) shift(b, ox - nx, oy - ny);
  let k = 1;
  let cx = 0, cy = 0;
  if ((input.cameraMode ?? 'static') === 'static') {
    // corners on the screen (turned back)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const b of boxes) for (const [x, y] of [[b.l, b.b], [b.r, b.b], [b.r, b.t], [b.l, b.t]]) {
      const sx = x * cos - y * sin, sy = x * sin + y * cos;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const W = input.viewport.width * SAFE[0], H = input.viewport.height * SAFE[1];
    k = Math.min(1, W / (x1 - x0), H / (y1 - y0));
    // slide back inside (after the scale about the origin)
    const slide = (lo: number, hi: number, lim: number) => (hi > lim ? lim - hi : lo < -lim ? -lim - lo : 0);
    cx = slide(x0 * k, x1 * k, W / 2);
    cy = slide(y0 * k, y1 * k, H / 2);
  }
  const words = boxes.map((b) => {
    const p = b.p, w = input.words[b.i], fs = p.fontSize;
    const fx = b.x + (p.anchor?.x ?? 0.5) * w.emWidth * fs, fy = b.y + (p.anchor?.y ?? 0.5) * input.font.capHeight * fs;
    return { ...p, x: (fx * cos - fy * sin) * k + cx, y: (fx * sin + fy * cos) * k + cy, fontSize: fs * k };
  });
  return { ...result, words };
}
