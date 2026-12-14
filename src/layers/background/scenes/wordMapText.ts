// Atlas of the word-map scene (package 11D): MAP_CELLS cells, one lyric word each, drawn in the
// condensed wall face and fitted to fill its cell (letters squeezed or widened like hand-painted
// block lettering that has to fill its plot). Words come from the type-wall's token list (hero
// ×3, hooks ×2), drawn by a seeded weighted draw without immediate repeats. Browser only; the
// word list itself (mapWords) is pure and tested.
import type { Plan } from '../../../core/types';
import { rng } from '../../../plan/seed';
import { AtlasCache, nextFrame } from './atlasCache';
import { FALLBACK_TOKENS, WALL_FALLBACK_FAMILY, wallFont, wallFontFamily, wallTokens } from './typeWallText';
import type { SceneTexture, SceneTextureInput } from './types';

export const MAP_COLS = 8;
export const MAP_ROWS = 8;
export const MAP_CELLS = MAP_COLS * MAP_ROWS;
export const MAP_CELL_W = 256;
export const MAP_CELL_H = 128;
/** a word is squeezed / widened at most this much to fill its cell */
export const MAP_STRETCH = [0.5, 1.7] as const;

/** The word of every atlas cell. Pure. */
export function mapWords(plan: Pick<Plan, 'lyrics' | 'lines'> | null | undefined, seed: number): string[] {
  const tokens = wallTokens(plan);
  const pool = tokens.length ? tokens : FALLBACK_TOKENS.map((text) => ({ text, weight: 1 }));
  const total = pool.reduce((s, t) => s + t.weight, 0);
  const r = rng((seed ^ 0x3a9c0de) >>> 0);
  const draw = () => {
    let x = r() * total;
    for (const t of pool) { x -= t.weight; if (x <= 0) return t.text; }
    return pool[pool.length - 1].text;
  };
  const out: string[] = [];
  for (let i = 0; i < MAP_CELLS; i++) {
    let t = draw();
    for (let guard = 0; guard < 4 && pool.length > 2 && (t === out[i - 1] || t === out[i - MAP_COLS]); guard++) t = draw();
    out.push(t);
  }
  return out;
}

const atlas = new AtlasCache(3);
const INFO: [number, number, number, number] = [MAP_COLS, MAP_ROWS, MAP_CELL_W / MAP_CELL_H, 0];
const keyOf = (input: SceneTextureInput) => `${input.seed}|${mapWords(input.plan, input.seed).join(' ')}`;

export function prepareWordMap(input: SceneTextureInput): Promise<void> | null {
  if (typeof document === 'undefined') return null;
  const words = mapWords(input.plan, input.seed);
  return atlas.prepare(keyOf(input), MAP_COLS * MAP_CELL_W, MAP_ROWS * MAP_CELL_H, async (g) => {
    await Promise.race([wallFont(), new Promise((res) => setTimeout(res, 2500))]);
    const family = wallFontFamily() ?? WALL_FALLBACK_FAMILY;
    g.fillStyle = '#000';
    g.fillRect(0, 0, MAP_COLS * MAP_CELL_W, MAP_ROWS * MAP_CELL_H);
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'center';
    const px = MAP_CELL_H * 1.02;     // caps of the wall face ≈ 0.73 em: they fill ≈ 75 % of the cell
    g.font = `${family === WALL_FALLBACK_FAMILY ? 700 : 400} ${px}px ${family}`;
    let t0 = performance.now();
    for (let i = 0; i < words.length; i++) {
      const cx = (i % MAP_COLS + 0.5) * MAP_CELL_W;
      const cy = (Math.floor(i / MAP_COLS) + 0.5) * MAP_CELL_H;
      const w = Math.max(1, g.measureText(words[i]).width);
      const sx = Math.min(MAP_STRETCH[1], Math.max(MAP_STRETCH[0], (MAP_CELL_W * 0.9) / w));
      // a word too long even when squeezed shrinks as a whole
      const k = Math.min(1, (MAP_CELL_W * 0.9) / (w * sx));
      g.setTransform(sx * k, 0, 0, k, cx, cy + px * 0.365 * k);
      g.fillText(words[i], 0, 0);
      if (performance.now() - t0 > 4) { g.setTransform(1, 0, 0, 1, 0, 0); await nextFrame(); t0 = performance.now(); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  });
}

export function buildWordMapTexture(input: SceneTextureInput): SceneTexture | null {
  if (typeof document === 'undefined') return null;
  const done = prepareWordMap(input);
  return atlas.texture(keyOf(input), done, INFO);
}
