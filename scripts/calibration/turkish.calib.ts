// Turkish dictionary coverage over the cached songs (single words and counts only, no lines):
//   LYRICS_CACHE_DIR=… pnpm vitest run --config scripts/calibration/vitest.config.ts turkish --reporter=verbose --silent=false
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { isTurkish, setLyricLanguage } from '../../src/core/text/language';
import { restoreLatin } from '../../src/core/text/script';
import { defaultConcepts } from '../../src/plan/concepts';
import { lyricMotifs, lyricValence } from '../../src/plan/mood';
import { isStopword, normalizeWord } from '../../src/plan/stopwords';
import { turkishValence } from '../../src/plan/turkishWords';

const DIR = process.env.LYRICS_CACHE_DIR ?? '';
it.skipIf(!DIR)('turkish coverage', () => {
  const byConcept = new Map<string, Map<string, number>>();
  const byMood = new Map<number, Set<string>>();
  const missed = new Map<string, number>();
  const rows: string[] = [];
  const other: string[] = [];
  for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json')).sort()) {
    const entry = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as { key: string; value: string };
    const rec = (JSON.parse(entry.value) as { record?: { syncedLyrics?: string | null; plainLyrics?: string | null } | null })?.record;
    const lines = restoreLatin(rec?.syncedLyrics ?? rec?.plainLyrics ?? '').split('\n').map((l) => l.replace(/\[[^\]]*\]|<[^>]*>/g, '').trim()).filter(Boolean);
    if (!lines.length) continue;
    if (setLyricLanguage(lines) !== 'tr') { if (/[ığşİçö]/.test(lines.join(''))) other.push(entry.key.slice(4, 60)); continue; }
    const seen = new Set<string>();
    let tr = 0; let n = 0; let withConcept = 0;
    for (const l of lines) {
      const ws = l.split(/\s+/);
      if (defaultConcepts.matchLine(ws).some(Boolean)) withConcept++;
      for (const raw of ws) {
        const w = normalizeWord(raw);
        if (!w) continue;
        n++;
        if (!isTurkish(w)) continue;
        tr++;
        if (seen.has(w)) continue;
        seen.add(w);
        const c = defaultConcepts.concept(w);
        const v = turkishValence(w, -0.7);
        if (c) { const m = byConcept.get(c) ?? new Map(); m.set(w, (m.get(w) ?? 0) + 1); byConcept.set(c, m); }
        if (v !== null) { const s = byMood.get(v) ?? new Set(); s.add(w); byMood.set(v, s); }
        if (!c && v === null && !isStopword(w)) missed.set(w, (missed.get(w) ?? 0) + 1);
      }
    }
    const v = lyricValence(lines);
    rows.push(`${entry.key.slice(4, 60).padEnd(58)} tr ${(tr / n * 100).toFixed(0)}% lines with concept ${(withConcept / lines.length * 100).toFixed(0)}% valence ${v.valence.toFixed(2)} (${v.hits}) ${lyricMotifs(lines).join(' ')}`);
  }
  console.log(rows.join('\n'));
  console.log('NOT TURKISH BUT HAS LETTERS:', other.join(' ; '));
  console.log([...byConcept].map(([c, m]) => `${c}: ${[...m.keys()].join(' ')}`).join('\n'));
  console.log([...byMood].sort((a, b) => a[0] - b[0]).map(([v, s]) => `${v.toFixed(2)}: ${[...s].join(' ')}`).join('\n'));
  console.log('MISSED', [...missed].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).map(([w, k]) => `${w}:${k}`).join(' '));
});
