// Cover-in-type (package 2A): the hero word filled with the album cover — the type as a window
// onto the sleeve (Peter Saville's Factory sleeves; poster type cut out of a photograph).
//
// troika maps a material's `map` across the text block's bounds (uv 0..1 over the word), so the
// word gets its own MeshBasicMaterial with a clone of the cover fill texture whose transform
// crops a band of the square cover to the word's aspect and drifts it slowly (a fraction of the
// cover per ten seconds — the image lives, the word stays still). A word split into letters
// (letter entrances, held / melisma treatments) gives every letter its own clone whose transform
// shows that letter's slice of the same band, so the image runs on across the letters as they
// move. The fill textures are already remapped into a band that reads on the ground
// (src/layers/cover/coverImage.ts: lifted on the dark ground, deepened on paper); the word keeps
// a thin outline in its own role colour so the letter shapes stay crisp against busy parts of the
// image. Flash / glow (pose.whiten) still work: the fill's tint goes toward the flash colour.
import { Color, MeshBasicMaterial, type Texture } from 'three';
import type { Text } from 'troika-three-text';

/** outline width (troika, share of the font size) and the share of the cover shown across the word */
export const COVER_FILL = { outline: '2.2%', window: 0.82, driftX: 0.09, driftY: 0.06 };

interface Fill {
  dark: Texture;
  light: Texture;
  material: MeshBasicMaterial;
  color: Color;
}

interface GlyphFill extends Fill {
  /** caret extent of the letter in the word (troika units) */
  x0: number;
  x1: number;
}

function makeFill(dark: Texture, light: Texture): Fill {
  const d = dark.clone();
  const l = light.clone();
  return { dark: d, light: l, material: new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, map: d }), color: new Color(1, 1, 1) };
}

export class CoverFill {
  private readonly word: Fill;
  private readonly glyphs = new Map<Text, GlyphFill>();
  private readonly src: { dark: Texture; light: Texture };
  private readonly phase: number;
  /** this frame's band: repeat / offset of the word, its block left and width, light (paper) fill */
  private readonly band = { rx: 1, ry: 1, ox: 0, oy: 0, b0: 0, w: 1, light: false };

  constructor(dark: Texture, light: Texture, seed: number) {
    this.src = { dark, light };
    this.word = makeFill(dark, light);
    this.phase = (seed % 1000) / 159;
  }

  get material(): MeshBasicMaterial {
    return this.word.material;
  }

  /** Point the word mesh at the fill (once, at build). */
  attach(mesh: Text): void {
    mesh.material = this.word.material;
    mesh.color = this.word.color;
  }

  /** Point a letter mesh (split from the word) at its own slice of the fill. */
  attachGlyph(mesh: Text, x0: number, x1: number): void {
    const f: GlyphFill = { ...makeFill(this.src.dark, this.src.light), x0, x1 };
    this.glyphs.set(mesh, f);
    mesh.material = f.material;
    mesh.color = f.color;
  }

  /** Per frame, before styling: the fill for the polarity and the drifting band cropped to the word. */
  update(wordMesh: Text, t: number, paper: number): void {
    const b = wordMesh.textRenderInfo?.blockBounds;
    const aspect = b ? Math.max(0.2, (b[2] - b[0]) / Math.max(1e-3, b[3] - b[1])) : 3;
    const w = COVER_FILL.window;
    const band = this.band;
    band.rx = aspect >= 1 ? w : w * aspect;
    band.ry = aspect >= 1 ? w / aspect : w;
    band.ox = (1 - band.rx) * (0.5 + 0.5 * Math.sin(t * COVER_FILL.driftX + this.phase));
    band.oy = (1 - band.ry) * (0.5 + 0.5 * Math.cos(t * COVER_FILL.driftY + 1.7 * this.phase));
    band.b0 = b ? b[0] : 0;
    band.w = b ? Math.max(1e-3, b[2] - b[0]) : 1;
    band.light = paper > 0.5;
    const tex = this.pick(this.word);
    tex.repeat.set(band.rx, band.ry);
    tex.offset.set(band.ox, band.oy);
  }

  private pick(f: Fill): Texture {
    const tex = this.band.light ? f.light : f.dark;
    if (f.material.map !== tex) f.material.map = tex;
    return tex;
  }

  /** Tint + outline of the word mesh (outline off while blurred / stroked: the layer owns troika's outline then). */
  styleWord(mesh: Text, opacity: number, blur: number, stroke: number, outline: Color, whiten: number, flash: Color): void {
    this.style(this.word, mesh, opacity, blur, stroke, outline, whiten, flash);
  }

  /** The same for one letter: its slice of the band, its own tint (letters whiten one by one). */
  styleGlyph(mesh: Text, opacity: number, blur: number, stroke: number, outline: Color, whiten: number, flash: Color): void {
    const f = this.glyphs.get(mesh);
    if (!f) return;
    const band = this.band;
    const tex = this.pick(f);
    const gb = mesh.textRenderInfo?.blockBounds;
    const gw = gb ? gb[2] - gb[0] : f.x1 - f.x0;
    tex.repeat.set((band.rx * gw) / band.w, band.ry);
    tex.offset.set(band.ox + (band.rx * (f.x0 - band.b0)) / band.w, band.oy);
    this.style(f, mesh, opacity, blur, stroke, outline, whiten, flash);
  }

  private style(f: Fill, mesh: Text, opacity: number, blur: number, stroke: number, outline: Color, whiten: number, flash: Color): void {
    f.color.setRGB(1, 1, 1);
    if (whiten > 0) f.color.lerp(flash, Math.min(1, whiten));
    if (blur <= 0.05 && stroke <= 0.001) {
      if (mesh.outlineWidth !== COVER_FILL.outline) mesh.outlineWidth = COVER_FILL.outline;
      mesh.outlineColor = outline;
      mesh.outlineOpacity = opacity;
    } else if (mesh.outlineWidth !== 0) {
      mesh.outlineWidth = 0;
    }
  }

  dispose(): void {
    for (const f of [this.word, ...this.glyphs.values()]) {
      f.material.dispose();
      f.dark.dispose();
      f.light.dispose();
    }
    this.glyphs.clear();
  }
}
