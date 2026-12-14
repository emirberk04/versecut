// Paket 11A: flat graphic elements the text layer draws next to its words — the entrance's
// bars (Saul Bass, `bass-bars`), the layout's plate behind a word (Barbara Kruger, `kruger-bar`)
// and the light-pen's point. All live in the word's REST frame (slot space, word units at font
// size 100): they never move with the entrance pose, so a bar or a plate is a fixed graphic the
// word moves against, exactly like a mask.
//
// Colours come from the palette roles; a plate is pushed until the text on it reads (WCAG ≥ 4.5).
import { AdditiveBlending, Color, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, ShaderMaterial } from 'three';
import type { PaletteRoles } from '../shared/palette';
import type { Rect } from './entrances/types';

const UNIT = new PlaneGeometry(1, 1);

/** A flat axis-aligned rect mesh (bar / plate), invisible until set. */
export class FlatRect {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(renderOrder: number) {
    const mat = new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, color: new Color() });
    this.mesh = new Mesh(UNIT, mat);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set(rect: Rect, color: Color, opacity: number, z = -0.5): void {
    const w = rect[2] - rect[0];
    const h = rect[3] - rect[1];
    this.mesh.visible = opacity > 0.002 && w > 0.01 && h > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.set((rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2, z);
    this.mesh.scale.set(w, h, 1);
    this.mesh.material.color.copy(color);
    this.mesh.material.opacity = opacity;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
  }
}

const PEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv - 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const PEN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  float r = length(vUv) * 2.0;
  // a hot white core in a coloured bloom (exposure falls off like a lamp, not a disc)
  float core = exp(-r * r * 60.0);
  float bloom = exp(-r * r * 7.0) * (1.0 - smoothstep(0.7, 1.0, r));
  vec3 col = mix(uColor, vec3(1.0), core);
  gl_FragColor = vec4(col * (core + 0.55 * bloom) * uOpacity, 1.0);
}`;

/** light-pen point: additive radial sprite, `size` = diameter in word units */
export class PenPoint {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor() {
    const mat = new ShaderMaterial({
      vertexShader: PEN_VERT, fragmentShader: PEN_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(1, 1, 1) }, uOpacity: { value: 0 } },
    });
    this.mesh = new Mesh(UNIT, mat);
    this.mesh.renderOrder = 101;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set(x: number, y: number, size: number, color: Color, opacity: number): void {
    this.mesh.visible = opacity > 0.003;
    if (!this.mesh.visible) return;
    this.mesh.position.set(x, y, 0.5);
    this.mesh.scale.set(size, size, 1);
    (this.mesh.material.uniforms.uColor.value as Color).copy(color);
    this.mesh.material.uniforms.uOpacity.value = opacity;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
  }
}

// ---- colour ----------------------------------------------------------------------------------

type RGB = readonly [number, number, number];

function lin(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an sRGB colour (0..1 channels) */
export function luminance(c: RGB): number {
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** minimum WCAG contrast between a plate and the text set on it */
export const PLATE_CONTRAST = 4.5;

/**
 * Kruger plate colour (sRGB): the palette accent, pushed towards the far side from the text
 * (darker under light text, lighter under dark ink on paper) until the text reads on it. Pure.
 */
export function plateColor(roles: PaletteRoles): [number, number, number] {
  const text = roles.text;
  const darkText = luminance(text) < 0.3;
  const toward: RGB = darkText ? [1, 1, 1] : roles.deep;
  let c: [number, number, number] = [roles.accent[0], roles.accent[1], roles.accent[2]];
  for (let i = 0; i < 12 && contrast(c, text) < PLATE_CONTRAST; i++) {
    c = [c[0] + (toward[0] - c[0]) * 0.2, c[1] + (toward[1] - c[1]) * 0.2, c[2] + (toward[2] - c[2]) * 0.2];
  }
  // still not enough (accent ≈ text): the darkest / lightest the palette has
  if (contrast(c, text) < PLATE_CONTRAST) {
    // the palette has nothing far enough: paper white or ink black, whichever reads better
    const white: [number, number, number] = [0.97, 0.96, 0.93];
    const black: [number, number, number] = [0.03, 0.03, 0.04];
    c = contrast(white, text) > contrast(black, text) ? white : black;
  }
  return c;
}

/**
 * The plate of a plated layout (kruger-bar): a solid bright label, never a dim panel behind the
 * words (user, 11 Dec 2026: no dark shape behind a lyric). Plate = the hero ink, words = the far
 * end of the palette; on light paper a white label with the ink on it (never a dark block).
 */
export function labelColors(roles: PaletteRoles): { plate: [number, number, number]; ink: [number, number, number] } {
  const onPaper = luminance(roles.text) < 0.3;
  if (onPaper) return { plate: [0.985, 0.975, 0.95], ink: [roles.hero[0], roles.hero[1], roles.hero[2]] };
  const plate: [number, number, number] = [roles.hero[0], roles.hero[1], roles.hero[2]];
  let ink: [number, number, number] = [roles.deep[0], roles.deep[1], roles.deep[2]];
  if (contrast(ink, plate) < PLATE_CONTRAST) ink = luminance(plate) > 0.18 ? [0.03, 0.03, 0.04] : [0.97, 0.96, 0.93];
  return { plate, ink };
}

/** sRGB triple → three Color (linear working space) */
export function setSrgb(out: Color, c: RGB): Color {
  return out.setRGB(c[0], c[1], c[2], SRGBColorSpace);
}
