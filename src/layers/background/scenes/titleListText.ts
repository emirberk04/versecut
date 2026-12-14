// The poster of the title-list scene (package 11D): the song's names set as a tight, bold,
// left-aligned list — title, artist, album, each repeated, each group at its own size.
//   titleListRows (pure, tested)  one variant's rows: text, font px, baseline y — the three
//                                 groups in a seeded order, one big, one medium, one small, sized
//                                 so the widest row fills the width and the stack fills the height
//   atlas (browser)               VARIANTS variants in a 2 × 2 sheet; the scene shows one per
//                                 section and cuts to another at the section change
// Face: bold Arial (the face of the reference sleeve; always present on macOS), then Helvetica
// Neue. Arimo would be the bundled stand-in if a download is approved (docs §7) — not needed here.
import { songUpper } from '../../../core/text/language';
import { rng } from '../../../plan/seed';
import { AtlasCache } from './atlasCache';
import type { SceneTexture, SceneTextureInput } from './types';

export const VARIANTS = 4;
export const POSTER_PX = 1024;
/** the list uses this share of the poster's height; the rest is the cover thumbnail's strip */
export const LIST_SHARE = 0.72;
export const POSTER_MARGIN = 36;
const LEADING = 0.86;
const FAMILY = 'Arial, "Helvetica Neue", Helvetica, sans-serif';

export interface PosterRow { text: string; px: number; y: number }

const clean = (s: string) => songUpper(s.replace(/\s+/g, ' ').trim());

/** The distinct names of a track, list-ready (title first). Pure. */
export function posterNames(track: { title: string; artist: string; album: string } | null | undefined): string[] {
  if (!track) return [];
  const out: string[] = [];
  for (const raw of [track.title, track.artist, track.album]) {
    const t = clean(raw ?? '');
    // "Title - Single" style albums repeat the title: say it once
    if (t && !out.some((o) => o === t || t === `${o} - SINGLE` || t === `${o} - EP`)) out.push(t);
  }
  return out;
}

/**
 * Rows of variant `variant` (0..VARIANTS−1) for a w × h list area. `measure(text)` = width of the
 * text at 1 px font size. Pure, deterministic in (names, seed, variant).
 */
export function titleListRows(
  names: readonly string[], seed: number, variant: number, w: number, h: number, measure: (t: string) => number,
): PosterRow[] {
  if (!names.length) return [];
  const r = rng(((seed ^ 0x71e1157) + variant * 0x9e3779b1) >>> 0);
  // group order and which group is the big one differ per variant
  const order = names.map((_, i) => i).sort(() => r() - 0.5);
  // size first (the name runs the width of the poster, a short one stops at a cap), then as many
  // repeats as its share of the height holds: long names stack small and deep, short ones shout
  const shares = names.length === 1 ? [1] : names.length === 2 ? [0.66, 0.34] : [0.56, 0.28, 0.16];
  const widths = [1, 0.72, 0.5];
  const caps = [0.27, 0.12, 0.06];
  const GAP = 0.025;
  const room = h * (1 - GAP * (names.length - 1));
  const rows: PosterRow[] = [];
  let y = 0;
  order.forEach((ni, gi) => {
    const text = names[ni];
    const m = Math.max(1e-6, measure(text));
    const share = room * shares[gi];
    const px = Math.min((w * widths[gi] * (0.92 + 0.08 * r())) / m, h * caps[gi] * (0.9 + 0.1 * r()));
    const repeat = Math.max(1, Math.min(9, Math.floor(share / (px * LEADING))));
    for (let i = 0; i < repeat; i++) {
      y += px * LEADING;
      rows.push({ text, px, y });
    }
    y += h * GAP;
  });
  return rows;
}

const atlas = new AtlasCache(3);
const INFO: [number, number, number, number] = [2, 2, LIST_SHARE, 0];

const keyOf = (input: SceneTextureInput) => `${input.seed}|${posterNames(input.track).join('|')}`;

export function prepareTitleList(input: SceneTextureInput): Promise<void> | null {
  const names = posterNames(input.track);
  return atlas.prepare(keyOf(input), POSTER_PX * 2, POSTER_PX * 2, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, POSTER_PX * 2, POSTER_PX * 2);
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    const measure = (t: string) => { g.font = `700 100px ${FAMILY}`; return g.measureText(t).width / 100; };
    const w = POSTER_PX - 2 * POSTER_MARGIN;
    const h = POSTER_PX * LIST_SHARE - POSTER_MARGIN;
    for (let v = 0; v < VARIANTS; v++) {
      const ox = (v % 2) * POSTER_PX + POSTER_MARGIN;
      const oy = Math.floor(v / 2) * POSTER_PX + POSTER_MARGIN;
      for (const row of titleListRows(names, input.seed, v, w, h, measure)) {
        g.font = `700 ${row.px.toFixed(2)}px ${FAMILY}`;
        // cap height of Arial ≈ 0.716 em: rows sit on their baselines, tight
        g.fillText(row.text, ox, oy + row.y - row.px * (LEADING - 0.74));
      }
    }
  });
}

export function buildTitleListTexture(input: SceneTextureInput): SceneTexture | null {
  if (typeof document === 'undefined') return null;
  const done = prepareTitleList(input);
  return atlas.texture(keyOf(input), done, INFO);
}
