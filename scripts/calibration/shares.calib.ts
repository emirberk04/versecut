// Scene and look shares over a song grid, with each song's own style kit (package 12C).
//   pnpm vitest run --config scripts/calibration/vitest.config.ts shares --reporter=verbose --silent=false
//   SHARES_SOLVE=1 … also solves SCENE_TRIM / LOOK_TRIM for the targets below and prints them.
// Needs no data. A grid song = genre × energy × valence × tempo × word rate, mode by valence;
// the kit is styleKitFor(genre, seed) as in PlanBuilder (no lyrics here).
import { it } from 'vitest';
import type { SongMood } from '../../src/core/types';
import { LOOK_TRIM, selectLook } from '../../src/layers/postfx/selectLook';
import { LOOK_IDS } from '../../src/layers/postfx/looks';
import { SCENE_IDS, type SceneId } from '../../src/layers/background/scenes';
import { SCENE_TRIM, selectScene } from '../../src/layers/background/selectScene';
import { styleKitFor, type StyleKit } from '../../src/plan/styleKit';

const GENRES = ['pop', 'pop', 'hiphop', 'hiphop', 'rock', 'rock', 'alternative', 'alternative', 'indie', 'electronic', 'dance', 'rnb',
  'kpop', 'folk', 'metal', 'soul', 'jazz', 'funk', 'country', 'ambient', 'soundtrack', 'singer-songwriter', 'latin', 'punk', ''];
// what the look table sees for a tag (Apple Music spelling)
const LOOK_TAG: Record<string, string> = { hiphop: 'hip-hop/rap', rnb: 'r&b/soul', kpop: 'k-pop', 'singer-songwriter': 'singer/songwriter' };
interface Song { mood: SongMood; seed: number; wps: number; kit: StyleKit }
const songs: Song[] = [];
let seed = 1;
for (const g of GENRES) for (let e = 0.1; e < 1; e += 0.1) for (const v of [-0.7, -0.35, 0, 0.35, 0.7]) {
  for (const [tempo, wps] of [[78, 1.4], [96, 3.6], [112, 2.1], [126, 2.4]]) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    songs.push({
      seed, wps, kit: styleKitFor({ genre: g || null, lines: [], seed }),
      mood: { energy: e, valence: v, tempo, mode: v + ((seed >>> 8) % 100) / 100 - 0.5 > 0 ? 'major' : 'minor', genres: g ? [g] : [], motifs: [], confidence: 1, locked: true } as unknown as SongMood,
    });
  }
}
const shares = (pick: (s: Song) => string) => {
  const out: Record<string, number> = {};
  for (const s of songs) { const id = pick(s); out[id] = (out[id] ?? 0) + 1 / songs.length; }
  return out;
};
const scene = (kit: boolean) => shares((s) => selectScene(s.mood, s.seed, { wordRate: s.wps, kit: kit ? s.kit : null }).id);
const look = (kit: boolean) => shares((s) => selectLook({ ...s.mood, genres: s.mood.genres.map((g) => LOOK_TAG[g] ?? g) }, s.seed, undefined, kit ? s.kit : null).id);
const show = (a: Record<string, number>, b: Record<string, number>) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  .sort((x, y) => (b[y] ?? 0) - (b[x] ?? 0)).map((k) => `${k.padEnd(22)} ${(100 * (a[k] ?? 0)).toFixed(1).padStart(5)} ${(100 * (b[k] ?? 0)).toFixed(1).padStart(5)}`).join('\n');

function solve(trim: Record<string, number | undefined>, ids: readonly string[], run: () => Record<string, number>, lo: number, hi: number, cap: number) {
  for (let i = 0; i < 40; i++) {
    const s = run();
    for (const id of ids) {
      const x = Math.max(s[id] ?? 0, 0.002);
      const want = Math.min(hi, Math.max(lo, x));
      trim[id] = Math.max(-cap, Math.min(cap, (trim[id] ?? 0) + 0.12 * Math.log(want / x)));
    }
  }
  for (const id of ids) trim[id] = Math.round((trim[id] ?? 0) * 20) / 20;
}

it('shares', () => {
  console.log(`songs ${songs.length}   (no kit %, with kit %)\nSCENES\n${show(scene(false), scene(true))}\n\nLOOKS\n${show(look(false), look(true))}`);
  if (!process.env.SHARES_SOLVE) return;
  solve(SCENE_TRIM as Record<string, number>, SCENE_IDS as readonly SceneId[], () => scene(true), 0.018, 0.08, 0.5);
  solve(LOOK_TRIM as Record<string, number>, LOOK_IDS, () => look(true), 0.02, 0.16, 0.5);
  const nz = (t: object) => JSON.stringify(Object.fromEntries(Object.entries(t).filter(([, v]) => v !== 0)));
  console.log(`SOLVED\n${nz(SCENE_TRIM)}\n${nz(LOOK_TRIM)}\n${show(scene(false), scene(true))}\n\n${show(look(false), look(true))}`);
});
