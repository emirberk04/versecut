// "Dev arka kelime" (giant back word) — the hero is set a second time, huge and faint, behind
// the line (in its own face: the accent of the type system when the song has one); the line runs
// small and readable in front, centred. Title-card depth without a second idea on screen.
import { wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const LINE_CAP: [number, number] = [0.06, 0.08];
const HERO_K = 1.6; // the hero in the line, × the others (the giant copy behind is its echo)
const MAX_W = 0.8; // line rows, × viewport width
const ROW_PITCH = 1.7; // × cap
const GIANT_W = 0.94; // giant word width limit × viewport width
const GIANT_CAP = 0.6; // … and cap height limit × viewport height
const GIANT_OPACITY: [number, number] = [0.045, 0.075]; // blended in linear light: reads about three times as strong

export const giantBack: Layout = {
  place({ words, heroIndex, viewport, font, intensity }) {
    const { width: W, height: H } = viewport;
    const cap = Math.max(font.capHeight, 0.01);
    const out: WordPlacement[] = new Array(words.length);
    const base = (H * (LINE_CAP[0] + (LINE_CAP[1] - LINE_CAP[0]) * intensity)) / cap;
    const sizeOf = (w: LayoutWord) => base * (w.index === heroIndex ? HERO_K : 1);
    const rows: { items: LayoutWord[]; width: number; size: number }[] = [];
    for (const w of words) {
      const s = sizeOf(w);
      const ww = w.emWidth * s;
      const r = rows[rows.length - 1];
      const sp = r ? wordGap(r.items[r.items.length - 1], w, font) * base : 0;
      if (r && r.width + sp + ww <= W * MAX_W) { r.items.push(w); r.width += sp + ww; r.size = Math.max(r.size, s); } else rows.push({ items: [w], width: ww, size: s });
    }
    // a word wider than the row limit shrinks the whole line (the hero stays the biggest)
    const shrink = new Map<number, number>();
    const k0 = Math.min(1, ...rows.map((r) => (W * MAX_W) / r.width));
    if (k0 < 1) {
      for (const r of rows) { r.width *= k0; r.size *= k0; }
      for (const w of words) shrink.set(w.index, k0);
    }
    let height = rows.reduce((a, r, i) => a + r.size * cap * (i ? ROW_PITCH : 1), 0) + rows[rows.length - 1].size * -font.descender;
    // narrow screens: many rows — the whole block scales into the safe height
    const fit = Math.min(1, (H * 0.8) / Math.max(height, 1e-6));
    if (fit < 1) {
      for (const r of rows) { r.size *= fit; r.width *= fit; }
      for (const w of words) shrink.set(w.index, (shrink.get(w.index) ?? 1) * fit);
      height *= fit;
    }
    let y = height / 2;
    rows.forEach((r, i) => {
      y -= r.size * cap * (i ? ROW_PITCH : 1);
      let x = -r.width / 2;
      r.items.forEach((w, j) => {
        const s = sizeOf(w) * (shrink.get(w.index) ?? 1);
        out[w.index] = { x, y, fontSize: s, anchor: { x: 0, y: 0 }, opacity: w.index === heroIndex || heroIndex < 0 ? 1 : 0.92 };
        x += w.emWidth * s + wordGap(w, r.items[j + 1], font) * base * (shrink.get(w.index) ?? 1);
      });
    });
    const hero = words[heroIndex];
    if (hero && out[heroIndex]) {
      const gs = Math.min((W * GIANT_W) / Math.max(hero.emWidth, 0.01), (H * GIANT_CAP) / cap);
      out[heroIndex].repeats = [{
        x: 0, y: 0, z: -40, fontSize: gs, anchor: { x: 0.5, y: 0.5 },
        opacity: GIANT_OPACITY[0] + (GIANT_OPACITY[1] - GIANT_OPACITY[0]) * intensity, delay: 0, keepOut: false,
      }];
    }
    return { words: out };
  },
};

export const giantBackMeta: LayoutMeta = {
  label: 'Dev arka kelime',
  bestFor: ['verse', 'bridge', 'intro', 'outro', 'chorus'],
  energy: [0, 0.8],
  isBig: false,
  weight: 0.8,
  cameraModes: ['static', 'track'],
  families: ['cinematic', 'dreamy', 'editorial'],
};
