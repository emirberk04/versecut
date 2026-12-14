// Album artwork → dominant colours (DOM side of src/layers/shared/palette.ts): decode the data
// URL, draw it into a 48×48 canvas (the browser's downsampling averages the pixels) and hand
// the RGBA array to the pure extractor.
import { extractSwatches, type Swatch } from '../shared/palette';

export const ARTWORK_SAMPLE_SIZE = 48;

export async function artworkSwatches(dataUrl: string): Promise<Swatch[]> {
  const img = new Image();
  img.decoding = 'async';
  img.src = dataUrl;
  await img.decode();
  const n = ARTWORK_SAMPLE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return [];
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, n, n);
  return extractSwatches(g.getImageData(0, 0, n, n).data);
}
