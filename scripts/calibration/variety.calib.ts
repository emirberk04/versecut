// Variety audit: what hundreds of songs would actually look like.
//   LYRICS_CACHE_DIR="$HOME/Library/Caches/com.emir.sarkigorsel/lyrics" \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts variety --reporter=verbose --silent=false
//
// Every cached synced song is planned under a few assumed genres with a simulated mood (the cache
// carries neither), then the picks of every layer are counted: what wins, what is never seen, and
// how alike two songs are. Prints ids and numbers only, never lyric text.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { buildLines } from '../../src/core/lyrics/LyricsService';
import { parseLrc } from '../../src/core/lyrics/lrc';
import { parseLyricsFile, wordSyncAgreesWithLrc } from '../../src/core/lyrics/lyricsfile';
import { splitLineIntoWords } from '../../src/core/timing/wordTiming';
import type { LyricsResult, SongMood } from '../../src/core/types';
import { buildCameraSchedule, cameraStyleFor, cameraStyleIdFor } from '../../src/director/cameraCues';
import { SCENE_IDS } from '../../src/layers/background/scenes';
import { lyricWordRate, selectScene } from '../../src/layers/background/selectScene';
import { listCameraMoves } from '../../src/layers/camera/moves';
import { DOODLE_IDS } from '../../src/layers/decor/doodles';
import { buildDecorSchedule } from '../../src/layers/decor/schedule';
import { LOOK_IDS } from '../../src/layers/postfx/looks';
import { selectLook } from '../../src/layers/postfx/selectLook';
import { listEntrances } from '../../src/layers/text/entrances';
import { listLayouts } from '../../src/layers/text/layouts';
import { listTransitions } from '../../src/layers/text/transitions';
import { TYPE_SYSTEMS as SYSTEMS, chooseTypeSystem } from '../../src/layers/text/typeSystem';
import { lyricMotifs, lyricValence, normalizeGenres } from '../../src/plan/mood';
import { buildPlan, mixSeed } from '../../src/plan/PlanBuilder';
import { rng, songSeed } from '../../src/plan/seed';

const DIR = process.env.LYRICS_CACHE_DIR ?? '';
const GENRES: [string, number][] = [['Pop', 0.65], ['Hip-Hop/Rap', 0.7], ['Rock', 0.75], ['Alternative', 0.5], ['R&B/Soul', 0.4], ['Electronic', 0.8], ['Singer/Songwriter', 0.25], ['Metal', 0.9]];
const PER_SONG = 4;

interface CacheRec { syncedLyrics?: string | null; lyricsfile?: string | null; hasWordSync?: boolean }
function toLyrics(r: CacheRec, duration: number): LyricsResult | null {
  let wl = r.hasWordSync && r.lyricsfile ? parseLyricsFile(r.lyricsfile) : null;
  if (wl && r.syncedLyrics && !wordSyncAgreesWithLrc(wl, parseLrc(r.syncedLyrics))) wl = null;
  if (!r.syncedLyrics && !wl) return null;
  const res: LyricsResult = { source: 'cache', synced: true, wordSynced: !!wl, instrumental: false, lines: buildLines(wl ?? r.syncedLyrics!, duration) };
  if (!res.wordSynced) for (const l of res.lines) l.words = splitLineIntoWords(l);
  return res;
}

class Count {
  uses = new Map<string, number>(); songs = new Map<string, number>(); n = 0; nSongs = 0;
  add(ids: string[]) {
    this.nSongs++;
    for (const id of ids) { this.uses.set(id, (this.uses.get(id) ?? 0) + 1); this.n++; }
    for (const id of new Set(ids)) this.songs.set(id, (this.songs.get(id) ?? 0) + 1);
  }
  report(title: string, all: readonly string[]): string {
    const ids = [...new Set([...all, ...this.uses.keys()])].sort((a, b) => (this.uses.get(b) ?? 0) - (this.uses.get(a) ?? 0));
    const never = ids.filter((id) => !this.uses.get(id));
    let eff = 0;
    for (const v of this.uses.values()) { const p = v / this.n; eff -= p * Math.log(p); }
    return `\n${title}: ${ids.length - never.length}/${ids.length} used · effective variety ${Math.exp(eff).toFixed(1)} · ${(this.n / this.nSongs).toFixed(1)} per song\n  `
      + ids.filter((id) => this.uses.get(id)).map((id) => `${id} ${(100 * this.uses.get(id)! / this.n).toFixed(1)}% (${(100 * (this.songs.get(id) ?? 0) / this.nSongs).toFixed(0)}% of songs)`).join(' · ')
      + (never.length ? `\n  NEVER: ${never.join(', ')}` : '');
  }
}

