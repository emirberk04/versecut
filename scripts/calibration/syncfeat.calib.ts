// Automatic lyric sync: how well does a feature / correlation setting tell a song's own lyrics
// from another song's? No ground truth needed: the offsets of non-overlapping windows agree with
// each other when the lyrics belong to the audio, and scatter when they do not.
//   SYNC_DUMP_DIR=… LYRICS_CACHE_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts syncfeat --reporter=verbose --silent=false
import { it } from 'vitest';
import { VOCAL } from '../../src/core/audio/vocal';
import { buildExpected } from '../../src/core/sync/expected';
import { ObservedTrack, estimateLag } from '../../src/core/sync/lag';
import { listDumps, loadDump, lyricsFor, vocalOf } from './syncData';

const DIR = process.env.SYNC_DUMP_DIR ?? '';
const CACHE = process.env.LYRICS_CACHE_DIR ?? '';
const WIN = Number(process.env.FEAT_WIN ?? 20);

it.skipIf(!DIR || !CACHE)('feature discrimination', () => {
  const dumps = listDumps(DIR).map((d) => ({ d, dump: loadDump(d.path, d.name), ly: lyricsFor(CACHE, d.name) })).filter((x) => x.dump.frames.length > 60 * 60 && x.ly?.lyrics.synced);
  const V = VOCAL as unknown as Record<string, number>;
  const base = { ...V };
  const configs: [string, Record<string, number>, number][] = [
    ['base w.6', {}, 0.6], ['base w0', {}, 0], ['base w.3', {}, 0.3], ['base w1', {}, 1],
    ['hi3000', { HI_HZ: 3000 }, 0.6], ['lo400', { LO_HZ: 400 }, 0.6], ['sustain20', { SUSTAIN_SLOTS: 20 }, 0.6], ['sustain50', { SUSTAIN_SLOTS: 50 }, 0.6],
    ['gamma.33', { GAMMA: 0.33 }, 0.6], ['gamma1', { GAMMA: 1 }, 0.6], ['perc120', { PERC_HALF_HZ: 120 }, 0.6], ['perc300', { PERC_HALF_HZ: 300 }, 0.6],
  ];
  for (const [name, over, won] of configs) {
    Object.assign(V, base, over);
    const tracks = dumps.map((a) => { const s = vocalOf(a.dump); const t = new ObservedTrack(600); for (const x of s) t.add(x.pos, x.v); return { t, t0: s[0].pos, t1: s[s.length - 1].pos }; });
    const agree = (ai: number, bi: number) => {
      const b = dumps[bi].ly!;
      const exp = buildExpected(b.lyrics.lines, b.lyrics.wordSynced, b.duration);
      const offs: number[] = [];
      for (let to = tracks[ai].t0 + WIN; to <= tracks[ai].t1; to += WIN) {
        const r = estimateLag(tracks[ai].t, exp, { from: to - WIN, to, centre: 0, range: 2.5, onsetWeight: b.lyrics.wordSynced ? won : Math.min(won, 0.5) });
        if (r && r.vocalSec >= 6) offs.push(r.offset);
      }
      if (offs.length < 3) return null;
      let best = 0;
      for (const o of offs) best = Math.max(best, offs.filter((x) => Math.abs(x - o) <= 0.1).length);
      return best / offs.length;
    };
    const tw: number[] = []; const tl: number[] = []; const wr: number[] = [];
    const per: string[] = [];
    for (let i = 0; i < dumps.length; i++) for (let j = 0; j < dumps.length; j++) {
      const a = agree(i, j);
      if (a === null) continue;
      if (i === j) { (dumps[i].ly!.lyrics.wordSynced ? tw : tl).push(a); per.push(`${dumps[i].d.name.slice(0, 6)} ${a.toFixed(2)}`); } else wr.push(a);
    }
    const mean = (v: number[]) => (v.length ? v.reduce((x, y) => x + y, 0) / v.length : NaN);
    console.log(`${name.padEnd(10)} true word ${mean(tw).toFixed(2)} line ${mean(tl).toFixed(2)} · wrong ${mean(wr).toFixed(2)} (max ${Math.max(...wr).toFixed(2)}) · ${per.join(', ')}`);
  }
  Object.assign(V, base);
});
