// Text for the type-wall scene: which lyric tokens make the wall (pure, tested) and the
// Canvas2D atlas the shader scrolls (browser only).
//
// Tokens: the song's own words, uppercased, without stopwords; each line's hero word weighs 3,
// hook words (≥ 3 occurrences in the song) 2, the rest 1. Without lyrics: abstract symbols and
// numbers (test-pattern spirit). Rows are filled with a seeded weighted draw and justified to
// the full atlas width, so every row tiles seamlessly when it scrolls.
// Atlas: ATLAS_ROWS rows of ATLAS_ROW_PX, white on black; R = filled glyphs, G = outlined
// glyphs (the shader picks one per screen row). Font: the first condensed display font of
// src/data/fonts.json loaded as a FontFace (uppercase, poster-like); until it has loaded a
// condensed system grotesk stands in, and the scene asks to be rebuilt (SceneTexture.ready).
import { songUpper } from '../../../core/text/language';
import type { Plan } from '../../../core/types';
import { rng } from '../../../plan/seed';
import { isStopword, normalizeWord } from '../../../plan/stopwords';
import { FONTS } from '../../text/fonts';
import type { SceneTexture, SceneTextureInput } from './types';

export const ATLAS_SIZE = 2048;
export const ATLAS_ROWS = 32;
export const ATLAS_ROW_PX = ATLAS_SIZE / ATLAS_ROWS;
const FONT_PX = Math.round(ATLAS_ROW_PX * 0.74);

export interface WallToken {
  text: string;
  weight: number;
}

/** abstract stand-ins when there are no lyrics */
export const FALLBACK_TOKENS: readonly string[] = [
  '00', '01', '10', '11', '404', '128', '0.5', '1/4', '+', '×', '—', '//', '∆', '○', '■', '▲', '§', '∞', '#', '%',
];

