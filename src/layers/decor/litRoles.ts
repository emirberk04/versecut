// Package 22: the drawings, emoji and stickers stand in the same light as the letters — a hair of the
// light's colour in every ink. The inks are still chosen downstream (contrast rules unchanged).
import type { PaletteRoles } from '../shared/palette';
import type { SceneLight } from '../shared/sceneLink';
import { mixSrgb, toSrgb, type RGB } from '../shared/color';

export const LIT_SHARE = 0.12;

export function litRoles(roles: PaletteRoles, light: SceneLight | null, paper = 0): PaletteRoles {
  const k = light ? LIT_SHARE * Math.min(1, Math.max(0, light.k)) * (1 - paper) : 0;
  if (k < 0.01) return roles;
  // the light's hue at full value: it tints, it never dims an ink
  const max = Math.max(light!.rgb[0], light!.rgb[1], light!.rgb[2], 1e-3);
  const hue = toSrgb([light!.rgb[0] / max, light!.rgb[1] / max, light!.rgb[2] / max]);
  const lit = (c: RGB): RGB => mixSrgb(c, hue, k);
  return { ...roles, accent: lit(roles.accent), glow: lit(roles.glow), text: lit(roles.text), hero: lit(roles.hero) };
}
