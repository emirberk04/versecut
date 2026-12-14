// A small cache of Canvas2D atlases for the scenes that draw text / data once per song
// (title-list, word-map; package 11D). Same rules as the type-wall atlas: drawn when the plan
// arrives (not at the mood lock), turned into an ImageBitmap (uploads without a canvas
// readback), cached per key, black until ready. Browser only.
import type { SceneTexture } from './types';

interface Entry { image: TexImageSource | null; flipped: boolean; done: Promise<void> }

export class AtlasCache {
  private readonly cache = new Map<string, Entry>();
  private readonly max: number;
  constructor(max = 3) { this.max = max; }

  /** start (or find) the atlas for `key`; `draw` paints a w × h canvas (may await between slices) */
  prepare(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => Promise<void> | void): Promise<void> | null {
    if (typeof document === 'undefined') return null;
    let e = this.cache.get(key);
    if (!e) {
      e = { image: null, flipped: false, done: Promise.resolve() };
      const entry = e;
      entry.done = (async () => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const g = canvas.getContext('2d');
        if (!g) return;
        await draw(g, canvas);
        let image: TexImageSource = canvas;
        let flipped = false;
        if (typeof createImageBitmap !== 'undefined') {
          try {
            image = await createImageBitmap(canvas, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
            flipped = true;
          } catch { /* keep the canvas */ }
        }
        entry.image = image;
        entry.flipped = flipped;
      })().catch((err) => console.warn('[background] atlas failed:', err));
      this.cache.set(key, entry);
      while (this.cache.size > this.max) {
        const [oldKey, old] = this.cache.entries().next().value as [string, Entry];
        if (old.image && 'close' in old.image) (old.image as ImageBitmap).close();
        this.cache.delete(oldKey);
      }
    }
    return e.done;
  }

  /** the scene texture for `key` after prepare(): the image, or black + `ready` while drawing */
  texture(key: string, done: Promise<void> | null, info: [number, number, number, number]): SceneTexture | null {
    const e = this.cache.get(key);
    if (e?.image) return { image: e.image, info, flipY: !e.flipped, shared: true };
    return done ? { image: null, info, ready: done } : null;
  }
}

export const nextFrame = () => new Promise<void>((res) => {
  if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => res());
  else setTimeout(res, 16);
});