it.skipIf(!DIR || !existsSync(DIR))('variety over the cached songs', () => {
  const registry = { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() };
  const big = new Set(listEntrances().filter((e) => e.isBig).map((e) => e.id));
  const c = { scene: new Count(), look: new Count(), type: new Count(), camStyle: new Count(), cam: new Count(), mode: new Count(), entrance: new Count(), hero: new Count(), layout: new Count(), transition: new Count(), decor: new Count(), doodle: new Count(), kit: new Count() };
  const sigs: { key: string; slots: string[]; bag: Map<string, number> }[] = [];
  const perSong: number[][] = [];
  const byGenre = new Map<string, { n: number; scene: Map<string, number>; look: Map<string, number> }>();
  const seen = new Set<string>();
  for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json'))) {
    let artist = '', title = '', dur = 0, rec: CacheRec | null = null;
    try {
      const e = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as { key: string; value: string };
      rec = (JSON.parse(e.value) as { record: CacheRec | null }).record;
      const p = e.key.replace(/^lrc:/, '').split('|');
      artist = p[0]; title = p[1]; dur = Number(p[3]) || 0;
    } catch { continue; }
    if (!rec || seen.has(`${artist}|${title}`)) continue;
    const lyrics = toLyrics(rec, dur);
    if (!lyrics || lyrics.lines.length < 8) continue;
    seen.add(`${artist}|${title}`);
    const seed = songSeed(artist, title);
    const r = rng(mixSeed(seed, 77));
    const start = Math.floor(r() * GENRES.length);
    for (let g = 0; g < PER_SONG; g++) {
      const [genre, e0] = GENRES[(start + g * 3) % GENRES.length];
      const plan = buildPlan({ lyrics, seed, genre, title, registry });
      const lv = lyricValence(lyrics.lines);
      const energy = Math.min(0.97, Math.max(0.08, e0 + (r() - 0.5) * 0.36));
      const valence = Math.max(-1, Math.min(1, lv.valence * 0.5 + (r() - 0.5) * 0.9));
      const mood = { energy, valence, tempo: 70 + energy * 70 + (r() - 0.5) * 30, mode: r() < 0.5 + valence * 0.3 ? 'major' : 'minor', genres: normalizeGenres(genre), motifs: lyricMotifs(lyrics.lines), confidence: 1, locked: true } as SongMood;
      const kit = plan.styleKit ?? null;
      const scene = selectScene(mood, seed, { wordRate: lyricWordRate(plan), kit }).id;
      const look = selectLook(mood, seed, undefined, kit).id;
      const bg = byGenre.get(genre) ?? { n: 0, scene: new Map(), look: new Map() };
      byGenre.set(genre, bg); bg.n++;
      bg.scene.set(scene, (bg.scene.get(scene) ?? 0) + 1); bg.look.set(look, (bg.look.get(look) ?? 0) + 1);
      const { system } = chooseTypeSystem({ lyricsText: lyrics.lines.map((l) => l.text).join('\n'), kit, random: rng(mixSeed(seed, 0xf0)) });
      const camId = cameraStyleIdFor(mood, null, seed, kit);
      const textLines = lyrics.lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);
      const sched = buildCameraSchedule({ plan, textLines, beatSec: 60 / mood.tempo!, beatLocked: true, style: cameraStyleFor(mood, null, seed, kit), heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: (id) => big.has(id), kit });
      const decor = buildDecorSchedule(plan).flat();
      const lines = textLines.map((i) => plan.lines[i]);
      const ent = lines.map((l) => l.entrance.id), hero = lines.map((l) => l.heroEntrance.id), lay = lines.map((l) => l.layoutId);
      const tr = lines.map((l) => l.transitionIn?.id ?? '').filter(Boolean);
      const cam = sched.cues.map((q) => q.id as string);
      const dk = decor.map((d) => d.kind as string), dd = decor.map((d) => (d as { doodle?: string }).doodle ?? '').filter(Boolean);
      c.scene.add([scene]); c.look.add([look]); c.type.add([system.id]); c.camStyle.add([camId]); c.kit.add([kit?.primary ?? '-']);
      c.cam.add(cam); c.mode.add(sched.lines.map((l) => l.mode)); c.entrance.add(ent); c.hero.add(hero); c.layout.add(lay); c.transition.add(tr); c.decor.add(dk); c.doodle.add(dd);
      perSong.push([new Set(ent).size, new Set(hero).size, new Set(lay).size, new Set(tr).size, new Set(cam).size, new Set(dd).size, tr.length / lines.length, decor.length / lines.length]);
      const bag = new Map<string, number>();
      for (const id of [...hero.map((x) => `h:${x}`), ...ent.map((x) => `e:${x}`), ...lay.map((x) => `l:${x}`), ...tr.map((x) => `t:${x}`), ...cam.map((x) => `c:${x}`), ...dd.map((x) => `d:${x}`)]) bag.set(id, (bag.get(id) ?? 0) + 1);
      sigs.push({ key: `${artist}|${title}`, slots: [scene, look, system.id, camId, kit?.primary ?? '-'], bag });
    }
  }
  const out = [`songs ${seen.size} × ${PER_SONG} moods = ${sigs.length} plans`];
  out.push(c.kit.report('KIT', []), c.scene.report('SCENE', SCENE_IDS), c.look.report('LOOK', LOOK_IDS), c.type.report('TYPE SYSTEM', SYSTEMS.map((s) => s.id)),
    c.camStyle.report('CAMERA LANGUAGE', []), c.cam.report('CAMERA MOVE', listCameraMoves().map((m) => m.id)), c.mode.report('CAMERA MODE', []),
    c.entrance.report('ENTRANCE', listEntrances().map((e) => e.id)), c.hero.report('HERO ENTRANCE', listEntrances().map((e) => e.id)),
    c.layout.report('LAYOUT', listLayouts().map((l) => l.id)), c.transition.report('TRANSITION', listTransitions().map((t) => t.id)),
    c.decor.report('DECOR KIND', []), c.doodle.report('DOODLE', DOODLE_IDS));
  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${(100 * v / n).toFixed(0)}%`).join(', ');
  out.push(`\nWITHIN A GENRE\n${[...byGenre].map(([g, b]) => `  ${g.padEnd(18)} scenes: ${top(b.scene, b.n)}   looks: ${top(b.look, b.n)}`).join('\n')}`);
  const med = (i: number) => perSong.map((p) => p[i]).sort((a, b) => a - b)[perSong.length >> 1];
  out.push(`\nPER SONG (median distinct): entrances ${med(0)} · hero entrances ${med(1)} · layouts ${med(2)} · transitions ${med(3)} · camera moves ${med(4)} · doodles ${med(5)} · lines with a transition ${(100 * med(6)).toFixed(0)}% · decor per line ${med(7).toFixed(2)}`);
  // likeness of two different songs
  const hist = [0, 0, 0, 0, 0, 0]; const cos: number[] = [];
  const pick = rng(5);
  for (let k = 0; k < 60000; k++) {
    const a = sigs[Math.floor(pick() * sigs.length)], b = sigs[Math.floor(pick() * sigs.length)];
    if (a.key === b.key) continue;
    hist[a.slots.filter((s, i) => s === b.slots[i]).length]++;
    let ab = 0, aa = 0, bb = 0;
    for (const v of a.bag.values()) aa += v * v;
    for (const [id, v] of b.bag) { bb += v * v; ab += v * (a.bag.get(id) ?? 0); }
    cos.push(ab / Math.sqrt(aa * bb || 1));
  }
  const n = hist.reduce((x, y) => x + y, 0); cos.sort((x, y) => x - y);
  out.push(`\nTWO SONGS share n of 5 identity slots (scene, look, type, camera language, kit): ${hist.map((h, i) => `${i}: ${(100 * h / n).toFixed(1)}%`).join(' · ')}`);
  out.push(`move-mix likeness (cosine): median ${cos[cos.length >> 1].toFixed(2)} · p90 ${cos[Math.floor(cos.length * 0.9)].toFixed(2)}`);
  console.log(out.join('\n'));
}, 600000);
