// "Karusel / carousel" (big) — the camera walks once, slowly, all the way around the line, the
// way Vanessa Beecroft's human sculptures are filmed and the Yeezus stage was looked at: as a
// sculpture, from every side. A flat line cannot be read from behind or edge-on, so the lyric
// is a billboard: it keeps facing the camera, and what turns a full 360° is the WORLD behind it
// (`worldYaw`: the backdrop pans all the way round; words set in depth orbit the centre). The
// real camera adds the feel of the walk: a gentle swing of the position (the line shows a little
// of its left side, then of its right) and a slight step back at the far side.
// One per song, on the hook line at the peak. Shape: sine in-out over the whole cue.
import { easeInOutSine } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** real swing of the position at intensity 0 / 1 */
export const CAROUSEL_SWING_MIN = 9 * DEG;
export const CAROUSEL_SWING_MAX = 15 * DEG;
/** world turn: one full round */
export const CAROUSEL_TURN = 2 * Math.PI;

/** how far round the world has turned at cue progress p, radians (0 at both ends: a full round) */
export function carouselWorldYaw(p: number, sign: number): number {
  if (p <= 0 || p >= 1) return 0;
  return (sign < 0 ? -1 : 1) * CAROUSEL_TURN * easeInOutSine(p);
}

export const carousel: CameraMove = {
  apply(out, cue) {
    const p = cue.progress;
    if (p <= 0 || p >= 1) return;
    const k = Math.min(1, cue.intensity / 0.15);
    const dir = cue.sign < 0 ? -1 : 1;
    const e = easeInOutSine(p);
    out.worldYaw += carouselWorldYaw(p, dir) * k;
    const swing = (CAROUSEL_SWING_MIN + (CAROUSEL_SWING_MAX - CAROUSEL_SWING_MIN) * cue.intensity) * k;
    out.orbitYaw += dir * swing * Math.sin(2 * Math.PI * e);
    const far = Math.sin(Math.PI * e);
    out.orbitPitch -= 2 * DEG * k * far;
    out.zoom -= 0.05 * k * far;
  },
};

export const carouselMeta: CameraMoveMeta = {
  label: 'Karusel (tam dönüş)', kind: 'accent', defaultBeats: 12,
  bestFor: ['chorus'], energy: [0, 0.8], isBig: true, families: ['dreamy', 'cinematic'],
  caps: { orbitYaw: 16 * DEG },
};
