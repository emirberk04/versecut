// Replay of the song logs (src/debug/songLog.ts) through the current mood → camera style →
// look → scene code, to re-fit thresholds without playing the songs again:
//   TEST_LOGS_DIR="$HOME/Library/Application Support/com.emir.sarkigorsel/test-logs" \
//   LYRICS_CACHE_DIR="$HOME/Library/Caches/com.emir.sarkigorsel/lyrics" \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts replay --reporter=verbose
//
// Per log file:
//   • the old decision (logged mood-lock record, last look / scene);
//   • logs written since 8 Dec 2026 carry the raw inputs (hit, bright, full, bass, pulse, keyConf,
//     gBpm …) in every 's' sample: each sample is re-estimated with the current weights, so a
//     change in ENERGY_FEATURES / VALENCE_WEIGHTS / style / look / scene tables shows at once
//     (first sample that would lock, the 30 s sample and the last one are printed);
//   • older logs have no raw inputs: the row of src/plan/tenSongs.fixture.ts (ASSUMED audio
//     statistics) is printed instead, marked as such;
//   • tempo: share of the samples with a usable grid, and the distinct BPM values seen (2:3 and
//     octave errors show as several values);
//   • felt tempo (src/core/audio/feltTempo.ts): the logged raw tempo (gBpm), the timbre energy of
//     every sample and the syllable rate of the logged lines go through the octave decision as
//     in the app: the most common tempo before → after, when it halved / un-halved, and the
//     number of changes of the slow / not-slow decision (should be 0 or 1);
//   • position jumps ('jump' / 'seek' records).
// Lyric numbers (valence, concept counts) come from the lyrics cache when LYRICS_CACHE_DIR is
// given; no lyric text is printed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { FeltTempo } from '../../src/core/audio/feltTempo';
import { countSyllables, tokenizeLine } from '../../src/core/timing/syllables';
import { cameraStyleIdFor } from '../../src/director/cameraCues';
import { countConcepts, selectScene } from '../../src/layers/background/selectScene';
import { selectLook } from '../../src/layers/postfx/selectLook';
import {
  FORCE_LOCK_AUDIO_SEC, LOCK_CONFIDENCE, MIN_LOCK_AUDIO_SEC, audioEnergy, estimateMood, lyricMotifs, lyricValence, normalizeGenres, timbreEnergy,
  type AudioStats, type LyricValence,
} from '../../src/plan/mood';
import { songSeed } from '../../src/plan/seed';
import { TEN_SONGS, replay } from '../../src/plan/tenSongs.fixture';

const LOGS = process.env.TEST_LOGS_DIR ?? '';
const LYRICS = process.env.LYRICS_CACHE_DIR ?? '';

type Rec = Record<string, any> & { t: string };

interface LyricInfo { valence: LyricValence; motifs: string[]; counts: Record<string, number> }

function loadLyrics(): Map<string, LyricInfo> {
  const out = new Map<string, LyricInfo>();
  if (!LYRICS || !existsSync(LYRICS)) return out;
  for (const f of readdirSync(LYRICS).filter((n) => n.endsWith('.json'))) {
    try {
      const entry = JSON.parse(readFileSync(`${LYRICS}/${f}`, 'utf8')) as { key: string; value: string };
      const rec = (JSON.parse(entry.value) as { record: { syncedLyrics?: string | null; plainLyrics?: string | null } | null }).record;
      const text = rec?.syncedLyrics ?? rec?.plainLyrics ?? '';
      const lines = text.split('\n').map((l) => l.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim()).filter(Boolean);
      if (!lines.length) continue;
      // cache key: "lrc:<artist>|<title>|<album>|<duration>"
      const [artist, title] = entry.key.replace(/^lrc:/, '').split('|');
      out.set(`${artist}|${title}`, { valence: lyricValence(lines), motifs: lyricMotifs(lines), counts: countConcepts(lines.map((t) => ({ text: t }))) });
    } catch { /* not a lyrics entry */ }
  }
  return out;
}