const clean = (w: string) => songUpper(w).replace(/[^\p{L}\p{N}'&$]+/gu, '').replace(/^'+|'+$/g, '');

/** Weighted lyric tokens of a plan (empty without words). Pure. */
export function wallTokens(plan: Pick<Plan, 'lyrics' | 'lines'> | null | undefined): WallToken[] {
  if (!plan) return [];
  const count = new Map<string, number>();
  const shown = new Map<string, string>();
  for (const l of plan.lyrics.lines) {
    for (const w of l.words.length ? l.words.map((x) => x.text) : l.text.split(/\s+/)) {
      const n = normalizeWord(w);
      const c = clean(w);
      if (!n || !c || isStopword(n)) continue;
      count.set(n, (count.get(n) ?? 0) + 1);
      if (!shown.has(n)) shown.set(n, c);
    }
  }
  const heroes = new Set<string>();
  for (const pl of plan.lines) {
    const line = plan.lyrics.lines[pl.lineIndex];
    const w = line?.words[pl.heroWordIndex];
    if (w) heroes.add(normalizeWord(w.text));
  }
  const out: WallToken[] = [];
  for (const [n, c] of count) {
    const text = shown.get(n)!;
    out.push({ text, weight: heroes.has(n) ? 3 : c >= 3 ? 2 : 1 });
  }
  // stable order (the draw is seeded; Map order follows the lyrics, keep that)
  return out;
}

/**
 * Rows of tokens (seeded weighted draw), each just long enough to cover `width` with
 * `gap` between tokens; returns per row the tokens and the x of each (justified so the row
 * period is exactly `width`). Pure: `measure` gives a token's width.
 */
export function wallRows(
  tokens: readonly WallToken[], seed: number, rows: number, width: number, gap: number, measure: (t: string) => number,
): { text: string; x: number }[][] {
  const pool = tokens.length ? tokens : FALLBACK_TOKENS.map((text) => ({ text, weight: 1 }));
  const total = pool.reduce((s, t) => s + t.weight, 0);
  const r = rng((seed ^ 0x7e11) >>> 0);
  const draw = () => {
    let x = r() * total;
    for (const t of pool) { x -= t.weight; if (x <= 0) return t.text; }
    return pool[pool.length - 1].text;
  };
  const out: { text: string; x: number }[][] = [];
  for (let i = 0; i < rows; i++) {
    const items: { text: string; w: number }[] = [];
    let used = 0;
    for (let guard = 0; guard < 200; guard++) {
      let t = draw();
      if (items.length && items[items.length - 1].text === t && pool.length > 1) t = draw();
      const w = measure(t);
      if (items.length && used + gap + w > width) break;
      items.push({ text: t, w });
      used += w + gap;
      if (used >= width) break;
    }
    // justify: spread the left-over space over the gaps (row period = width exactly)
    const content = items.reduce((s, it) => s + it.w, 0);
    const g = items.length ? Math.max(gap * 0.5, (width - content) / items.length) : gap;
    let x = r() * g * 0.5;
    out.push(items.map((it) => { const at = x; x += it.w + g; return { text: it.text, x: at }; }));
  }
  return out;
}

// ---- font (browser) ----------------------------------------------------------------------

const FALLBACK_FAMILY = '"Helvetica Neue", "Arial Narrow", Arial, sans-serif';
/** the atlas waits this long for the web font before drawing with the system grotesk */
const FONT_WAIT_MS = 2500;
let fontFamily: string | null = null;
let fontLoad: Promise<unknown> | null = null;

/** the condensed wall face once loaded, else null (word-map shares it) */
export const wallFontFamily = (): string | null => fontFamily;
export const WALL_FALLBACK_FAMILY = '"Helvetica Neue", "Arial Narrow", Arial, sans-serif';

/** Starts loading the wall font (once) and resolves when it is usable or has failed. */
export function wallFont(): Promise<unknown> {
  if (fontFamily) return Promise.resolve();
  if (!fontLoad && typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
    const entry = FONTS.find((f) => f.tags.includes('condensed'));
    if (entry) {
      const face = new FontFace('MV Type Wall', `url(${entry.url})`);
      fontLoad = face.load().then((f) => {
        document.fonts.add(f);
        fontFamily = '"MV Type Wall"';
      }).catch((e) => {
        console.warn('[background] type-wall font failed, using a system grotesk:', e);
        fontFamily = FALLBACK_FAMILY;
      });
    } else {
      fontFamily = FALLBACK_FAMILY;
    }
  }
  return fontLoad ?? Promise.resolve();
}

// ---- atlas (browser) -----------------------------------------------------------------------
// Drawing 2048² of filled + stroked type and uploading it used to happen inside one frame when
// the scene was created (mood lock) and again when the font arrived: a ~0.6 s freeze in the
// real app (song log `hitch`). Now the atlas is prepared when the plan arrives (song start),
// drawn in ≤ SLICE_MS slices across frames, turned into an ImageBitmap off the main thread,
// cached per (words, seed) — a re-plan with the same words reuses it — and the scene shows
// black until it is ready (it is fading in from 0 at that point anyway).

/** main-thread budget per drawing slice */
const SLICE_MS = 4;
const CACHE_MAX = 3;

interface AtlasEntry {
  /** ready to sample (ImageBitmap uploads without a GPU canvas readback) */
  image: TexImageSource | null;
  /** the image is already flipped (ImageBitmap with imageOrientation 'flipY') */
  flipped: boolean;
  done: Promise<void>;
}

const cache = new Map<string, AtlasEntry>();
const BLANK_INFO: [number, number, number, number] = [ATLAS_ROWS, ATLAS_SIZE / ATLAS_ROW_PX, 0, 0];

function atlasKey(input: SceneTextureInput): { key: string; tokens: WallToken[] } {
  const tokens = wallTokens(input.plan);
  return { key: `${input.seed}|${tokens.map((t) => `${t.text}*${t.weight}`).join(' ')}`, tokens };
}

const nextFrame = () => new Promise<void>((r) => {
  if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => r());
  else setTimeout(r, 16);
});

async function drawAtlas(tokens: WallToken[], seed: number, entry: AtlasEntry): Promise<void> {
  await Promise.race([wallFont(), new Promise((r) => setTimeout(r, FONT_WAIT_MS))]);
  const family = fontFamily ?? FALLBACK_FAMILY;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const g = canvas.getContext('2d');
  if (!g) return;
  const condensed = family !== FALLBACK_FAMILY;
  g.fillStyle = '#000';
  g.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  g.font = `${condensed ? 400 : 700} ${FONT_PX}px ${family}`;
  g.textBaseline = 'middle';
  // the system fallback is not condensed: squeeze it a little horizontally
  const squeeze = condensed ? 1 : 0.8;
  const measure = (t: string) => g.measureText(t).width * squeeze;
  const rows = wallRows(tokens, seed, ATLAS_ROWS, ATLAS_SIZE, FONT_PX * 0.45, measure);
  g.globalCompositeOperation = 'lighter';
  g.lineWidth = Math.max(1.5, FONT_PX * 0.035);
  g.fillStyle = '#f00';
  g.strokeStyle = '#0f0';
  let sliceStart = performance.now();
  for (let i = 0; i < rows.length; i++) {
    const y = (i + 0.5) * ATLAS_ROW_PX;
    for (const { text, x } of rows[i]) {
      // draw twice across the seam so the row tiles (x wraps at ATLAS_SIZE)
      for (const dx of [0, -ATLAS_SIZE]) {
        g.setTransform(squeeze, 0, 0, 1, x + dx, y);
        g.fillText(text, 0, 0);
        g.strokeText(text, 0, 0);
      }
    }
    if (performance.now() - sliceStart > SLICE_MS) {
      await nextFrame();
      sliceStart = performance.now();
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  let image: TexImageSource = canvas;
  let flipped = false;
  if (typeof createImageBitmap !== 'undefined') {
    try {
      image = await createImageBitmap(canvas, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
      flipped = true;
    } catch { /* keep the canvas */ }
  }
  entry.image = image;
  entry.flipped = flipped;
}

/** Start building the atlas of a song (cheap to call again; cached per words + seed). */
export function prepareTypeWall(input: SceneTextureInput): Promise<void> | null {
  if (typeof document === 'undefined') return null;
  const { key, tokens } = atlasKey(input);
  let entry = cache.get(key);
  if (!entry) {
    entry = { image: null, flipped: false, done: Promise.resolve() };
    const e = entry;
    e.done = drawAtlas(tokens, input.seed, e).catch((err) => console.warn('[background] type-wall atlas failed:', err));
    cache.set(key, e);
    while (cache.size > CACHE_MAX) {
      const [oldKey, old] = cache.entries().next().value as [string, AtlasEntry];
      if (old.image && 'close' in old.image) (old.image as ImageBitmap).close();
      cache.delete(oldKey);
    }
  }
  return entry.done;
}

/** The atlas texture of a song (null outside the browser); black + `ready` while it is being drawn. */
export function buildTypeWallTexture(input: SceneTextureInput): SceneTexture | null {
  if (typeof document === 'undefined') return null;
  const done = prepareTypeWall(input);
  const entry = cache.get(atlasKey(input).key);
  if (entry?.image) return { image: entry.image, info: BLANK_INFO, flipY: !entry.flipped, shared: true };
  return done ? { image: null, info: BLANK_INFO, ready: done } : null;
}
