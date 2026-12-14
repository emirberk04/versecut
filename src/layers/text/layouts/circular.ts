// "Dairesel" (circular) — the hero sits level in the middle; the rest of the line is set on an
// arc above it like the legend of a seal or a record label (reading left → right over the top,
// baselines on the circle, letters standing outwards), and the ring slowly turns while the line
// is up (WordPlacement.orbit). The arc never runs far past the horizontal, so no word turns
// upside down. Static camera only (a tracking camera chasing a turning word would swim).
import { rng } from '../../../plan/seed';
import { wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

/** hero cap height limit × viewport height, grows with intensity */
const HERO_CAP: [number, number] = [0.15, 0.22];
/** hero width limit × the circle's inner diameter */
const HERO_IN_CIRCLE = 0.92;
/** ring words: cap height × viewport height */
const RING_CAP = 0.05;
/** most arc the ring may take (radians): ~230°, a little below the horizontal on both sides */
const MAX_ARC = Math.PI * 1.28;
/** circle radius limits × viewport height */
const R_MIN = 0.2;
const R_MAX = 0.36;
/** least gap between ring words, em (default 1.6 spaces) */
const GAP_EM = 0.55;
/** orbit speed, rad/s (≈ 3°/s) */
const SPIN = 0.055;

export const circular: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed ^ 0xc1c1);
    const cap = Math.max(font.capHeight, 0.01);
    const out: WordPlacement[] = new Array(words.length);
    const hero = words[heroIndex];
    const ring = words.filter((w) => w.index !== heroIndex);
    let size = (H * RING_CAP) / cap;
    const gapEm = (a: LayoutWord, b?: LayoutWord) => Math.max(font.space * 0.6 + wordGap(a, b, font), GAP_EM * 0.5);
    const gapsEm = ring.reduce((s, w, i) => s + (i ? gapEm(ring[i - 1], w) : 0), 0);
    const arcLen = (s: number) => ring.reduce((a, w) => a + w.emWidth * s, 0) + gapsEm * s;
    // the ring's letters stand outside the circle: it must fit with them, at any aspect
    const margin = H * 0.06;
    const rLimit = (s: number) => Math.min(H * R_MAX, W / 2 - margin - s * font.ascender, H / 2 - margin - s * font.ascender);
    let R = Math.max(Math.min(H * R_MIN, rLimit(size)), arcLen(size) / MAX_ARC);
    for (let i = 0; i < 8 && R > rLimit(size); i++) {
      size *= 0.85;
      R = Math.max(Math.min(H * R_MIN, rLimit(size)), arcLen(size) / MAX_ARC);
    }
    R = Math.min(R, Math.max(rLimit(size), H * 0.05));

    // hero: level, inside the circle (with room for its own height)
    if (hero) {
      const inner = R - size * cap * 0.6;
      const capH = H * (HERO_CAP[0] + (HERO_CAP[1] - HERO_CAP[0]) * intensity);
      let hs = Math.min(capH / cap, (2 * inner * HERO_IN_CIRCLE) / Math.max(hero.emWidth, 0.01));
      // the hero's half diagonal stays inside the ring
      const halfDiag = Math.hypot((hero.emWidth * hs) / 2, (font.ascender - font.descender) * hs * 0.5);
      if (halfDiag > inner) hs *= inner / halfDiag;
      out[heroIndex] = { x: 0, y: ring.length ? -size * cap * 0.4 : 0, fontSize: hs, anchor: { x: 0.5, y: 0.5 } };
      // one hero: the ring always reads clearly smaller (the arc only gets shorter)
      if (size > hs / 1.6) size = hs / 1.6;
    }

    // ring: centred on the top of the circle, clockwise = left → right
    const spin = (random() < 0.5 ? -1 : 1) * SPIN * (0.6 + 0.4 * intensity);
    const total = arcLen(size);
    let acc = 0;
    const start = Math.PI / 2 + total / (2 * R);
    ring.forEach((w, i) => {
      const len = w.emWidth * size;
      const a = start - (acc + len / 2) / R;
      acc += len + gapEm(w, ring[i + 1]) * size;
      out[w.index] = {
        x: R * Math.cos(a), y: R * Math.sin(a), fontSize: size, rotation: a - Math.PI / 2, anchor: { x: 0.5, y: 0 },
        opacity: hero ? 0.88 : 1, orbit: { cx: 0, cy: 0, speed: spin },
      };
    });
    return { words: out };
  },
};

export const circularMeta: LayoutMeta = {
  label: 'Dairesel',
  bestFor: ['verse', 'bridge', 'intro', 'outro'],
  energy: [0, 0.7],
  isBig: false,
  weight: 0.7,
  cameraModes: ['static'],
  families: ['dreamy', 'neon', 'editorial'],
};
