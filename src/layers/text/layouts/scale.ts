// Package 6A: the comfort text size (settings().textScale, 0.8 … 1.3) applied to a layout result.
// Pure. Every placement (and its repeats / orbit centre) is scaled about the stage origin by `s`;
// a line shown whole (camera mode 'static') is never pushed past the screen: when its scaled
// extents would leave the viewport the scale is reduced to what still fits (but never below 1 —
// a layout that already fills the screen simply stays as it is). Track / journey lines are framed
// by the camera word by word, so they scale freely. s = 1 returns the input unchanged.
import type { LayoutInput, LayoutRepeat, LayoutResult, WordPlacement } from './types';

/** margin kept from the screen edge when a scaled-up static line is fitted (fraction of the viewport) */
export const TEXT_SCALE_MARGIN = 0.02;

export function scaleLayout(result: LayoutResult, input: LayoutInput, s: number): LayoutResult {
  if (!(s > 0) || Math.abs(s - 1) < 1e-6) return result;
  let k = s;
  if ((input.cameraMode ?? 'static') === 'static' && s > 1) {
    const ext = extents(result, input);
    const limX = (input.viewport.width / 2) * (1 - TEXT_SCALE_MARGIN);
    const limY = (input.viewport.height / 2) * (1 - TEXT_SCALE_MARGIN);
    const fit = Math.min(limX / Math.max(ext.x, 1e-6), limY / Math.max(ext.y, 1e-6));
    k = Math.max(1, Math.min(s, fit));
    if (k === 1) return result;
  }
  return {
    ...result,
    words: result.words.map((p) => scalePlacement(p, k)),
    ...(result.rule ? { rule: result.rule.map((v) => v * k) as [number, number, number, number] } : {}),
  };
}

function scalePlacement(p: WordPlacement, k: number): WordPlacement {
  const out: WordPlacement = { ...p, x: p.x * k, y: p.y * k, fontSize: p.fontSize * k };
  if (p.z !== undefined) out.z = p.z * k;
  if (p.orbit) out.orbit = { ...p.orbit, cx: p.orbit.cx * k, cy: p.orbit.cy * k };
  if (p.repeats) out.repeats = p.repeats.map((r): LayoutRepeat => ({ ...r, x: r.x * k, y: r.y * k, fontSize: r.fontSize * k, ...(r.z !== undefined ? { z: r.z * k } : {}) }));
  return out;
}

/** Conservative half-extents (about the origin) of every word box, kept-out repeat and orbit path. */
function extents(result: LayoutResult, input: LayoutInput): { x: number; y: number } {
  const f = input.font;
  const h1 = Math.max(f.ascender, f.ascent ?? 0) - f.descender;
  let x = 0;
  let y = 0;
  const add = (px: number, py: number, fs: number, emW: number, ax: number, rot: number, orbit?: { cx: number; cy: number }) => {
    const w = emW * fs;
    const h = h1 * fs;
    const r = Math.abs(rot);
    const halfW = Math.max(ax, 1 - ax) * w * Math.cos(r) + h * Math.sin(r);
    const halfH = h * Math.cos(r) + Math.max(ax, 1 - ax) * w * Math.sin(r);
    if (orbit) {
      // the word circles (cx, cy): the whole circle through its rest point
      const rad = Math.hypot(px - orbit.cx, py - orbit.cy);
      x = Math.max(x, Math.abs(orbit.cx) + rad + halfW);
      y = Math.max(y, Math.abs(orbit.cy) + rad + halfH);
    } else {
      x = Math.max(x, Math.abs(px) + halfW);
      y = Math.max(y, Math.abs(py) + halfH);
    }
  };
  result.words.forEach((p, i) => {
    const emW = input.words[i]?.emWidth ?? 0;
    add(p.x, p.y, p.fontSize, emW, p.anchor?.x ?? 0.5, p.rotation ?? 0, p.orbit);
    for (const r of p.repeats ?? []) if (r.keepOut) add(r.x, r.y, r.fontSize, emW, r.anchor?.x ?? 0.5, r.rotation ?? 0);
  });
  return { x, y };
}

/**
 * Mirror a composition left ↔ right (in place) for lines read right to left: positions, anchors
 * and turns flip, the words themselves do not. Applying it twice gives the input back.
 */
export function mirrorLayout(result: LayoutResult): void {
  const flip = (p: { x: number; rotation?: number; anchor?: { x: number; y: number } }) => {
    p.x = -p.x;
    if (p.rotation) p.rotation = -p.rotation;
    if (p.anchor) p.anchor = { x: 1 - p.anchor.x, y: p.anchor.y };
  };
  for (const p of result.words) {
    flip(p);
    if (p.rotY) p.rotY = -p.rotY;
    if (p.orbit) p.orbit = { cx: -p.orbit.cx, cy: p.orbit.cy, speed: -p.orbit.speed };
    if (p.repeats) p.repeats = p.repeats.map((r) => { const c = { ...r }; flip(c); return c; });
  }
  if (result.rule) result.rule = [-result.rule[2], result.rule[1], -result.rule[0], result.rule[3]];
}
