// Package 6A: view inset. While a UI sheet covers the right part of the window (pack detail,
// customize), the whole picture is shown scaled into the visible area left of it: the camera's
// projection gets a view offset (PerspectiveCamera.setViewOffset) whose virtual full view is the
// visible area, so the frame the camera / layouts / no-crop rules were made for lands exactly
// inside it — nothing is laid out again, no buffer is resized, the drawing buffer stays full
// resolution, and everything drawn through the camera (text, decor, cover, title card) moves
// together. Screen-space passes (background fields, post-processing) still fill the window; the
// background reads the text box through the same projection, so its keep-outs stay aligned.
// The inset is eased over VIEW_INSET_SEC (ease-out); 0 clears the offset.
import type { PerspectiveCamera } from 'three';

export const VIEW_INSET_SEC = 0.24;
/** the inset never takes more than this share of the window */
export const VIEW_INSET_MAX = 0.6;

export interface ViewWindow {
  /** virtual full view (css px) and the canvas window inside it (camera.setViewOffset arguments) */
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  /** picture scale (visible width / window width) */
  scale: number;
}

/**
 * Offset of a W × H canvas whose right `inset` px are covered: the full picture scaled by
 * s = (W − inset) / W, left-aligned in the visible width and vertically centred. null = no inset.
 */
export function viewWindow(width: number, height: number, inset: number): ViewWindow | null {
  const r = Math.min(Math.max(0, inset), width * VIEW_INSET_MAX);
  if (r < 0.5 || width <= 0 || height <= 0) return null;
  const s = (width - r) / width;
  return { fullWidth: width - r, fullHeight: s * height, offsetX: 0, offsetY: ((s - 1) * height) / 2, width, height, scale: s };
}

/** Apply (or clear) the view window on a camera; updates its projection. */
export function applyViewWindow(cam: PerspectiveCamera, w: ViewWindow | null): void {
  if (w) cam.setViewOffset(w.fullWidth, w.fullHeight, w.offsetX, w.offsetY, w.width, w.height);
  else if (cam.view?.enabled) cam.clearViewOffset();
}

/** Eased inset (ease-out cubic over VIEW_INSET_SEC) from a start value at a start time. */
export class InsetTween {
  private from = 0;
  private to = 0;
  private start = -Infinity;
  value = 0;

  set(target: number, now: number): void {
    if (target === this.to) return;
    this.from = this.value;
    this.to = target;
    this.start = now;
  }

  /** advance to wall time `now` (seconds); returns true when the value changed */
  step(now: number): boolean {
    const k = Math.min(1, Math.max(0, (now - this.start) / VIEW_INSET_SEC));
    const e = 1 - (1 - k) ** 3;
    const v = this.from + (this.to - this.from) * e;
    const changed = Math.abs(v - this.value) > 1e-3;
    this.value = v;
    return changed;
  }
}

/** The window in effect this frame (read by layers that keep their own resting camera). */
export const liveView: { window: ViewWindow | null; version: number } = { window: null, version: 0 };
