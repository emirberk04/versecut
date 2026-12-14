import { MipmapBlurPass } from 'postprocessing';
import { Material, type ShaderMaterial } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setBlurLevels } from './blurLevels';

const original = Material.prototype.dispose;
afterEach(() => { Material.prototype.dispose = original; });

describe('setBlurLevels', () => {
  it('a level change never disposes the materials the pass goes on using (frozen wallpaper, 11 Dec 2026)', () => {
    // what stage/warmup.ts keepShaders does to a disposed, compiled material
    Material.prototype.dispose = function (this: Material) { (this as ShaderMaterial).uniforms = {}; };
    const pass = new MipmapBlurPass();
    pass.setSize(1512, 982);
    for (const n of [7, 4, 5]) {
      setBlurLevels(pass, n);
      expect(pass.levels).toBe(n);
      const down = (pass as unknown as { downsamplingMaterial: ShaderMaterial & { setSize(w: number, h: number): void } }).downsamplingMaterial;
      expect(() => down.setSize(100, 50)).not.toThrow();
    }
    // a real dispose still reaches them
    pass.dispose();
    expect(Object.keys((pass as unknown as { upsamplingMaterial: ShaderMaterial }).upsamplingMaterial.uniforms)).toHaveLength(0);
  });
});
