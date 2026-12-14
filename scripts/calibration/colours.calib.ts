// What colours would the songs heard so far get? Reads the mood locks of the song logs.
//   TEST_LOGS_DIR="$HOME/Library/Application Support/com.emir.sarkigorsel/test-logs" \
//     pnpm vitest run --config scripts/calibration/vitest.config.ts colours --reporter=verbose --silent=false
// Prints title / mood / script only. (No lyrics in the logs' header: colour words of the title only.)
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import type { SongMood } from '../../src/core/types';
import { chooseScript, namedColours } from '../../src/layers/shared/songColor';
import { defaultConcepts } from '../../src/plan/concepts';
import { songSeed } from '../../src/plan/seed';
import { styleKitFor } from '../../src/plan/styleKit';
import { titleConceptOf } from '../../src/plan/titleConcept';

it('colours of the logged songs', () => {
  const dir = process.env.TEST_LOGS_DIR;
  if (!dir) return;
  const out: string[] = [];
  const n = new Map<string, number>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const rs = readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
    const t = rs.find((r) => r.t === 'track'); const m = rs.find((r) => r.t === 'mood-lock');
    if (!t || !m || /Demo/.test(t.title)) continue;
    const seed = songSeed(t.artist, t.title);
    const mood = { valence: m.valence, energy: m.energy, genres: m.genres ?? [], motifs: m.motifs ?? [], mode: m.mode ?? null, tempo: m.tempo ?? null, confidence: 1, locked: true } as unknown as SongMood;
    const c = chooseScript({ seed, mood, kit: styleKitFor({ genre: t.genre, lines: [], motifs: mood.motifs, seed }), named: namedColours(t.title, []), titleConcept: titleConceptOf(t.title, defaultConcepts) });
    n.set(c.id, (n.get(c.id) ?? 0) + 1);
    out.push(`${String(t.title).slice(0, 32).padEnd(33)}${String(t.artist).slice(0, 18).padEnd(19)}v ${m.valence.toFixed(2).padStart(5)} e ${m.energy.toFixed(2)}  ${c.id}`);
  }
  console.log(out.join('\n') + '\n' + [...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '));
});
