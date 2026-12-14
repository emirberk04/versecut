// Mip levels of the bloom blur, changed safely while the pass is in use.
//
// The library's `levels` setter disposes the whole pass, its two materials included, and goes on
// using them. src/stage/warmup.ts keepShaders empties the uniforms of a disposed material, so
// the blur threw in every later frame: the picture froze (and the song log stopped) from the next
// bloom frame after a quality cap (wallpaper mostly covered) or a window resize that changed the
// level count. Only the render targets may go; the materials sit this dispose out.
import type { Material } from 'three';

export interface BlurPass { levels: number; downsamplingMaterial: Material; upsamplingMaterial: Material }

export function setBlurLevels(pass: unknown, levels: number): void {
  const blur = pass as BlurPass;
  if (blur.levels === levels) return;
  const keep = [blur.downsamplingMaterial, blur.upsamplingMaterial];
  for (const m of keep) m.dispose = () => undefined;
  try { blur.levels = levels; } finally { for (const m of keep) delete (m as Partial<Material>).dispose; }
}
