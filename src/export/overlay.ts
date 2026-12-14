// Clip export (package 10): what is drawn over the engine's frame in the file — the song's title
// tag over the first seconds, the small credit line, the fade to black at the end. Canvas 2D on
// the composite the encoder reads; never on the live stage.
import { songUpper } from '../core/text/language';
import { CLIP, type ClipRange } from './spec';

export interface OverlayText {
  /** song title / artist (title tag); null = no tag */
  title: string | null;
  artist: string | null;
  /** credit line; null = none */
  credit: string | null;
  /** css font-family of the title (the interface's serif) */
  titleFont: string;
  /** ink for the texts (sRGB 0..1): the palette's text role */
  ink: [number, number, number];
  /** light paper: no shadow under the ink */
  paper: boolean;
}

/** sizes relative to a 1080-px short edge; positions as shares of the frame */
export const OVERLAY = {
  marginX: 0.07,
  /** top of the title tag: below a phone's status area in vertical clips */
  tagTopVertical: 0.105,
  tagTop: 0.085,
  titlePx: 54,
  artistPx: 23,
  /** credit baseline from the bottom: above the caption area of vertical feeds */
  creditBottomVertical: 0.075,
  creditBottom: 0.05,
  creditPx: 19,
  creditAlpha: 0.5,
  /** the tag steps aside (fades) while lyric type reaches into its area */
  tagAvoidPad: 0.02,
} as const;

const smooth = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** 0..1 opacity of the title tag at `sec` seconds into the clip */
export function tagAlpha(sec: number): number {
  const up = smooth((sec - CLIP.tagInSec) / 0.4);
  const down = 1 - smooth((sec - CLIP.tagHoldSec) / CLIP.tagFadeSec);
  return Math.max(0, Math.min(up, down));
}

/** 0..1 black over the picture at `sec` (the fade-out at the end of a clip `length` long) */
export function fadeBlack(sec: number, length: number, on: boolean): number {
  if (!on) return 0;
  return smooth((sec - (length - CLIP.videoOutSec)) / CLIP.videoOutSec);
}

/** the tag's area, screen-height units (centre 0, +y up, x in ±aspect/2): [x0, y0, x1, y1] */
export function tagArea(aspect: number): [number, number, number, number] {
  const vertical = aspect < 0.9;
  const top = 0.5 - (vertical ? OVERLAY.tagTopVertical : OVERLAY.tagTop);
  const short = Math.min(1, aspect);
  const h = ((OVERLAY.titlePx + OVERLAY.artistPx * 1.9) / 1080) * short;
  const x0 = -aspect / 2 + OVERLAY.marginX * aspect;
  return [x0, top - h, x0 + aspect * 0.6, top];
}

const css = (c: [number, number, number], a: number) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a.toFixed(3)})`;

function fitText(g: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (g.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 4 && g.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/**
 * Draw the overlays of one frame. `sec` = seconds into the clip; `tagGate` 0..1 = how much room
 * the lyric leaves the tag (eased by the caller).
 */
export function drawOverlays(g: CanvasRenderingContext2D, width: number, height: number, sec: number, range: ClipRange, o: OverlayText, tagGate: number, fade: boolean): void {
  const u = Math.min(width, height) / 1080;
  const vertical = width / height < 0.9;
  const mx = OVERLAY.marginX * width;
  const shadow = (on: boolean) => {
    g.shadowColor = on && !o.paper ? 'rgba(0,0,0,0.45)' : 'transparent';
    g.shadowBlur = on && !o.paper ? 14 * u : 0;
  };
  g.save();
  g.textBaseline = 'top';
  const a = tagAlpha(sec) * tagGate;
  if (o.title && a > 0.003) {
    const top = (vertical ? OVERLAY.tagTopVertical : OVERLAY.tagTop) * height;
    const rise = (1 - smooth((sec - CLIP.tagInSec) / 0.5)) * 10 * u;
    shadow(true);
    g.textAlign = 'left';
    g.font = `${Math.round(OVERLAY.titlePx * u)}px ${o.titleFont}`;
    g.fillStyle = css(o.ink, a);
    g.fillText(fitText(g, o.title, width - mx * 2), mx, top + rise);
    if (o.artist) {
      g.font = `500 ${Math.round(OVERLAY.artistPx * u)}px -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif`;
      try { (g as unknown as { letterSpacing: string }).letterSpacing = `${(OVERLAY.artistPx * u * 0.14).toFixed(1)}px`; } catch { /* older WebKit */ }
      g.fillStyle = css(o.ink, a * 0.72);
      g.fillText(fitText(g, songUpper(o.artist), width - mx * 2), mx + 2 * u, top + rise + OVERLAY.titlePx * u * 1.18);
    }
  }
  if (o.credit) {
    shadow(true);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `500 ${Math.round(OVERLAY.creditPx * u)}px -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif`;
    try { (g as unknown as { letterSpacing: string }).letterSpacing = `${(OVERLAY.creditPx * u * 0.06).toFixed(1)}px`; } catch { /* older WebKit */ }
    g.fillStyle = css(o.ink, OVERLAY.creditAlpha);
    g.fillText(o.credit, width / 2, height - (vertical ? OVERLAY.creditBottomVertical : OVERLAY.creditBottom) * height);
  }
  g.restore();
  try { (g as unknown as { letterSpacing: string }).letterSpacing = '0px'; } catch { /* older WebKit */ }
  const black = fadeBlack(sec, range.end - range.start, fade);
  if (black > 0.002) {
    g.fillStyle = `rgba(0,0,0,${black.toFixed(3)})`;
    g.fillRect(0, 0, width, height);
  }
}
