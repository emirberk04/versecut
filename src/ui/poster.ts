// Posters for the pack gallery. A built-in pack's picture is a real frame of the engine under that
// pack (public/previews, scripts/pack-pictures.mjs) with the pack's own faces and lyric colours on
// top, so the picture is what the pack does. Auto and packs with changed scenery fall back to CSS.
// No real song text, no covers — neutral invented words only.
import { sceneSketch } from './customizeArt';
import { fontFace, TYPE_SYSTEMS } from '../style/catalog';
import packInk from '../style/packInk.json';
import { styleStore } from '../style/store';
import { packArt, type PackArt, type PosterMotif } from '../style/packs';
import type { Pack } from '../style/profile';
import { h } from './dom';
import { hexToRgb, inkOn, contrast, toCss } from './logic';

interface Face { css: string; transform: string }

function faceOf(systemId: string, slot: 'primary' | 'accent' | 'detail'): Face {
  const sys = TYPE_SYSTEMS.find((s) => s.id === systemId) ?? TYPE_SYSTEMS[0];
  const ref = sys[slot] ?? (slot === 'accent' ? sys.primary : undefined);
  const f = ref ? fontFace(ref.font) : undefined;
  if (!f) return { css: 'ui-monospace, "SF Mono", Menlo, monospace', transform: 'uppercase' };
  const c = ref?.case ?? f.transform;
  return { css: f.css, transform: c === 'uppercase' || c === 'lowercase' ? c : 'none' };
}

function motifLayer(m: PosterMotif, words: string[]): HTMLElement {
  const el = h('div', { class: `pm pm-${m}` });
  const sketch = sceneSketch(m);
  if (sketch) { el.classList.add('pm-sketch'); el.appendChild(sketch); return el; }
  if (m === 'cutpaper') for (let i = 0; i < 4; i++) el.appendChild(h('i', { class: `s${i}` }));
  else if (m === 'blobs') for (let i = 0; i < 5; i++) el.appendChild(h('i', { class: `b${i}` }));
  else if (m === 'glow') el.append(h('i', { class: 'sun' }), h('i', { class: 'road' }));
  else if (m === 'silhouette') el.append(h('i', { class: 'head' }), h('i', { class: 'land' }));
  else if (m === 'wall') {
    for (let r = 0; r < 9; r++) el.appendChild(h('span', null, Array.from({ length: 6 }, (_, i) => words[(r + i) % words.length]).join(' ')));
  } else if (m === 'riso') el.append(h('i', { class: 'r0' }), h('i', { class: 'r1' }));
  return el;
}

/** resolve readable colours for a pack's art (custom colours may need a new ink) */
export function posterColors(art: PackArt): { bg: string; ink: string; accent: string } {
  const bg = hexToRgb(art.bg) ?? [0.08, 0.08, 0.09];
  let ink = hexToRgb(art.ink) ?? inkOn(bg);
  if (contrast(ink, bg) < 4.5) ink = inkOn(bg);
  return { bg: toCss(bg), ink: toCss(ink), accent: art.accent };
}

/** the pack whose real picture fits this one: itself, or the base a custom pack left untouched */
export function pictureOf(pack: Pack | undefined): string | null {
  if (!pack || pack.id === 'auto') return null;
  if (pack.builtIn) return pack.id in packInk ? pack.id : null;
  const base = pack.basedOn ? styleStore.pack(pack.basedOn) : undefined;
  if (!base || !(base.id in packInk)) return null;
  const look = (p: Pack) => JSON.stringify([p.profile.scenes, p.profile.looks, p.profile.palette, p.profile.polarity]);
  return look(base) === look(pack) ? base.id : null;
}

