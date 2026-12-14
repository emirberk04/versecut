// Automatic lyric sync on songs heard live (numbers only; no lyric text is printed):
//   SYNC_DUMP_DIR="$HOME/Library/Application Support/com.emir.sarkigorsel/test-logs" \
//   LYRICS_CACHE_DIR="$HOME/Library/Caches/com.emir.sarkigorsel/lyrics" [SYNC_SONGS=<regex>] \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts sync --reporter=verbose --silent=false
// Dumps come from the app started with `&syncdump` (src/debug/syncDump.ts).
import { it } from 'vitest';
import { buildExpected } from '../../src/core/sync/expected';
import { ObservedTrack, estimateLag } from '../../src/core/sync/lag';
import { listDumps, loadDump, lyricsFor, vocalOf } from './syncData';

const DIR = process.env.SYNC_DUMP_DIR ?? '';
const CACHE = process.env.LYRICS_CACHE_DIR ?? '';
const SONGS = process.env.SYNC_SONGS ? new RegExp(process.env.SYNC_SONGS, 'i') : undefined;
const WIN = Number(process.env.SYNC_WIN ?? 24);
const STEP = Number(process.env.SYNC_STEP ?? 6);
const WON = Number(process.env.SYNC_WON ?? 0.6);
const RANGE = Number(process.env.SYNC_RANGE ?? 2.5);

it.skipIf(!DIR || !CACHE)('lag per window of the dumped songs', () => {
  for (const d of listDumps(DIR, SONGS)) {
    const dump = loadDump(d.path, d.name);
    const ly = lyricsFor(CACHE, d.name);
    if (!ly || !ly.lyrics.synced) { console.log(`${d.name}: no synced lyrics in the cache`); continue; }
    const samples = vocalOf(dump);
    const track = new ObservedTrack(ly.duration);
    for (const s of samples) track.add(s.pos, s.v);
    const exp = buildExpected(ly.lyrics.lines, ly.lyrics.wordSynced, ly.duration);
    const t0 = dump.frames[0]?.t ?? 0;
    const t1 = dump.frames[dump.frames.length - 1]?.t ?? 0;
    console.log(`\n== ${d.name} · ${ly.lyrics.wordSynced ? 'word' : 'line'}-synced · ${ly.lyrics.lines.length} lines · heard ${t0.toFixed(0)}–${t1.toFixed(0)} s`);
    console.log('  window        offset  score second floor     z  width vocal on');
    for (let to = t0 + WIN; to <= t1; to += STEP) {
      const r = estimateLag(track, exp, { from: to - WIN, to, centre: 0, range: RANGE, onsetWeight: WON });
      if (!r) continue;
      console.log(`  ${(to - WIN).toFixed(0).padStart(4)}–${to.toFixed(0).padEnd(4)}  ${(r.offset >= 0 ? '+' : '') + r.offset.toFixed(3)}  ${r.score.toFixed(3)} ${r.second.toFixed(3)} ${r.floor.toFixed(3)} ${r.z.toFixed(1).padStart(5)}  ${r.width.toFixed(2)}  ${r.vocalSec.toFixed(1).padStart(4)} ${String(r.onsets).padStart(3)}`);
    }
  }
});

// ---- the controller on the same dumps: natural offset, and recovery of injected offsets ----------
import { AutoSync } from '../../src/core/sync/AutoSync';
import type { LyricLine } from '../../src/core/types';

const INJECT = (process.env.SYNC_INJECT ?? '0,0.8,-0.6').split(',').map(Number);

function onScreen(lines: readonly LyricLine[], t: number): boolean {
  for (const l of lines) {
    if (t < l.start) return false;
    const end = l.words.length ? Math.min(l.end, l.words[l.words.length - 1].end + 0.5) : l.end;
    if (t < end) return true;
  }
  return false;
}

