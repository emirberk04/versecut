// "Çapraz" (diagonal) — the line is tilted 15–30° (seeded angle and sign) and cuts across the
// screen; the hero sits on the same axis, 2–3.4× bigger than the other words. Words are
// centred on the axis (anchor = middle of the capitals). Long lines wrap into parallel rows
// along the same diagonal. The whole arrangement is scaled to fit the safe area, so nothing
// leaves the screen at any aspect ratio. Adds energy (catalog: "Enerji katar").
import { rng } from '../../../plan/seed';
import { rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, WordPlacement } from './types';

const MARGIN = 0.07; // × viewport height
const ANGLE_DEG: [number, number] = [15, 30];
/** hero size relative to the other words, grows with intensity */
const HERO_SCALE: [number, number] = [2, 3.4];
/** hero cap height limit × viewport height */
const HERO_MAX_CAP = 0.3;
/** row length limit in "small word" ems per unit of aspect ratio (16:9 → 16 em; rows wrap beyond) */
const ROW_EM_PER_ASPECT = 9;
const ROW_GAP = 0.25; // × the smaller row's font size

export const diagonal: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const deg = ANGLE_DEG[0] + (ANGLE_DEG[1] - ANGLE_DEG[0]) * random();
    const theta = (random() < 0.5 ? -1 : 1) * (deg * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const cap = Math.max(font.capHeight, 0.01);
    const heroK = HERO_SCALE[0] + (HERO_SCALE[1] - HERO_SCALE[0]) * intensity;

    // ---- unit sizes (small words = 1) and rows -------------------------------------------
    const size = words.map((w) => (w.index === heroIndex ? heroK : 1));
    const width = words.map((w, i) => w.emWidth * size[i]);
    // wide screens keep the line on one long diagonal; narrow ones break it into parallel rows
    const limit = Math.max(ROW_EM_PER_ASPECT * (W / H), ...width.map((w) => w * 1.1));
    const rows: number[][] = [];
    let len = 0;
    for (let i = 0; i < words.length; i++) {
      const gap = i > 0 ? wordGap(words[i - 1], words[i], font) : 0;
      const add = width[i] + (len > 0 ? gap : 0);
      if (rows.length === 0 || (len > 0 && len + add > limit)) { rows.push([]); len = 0; }
      rows[rows.length - 1].push(i);
      len += len > 0 ? width[i] + gap : width[i];
    }

    // ---- positions in the rotated frame (u along the axis, v across it) --------------------
    const u: number[] = new Array(words.length);
    const v: number[] = new Array(words.length);
    let vRow = 0;
    rows.forEach((row, r) => {
      const big = Math.max(...row.map((i) => size[i]));
      if (r > 0) {
        const prevBig = Math.max(...rows[r - 1].map((i) => size[i]));
        vRow -= (prevBig * cap) / 2 + prevBig * -font.descender * 0.6 + ROW_GAP * Math.min(prevBig, big) + (big * cap) / 2;
      }
      const rowLen = row.reduce((s, i) => s + width[i], 0) + rowGaps(row.map((i) => words[i]), font);
      // successive rows step along the axis a little, like a staircase
      let x = -rowLen / 2 + r * 0.6;
      for (const i of row) {
        u[i] = x;
        v[i] = vRow;
        x += width[i] + wordGap(words[i], words[i + 1], font);
      }
    });

    // ---- bounds of the rotated words (plus their unrotated x extent, to be safe) ------------
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const px: number[] = [];
    const py: number[] = [];
    for (let i = 0; i < words.length; i++) {
      const x0 = u[i] * cos - v[i] * sin;
      const y0 = u[i] * sin + v[i] * cos;
      px.push(x0);
      py.push(y0);
      const s = size[i];
      const lo = (font.descender - cap / 2) * s;
      const hi = (font.ascender - cap / 2) * s;
      for (const [cx, cy] of [[0, lo], [width[i], lo], [0, hi], [width[i], hi]]) {
        const x = x0 + cx * cos - cy * sin;
        const y = y0 + cx * sin + cy * cos;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      minX = Math.min(minX, x0); maxX = Math.max(maxX, x0 + width[i]);
    }

    // ---- fit into the safe area, centred -------------------------------------------------
    const m = H * MARGIN;
    const fit = Math.min(
      (W - 2 * m) / Math.max(maxX - minX, 1e-6),
      (H - 2 * m) / Math.max(maxY - minY, 1e-6),
      (H * HERO_MAX_CAP) / (Math.max(...size) * cap),
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const out: WordPlacement[] = words.map((w, i) => ({
      x: (px[i] - cx) * fit,
      y: (py[i] - cy) * fit,
      fontSize: size[i] * fit,
      rotation: theta,
      anchor: { x: 0, y: 0.5 },
      opacity: w.index === heroIndex || heroIndex < 0 ? 1 : 0.88,
    }));
    return { words: out };
  },
};

export const diagonalMeta: LayoutMeta = {
  label: 'Çapraz',
  bestFor: ['chorus', 'verse', 'bridge'],
  energy: [0.4, 1],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['kinetic', 'raw', 'neon'],
};