export function posterEl(pack: Pack | undefined, kind: 'hero' | 'card' | 'thumb' = 'card'): HTMLElement {
  const own = pack?.profile.typeSystems;
  const art = { ...packArt(pack), ...(Array.isArray(own) && own.length ? { system: own[0] } : null) };
  const pic = pictureOf(pack);
  const shot = pic ? (packInk as Record<string, { text: string; hero: string; deep: string }>)[pic] : null;
  const col = shot ? { bg: shot.deep, ink: shot.text, accent: shot.hero } : posterColors(art);
  const prim = faceOf(art.system, 'primary');
  const acc = faceOf(art.system, 'accent');
  const isAuto = pack?.id === 'auto';
  const el = h('div', {
    class: `ui-poster ui-poster-${kind}${isAuto ? ' ui-poster-auto' : ''}`,
    style: `--pb:${col.bg};--pi:${col.ink};--pa:${col.accent}`,
    'aria-hidden': 'true',
    lang: 'en',
  });
  if (pic) {
    el.classList.add('ui-poster-shot');
    el.appendChild(h('img', { class: 'p-shot', src: `/previews/${pic}${kind === 'card' ? '-card' : ''}.webp`, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }));
  } else el.appendChild(motifLayer(art.motif, [art.words[0], art.words[1]].map((w) => w.toUpperCase())));
  if (isAuto) {
    // a collage of the engine's faces: every song gets its own edit
    const f = (id: string) => fontFace(id)?.css ?? 'serif';
    el.appendChild(h('div', { class: 'pa-col' },
      h('span', { class: 'a0', style: `font-family:${f('instrument-serif-italic')}` }, 'every'),
      h('span', { class: 'a1', style: `font-family:${f('league-gothic')}` }, 'SONG'),
      h('span', { class: 'a2', style: `font-family:${f('danfo')}` }, 'gets'),
      h('span', { class: 'a3', style: `font-family:${f('mr-dafoe')}` }, 'its own'),
      h('span', { class: 'a4', style: `font-family:${f('archivo-xcond-italic')}` }, 'EDIT'),
    ));
  } else {
    el.appendChild(h('div', { class: 'pw' },
      h('span', { class: 'p-big', style: `font-family:${prim.css};text-transform:${prim.transform};${bigSize(art)}` }, art.words[0]),
      h('span', { class: 'p-small', style: `font-family:${acc.css};text-transform:${acc.transform};${smallSize(art)}` }, art.words[1]),
    ));
  }
  if (kind !== 'thumb') el.appendChild(h('div', { class: 'p-foot' }, h('span', null, pack ? pack.name.en : ''), h('span', null, 'Nº ' + String(posterNumber(pack?.id ?? '')).padStart(2, '0'))));
  return el;
}

/** rough advance width of a face in em per character, for fitting the big word without measuring */
const WIDTH: Record<string, number> = {
  'instrument-serif': 0.39, 'league-gothic': 0.35, 'titan-one': 0.68, anton: 0.46, 'cormorant-italic': 0.39, syne: 1.16, michroma: 0.92, 'special-elite': 0.55,
  poiret: 0.41, 'train-one': 0.70, 'inter-tight-black': 0.71, limelight: 0.69, 'departure-mono': 0.64, rye: 0.73, 'space-mono-bold': 0.61, 'bodoni-moda': 0.60,
  'cinzel-deco': 0.61, 'fraunces-supersoft': 0.45, 'major-mono': 0.74, italiana: 0.53, 'big-shoulders-stencil': 0.45, 'yuji-boku': 0.57, jost: 0.61, fredericka: 0.48,
  pixelify: 0.53, modak: 0.50, shrikhand: 0.61, barrio: 0.47, danfo: 0.56, plaster: 0.70, 'syne-tactile': 0.50, uncial: 0.62,
  matemasie: 0.69,
};
function bigSize(art: PackArt): string {
  const sys = TYPE_SYSTEMS.find((s) => s.id === art.system);
  const em = WIDTH[sys?.primary.font ?? ''] ?? 0.6;
  const len = Math.max(1, art.words[0].length);
  const card = Math.min(22, 82 / (len * em));
  const hero = Math.min(12, 52 / (len * em));
  return `--fs:${card.toFixed(2)}cqw;--fsh:${hero.toFixed(2)}cqw`;
}

/** the second line only shrinks when a wide face would run off the edge */
const SMALL_WIDTH: Record<string, number> = { ...WIDTH, ultra: 0.82, monoton: 0.82, 'bungee-shade': 0.85, oi: 0.9, 'climate-crisis': 0.88, plaster: 0.7, 'permanent-marker': 0.66, 'rock-salt': 0.85 };
function smallSize(art: PackArt): string {
  const sys = TYPE_SYSTEMS.find((s) => s.id === art.system);
  const em = SMALL_WIDTH[sys?.accent?.font ?? sys?.primary.font ?? ''] ?? 0.5;
  const len = Math.max(1, art.words[1].length);
  return `--fss:${Math.min(11, 82 / (len * em)).toFixed(2)}cqw;--fssh:${Math.min(6, 50 / (len * em)).toFixed(2)}cqw`;
}

/** a real frame of the scene (scripts/pack-pictures.mjs) for its Customize card */
export function sceneSwatch(sceneId: string): HTMLElement {
  return h('div', { class: 'ui-poster ui-poster-swatch', 'aria-hidden': 'true' },
    h('img', { class: 'p-shot', src: `/previews/scene-${sceneId}.webp`, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }));
}

let numbers: Map<string, number> | null = null;
function posterNumber(id: string): number {
  if (!numbers) numbers = new Map();
  if (!numbers.has(id)) {
    let x = 7;
    for (const c of id) x = (x * 31 + c.charCodeAt(0)) % 97;
    numbers.set(id, x + 1);
  }
  return numbers.get(id)!;
}