const f2 = (v: unknown) => (typeof v === 'number' ? v.toFixed(2) : '–');

it.skipIf(!LOGS)('replay the song logs', () => {
  const lyrics = loadLyrics();
  const out: string[] = [];
  for (const file of readdirSync(LOGS).filter((n) => n.endsWith('.jsonl')).sort()) {
    const recs = readFileSync(`${LOGS}/${file}`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Rec);
    const track = recs.filter((r) => r.t === 'track').pop();
    const samples = recs.filter((r) => r.t === 's');
    if (!track || samples.length === 0) continue;
    out.push(`\n=== ${track.artist} — ${track.title}  [${track.genre ?? 'no genre'}]`);
    const lock = recs.find((r) => r.t === 'mood-lock');
    const lastOf = (t: string) => recs.filter((r) => r.t === t).pop();
    out.push(`  logged: lock @${f2(lock?.time)} E ${f2(lock?.energy)} V ${f2(lock?.valence)} ${lock?.mode ?? '–'} style ${lock?.style ?? '–'} · ${lastOf('look')?.look ?? ''} · ${lastOf('scene')?.scene ?? ''}`);

    // ---- tempo
    const grids = samples.filter((s) => s.time > 12);
    const usable = grids.filter((s) => s.gridLocked);
    const bpms = [...new Set(grids.map((s) => (s.bpm == null ? null : Math.round(s.bpm))).filter((b) => b !== null))];
    out.push(`  tempo: grid usable in ${usable.length}/${grids.length} samples after 12 s · BPM values ${bpms.join(', ') || '–'}`);
    const jumps = recs.filter((r) => r.t === 'jump' || r.t === 'seek');
    if (jumps.length) out.push(`  position: ${jumps.map((j) => `${j.t} ${f2(j.from)}→${f2(j.to)}`).join(' · ')}`);

    // ---- felt tempo (octave decision) on the logged raw tempo
    {
      const shown = recs.filter((r) => r.t === 'line' && typeof r.time === 'number');
      // as lyricSyllableRate(), but the log only has the lines that were shown: consecutive ones only
      const rates: number[] = [];
      for (let k = 0; k + 1 < shown.length; k++) {
        const span = shown[k + 1].time - shown[k].time;
        if (shown[k + 1].i !== shown[k].i + 1 || !(span > 0.5 && span <= 12)) continue;
        let syl = 0;
        for (const tok of tokenizeLine(String(shown[k].text))) syl += Math.max(1, countSyllables(tok));
        if (syl > 0) rates.push(syl / span);
      }
      rates.sort((a, b) => a - b);
      const sylRate = rates.length >= 4 ? rates[rates.length >> 1] : null;
      const felt = new FeltTempo();
      const events: string[] = [];
      const before = new Map<number, number>();
      const after = new Map<number, number>();
      let clock = 0;
      let prevTime: number | null = null;
      let flips = 0;
      let eMin = 1;
      let eMax = 0;
      for (const s of samples) {
        // the song clock, without seeks (a jump counts as one sample step)
        const step = prevTime === null ? 0 : s.time - prevTime;
        clock += step > 0 && step < 5 ? step : 2;
        prevTime = s.time;
        const raw: number | null = s.gBpm ?? null;
        if (raw === null || typeof s.hit !== 'number') continue;
        const energy = timbreEnergy({ seconds: s.heard ?? 0, meanRms: 0, onsetRate: 0, hitRate: s.hit, brightDb: s.bright, fullness: s.full, bassDb: s.bass });
        if (energy !== null && (s.heard ?? 0) >= 6) { eMin = Math.min(eMin, energy); eMax = Math.max(eMax, energy); }
        const was = felt.isSlow;
        const g = felt.update({ bpm: raw, confidence: s.gConf ?? 0, phaseMs: 0 }, null, { energy, seconds: s.heard ?? 0, syllableRate: sylRate }, clock * 1000);
        if (felt.isSlow !== was) { flips++; events.push(`${felt.isSlow ? 'slow' : 'not slow'} @${f2(s.time)} (raw ${Math.round(raw)}, energy ${f2(energy)})`); }
        if ((s.gConf ?? 0) >= 0.21) {
          before.set(Math.round(raw), (before.get(Math.round(raw)) ?? 0) + 1);
          after.set(Math.round(g.bpm!), (after.get(Math.round(g.bpm!)) ?? 0) + 1);
        }
      }
      const top = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '–';
      out.push(`  felt tempo: ${top(before)} → ${top(after)} BPM · timbre energy ${f2(eMin)}–${f2(eMax)} · syllables/s ${f2(sylRate)} · decision changes ${flips}${events.length ? ` (${events.join(', ')})` : ''}`);
    }

    // ---- mood re-estimate
    const key = `${String(track.artist).toLowerCase()}|${String(track.title).toLowerCase()}`;
    const ly = lyrics.get(key) ?? null;
    const seed = songSeed(track.artist, track.title);
    const withInputs = samples.filter((s) => typeof s.hit === 'number');
    if (withInputs.length === 0) {
      const title = String(track.title).toLowerCase();
      const fx = TEN_SONGS.find((s) => s.title.toLowerCase().startsWith(title) || title.startsWith(s.title.toLowerCase()));
      if (fx) {
        const x = replay(fx);
        out.push(`  new (ASSUMED audio statistics, tenSongs.fixture.ts): E ${f2(x.mood.energy)} V ${f2(x.mood.valence)} style ${x.style} · look ${x.look} · scene ${x.scene.id}${x.scene.override ? ` (motif ${x.scene.override})` : ''}`);
      } else {
        out.push('  new: no raw inputs in this log (written before 8 Dec 2026) and not in the fixture');
      }
      continue;
    }
    let locked = false;
    for (const s of withInputs) {
      const stats: AudioStats = {
        seconds: s.heard ?? 0, meanRms: s.lvl ?? 0, onsetRate: s.ons ?? 0,
        hitRate: s.hit, brightDb: s.bright, fullness: s.full, bassDb: s.bass, levelStdDb: s.lvStd ?? undefined, pulse: s.pulse ?? null,
      };
      const bpm: number | null = s.gBpm ?? s.bpm ?? null;
      const mood = estimateMood({
        genres: normalizeGenres(track.genre), lyrics: ly?.valence ?? null, motifs: ly?.motifs ?? [], audio: stats.seconds > 0 ? stats : null,
        bpm, bpmConfidence: bpm === null ? 0 : (s.gConf ?? s.bpmConf ?? 0), mode: s.mode ?? null, modeConfidence: s.keyConf ?? 0.5,
      });
      if (!mood) continue;
      const lockNow = !locked && ((mood.confidence >= LOCK_CONFIDENCE && stats.seconds >= MIN_LOCK_AUDIO_SEC) || stats.seconds >= FORCE_LOCK_AUDIO_SEC);
      const show = lockNow || s === withInputs[withInputs.length - 1] || Math.abs(s.time - 30) < 1;
      if (lockNow) locked = true;
      if (!show) continue;
      const scene = selectScene(mood, seed, { motifCounts: ly?.counts ?? null });
      out.push(`  new @${f2(s.time)}${lockNow ? ' LOCK' : ''}: E ${f2(mood.energy)} (audio ${f2(audioEnergy(stats, bpm))}, logged ${f2(s.eAudio)}) V ${f2(mood.valence)} style ${cameraStyleIdFor(mood)} · look ${selectLook(mood, seed).id} · scene ${scene.id}${scene.override ? ` (motif ${scene.override})` : ''} | hit ${f2(s.hit)} bright ${s.bright} full ${f2(s.full)} bass ${s.bass} pulse ${f2(s.pulse)}`);
    }
  }
  console.log(out.join('\n'));
});
