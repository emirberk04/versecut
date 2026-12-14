// Package 11C frame fields as the decor, emblem and cover layers read them (package 12B).
// Pure in the frame. Picture time (`frame.time`) already stands still in a freeze-frame, so
// whatever is drawn from it (Lottie frames, boil, bob) holds by itself; `frameHeld` is for the few
// things smoothed on the wall clock.
import type { DirectorFrame } from '../../core/types';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** the picture is cut to black: nothing may start now, and nothing fades in after the reopen */
export const frameDark = (f: Pick<DirectorFrame, 'blackout'>): boolean => (f.blackout ?? 0) >= 0.5;

export const frameHeld = (f: Pick<DirectorFrame, 'frozen'>): boolean => (f.frozen ?? 0) >= 0.5;

/** × alpha of big decor, the emblem and the cover pieces: gone before the single light has half the frame */
export const lightRoom = (f: Pick<DirectorFrame, 'light'>): number => 1 - clamp01(((f.light?.amount ?? 0) - 0.1) / 0.4);

/** this line is the title drop: the decor leaves it alone */
export const isTitleDrop = (f: Pick<DirectorFrame, 'titleDrop'>, lineIndex: number): boolean => f.titleDrop?.lineIndex === lineIndex;
