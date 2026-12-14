// Album cover → GPU material (package 2A), DOM side: decode the artwork data URL once per song,
// analyse a 64×64 downsample (./coverStats.ts) and build the textures the treatments sample:
//   • `texture`: the cover itself (512², sRGB, mipmapped) — duotone, collage, crop cuts;
//   • `typeDark` / `typeLight`: fill versions for cover-in-type. A word filled with the raw cover
//     can vanish into the background (a dark sleeve on a dark ground), so the fill is remapped
//     into a band that always reads against the song's ground: lifted (sRGB ≥ TYPE_FILL.darkFloor)
//     on the dark ground, deepened (≤ TYPE_FILL.lightCeil) on light paper. Hue and the image stay.
// No network: the data URL comes from now-playing (or the demo's generated cover).
import { CanvasTexture, LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace, type Texture } from 'three';
import { TYPE_FILL, coverStats, type CoverStats } from './coverStats';

export const COVER_SAMPLE = 64;
export const COVER_TEXTURE_SIZE = 512;

export interface CoverImage {
  stats: CoverStats;
  texture: Texture;
  typeDark: Texture;
  typeLight: Texture;
  dispose(): void;
}

function canvas(n: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true });
  return g ? [c, g] : null;
}

function texOf(c: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Remap every channel into [lo, hi] (sRGB), keeping the image (a linear ramp keeps the tones' order). */
export function remapBand(data: Uint8ClampedArray, lo: number, hi: number): void {
  const a = lo * 255;
  const k = hi - lo;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = a + data[i] * k;
    data[i + 1] = a + data[i + 1] * k;
    data[i + 2] = a + data[i + 2] * k;
    data[i + 3] = 255;
  }
}

export async function loadCoverImage(dataUrl: string): Promise<CoverImage | null> {
  const img = new Image();
  img.decoding = 'async';
  img.src = dataUrl;
  await img.decode();
  const small = canvas(COVER_SAMPLE);
  const big = canvas(COVER_TEXTURE_SIZE);
  const dark = canvas(COVER_TEXTURE_SIZE);
  const light = canvas(COVER_TEXTURE_SIZE);
  if (!small || !big || !dark || !light) return null;
  // centre-crop non-square art to a square (Apple Music covers are square; guard anyway)
  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height) || 1;
  const sx = ((img.naturalWidth || img.width) - side) / 2;
  const sy = ((img.naturalHeight || img.height) - side) / 2;
  for (const [, g] of [small, big]) {
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, sx, sy, side, side, 0, 0, g.canvas.width, g.canvas.height);
  }
  const stats = coverStats(small[1].getImageData(0, 0, COVER_SAMPLE, COVER_SAMPLE).data, COVER_SAMPLE);
  const src = big[1].getImageData(0, 0, COVER_TEXTURE_SIZE, COVER_TEXTURE_SIZE);
  const d = new ImageData(new Uint8ClampedArray(src.data), COVER_TEXTURE_SIZE, COVER_TEXTURE_SIZE);
  remapBand(d.data, TYPE_FILL.darkFloor, 1);
  dark[1].putImageData(d, 0, 0);
  const l = new ImageData(new Uint8ClampedArray(src.data), COVER_TEXTURE_SIZE, COVER_TEXTURE_SIZE);
  remapBand(l.data, 0, TYPE_FILL.lightCeil);
  light[1].putImageData(l, 0, 0);
  const texture = texOf(big[0]);
  const typeDark = texOf(dark[0]);
  const typeLight = texOf(light[0]);
  return {
    stats, texture, typeDark, typeLight,
    dispose() { texture.dispose(); typeDark.dispose(); typeLight.dispose(); },
  };
}
