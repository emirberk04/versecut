// Helper for layouts that are designed bigger than the screen (Stage 3b track / journey
// layouts): uniformly scale a set of placements about the origin so every word box fits the
// viewport with margins. Used for their 'static' fallback.
import type { LayoutFontMetrics, LayoutWord, WordPlacement } from './types';

export function fitPlacements(
  out: WordPlacement[],
  words: readonly LayoutWord[],
  font: LayoutFontMetrics,
  viewport: { width: number; height: number },
  margin = { x: 0.06, y: 0.1 },
): WordPlacement[] {
  let maxX = 0;
  let maxY = 0;
  out.forEach((p, i) => {
    const w = words[i].emWidth * p.fontSize;
    const ax = p.anchor?.x ?? 0.5;
    const h = (font.ascender - font.descender) * p.fontSize;
    const r = Math.abs(p.rotation ?? 0);
    // conservative extents of the rotated box around the anchor
    const halfW = Math.max(ax, 1 - ax) * w * Math.cos(r) + (h / 2) * Math.sin(r);
    const halfH = (h / 2) * Math.cos(r) + Math.max(ax, 1 - ax) * w * Math.sin(r);
    maxX = Math.max(maxX, Math.abs(p.x) + halfW);
    maxY = Math.max(maxY, Math.abs(p.y) + halfH);
  });
  const limX = viewport.width * (0.5 - margin.x);
  const limY = viewport.height * (0.5 - margin.y);
  const k = Math.min(1, limX / Math.max(maxX, 1e-6), limY / Math.max(maxY, 1e-6));
  return out.map((p) => ({ ...p, x: p.x * k, y: p.y * k, z: 0, rotX: 0, rotY: 0, fontSize: p.fontSize * k }));
}
