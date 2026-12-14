// One-off asset fetch for the decor layer (Stage 5, extended in Stage 6; run by hand, never at runtime):
//   node scripts/fetch-decor-assets.mjs
// The list is the dictionary itself: add a concept with an `emoji` / `drawing`, run this, commit
// the new files. Only codepoints that exist as Noto *animated* emoji work (the full list:
// https://googlefonts.github.io/noto-emoji-animation/data/api.json); a missing emoji or icon is
// reported and the script exits with code 1 (src/layers/decor/decor.test.ts fails on it too).
// Reads src/data/concepts.en.json and bundles what the dictionary maps:
//   • Noto Animated Emoji Lottie JSON (CC BY 4.0, Google) → public/emoji/noto/<codepoint>.json
//   • Tabler icon outlines (MIT) via the Iconify API     → src/data/icons.tabler.json ({ id: [pathD, …] })
// The app only ever loads these local copies.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dict = JSON.parse(await readFile(join(root, 'src/data/concepts.en.json'), 'utf8'));
const emojis = [...new Set(dict.concepts.map((c) => c.emoji).filter(Boolean))].sort();
const icons = [...new Set(dict.concepts.map((c) => c.drawing).filter(Boolean))].sort();

let failed = 0;
const emojiDir = join(root, 'public/emoji/noto');
await mkdir(emojiDir, { recursive: true });
for (const cp of emojis) {
  const out = join(emojiDir, `${cp}.json`);
  try { await access(out); continue; } catch { /* not there yet */ }
  const res = await fetch(`https://fonts.gstatic.com/s/e/notoemoji/latest/${cp}/lottie.json`);
  if (!res.ok) { console.error(`emoji ${cp}: HTTP ${res.status}`); failed++; continue; }
  const json = await res.json();
  // sanity: a Lottie document has a frame rate, in / out points and layers
  if (typeof json.fr !== 'number' || !Array.isArray(json.layers)) { console.error(`emoji ${cp}: not a Lottie file`); failed++; continue; }
  await writeFile(out, JSON.stringify(json));
  console.log(`emoji ${cp}: ${(JSON.stringify(json).length / 1024).toFixed(0)} KB`);
}

const res = await fetch(`https://api.iconify.design/tabler.json?icons=${icons.join(',')}`);
const set = await res.json();
const paths = {};
for (const id of icons) {
  const body = set.icons?.[id]?.body;
  if (!body) { console.error(`icon ${id}: missing${set.aliases?.[id] ? ` (an alias of "${set.aliases[id].parent}": use that id)` : ''}`); failed++; continue; }
  const ds = [...body.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]).filter((d) => /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(d));
  // Tabler draws the invisible 24×24 bounding box as "M0 0h24v24H0z" in some icons: drop it
  paths[id] = ds.filter((d) => d.replace(/\s/g, '') !== 'M00h24v24H0z');
}
await writeFile(join(root, 'src/data/icons.tabler.json'), JSON.stringify({
  source: 'Tabler Icons (MIT) via Iconify — https://tabler.io/icons — 24×24 outline paths',
  icons: paths,
}, null, 1) + '\n');
console.log(`icons: ${Object.keys(paths).length}/${icons.length}`);
if (failed) { console.error(`${failed} asset(s) missing`); process.exit(1); }
