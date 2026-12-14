// "Dağınık 3D" (scatter-3d) — Stage 3b, for the 'journey' camera (docs: "Kamera yolculuğu:
// kelimeler 3D uzaya dağılmıştır; kamera kelimeden kelimeye uçar"). Each word gets its own
// spot in space: consecutive words are ~0.6–1 screen apart (so a fly-to reads as travel),
// zig-zagging up / down, stepping in depth, each with its own in-plane rotation (the camera
// rolls to match, so the world turns while the word reads level) and a small turn / tilt
// (≤ 14° / 7°: every word still reads when framed head-on). Deterministic from the seed —
// a chorus line flies the same route every time. Under 'static' the constellation is scaled
// into the screen (flat).
import { rng } from '../../../plan/seed';
import { fitPlacements } from './fit';
import type { Layout, LayoutMeta, WordPlacement } from './types';

const CAP: [number, number] = [0.13, 0.17];
const HERO_SCALE = 1.6;
/** horizontal step between word centres beyond their half widths, × viewport height */
const STEP_X: [number, number] = [0.35, 0.75];
const STEP_Y: [number, number] = [0.15, 0.45];
const STEP_Z: [number, number] = [-0.7, 0.35];
/** depth range kept, × viewport height (camera far plane is ~8 × H away) */
const Z_RANGE: [number, number] = [-1.6, 0.25];
const MAX_ROLL = 0.38; // ~22°
const MAX_YAW = 0.24; // ~14°
const MAX_PITCH = 0.12; // ~7°

export const scatter3d: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed, cameraMode }) {
    const H = viewport.height;
    const r = rng(seed ^ 0x3d3d);
    const cap = H * (CAP[0] + (CAP[1] - CAP[0]) * intensity);
    const lerp = (a: [number, number], t: number) => a[0] + (a[1] - a[0]) * t;
    const out: WordPlacement[] = [];
    let x = 0;
    let y = 0;
    let z = 0;
    let ySign = r() < 0.5 ? -1 : 1;
    let prevHalf = 0;
    words.forEach((w, i) => {
      const size = (cap / Math.max(font.capHeight, 0.01)) * (w.index === heroIndex ? HERO_SCALE : 1);
      const half = (w.emWidth * size) / 2;
      if (i > 0) {
        x += prevHalf + half + H * lerp(STEP_X, r());
        y += ySign * H * lerp(STEP_Y, r());
        z = Math.max(Z_RANGE[0] * H, Math.min(Z_RANGE[1] * H, z + H * lerp(STEP_Z, r())));
        // zig-zag mostly, sometimes keep going the same way
        if (r() < 0.75) ySign = -ySign;
        if (Math.abs(y) > H * 0.7) ySign = -Math.sign(y);
      }
      prevHalf = half;
      out.push({
        x, y, z, fontSize: size, anchor: { x: 0.5, y: 0.5 },
        rotation: (r() * 2 - 1) * MAX_ROLL * (0.5 + 0.5 * intensity),
        rotY: (r() * 2 - 1) * MAX_YAW,
        rotX: (r() * 2 - 1) * MAX_PITCH,
      });
    });
    // centre the constellation
    const cx = (Math.min(...out.map((p) => p.x)) + Math.max(...out.map((p) => p.x))) / 2;
    const cy = (Math.min(...out.map((p) => p.y)) + Math.max(...out.map((p) => p.y))) / 2;
    for (const p of out) { p.x -= cx; p.y -= cy; }

    if (cameraMode === 'journey' || cameraMode === 'track') return { words: out };
    return { words: fitPlacements(out, words, font, viewport) };
  },
};

export const scatter3dMeta: LayoutMeta = {
  label: 'Dağınık 3D (yolculuk)',
  bestFor: ['chorus', 'bridge', 'verse'],
  energy: [0.3, 1],
  isBig: false,
  weight: 0.8,
  cameraModes: ['journey'],
  families: ['cinematic', 'neon', 'dreamy'],
};
