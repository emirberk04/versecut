// One-off asset fetch for the visual expansion (docs/genisletme-gorsel.md §7; run by hand, never at runtime):
//   node scripts/fetch-expansion-assets.mjs [--out <dir>] [--only fonts,noto,openmoji,fluent,textures]
// --out defaults to the repo root; files land in <out>/public/… . Existing files are kept (never overwritten),
// so a re-run only fills gaps. Every source is pinned to a commit so the result is reproducible.
//
//   • Fonts (OFL 1.1 / Apache 2.0) → public/fonts/<Family>-<Style>.(ttf|otf) + <Family>-OFL.txt / -LICENSE.txt
//     Static instances come from each family's upstream repo (the one Google Fonts' METADATA.pb names);
//     families that only exist as single static files come from google/fonts. troika-three-text can't use
//     variation axes, so variable files are not bundled — except Sixtyfour, which upstream ships only as a
//     variable font (troika renders its default instance: BLED 0, SCAN 0).
//   • Noto Animated Emoji Lottie (CC BY 4.0)        → public/emoji/noto/<codepoint>.json
//   • OpenMoji black/line SVG (CC BY-SA 4.0)          → public/emoji/openmoji/<HEXCODE>.svg + index.json
//   • Fluent Emoji Flat SVG (MIT)                     → public/emoji/fluent/<name>.svg + index.json
//   • ambientCG scans (CC0)                          → public/textures/*.png (grayscale; macOS `unzip` + `sips`)
//
// Downloads are treated as untrusted data: fonts must be a valid sfnt with cmap/head/name and outlines,
// Lottie must parse, SVGs are rejected if they contain scripts, event handlers, entities, foreignObject or
// any external reference. Exit code 1 if anything failed.
import { mkdir, readFile, writeFile, access, rm, mkdtemp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const OUT = argVal('--out') ?? root;
const ONLY = argVal('--only')?.split(',');
const want = (g) => !ONLY || ONLY.includes(g);

const SHA = {
  'google/fonts': '0971bed9ebd93c249db44ee5a31ec097da47fe24',
  'googlefonts/arimo': '22e482e2ce0ebb2e6f88ba49d029d60f558d5d67',
  'rsms/inter-gf-tight': 'c194f94c60b569b47876811321f5ef1f0c2614a2',
  'googlefonts/Libre-Franklin': '1f8c6f5bc38cdd024c7ec053155239466be43354',
  'googlefonts/Anybody': 'fe7b55cf9d1563348ad95ac8e05f43b81a420c31',
  'github/mona-sans': '4bc6ba8b354c36b4fb66d32cd67b4c1f2beb0a06',
  'googlefonts/bricolage': '84745e5b96261ae5f8c6c856e262fe78d1d6efdd',
  'googlefonts/Archivo': '211127690e8ff106c36c935f7e5e697114cff103',
  'googlefonts/Grenze-Gotisch': '7b5eac166bc3b2a519f98b5c124cb7a11670cc7b',
  'googlefonts/Bodoni': '30ce6cdc354ef179a3b72ba0f0e71826e599348c',
  'googlefonts/Newsreader': 'cfcb4f7af0e52c25e8df2a2431814c8e5fe2e155',
  'undercasetype/Fraunces': '7ccdec31c6028118dce3e47fe864e3744460371d',
  'googlefonts/Kalnia-Typeface': 'b58d2689de548478ed6cee6937c37eabc4140958',
  'googlefonts/big_shoulders': '8ba99c9e347396d828b263b8b818269cb99eb27c',
  'googlefonts/Pixelify-Sans': '39df74aba80df8157546034b878e8be1eb565ced',
  'Gissio/font_tiny5': '04d19efd81a2d684d6ca71bfe6a325efe565a777',
  'floriankarsten/space-grotesk': '03507d024a01282884232081fc6011c09ff4e849',
  'rektdeckard/departure-mono': '75152a3f1e6dacdd248a6c397c97dbf27e33eea0',
  'hfg-gmuend/openmoji': '2626daf9a485dae485c32dbcd01bc51b742c3009',
  'microsoft/fluentui-emoji': '1ffb34c752ecf5d402f04cfb4b392c77f57c54bc',
};
const raw = (repo, path) =>
  `https://raw.githubusercontent.com/${repo}/${SHA[repo]}/${path.split('/').map(encodeURIComponent).join('/')}`;

// [family key (license file prefix), repo, license path in repo, license file suffix, [[repo path, dest file], …]]
const GF = 'google/fonts';
const FONTS = [
  ['Arimo', 'googlefonts/arimo', 'OFL.txt', 'OFL', [
    ['fonts/ttf/Arimo-Regular.ttf'], ['fonts/ttf/Arimo-Bold.ttf']]],
  ['InterTight', 'rsms/inter-gf-tight', 'OFL.txt', 'OFL', [
    ['fonts/ttf/InterTight-Medium.ttf'], ['fonts/ttf/InterTight-Bold.ttf'], ['fonts/ttf/InterTight-Black.ttf']]],
  ['LibreFranklin', 'googlefonts/Libre-Franklin', 'OFL.txt', 'OFL', [
    ['fonts/ttf/LibreFranklin-Regular.ttf'], ['fonts/ttf/LibreFranklin-Bold.ttf'],
    ['fonts/ttf/LibreFranklin-Black.ttf'], ['fonts/ttf/LibreFranklin-BlackItalic.ttf']]],
  ['Anybody', 'googlefonts/Anybody', 'OFL.txt', 'OFL', [
    ['fonts/ttf/AnybodyUltraCondensed-Black.ttf'], ['fonts/ttf/Anybody-Black.ttf'],
    ['fonts/ttf/AnybodyExtraExpanded-Black.ttf']]],
  ['MonaSans', 'github/mona-sans', 'OFL.txt', 'OFL', [
    ['fonts/static/ttf/MonaSans-Regular.ttf'], ['fonts/static/ttf/MonaSans-Black.ttf'],
    ['fonts/static/ttf/MonaSansCondensed-Black.ttf'], ['fonts/static/ttf/MonaSansExpanded-Black.ttf']]],
  ['BricolageGrotesque', 'googlefonts/bricolage', 'OFL.txt', 'OFL', [
    ['fonts/ttf/BricolageGrotesque-Regular.ttf'], ['fonts/ttf/BricolageGrotesque96pt-ExtraBold.ttf'],
    ['fonts/ttf/BricolageGrotesque96ptCondensed-ExtraBold.ttf']]],
  ['Archivo', 'googlefonts/Archivo', 'OFL.txt', 'OFL', [
    ['fonts/ttf/ArchivoCondensed-Black.ttf'], ['fonts/ttf/Archivo-Black.ttf'], ['fonts/ttf/ArchivoExpanded-Black.ttf']]],
  ['GrenzeGotisch', 'googlefonts/Grenze-Gotisch', 'OFL.txt', 'OFL', [
    ['fonts/ttf/GrenzeGotisch-Bold.ttf'], ['fonts/ttf/GrenzeGotisch-Black.ttf']]],
  ['UnifrakturMaguntia', GF, 'ofl/unifrakturmaguntia/OFL.txt', 'OFL', [
    ['ofl/unifrakturmaguntia/UnifrakturMaguntia-Book.ttf']]],
  ['Jacquard24', GF, 'ofl/jacquard24/OFL.txt', 'OFL', [['ofl/jacquard24/Jacquard24-Regular.ttf']]],
  ['BodoniModa', 'googlefonts/Bodoni', 'OFL.txt', 'OFL', [
    ['fonts/ttf/BodoniModa-Regular.ttf'], ['fonts/ttf/BodoniModa-Italic.ttf'], ['fonts/ttf/BodoniModa-Bold.ttf']]],
  ['Newsreader', 'googlefonts/Newsreader', 'OFL.txt', 'OFL', [
    ['fonts/static/ttf/Newsreader16pt-Regular.ttf'], ['fonts/static/ttf/Newsreader16pt-Italic.ttf'],
    ['fonts/static/ttf/Newsreader72pt-Regular.ttf'], ['fonts/static/ttf/Newsreader72pt-SemiBold.ttf']]],
  ['Gloock', GF, 'ofl/gloock/OFL.txt', 'OFL', [['ofl/gloock/Gloock-Regular.ttf']]],
  ['LibreCaslonDisplay', GF, 'ofl/librecaslondisplay/OFL.txt', 'OFL', [
    ['ofl/librecaslondisplay/LibreCaslonDisplay-Regular.ttf']]],
  ['YoungSerif', GF, 'ofl/youngserif/OFL.txt', 'OFL', [['ofl/youngserif/YoungSerif-Regular.ttf']]],
  ['Fraunces', 'undercasetype/Fraunces', 'OFL.txt', 'OFL', [
    ['fonts/ttf/Fraunces144pt-Black.ttf'], ['fonts/ttf/Fraunces144ptSoft-Bold.ttf'],
    ['fonts/ttf/Fraunces144ptSuperSoft-Black.ttf']]],
  ['Kalnia', 'googlefonts/Kalnia-Typeface', 'OFL.txt', 'OFL', [
    ['fonts/ttf/Kalnia-Regular.ttf'], ['fonts/ttf/Kalnia-Bold.ttf']]],
  ['Italiana', GF, 'ofl/italiana/OFL.txt', 'OFL', [['ofl/italiana/Italiana-Regular.ttf']]],
  ['PermanentMarker', GF, 'apache/permanentmarker/LICENSE.txt', 'LICENSE', [
    ['apache/permanentmarker/PermanentMarker-Regular.ttf']]],
  ['RockSalt', GF, 'apache/rocksalt/LICENSE.txt', 'LICENSE', [['apache/rocksalt/RockSalt-Regular.ttf']]],
  ['CoveredByYourGrace', GF, 'ofl/coveredbyyourgrace/OFL.txt', 'OFL', [
    ['ofl/coveredbyyourgrace/CoveredByYourGrace.ttf', 'CoveredByYourGrace-Regular.ttf']]],
  ['RedactedScript', GF, 'ofl/redactedscript/OFL.txt', 'OFL', [['ofl/redactedscript/RedactedScript-Regular.ttf']]],
  ['BigShouldersStencil', 'googlefonts/big_shoulders', 'OFL.txt', 'OFL', [
    ['Big-Shoulders-Stencil/fonts/ttf/BigShouldersStencilDisplay-Bold.ttf'],
    ['Big-Shoulders-Stencil/fonts/ttf/BigShouldersStencilDisplay-Black.ttf']]],
  ['DepartureMono', 'rektdeckard/departure-mono', 'public/assets/LICENSE', 'OFL', [
    ['public/assets/DepartureMono-Regular.otf']]],
  ['PixelifySans', 'googlefonts/Pixelify-Sans', 'OFL.txt', 'OFL', [
    ['fonts/ttf/PixelifySans-Regular.ttf'], ['fonts/ttf/PixelifySans-Bold.ttf']]],
  ['Silkscreen', GF, 'ofl/silkscreen/OFL.txt', 'OFL', [
    ['ofl/silkscreen/Silkscreen-Regular.ttf'], ['ofl/silkscreen/Silkscreen-Bold.ttf']]],
  ['Tiny5', 'Gissio/font_tiny5', 'OFL.txt', 'OFL', [['fonts/ttf/Tiny5-Regular.ttf']]],
  ['Sixtyfour', GF, 'ofl/sixtyfour/OFL.txt', 'OFL', [
    ['ofl/sixtyfour/Sixtyfour[BLED,SCAN].ttf', 'Sixtyfour-Variable.ttf']]],
  ['MajorMonoDisplay', GF, 'ofl/majormonodisplay/OFL.txt', 'OFL', [
    ['ofl/majormonodisplay/MajorMonoDisplay-Regular.ttf']]],
  ['SpaceGrotesk', 'floriankarsten/space-grotesk', 'OFL.txt', 'OFL', [
    ['fonts/ttf/static/SpaceGrotesk-Medium.ttf'], ['fonts/ttf/static/SpaceGrotesk-Bold.ttf']]],
];

// docs/genisletme-gorsel.md §6.1 (+52, animated, concept-matched)
const NOTO = [
  '1f621', '1f92c', '1f30b', '1f300', '1f9e0', '1f52e', '1f4a1', '1f914', '1fac0', '1f940', '1f48c', '1f49e', '1f60d',
  '1f618', '1f62d', '1fae0', '1f61e', '1fabe', '1f976', '1f911', '1fa99', '1f929', '1f386', '1f973', '1f37e', '1f942',
  '1f4a3', '231b', '23f0', '1f3b8', '1f3b7', '1f3ba', '1f4bf', '1fa90', '1f6f8', '1f4f4', '1f4ac', '1f45f', '1f6eb',
  '1f6b2', '1f648', '1fae2', '1f918', '1f92a', '1f989', '1f987', '1fae7', '1f433', '1f42c', '1f423', '1fa81', '1f917',
];

// ambientCG (CC0) — [asset id, map in the 1K-JPG zip, output file, size]
const TEXTURES = [
  ['Paper001', 'Color', 'paper-fiber.png', 1024],
  ['Tape005', 'Color', 'tape.png', 512],
  ['Tape005', 'Opacity', 'tape-alpha.png', 512],
  ['Smear005', 'Color', 'toner.png', 1024],
];
// [concept / doodle it serves, OpenMoji annotation, hexcode]
const OPENMOJI = [
  ["light", "light bulb", "1F4A1"],
  ["fear", "fearful face", "1F628"],
  ["numbers", "input numbers", "1F522"],
  ["alone", "bust in silhouette", "1F464"],
  ["kiss", "kiss mark", "1F48B"],
  ["devil", "smiling face with horns", "1F608"],
  ["angel", "smiling face with halo", "1F607"],
  ["goodbye", "waving hand", "1F44B"],
  ["secret", "shushing face", "1F92B"],
  ["rainbow", "rainbow", "1F308"],
  ["touch", "handshake", "1F91D"],
  ["miss", "pleading face", "1F97A"],
  ["hope", "crossed fingers", "1F91E"],
  ["lie", "lying face", "1F925"],
  ["jealous", "green heart", "1F49A"],
  ["shy", "see-no-evil monkey", "1F648"],
  ["shy", "flushed face", "1F633"],
  ["desire", "fire", "1F525"],
  ["wedding", "wedding", "1F492"],
  ["wedding", "ring", "1F48D"],
  ["fade", "dotted line face", "1FAE5"],
  ["club", "mirror ball", "1FAA9"],
  ["snake", "snake", "1F40D"],
  ["lion", "lion", "1F981"],
  ["horse", "horse", "1F40E"],
  ["dragon", "dragon", "1F409"],
  ["stone", "rock", "1FAA8"],
  ["young", "baby", "1F476"],
  ["mirror", "mirror", "1FA9E"],
  ["stop", "stop sign", "1F6D1"],
  ["clown", "clown face", "1F921"],
  ["slow", "snail", "1F40C"],
  ["door", "door", "1F6AA"],
  ["window", "window", "1FA9F"],
  ["room", "house", "1F3E0"],
  ["home", "derelict house", "1F3DA"],
  ["soldier", "military helmet", "1FA96"],
  ["crown-scrawl", "crown", "1F451"],
  ["lightning", "high voltage", "26A1"],
  ["x-mark", "cross mark", "274C"],
  ["pointer-hand", "backhand index pointing right", "1F449"],
  ["sparkle-scrawl", "sparkles", "2728"],
  ["film-strip", "film frames", "1F39E"],
  ["cloud-scribble", "thought balloon", "1F4AD"],
  ["ad-lib", "speech balloon", "1F4AC"],
  ["anger", "right anger bubble", "1F5EF"],
  ["anger", "anger symbol", "1F4A2"],
  ["explode", "collision", "1F4A5"],
  ["spin", "dizzy", "1F4AB"],
  ["tears", "sweat droplets", "1F4A6"],
  ["run", "dashing away", "1F4A8"],
  ["music", "musical notes", "1F3B6"],
  ["ghost", "ghost", "1F47B"],
  ["death", "skull", "1F480"],
  ["alien", "alien", "1F47D"],
  ["robot", "robot", "1F916"],
  ["magic", "crystal ball", "1F52E"],
  ["time", "hourglass not done", "23F3"],
  ["forever", "infinity", "267E"],
  ["heart", "red heart", "2764"],
  ["heartbreak", "broken heart", "1F494"],
  ["love", "heart with arrow", "1F498"],
  ["star", "star", "2B50"],
  ["fame", "shooting star", "1F320"],
  ["night", "crescent moon", "1F319"],
  ["sun", "sun", "2600"],
  ["sky", "cloud", "2601"],
  ["rain", "cloud with rain", "1F327"],
  ["electric", "cloud with lightning", "1F329"],
  ["cold", "snowflake", "2744"],
  ["tears", "droplet", "1F4A7"],
  ["water", "water wave", "1F30A"],
  ["wind", "tornado", "1F32A"],
  ["candle", "candle", "1F56F"],
  ["lock", "key", "1F511"],
  ["prison", "locked", "1F512"],
  ["alarm", "bell", "1F514"],
  ["loud", "megaphone", "1F4E3"],
  ["fame", "microphone", "1F3A4"],
  ["instruments", "guitar", "1F3B8"],
  ["instruments", "musical keyboard", "1F3B9"],
  ["camera", "camera", "1F4F7"],
  ["phone", "mobile phone", "1F4F1"],
  ["love", "love letter", "1F48C"],
  ["words", "writing hand", "270D"],
  ["book", "open book", "1F4D6"],
  ["journey", "compass", "1F9ED"],
  ["places", "world map", "1F5FA"],
  ["mountain", "mountain", "26F0"],
  ["beach", "palm tree", "1F334"],
  ["tree", "deciduous tree", "1F333"],
  ["fall", "fallen leaf", "1F342"],
  ["flower", "rose", "1F339"],
  ["pain", "wilted flower", "1F940"],
  ["grow", "seedling", "1F331"],
  ["butterfly", "butterfly", "1F98B"],
  ["bird", "bird", "1F426"],
  ["diamond", "gem stone", "1F48E"],
  ["money", "money bag", "1F4B0"],
  ["win", "trophy", "1F3C6"],
  ["balloon", "balloon", "1F388"],
  ["party", "party popper", "1F389"],
  ["birthday", "birthday cake", "1F382"],
  ["drink", "wine glass", "1F377"],
  ["coffee", "hot beverage", "2615"],
  ["pill", "pill", "1F48A"],
  ["pain", "anatomical heart", "1FAC0"],
  ["mind", "brain", "1F9E0"],
  ["eyes", "eye", "1F441"],
  ["listen", "ear", "1F442"],
  ["strong", "raised fist", "270A"],
  ["strong", "flexed biceps", "1F4AA"],
  ["car", "automobile", "1F697"],
  ["plane", "airplane", "2708"],
  ["space", "rocket", "1F680"],
  ["boat", "sailboat", "26F5"],
  ["alarm", "alarm clock", "23F0"],
  ["mask", "performing arts", "1F3AD"],
  ["soldier", "shield", "1F6E1"],
  ["magic", "magic wand", "1FA84"],
  ["wild", "wolf", "1F43A"],
  ["peace", "dove", "1F54A"],
  ["memory", "film projector", "1F4FD"],
];
// paths inside microsoft/fluentui-emoji
const FLUENT = [
  "assets/Fire/Flat/fire_flat.svg",
  "assets/Red heart/Flat/red_heart_flat.svg",
  "assets/Sparkles/Flat/sparkles_flat.svg",
  "assets/Star/Flat/star_flat.svg",
  "assets/Glowing star/Flat/glowing_star_flat.svg",
  "assets/Crown/Flat/crown_flat.svg",
  "assets/Gem stone/Flat/gem_stone_flat.svg",
  "assets/Money bag/Flat/money_bag_flat.svg",
  "assets/Skull/Flat/skull_flat.svg",
  "assets/Ghost/Flat/ghost_flat.svg",
  "assets/Rainbow/Flat/rainbow_flat.svg",
  "assets/Sun/Flat/sun_flat.svg",
  "assets/Crescent moon/Flat/crescent_moon_flat.svg",
  "assets/Cloud with rain/Flat/cloud_with_rain_flat.svg",
  "assets/Snowflake/Flat/snowflake_flat.svg",
  "assets/Droplet/Flat/droplet_flat.svg",
  "assets/Collision/Flat/collision_flat.svg",
  "assets/High voltage/Flat/high_voltage_flat.svg",
  "assets/Butterfly/Flat/butterfly_flat.svg",
  "assets/Rose/Flat/rose_flat.svg",
  "assets/Four leaf clover/Flat/four_leaf_clover_flat.svg",
  "assets/Trophy/Flat/trophy_flat.svg",
  "assets/Party popper/Flat/party_popper_flat.svg",
  "assets/Balloon/Flat/balloon_flat.svg",
  "assets/Birthday cake/Flat/birthday_cake_flat.svg",
  "assets/Musical notes/Flat/musical_notes_flat.svg",
  "assets/Microphone/Flat/microphone_flat.svg",
  "assets/Guitar/Flat/guitar_flat.svg",
  "assets/Headphone/Flat/headphone_flat.svg",
  "assets/Camera/Flat/camera_flat.svg",
  "assets/Mobile phone/Flat/mobile_phone_flat.svg",
  "assets/Love letter/Flat/love_letter_flat.svg",
  "assets/Kiss mark/Flat/kiss_mark_flat.svg",
  "assets/Broken heart/Flat/broken_heart_flat.svg",
  "assets/Sparkling heart/Flat/sparkling_heart_flat.svg",
  "assets/Two hearts/Flat/two_hearts_flat.svg",
  "assets/Eyes/Flat/eyes_flat.svg",
  "assets/Brain/Flat/brain_flat.svg",
  "assets/Rocket/Flat/rocket_flat.svg",
  "assets/Ringed planet/Flat/ringed_planet_flat.svg",
  "assets/Alien/Flat/alien_flat.svg",
  "assets/Robot/Flat/robot_flat.svg",
  "assets/Crystal ball/Flat/crystal_ball_flat.svg",
  "assets/Hourglass done/Flat/hourglass_done_flat.svg",
  "assets/Alarm clock/Flat/alarm_clock_flat.svg",
  "assets/Wine glass/Flat/wine_glass_flat.svg",
  "assets/Hot beverage/Flat/hot_beverage_flat.svg",
  "assets/Pill/Flat/pill_flat.svg",
  "assets/Smiling face with sunglasses/Flat/smiling_face_with_sunglasses_flat.svg",
  "assets/Smiling face with horns/Flat/smiling_face_with_horns_flat.svg",
  "assets/Smiling face with halo/Flat/smiling_face_with_halo_flat.svg",
  "assets/Loudly crying face/Flat/loudly_crying_face_flat.svg",
  "assets/Face with tears of joy/Flat/face_with_tears_of_joy_flat.svg",
  "assets/Smiling face with heart-eyes/Flat/smiling_face_with_heart-eyes_flat.svg",
  "assets/Partying face/Flat/partying_face_flat.svg",
  "assets/Dove/Flat/dove_flat.svg",
  "assets/Snake/Flat/snake_flat.svg",
  "assets/Dragon/Flat/dragon_flat.svg",
  "assets/Mirror ball/Flat/mirror_ball_flat.svg",
  "assets/Cherry blossom/Flat/cherry_blossom_flat.svg",
];

// ── helpers ──────────────────────────────────────────────────────────────────
let failed = 0;
const fail = (msg) => { console.error(msg); failed++; };
const exists = async (p) => { try { await access(p); return true; } catch { return false; } };
async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'asset-fetch' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Minimal sfnt check: header, table directory in bounds, required tables; returns name + axes info. */
export function inspectFont(buf) {
  const tag = buf.toString('latin1', 0, 4);
  if (!(buf.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true')) throw new Error(`not an sfnt (${JSON.stringify(tag)})`);
  const n = buf.readUInt16BE(4);
  if (n < 4 || n > 64 || 12 + n * 16 > buf.length) throw new Error('bad table directory');
  const tables = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16, t = buf.toString('latin1', o, o + 4), off = buf.readUInt32BE(o + 8), len = buf.readUInt32BE(o + 12);
    if (off + len > buf.length) throw new Error(`table ${t} out of bounds`);
    tables[t] = { off, len };
  }
  for (const t of ['cmap', 'head', 'name', 'hmtx']) if (!tables[t]) throw new Error(`missing ${t}`);
  if (!tables.glyf && !tables['CFF ']) throw new Error('no outlines');
  const nm = tables.name, count = buf.readUInt16BE(nm.off + 2), strOff = nm.off + buf.readUInt16BE(nm.off + 4);
  const names = {};
  for (let i = 0; i < count; i++) {
    const r = nm.off + 6 + i * 12, plat = buf.readUInt16BE(r), id = buf.readUInt16BE(r + 6);
    const len = buf.readUInt16BE(r + 8), off = buf.readUInt16BE(r + 10);
    if (plat !== 3 || names[id]) continue;
    const s = buf.subarray(strOff + off, strOff + off + len);
    names[id] = Array.from({ length: s.length / 2 }, (_, k) => String.fromCharCode(s.readUInt16BE(k * 2))).join('');
  }
  let axes = null;
  if (tables.fvar) {
    const f = tables.fvar.off, ao = f + buf.readUInt16BE(f + 4), ac = buf.readUInt16BE(f + 8), as = buf.readUInt16BE(f + 10);
    axes = Array.from({ length: ac }, (_, k) => {
      const a = ao + k * as;
      return `${buf.toString('latin1', a, a + 4)}=${buf.readInt32BE(a + 8) / 65536}`;
    });
  }
  return { family: names[16] ?? names[1], style: names[17] ?? names[2], axes, outlines: tables.glyf ? 'TrueType' : 'CFF' };
}

/** Reject anything in an SVG that can run code or reach outside the file. */
export function checkSvg(text) {
  const t = text.replace(/^﻿/, '');
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t)) throw new Error('not an SVG');
  if (/<!DOCTYPE|<!ENTITY/i.test(t)) throw new Error('DTD / entity');
  if (/<\s*(script|foreignObject|iframe|object|embed|audio|video|image)\b/i.test(t)) throw new Error('forbidden element');
  if (/\son[a-z]+\s*=/i.test(t)) throw new Error('event handler');
  if (/javascript:|data:/i.test(t)) throw new Error('script / data URL');
  for (const m of t.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) if (!m[1].startsWith('#')) throw new Error(`external href ${m[1]}`);
  for (const m of t.matchAll(/url\(\s*['"]?([^'")]*)/gi)) if (!m[1].startsWith('#')) throw new Error(`external url(${m[1]})`);
  if (/@import/i.test(t)) throw new Error('@import');
  return t;
}

// ── fonts ────────────────────────────────────────────────────────────────────
const fontReport = [];
if (want('fonts')) {
  const dir = join(OUT, 'public/fonts');
  await mkdir(dir, { recursive: true });
  for (const [key, repo, licPath, licSuffix, files] of FONTS) {
    try {
      const licOut = join(dir, `${key}-${licSuffix}.txt`);
      const lic = (await get(raw(repo, licPath))).toString('utf8');
      if (!/SIL OPEN FONT LICENSE|Apache License/i.test(lic)) throw new Error(`license at ${licPath} is not OFL / Apache`);
      if (!(await exists(licOut))) await writeFile(licOut, lic);
      else if ((await readFile(licOut, 'utf8')) !== lic) console.log(`fonts ${key}: kept existing ${key}-${licSuffix}.txt (upstream copy differs)`);
    } catch (e) { fail(`fonts ${key} license: ${e.message}`); continue; }
    for (const [path, rename] of files) {
      const name = rename ?? path.split('/').pop();
      const out = join(dir, name);
      try {
        const buf = (await exists(out)) ? await readFile(out) : await get(raw(repo, path));
        const info = inspectFont(buf);
        if (info.axes && key !== 'Sixtyfour') throw new Error(`variable font (${info.axes.join(', ')})`);
        if (!(await exists(out))) await writeFile(out, buf);
        fontReport.push({ file: name, family: info.family, style: info.style, axes: info.axes, outlines: info.outlines, kb: Math.round(buf.length / 1024), source: `${repo}/${path}` });
        console.log(`font ${name}: ${info.family} / ${info.style}${info.axes ? ` [${info.axes.join(' ')}]` : ''} ${(buf.length / 1024).toFixed(0)} KB`);
      } catch (e) { fail(`font ${name}: ${e.message}`); }
    }
  }
}

// ── Noto Animated Emoji ──────────────────────────────────────────────────────
if (want('noto')) {
  const dir = join(OUT, 'public/emoji/noto');
  await mkdir(dir, { recursive: true });
  for (const cp of NOTO) {
    const out = join(dir, `${cp}.json`);
    if (await exists(out)) continue;
    try {
      const json = JSON.parse((await get(`https://fonts.gstatic.com/s/e/notoemoji/latest/${cp}/lottie.json`)).toString('utf8'));
      if (typeof json.fr !== 'number' || !Array.isArray(json.layers)) throw new Error('not a Lottie file');
      if (JSON.stringify(json).match(/"p"\s*:\s*"(https?:|data:)/)) throw new Error('external / embedded image asset');
      await writeFile(out, JSON.stringify(json));
      console.log(`emoji ${cp}: ${(JSON.stringify(json).length / 1024).toFixed(0)} KB`);
    } catch (e) { fail(`emoji ${cp}: ${e.message}`); }
  }
}

// ── OpenMoji black (line) SVG ────────────────────────────────────────────────
if (want('openmoji')) {
  const dir = join(OUT, 'public/emoji/openmoji');
  await mkdir(dir, { recursive: true });
  const index = [];
  for (const [use, annotation, hex] of OPENMOJI) {
    const out = join(dir, `${hex}.svg`);
    try {
      const svg = (await exists(out)) ? await readFile(out, 'utf8') : checkSvg((await get(raw('hfg-gmuend/openmoji', `black/svg/${hex}.svg`))).toString('utf8'));
      checkSvg(svg);
      if (!(await exists(out))) await writeFile(out, svg);
      index.push({ hexcode: hex, annotation, use });
    } catch (e) { fail(`openmoji ${hex} (${annotation}): ${e.message}`); }
  }
  await writeFile(join(dir, 'index.json'), JSON.stringify({
    source: `OpenMoji (CC BY-SA 4.0) black/svg @ ${SHA['hfg-gmuend/openmoji']} — https://openmoji.org`,
    icons: index,
  }, null, 1) + '\n');
  console.log(`openmoji: ${index.length}/${OPENMOJI.length}`);
}

// ── Fluent Emoji Flat SVG ────────────────────────────────────────────────────
if (want('fluent')) {
  const dir = join(OUT, 'public/emoji/fluent');
  await mkdir(dir, { recursive: true });
  const index = [];
  for (const path of FLUENT) {
    const name = path.split('/').pop().replace(/_flat\.svg$/, '');
    const out = join(dir, `${name}.svg`);
    try {
      const svg = (await exists(out)) ? await readFile(out, 'utf8') : checkSvg((await get(raw('microsoft/fluentui-emoji', path))).toString('utf8'));
      checkSvg(svg);
      const meta = JSON.parse((await get(raw('microsoft/fluentui-emoji', path.replace(/Flat\/[^/]+$/, 'metadata.json')))).toString('utf8'));
      if (!(await exists(out))) await writeFile(out, svg);
      index.push({ file: `${name}.svg`, name: path.split('/')[1], unicode: meta.unicode ?? null });
    } catch (e) { fail(`fluent ${name}: ${e.message}`); }
  }
  await writeFile(join(dir, 'index.json'), JSON.stringify({
    source: `Microsoft Fluent Emoji (MIT), Flat style @ ${SHA['microsoft/fluentui-emoji']} — https://github.com/microsoft/fluentui-emoji`,
    emoji: index,
  }, null, 1) + '\n');
  console.log(`fluent: ${index.length}/${FLUENT.length}`);
}

// ── ambientCG scans (CC0) ────────────────────────────────────────────────────
if (want('textures')) {
  const dir = join(OUT, 'public/textures');
  await mkdir(dir, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'acg-'));
  const zips = {};
  try {
    for (const [id, map, file, size] of TEXTURES) {
      const out = join(dir, file);
      if (await exists(out)) continue;
      try {
        if (!zips[id]) {
          zips[id] = join(tmp, `${id}.zip`);
          const buf = await get(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`);
          if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip');
          await writeFile(zips[id], buf);
        }
        const member = `${id}_1K-JPG_${map}.jpg`;
        const listing = execFileSync('unzip', ['-Z1', zips[id]], { encoding: 'utf8' }).split('\n');
        if (!listing.includes(member)) throw new Error(`no ${member} in zip`);
        execFileSync('unzip', ['-o', '-j', '-q', zips[id], member, '-d', tmp]);
        execFileSync('sips', ['-s', 'format', 'png', '--matchTo', '/System/Library/ColorSync/Profiles/Generic Gray Profile.icc',
          '-z', String(size), String(size), join(tmp, member), '--out', out], { stdio: 'ignore' });
        console.log(`texture ${file}: ${id} ${map} ${size}²`);
      } catch (e) { fail(`texture ${file}: ${e.message}`); }
    }
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

if (fontReport.length && args.includes('--font-report')) await writeFile(argVal('--font-report'), JSON.stringify(fontReport, null, 1));
if (failed) { console.error(`${failed} asset(s) failed`); process.exit(1); }
