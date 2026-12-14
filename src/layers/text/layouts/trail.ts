// "İz" (trail) — Stage 3b, for the 'track' camera: the line is set as ONE long row of big
// words on a gentle curve (arc, wave or rising slope, from the seed); each word is tilted along
// the curve's tangent. Under 'track' the row is much wider than the screen — the camera
// follows the sung word along it and pulls back at the line end to reveal the whole curve.
// Under 'static' the same composition is scaled down to fit the screen.
import { rng } from '../../../plan/seed';
import { fitPlacements } from './fit';
import { wordGap } from './gap';
import type { Layout, LayoutMeta, WordPlacement } from './types';

/** cap height × viewport height of normal words, at intensity 0 / 1 */
const CAP: [number, number] = [0.2, 0.26];
const HERO_SCALE = 1.6;
/** gap between words, em */
const GAP_EM = 0.42;
/** most tangent tilt, radians */
const MAX_TILT = 0.22;

type Curve = (x: number) => number;

export const trail: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed, cameraMode }) {
    const H = viewport.height;
    const r = rng(seed ^ 0x7a11);
    const cap = H * (CAP[0] + (CAP[1] - CAP[0]) * intensity);
    const sizes = words.map((w) => (cap / Math.max(font.capHeight, 0.01)) * (w.index === heroIndex ? HERO_SCALE : 1));
    const widths = words.map((w, i) => w.emWidth * sizes[i]);
    const gaps = words.map((w, i) => Math.max(GAP_EM, i > 0 ? wordGap(words[i - 1], w, font) : 0) * sizes[i]);
    const total = widths.reduce((a, b) => a + b, 0) + gaps.slice(1).reduce((a, b) => a + b, 0);

    // the curve, in units of the row length (u = −0.5 … 0.5)
    const kind = r();
    const dir = r() < 0.5 ? -1 : 1;
    const span = Math.max(total, H);
    let curve: Curve;
    if (kind < 0.4) {
      const bend = (0.12 + 0.1 * r()) * dir; // arc: y = −bend·(1 − 4u²)
      curve = (u) => bend * span * (1 - 4 * u * u) * 0.5;
    } else if (kind < 0.75) {
      const amp = (0.04 + 0.04 * r()) * span;
      const freq = 1 + r();
      const ph = r() * Math.PI * 2;
      curve = (u) => amp * Math.sin(u * Math.PI * 2 * freq + ph);
    } else {
      const slope = (0.12 + 0.12 * r()) * dir;
      curve = (u) => slope * span * u;
    }

    const out: WordPlacement[] = [];
    let x = -total / 2;
    words.forEach((w, i) => {
      if (i > 0) x += gaps[i];
      const cx = x + widths[i] / 2;
      const u = cx / span;
      const du = 1e-3;
      const slope = (curve(u + du) - curve(u - du)) / (2 * du * span);
      const tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, Math.atan(slope)));
      out.push({
        x: cx, y: curve(u), fontSize: sizes[i], rotation: tilt, anchor: { x: 0.5, y: 0.5 },
        opacity: w.index === heroIndex || heroIndex < 0 ? 1 : 0.9,
      });
      x += widths[i];
    });
    // centre the curve vertically
    const ys = out.map((p) => p.y);
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    for (const p of out) p.y -= mid;

    if (cameraMode === 'track' || cameraMode === 'journey') return { words: out };
    return { words: fitPlacements(out, words, font, viewport) };
  },
};

export const trailMeta: LayoutMeta = {
  label: 'İz (takip)',
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.25, 1],
  isBig: false,
  cameraModes: ['track', 'static'],
  families: ['cinematic', 'dreamy', 'kinetic'],
};
