// Renders the gallery pictures with the engine itself, so a pack's picture is what the pack does:
//   public/previews/<pack>.webp (16:9), <pack>-card.webp (3:4), scene-<id>.webp (Customize)
//   src/style/packInk.json — the lyric colours the engine used on that picture
// Needs a running dev server and a Chromium: BASE=http://localhost:5241 PLAYWRIGHT=<dir> CHROME=<binary>
//   node scripts/pack-pictures.mjs [id …]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
const { chromium } = createRequire(`${process.env.PLAYWRIGHT}/index.js`)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:5173';
const OUT = new URL('../public/previews/', import.meta.url).pathname;
const INK = new URL('../src/style/packInk.json', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ink = existsSync(INK) ? JSON.parse(readFileSync(INK, 'utf8')) : {};

/** title-list prints the song's own names: an invented record for it */
const NAMES = {
  meta: { title: 'The Daily', artist: 'Late Edition', album: 'Morning', genre: 'Pop', duration: 120 },
  record: { id: 1, trackName: 'The Daily', artistName: 'Late Edition', albumName: 'Morning', duration: 120, instrumental: false, plainLyrics: null, syncedLyrics: '[00:44.00]paper on the doorstep\n[00:49.00]ink is not dry\n[00:54.00]read it out loud\n[00:59.00]paper on the doorstep' },
};

/** a chorus moment of the demo song, background + film only (the poster sets its own words) */
async function shoot(profile, w, h, file, quality = 0.82) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => console.log('ERR', file, e.message));
  await page.goto(`${BASE}/?demo&sculpture=off&finale=off&decor=off&cover=off&emblem=off&ghost=off&moment=off&titlecard=off&cammode=static&cam=still`);
  await page.waitForFunction(() => window.__vis?.director?.plan);
  await page.evaluate(([p, names, at]) => { window.__vis.style(p); if (names) window.__vis.song(names.meta, names.record); window.__vis.stage.scene.getObjectByName('text-layer').visible = false; window.__vis.demo.seek(at, true); }, [profile, profile.scenes[0] === 'title-list' ? NAMES : null, 48.5]);
  await page.waitForTimeout(6000);
  // hold a still moment: a hero flash would wash the picture out
  await page.evaluate(() => window.__vis.demo.seek(+(new URLSearchParams(location.search).get('at') ?? 53.2), false));
  await page.waitForTimeout(1200);
  const roles = await page.evaluate(() => {
    const hex = (c) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
    const r = window.__vis.roles();
    document.querySelectorAll('body *').forEach((e) => { if (!(e instanceof HTMLCanvasElement) && !e.querySelector('canvas')) e.style.visibility = 'hidden'; });
    return Object.fromEntries(['text', 'hero', 'deep'].map((k) => [k, hex([...r[k]])]));
  });
  const png = await page.screenshot();
  const webp = await page.evaluate(async ([b64, q]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', q).split(',')[1];
  }, [png.toString('base64'), quality]);
  writeFileSync(OUT + file, Buffer.from(webp, 'base64'));
  await page.close();
  return roles;
}

const page = await browser.newPage();
await page.goto(`${BASE}/?demo`);
const { packs, scenes } = await page.evaluate(async () => ({
  packs: (await import('/src/style/packs.ts')).BUILT_IN_PACKS.filter((p) => p.id !== 'auto').map((p) => ({ id: p.id, profile: p.profile })),
  scenes: [...(await import('/src/layers/background/scenes/index.ts')).SCENE_IDS],
}));
await page.close();
const jobs = [
  ...packs.flatMap((p) => [
    async () => { ink[p.id] = await shoot(p.profile, 960, 540, `${p.id}.webp`); },
    async () => { await shoot(p.profile, 480, 640, `${p.id}-card.webp`); },
  ].map((run) => ({ id: p.id, run }))),
  ...scenes.map((id) => ({ id: `scene-${id}`, run: () => shoot({ scenes: [id], looks: ['temiz'], polarity: 'dark', palette: ['#1c2742', '#f0743e', '#f3e9d8'] }, 400, 300, `scene-${id}.webp`) })),
].filter((j) => !only.length || only.includes(j.id));
const queue = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await j.run(); }));
writeFileSync(INK, JSON.stringify(Object.fromEntries(Object.entries(ink).sort()), null, 1) + '\n');
await browser.close();
console.log(jobs.length, 'pictures');
