// Minimal typings for troika-three-text 0.54 (the package ships d.ts files but does not
// reference them from package.json, and they are mostly `any`). Only what we use.
declare module 'troika-three-text' {
  import type { Color, Material, Mesh } from 'three';

  export interface TroikaTextRenderInfo {
    /** [minX, minY, maxX, maxY] of the block (CSS-like line box) */
    blockBounds: [number, number, number, number];
    /** [minX, minY, maxX, maxY] tight around the visible glyph paths */
    visibleBounds: [number, number, number, number];
    /** 4 floats per glyph: minX, minY, maxX, maxY of its quad */
    glyphBounds: Float32Array;
    /** 4 floats per character: start X, end X, bottom Y, top Y */
    caretPositions?: Float32Array;
    // NOTE: ascender / descender / capHeight / xHeight / lineHeight / topBaseline are documented
    // by troika but undefined in 0.54 — see src/layers/text/fontMetrics.ts.
  }

  export class Text extends Mesh {
    text: string;
    font: string | null;
    fontSize: number;
    letterSpacing: number;
    lineHeight: number | 'normal';
    maxWidth: number;
    whiteSpace: 'normal' | 'nowrap';
    textAlign: 'left' | 'right' | 'center' | 'justify';
    anchorX: number | string;
    anchorY: number | string;
    color: number | string | Color | null;
    material: Material;
    fillOpacity: number;
    outlineWidth: number | string;
    outlineColor: number | string | Color;
    outlineOpacity: number;
    outlineBlur: number | string;
    outlineOffsetX: number | string;
    outlineOffsetY: number | string;
    strokeWidth: number | string;
    strokeColor: number | string | Color;
    strokeOpacity: number;
    /** [minX, minY, maxX, maxY] in the text's local units, or null */
    clipRect: [number, number, number, number] | null;
    depthOffset: number;
    sdfGlyphSize: number | null;
    unicodeFontsURL: string | null;
    readonly textRenderInfo: TroikaTextRenderInfo | null;
    sync(callback?: () => void): void;
    dispose(): void;
  }

  export function preloadFont(
    options: { font?: string; characters?: string | string[]; sdfGlyphSize?: number },
    callback: () => void,
  ): void;

  export function getTextRenderInfo(
    args: {
      text: string; font?: string; fontSize?: number; letterSpacing?: number;
      anchorX?: number | string; anchorY?: number | string; whiteSpace?: 'normal' | 'nowrap';
    },
    callback: (info: TroikaTextRenderInfo) => void,
  ): void;

  export function configureTextBuilder(config: {
    defaultFontURL?: string;
    unicodeFontsURL?: string;
    sdfGlyphSize?: number;
    useWorker?: boolean;
  }): void;
}
