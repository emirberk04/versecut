// "Geniş açılış / wide reveal" (big) — the establishing shot at the END: when a block is over,
// the camera pulls far back and shows what the block left behind as one poster, holds it, and
// the next block cuts in. The plain pull-back opens the frame by a few per cent; this one opens
// it by a quarter and stays there. With lines kept on screen (accumulate / long take) the
// CameraLayer frames their union; with one line it is the wide, small, still frame around it.
// Shape: quick ease-out to the wide frame (55 %), a long hold, back in the last 8 % (the cue ends
// as the next line appears — nothing is on screen to see the return).
// Craft: the collage cover of The Life of Pablo, UVA's word wall; directors who put the
// establishing shot last (Hiro Murai).
import { easeOutCubic, smoothstep } from './ease';
import { DEG, type CameraMove, type CameraMoveMeta } from './types';

/** pull-out at intensity 0 / 1 (zoom fraction) */
export const WIDE_MIN = 0.16;
export const WIDE_MAX = 0.28;
const OUT_END = 0.55;
const BACK_START = 0.92;

export function wideShape(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < OUT_END) return easeOutCubic(p / OUT_END);
  if (p > BACK_START) return 1 - smoothstep(BACK_START, 1, p);
  return 1;
}

export const wideReveal: CameraMove = {
  apply(out, cue) {
    const s = wideShape(cue.progress);
    if (s === 0) return;
    const k = Math.min(1, cue.intensity / 0.15);
    out.zoom -= (WIDE_MIN + (WIDE_MAX - WIDE_MIN) * cue.intensity) * k * s;
    // the poster settles a hair off-level, then holds (a locked-off wide, not a drift)
    out.orbitPitch -= 1.5 * DEG * cue.intensity * s;
  },
};

export const wideRevealMeta: CameraMoveMeta = {
  label: 'Geniş açılış', kind: 'accent', defaultBeats: 6,
  bestFor: ['verse', 'chorus', 'bridge'], energy: [0, 0.9], isBig: true, families: ['editorial', 'cinematic', 'raw'],
  caps: { zoomOut: -0.3 },
};
