// Automatic lyric sync: sweep of the agreement thresholds (AUTO_SYNC) over the `&syncdump` songs.
// Per setting: which songs lock on their own lyrics (natural | +0.8 s injected) and how many
// wrong-lyrics pairings "agree" (false corrections). Same environment as sync.calib.ts:
//   SYNC_DUMP_DIR=… LYRICS_CACHE_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts syncsweep --reporter=verbose --silent=false
import { it } from 'vitest';
import { AutoSync, AUTO_SYNC } from '../../src/core/sync/AutoSync';
import { listDumps, loadDump, lyricsFor, vocalOf } from './syncData';
const DIR = process.env.SYNC_DUMP_DIR ?? '';
const CACHE = process.env.LYRICS_CACHE_DIR ?? '';
it.skipIf(!DIR)('sweep', () => {
  const dumps = listDumps(DIR).map((d) => ({ d, samples: vocalOf(loadDump(d.path, d.name)), ly: lyricsFor(CACHE, d.name) })).filter((x) => x.samples.length > 50 * 40);
  const run = (a: typeof dumps[number], b: typeof dumps[number], inj: number) => {
    const sync = new AutoSync('auto');
    sync.setLyrics(b.ly!.lyrics.lines, b.ly!.lyrics.wordSynced, b.ly!.duration);
    let prev = a.samples[0].pos; let first = ''; const t0 = prev;
    for (const s of a.samples) {
      sync.observe(s.pos, s.v);
      sync.update({ position: s.pos, playing: true, userOffset: inj, breath: true, dt: Math.max(0, Math.min(0.1, s.pos - prev)) });
      prev = s.pos;
      if (!first && sync.state.agreed !== null) first = `${(s.pos - t0).toFixed(0)}s→${sync.state.agreed.toFixed(2)}`;
    }
    return first;
  };
  const M = AUTO_SYNC as unknown as Record<string, number>;
  for (const [z, ratio, fmin, indep] of [[4, 1.5, 4, 3], [4.5, 1.5, 4, 3], [4, 1.7, 4, 3], [4, 1.5, 5, 3], [4.5, 1.7, 5, 3], [5, 2, 5, 3], [4, 1.5, 4, 4], [99, 1.5, 4, 3]]) {
    M.STRONG_Z = z; M.STRONG_RATIO = ratio; M.FAST_MIN = fmin; M.INDEPENDENT_N = indep;
    const trues: string[] = []; let falses = 0; const fl: string[] = [];
    for (const a of dumps) for (const b of dumps) {
      if (!b.ly?.lyrics.synced) continue;
      if (a === b) { const r = [run(a, b, 0), run(a, b, 0.8)]; if (r[0] || r[1]) trues.push(`${a.d.name.slice(0, 10)} [${r.join(' | ')}]`); }
      else { const r = run(a, b, 0); if (r) { falses++; fl.push(`${a.d.name.slice(0, 8)}×${b.d.name.slice(0, 8)} ${r}`); } }
    }
    console.log(`z${z} ratio${ratio} fastMin${fmin} indep${indep}: TRUE ${trues.join('; ') || 'none'} · FALSE ${falses} ${fl.join('; ')}`);
  }
});
