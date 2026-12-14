// Payoff moments (src/plan/payoff.ts + src/director/payoff.ts) replayed from the song logs:
//   TEST_LOGS_DIR="$HOME/Library/Application Support/com.emir.sarkigorsel/test-logs" \
//   LYRICS_CACHE_DIR="$HOME/Library/Caches/com.emir.sarkigorsel/lyrics" \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts payoff --reporter=verbose
// (PAYOFF_SONGS="adele|lucky" filters by file name; sub-folders of TEST_LOGS_DIR are read too.)
//
// Per log: the plan is rebuilt from the cached lyrics, the candidates are listed (time, source,
// prior, trust — no lyric text is printed) and the live side is APPROXIMATED from the log's 2 s
// samples: the samples carry running means since the song (body) began (hit rate, brightness,
// fullness), so the mean over a stretch is recovered by differencing — coarse (rounded values,
// 8 s windows instead of bars, no level / bass power), good for "would it fire and roughly how
// big", not for thresholds. `payoff` records of newer logs (written by the app) are printed as
// they are; the listener's k / i marks within ±6 s of a candidate are shown next to it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { it } from 'vitest';
import { buildLines } from '../../src/core/lyrics/LyricsService';
import { parseLrc } from '../../src/core/lyrics/lrc';
import { parseLyricsFile, wordSyncAgreesWithLrc } from '../../src/core/lyrics/lyricsfile';
import { splitLineIntoWords } from '../../src/core/timing/wordTiming';
import type { LyricsResult } from '../../src/core/types';
import { PAYOFF, learnFactor, liftScore } from '../../src/director/payoff';
import { listEntrances } from '../../src/layers/text/entrances';
import { listLayouts } from '../../src/layers/text/layouts';
import { listTransitions } from '../../src/layers/text/transitions';
import { buildPlan } from '../../src/plan/PlanBuilder';
import { candidateTime, planPayoffs } from '../../src/plan/payoff';
import { songSeed } from '../../src/plan/seed';

const LOGS = process.env.TEST_LOGS_DIR ?? '';
const LYRICS = process.env.LYRICS_CACHE_DIR ?? '';
const ONLY = process.env.PAYOFF_SONGS ? new RegExp(process.env.PAYOFF_SONGS, 'i') : null;
const WIN = 8;

type Rec = Record<string, any> & { t: string };
interface CacheRec { syncedLyrics?: string | null; lyricsfile?: string | null; hasWordSync?: boolean; instrumental?: boolean; duration?: number }

function loadCache(): Map<string, { rec: CacheRec; duration: number }[]> {
  const out = new Map<string, { rec: CacheRec; duration: number }[]>();
  if (!LYRICS || !existsSync(LYRICS)) return out;
  for (const f of readdirSync(LYRICS).filter((n) => n.endsWith('.json'))) {
    try {
      const entry = JSON.parse(readFileSync(`${LYRICS}/${f}`, 'utf8')) as { key: string; value: string };
      const rec = (JSON.parse(entry.value) as { record: CacheRec | null }).record;
      if (!rec) continue;
      const [artist, title, , dur] = entry.key.replace(/^lrc:/, '').split('|');
      const k = `${artist}|${title}`;
      out.set(k, [...(out.get(k) ?? []), { rec, duration: Number(dur) || 0 }]);
    } catch { /* not a lyrics entry */ }
  }
  return out;
}

function toLyrics(r: CacheRec, duration: number): LyricsResult | null {
  let wordLines = r.hasWordSync && r.lyricsfile ? parseLyricsFile(r.lyricsfile) : null;
  if (wordLines && r.syncedLyrics && !wordSyncAgreesWithLrc(wordLines, parseLrc(r.syncedLyrics))) wordLines = null;
  if (!r.syncedLyrics && !wordLines) return null;
  const res: LyricsResult = { source: 'cache', synced: true, wordSynced: !!wordLines, instrumental: false, lines: buildLines(wordLines ?? r.syncedLyrics!, duration) };
  if (!res.wordSynced) for (const l of res.lines) l.words = splitLineIntoWords(l);
  return res;
}

