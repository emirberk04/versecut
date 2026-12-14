// Lyric-derived mood inputs of the cached songs (numbers only — no lyric text leaves the cache):
//   LYRICS_CACHE_DIR=~/Library/Caches/com.emir.sarkigorsel/lyrics CALIB_OUT=<dir> \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts lyrics
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { countConcepts } from '../../src/layers/background/selectScene';
import { lyricMotifs, lyricValence } from '../../src/plan/mood';

const DIR = process.env.LYRICS_CACHE_DIR ?? '';
const OUT = process.env.CALIB_OUT ?? '';

it.skipIf(!DIR)('lyric valence / motifs of the cached songs', () => {
  const out: Record<string, unknown> = {};
  for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json')).sort()) {
    const entry = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as { key: string; value: string };
    const rec = (JSON.parse(entry.value) as { record: { syncedLyrics?: string | null; plainLyrics?: string | null } | null }).record;
    const text = rec?.syncedLyrics ?? rec?.plainLyrics ?? '';
    const lines = text.split('\n').map((l) => l.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim()).filter(Boolean);
    if (!lines.length) continue;
    const v = lyricValence(lines);
    const counts = countConcepts(lines.map((t) => ({ text: t })));
    out[entry.key] = {
      lines: lines.length, valence: +v.valence.toFixed(3), hits: v.hits, tokens: v.tokens, weight: +v.weight.toFixed(2),
      motifs: lyricMotifs(lines), counts: Object.fromEntries(Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])),
    };
  }
  const json = JSON.stringify(out, null, 1);
  if (OUT) writeFileSync(`${OUT}/lyrics-features.json`, json);
  console.log(json);
});
