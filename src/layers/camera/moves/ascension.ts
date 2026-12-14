// "Yükseliş / ascension" — after the last line the camera rises straight up and away: the lyric
// stays below and shrinks, the frame opens to sky / empty space. The boom LANDS on a line at
// the start of a section; this LEAVES the text at the end of the song.
// The rise (y), the pull-out (zoom) and a slight tilt up are tied to one curve so the lyric is
// never cropped on its way down the frame (at the top: text 0.65× its size, its lowest edge
// still inside the bottom margin). Once the line is gone the camera levels back (last 30 %): the
// frame is empty then, only the backdrop eases — the closing card finds a level, centred camera.
// Craft: Ye rising on a wire to the roof of the stadium at the Atlanta Donda event; Nick
// Knight's "24" (drifting above the clouds).
import { easeInOutSine, smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** rise at full intensity, stage units (× the rig distance factor) */
export const ASCEND_RISE = 280;
/** pull-out at full intensity */
export const ASCEND_ZOOM = 0.35;
/** tilt up at full intensity */
export const ASCEND_TILT = 3 * DEG;
export const ASCEND_RISE_END = 0.7;

export function ascensionShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < ASCEND_RISE_END) return easeInOutSine(p / ASCEND_RISE_END);
  return 1 - smoothstep(ASCEND_RISE_END, 1, p);
}

export const ascension: CameraMove = {
  apply(out, cue) {
    const s = ascensionShape(cue.progress);
    if (s === 0) return;
    const k = Math.min(1, cue.intensity / 0.15) * (0.6 + 0.4 * cue.intensity);
    out.y += ASCEND_RISE * k * s;
    out.zoom -= ASCEND_ZOOM * k * s;
    out.rotX += ASCEND_TILT * k * s;
  },
};

export const ascensionMeta: CameraMoveMeta = {
  label: 'Yükseliş', kind: 'accent', defaultBeats: 12,
  bestFor: ['outro', 'chorus', 'verse'], energy: [0, 0.7], isBig: false, families: ['dreamy', 'cinematic'],
  caps: { zoomOut: -0.36, driftY: 0.3, rot: 3.5 * DEG },
};