function files(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir).sort()) {
    const p = `${dir}/${n}`;
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (n.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

const f2 = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : '–');
const mmss = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

it.skipIf(!LOGS || !LYRICS)('payoff candidates and coarse evidence from the song logs', () => {
  const cache = loadCache();
  const registry = { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() };
  const out: string[] = [];
  for (const file of files(LOGS)) {
    if (ONLY && !ONLY.test(file)) continue;
    const recs = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Rec);
    const track = recs.filter((r) => r.t === 'track').pop();
    if (!track) continue;
    const entries = cache.get(`${String(track.artist).toLowerCase()}|${String(track.title).toLowerCase()}`);
    const entry = entries?.sort((a, b) => Math.abs(a.duration - track.duration) - Math.abs(b.duration - track.duration))[0];
    const lyrics = entry ? toLyrics(entry.rec, track.duration) : null;
    out.push(`\n=== ${track.artist} — ${track.title}  (${file.replace(LOGS, '').replace(/^\//, '')})`);
    if (!lyrics) { out.push('   no synced lyrics in the cache'); continue; }
    const plan = buildPlan({ lyrics, seed: songSeed(track.artist, track.title), genre: track.genre ?? null, title: track.title, registry });
    const cands = planPayoffs(plan);
    const lock = recs.find((r) => r.t === 'mood-lock');
    const ballad = lock?.style === 'ballad';
    out.push(`   ${lyrics.wordSynced ? 'word' : 'line'}-synced · hook ${plan.hook?.reason ?? 'none'} · style ${lock?.style ?? '?'} · ${cands.length} candidates`);
    // running means → totals, on the "heard" clock (restarts are visible as a falling clock: split there)
    const s = recs.filter((r) => r.t === 's' && typeof r.heard === 'number' && typeof r.hit === 'number');
    const local = (a: number, b: number) => {
      const inside = s.filter((r) => r.time >= a - 1 && r.time <= b + 1);
      if (inside.length < 2) return null;
      const p = inside[0], q = inside[inside.length - 1];
      const dT = q.heard - p.heard;
      if (!(dT >= 3) || q.time - p.time < 3 || dT > (q.time - p.time) + 2) return null;
      const m = (k: string) => (q[k] * q.heard - p[k] * p.heard) / dT;
      return { hit: m('hit'), bright: m('bright'), full: m('full') };
    };
    const marks = recs.filter((r) => r.t === 'mark');
    const drops = recs.filter((r) => r.t === 'music' && r.ev === 'drop');
    const lifts: number[] = [];
    for (const c of cands) {
      const at = candidateTime(plan, c);
      const learn = learnFactor(lifts);
      const cap = ballad ? Math.min(c.cap, PAYOFF.BALLAD_CAP) : c.cap;
      const s0 = Math.min(cap, c.prior * c.trust * learn, c.source === 'entry' ? PAYOFF.ENTRY_MAX : 1);
      const b = local(at - WIN, at), a = local(at, at + WIN);
      const drop = drops.find((d) => Math.abs(d.at - at) <= PAYOFF.DROP_NEAR_SEC);
      let verdict = s0 < PAYOFF.FIRE_MIN ? 'skipped' : 'prior (not played / no samples)';
      let lift: number | null = null;
      let ev = '';
      let strength = s0;
      if (a && b) {
        const e = { dLevel: null, dBass: null, dFull: a.full - b.full, dBright: a.bright - b.bright, hitRatio: Math.max(a.hit, b.hit) >= 2 ? a.hit / Math.max(0.5, b.hit) : null, drop: drop ? drop.strength : null };
        lift = liftScore(e);
        ev = `dBright ${f2(e.dBright)} dB · hits ×${f2(e.hitRatio)} · dFull ${f2(e.dFull)}${drop ? ` · drop ${f2(drop.strength)}` : ''}`;
        lifts.push(lift);
        if (s0 >= PAYOFF.FIRE_MIN || (drop && drop.strength >= PAYOFF.DROP_LATE_MIN)) {
          if (lift >= PAYOFF.LIFT_GOOD) { verdict = 'fired'; strength = Math.max(s0, Math.min(cap, c.prior * c.trust + PAYOFF.LIFT_ADD * lift)); }
          else { verdict = 'modest'; strength = s0 * (PAYOFF.MODEST_FLOOR + (1 - PAYOFF.MODEST_FLOOR) * (lift / PAYOFF.LIFT_GOOD)); }
        }
      }
      const near = marks.filter((m) => typeof m.time === 'number' && Math.abs(m.time - at) <= 6).map((m) => `${m.kind}@${mmss(m.time)}`).join(' ');
      out.push(`   ${mmss(at).padStart(7)}  L${String(c.lineIndex).padEnd(3)} w${c.wordIndex}  ${c.source.padEnd(6)} ${c.stage.padEnd(7)} prior ${f2(c.prior)} trust ${f2(c.trust)} learn ${f2(learn)} → commit ${f2(s0)} · ${verdict}${lift !== null ? ` (lift ${f2(lift)}) → ${f2(strength)}` : ''}${ev ? `  [${ev}]` : ''}${near ? `  marks: ${near}` : ''}`);
    }
    const logged = recs.filter((r) => r.t === 'payoff');
    for (const r of logged) out.push(`   logged: ${r.ev} @${f2(r.at)} ${r.source} L${r.line} ${r.verdict} s0 ${f2(r.s0)} → ${f2(r.strength)} lift ${f2(r.lift)} dLevel ${f2(r.dLevel)} dBass ${f2(r.dBass)} dFull ${f2(r.dFull)} dBright ${f2(r.dBright)} hits ×${f2(r.hitRatio)} drop ${f2(r.drop)}`);
  }
  console.log(out.join('\n'));
});