it.skipIf(!DIR || !CACHE)('controller: natural offset and recovery of injected offsets', () => {
  for (const d of listDumps(DIR, SONGS)) {
    const dump = loadDump(d.path, d.name);
    const ly = lyricsFor(CACHE, d.name);
    if (!ly || !ly.lyrics.synced) continue;
    const samples = vocalOf(dump);
    if (!samples.length) continue;
    console.log(`\n== ${d.name} · ${ly.lyrics.wordSynced ? 'word' : 'line'}-synced · heard ${samples[0].pos.toFixed(0)}–${samples[samples.length - 1].pos.toFixed(0)} s`);
    for (const inj of INJECT) {
      const sync = new AutoSync('auto');
      sync.setLyrics(ly.lyrics.lines, ly.lyrics.wordSynced, ly.duration);
      const moves: string[] = [];
      let goal = 0;
      let usable = 0;
      let total = 0;
      let firstAgreed = NaN;
      const start = samples[0].pos;
      let prev = start;
      for (const s of samples) {
        sync.observe(s.pos, s.v);
        const applied = sync.update({ position: s.pos, playing: true, userOffset: inj, breath: !onScreen(ly.lyrics.lines, s.pos + inj + sync.state.applied), dt: Math.max(0, Math.min(0.1, s.pos - prev)) });
        prev = s.pos;
        for (const e of sync.takeEstimates()) { if (e.wide) continue; total++; if (e.usable) usable++; }
        const st = sync.state;
        if (st.agreed !== null && Number.isNaN(firstAgreed)) firstAgreed = s.pos - start;
        if (st.goal !== goal) { goal = st.goal; moves.push(`${(s.pos - start).toFixed(0)}s→${(goal >= 0 ? '+' : '') + goal.toFixed(2)}`); }
        void applied;
      }
      const st = sync.state;
      console.log(`  inject ${(inj >= 0 ? '+' : '') + inj.toFixed(1)}: total ${(inj + st.applied >= 0 ? '+' : '') + (inj + st.applied).toFixed(3)} · applied ${st.applied.toFixed(3)} · first agreement after ${Number.isNaN(firstAgreed) ? '—' : firstAgreed.toFixed(0) + ' s'} · usable ${usable}/${total} · conf ${st.confidence.toFixed(2)} · ${st.status} · moves ${moves.join(' ') || 'none'}`);
    }
  }
});

// ---- negative control: every dump against the lyrics of every OTHER song -------------------------
// Real music that has nothing to do with the lyric timing must never produce a correction. This is
// the false-correction rate that matters (an instrumental with lyrics loaded behaves the same).
it.skipIf(!DIR || !CACHE)('controller: wrong lyrics must not lock', () => {
  const dumps = listDumps(DIR, SONGS).map((d) => ({ d, dump: loadDump(d.path, d.name), ly: lyricsFor(CACHE, d.name) }));
  let pairs = 0;
  let locked = 0;
  let minutes = 0;
  for (const a of dumps) {
    const samples = vocalOf(a.dump);
    if (samples.length < 50 * 40) continue; // under 40 s heard: nothing to decide on
    for (const b of dumps) {
      if (a === b || !b.ly || !b.ly.lyrics.synced) continue;
      const sync = new AutoSync('auto');
      sync.setLyrics(b.ly.lyrics.lines, b.ly.lyrics.wordSynced, b.ly.duration);
      let prev = samples[0].pos;
      let moved = '';
      for (const s of samples) {
        sync.observe(s.pos, s.v);
        sync.update({ position: s.pos, playing: true, userOffset: 0, breath: !onScreen(b.ly.lyrics.lines, s.pos), dt: Math.max(0, Math.min(0.1, s.pos - prev)) });
        prev = s.pos;
        if (!moved && sync.state.agreed !== null) moved = `agreed ${sync.state.agreed.toFixed(2)} at ${s.pos.toFixed(0)} s (goal ${sync.state.goal.toFixed(2)}, conf ${sync.state.confidence.toFixed(2)})`;
      }
      pairs++;
      minutes += (samples[samples.length - 1].pos - samples[0].pos) / 60;
      if (moved) { locked++; console.log(`  FALSE: audio ${a.d.name} × lyrics ${b.d.name} (${b.ly.lyrics.wordSynced ? 'word' : 'line'}): ${moved}`); }
    }
  }
  console.log(`\nwrong-lyrics pairs: ${pairs} · ${minutes.toFixed(0)} min of music · false agreements: ${locked}`);
});
