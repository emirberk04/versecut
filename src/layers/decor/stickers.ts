// Die-cut sticker art (package 12B): Fluent Emoji (flat, MIT) and OpenMoji line icons
// (CC BY-SA 4.0), both bundled in public/emoji and loaded from the app's own origin on first use.
//
// The SVG is drawn once into a canvas on a white sheet that follows its silhouette: the mask is
// the art grown by the white border, with everything it encloses filled (a line icon becomes a
// solid sticker, not a wire). The sprite shader (meshes.ts, u_kind 1) does paper tone, ink,
// shadow and peeling, so one texture serves every palette.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

const SIZE = 384;
/** share of the canvas the art takes; the rest is the border, the shadow and room for the flap */
export const STICKER_ART = 0.62;
/** white border (share of the canvas) */
const BORDER = 0.028;
/** the whole sticker (art + border) as a share of the canvas */
export const STICKER_SPAN = STICKER_ART + 2 * BORDER;

export interface StickerArt {
  texture: CanvasTexture;
  /** black line art: the shader inks it with a palette colour */
  line: boolean;
  /** dominant hue of colour art (radians, OKLab-like a/b plane of plain RGB), null = colourless */
  hue: number | null;
}

/** 'fluent/fire' | 'openmoji/1F525' → bundled file */
export const stickerUrl = (id: string): string => `${(import.meta.env?.BASE_URL as string | undefined) ?? '/'}emoji/${id}.svg`;
export const isLineSticker = (id: string): boolean => id.startsWith('openmoji/');

/** Everything the border encloses becomes paper: flood from the corner over the empty pixels (pure, tests). */
export function fillEnclosed(alpha: Uint8ClampedArray, n: number): void {
  const out = new Uint8Array(n * n);
  const stack = [0];
  out[0] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % n, y = (i - x) / n;
    const go = (j: number) => { if (!out[j] && alpha[j] < 128) { out[j] = 1; stack.push(j); } };
    if (x > 0) go(i - 1);
    if (x < n - 1) go(i + 1);
    if (y > 0) go(i - n);
    if (y < n - 1) go(i + n);
  }
  // an enclosed pixel is solid; the outer edge keeps its antialiasing (its outside neighbour was flooded)
  for (let i = 0; i < n * n; i++) if (!out[i] && alpha[i] < 128) alpha[i] = 255;
  for (let i = 0; i < n * n; i++) {
    if (alpha[i] < 128 || alpha[i] === 255) continue;
    const x = i % n, y = (i - x) / n;
    const edge = (x > 0 && out[i - 1]) || (x < n - 1 && out[i + 1]) || (y > 0 && out[i - n]) || (y < n - 1 && out[i + n]);
    if (!edge) alpha[i] = 255;
  }
}

/** Dominant hue of the art: saturation-weighted mean direction (null: grey). */
export function artHue(rgba: Uint8ClampedArray): number | null {
  let a = 0, b = 0, w = 0;
  for (let i = 0; i < rgba.length; i += 16) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i] / 255, g = rgba[i + 1] / 255, bl = rgba[i + 2] / 255;
    a += r - 0.5 * (g + bl);
    b += 0.866 * (g - bl);
    w++;
  }
  return w && Math.hypot(a, b) / w > 0.08 ? Math.atan2(b, a) : null;
}

export const rgbHue = (c: readonly number[]): number => Math.atan2(0.866 * (c[1] - c[2]), c[0] - 0.5 * (c[1] + c[2]));

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

async function build(id: string): Promise<StickerArt | null> {
  const res = await fetch(stickerUrl(id));
  if (!res.ok) return null;
  const line = isLineSticker(id);
  let svg = await res.text();
  // OpenMoji's 2/72 line is too fine at sticker size
  if (line) svg = svg.replace(/stroke-width="[\d.]+"/g, 'stroke-width="3.1"').replace('<svg ', '<svg width="72" height="72" ');
  svg = svg.replace(/(<svg[^>]*?)\swidth="\d+"\sheight="\d+"/, `$1 width="${SIZE}" height="${SIZE}"`);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  // OpenMoji pictures sit inside a margin of ~1/8 of their box
  const s = SIZE * STICKER_ART * (line ? 1.28 : 1.06);
  const at = (SIZE - s) / 2;
  const [art, ac] = canvas();
  ac.drawImage(img, at, at, s, s);
  const hue = line ? null : artHue(ac.getImageData(0, 0, SIZE, SIZE).data);
  // the sheet: the art's silhouette stamped around a circle, holes filled, painted white
  const [sheet, sc] = canvas();
  const rad = SIZE * BORDER;
  for (const k of [0.5, 1]) for (let i = 0; i < 40; i++) {
    const a = (i / 40) * 2 * Math.PI;
    sc.drawImage(art, Math.cos(a) * rad * k, Math.sin(a) * rad * k);
  }
  const px = sc.getImageData(0, 0, SIZE, SIZE);
  const alpha = new Uint8ClampedArray(SIZE * SIZE);
  for (let i = 0; i < alpha.length; i++) alpha[i] = px.data[i * 4 + 3];
  fillEnclosed(alpha, SIZE);
  for (let i = 0; i < alpha.length; i++) {
    px.data[i * 4] = px.data[i * 4 + 1] = px.data[i * 4 + 2] = 255;
    px.data[i * 4 + 3] = alpha[i];
  }
  sc.putImageData(px, 0, 0);
  sc.drawImage(art, 0, 0);
  const texture = new CanvasTexture(sheet);
  texture.colorSpace = SRGBColorSpace;
  texture.premultiplyAlpha = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  return { texture, line, hue };
}

/** Per-song cache; textures belong to the library (an item only borrows them). */
export class StickerLibrary {
  private art = new Map<string, StickerArt | null>();
  private pending = new Set<string>();
  private generation = 0;

  preload(id: string): void {
    if (this.art.has(id) || this.pending.has(id)) return;
    const gen = this.generation;
    this.pending.add(id);
    build(id).catch(() => null).then((a) => {
      if (gen !== this.generation) { a?.texture.dispose(); return; }
      this.pending.delete(id);
      this.art.set(id, a);
    });
  }

  /** The art when ready, undefined while loading, null when it failed. */
  get(id: string): StickerArt | null | undefined {
    const a = this.art.get(id);
    if (a === undefined) this.preload(id);
    return a;
  }

  clear(): void {
    this.generation++;
    for (const a of this.art.values()) a?.texture.dispose();
    this.art.clear();
    this.pending.clear();
  }
}
