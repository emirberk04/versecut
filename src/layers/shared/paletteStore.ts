// Shared palette of the moment (Stage 4). The BackgroundLayer owns the palette lifecycle
// (artwork → swatches → roles, mood lock, verse ↔ chorus warmth) and writes the resolved roles
// here every frame; the TextLayer (and later Decor) read them. One store per scene, like the
// focus registry, so two stages never share colours.
import type { Scene } from 'three';
import type { PaletteRoles } from './palette';

/** Neutral roles until a palette is known: dark blue-grey backgrounds, white text. */
export const NEUTRAL_ROLES: PaletteRoles = {
  deep: [0.035, 0.04, 0.05],
  mid: [0.1, 0.11, 0.14],
  accent: [0.45, 0.48, 0.55],
  glow: [0.78, 0.8, 0.85],
  text: [0.95, 0.955, 0.97],
  hero: [1, 1, 1],
};

export class PaletteStore {
  /** roles of the current frame (sRGB 0..1) */
  roles: PaletteRoles = { ...NEUTRAL_ROLES };
  /** 0..1 verse → chorus warmth of the current frame */
  warm = 0;
  /** where the palette came from (debug) */
  source: 'neutral' | 'artwork' | 'fallback' | 'override' | 'song' = 'neutral';
  /**
   * Stage 6D: 0..1 how far the song is on light paper (dark ink). The roles are already what is
   * seen (deep = paper, text = ink); layers that ADD light (bloom, additive glows) read this.
   */
  paper = 0;
  /** Stage 6D: the song's polarity (target of `paper`; set at the lock, before the fade starts) */
  polarity: 'light' | 'dark' = 'dark';

  set(roles: PaletteRoles, warm: number, source: PaletteStore['source'], paper = 0): void {
    this.roles = roles;
    this.warm = warm;
    this.source = source;
    this.paper = paper;
  }

  reset(): void {
    this.roles = { ...NEUTRAL_ROLES };
    this.warm = 0;
    this.source = 'neutral';
    this.paper = 0;
    this.polarity = 'dark';
  }
}

const KEY = 'paletteStore';

export function getPaletteStore(scene: Scene): PaletteStore {
  let s = scene.userData[KEY] as PaletteStore | undefined;
  if (!s) {
    s = new PaletteStore();
    scene.userData[KEY] = s;
  }
  return s;
}
