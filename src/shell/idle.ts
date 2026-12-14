// The idle picture (wallpaper while no song plays): which pack's scene, look and colours it uses.
// Pure. src/main.ts plays it with no plan (no lyrics, no decor) on a clock of its own;
// src/shell/desktop.ts decides when (renderMode.ts idleWanted).
//
// The user picks a pack, or "auto":
//   · the pack they chose for their songs, when it is one fixed picture (one scene and one look)
//   · otherwise one of IDLE_AUTO, a new one each day (calm, slow scenes that need no lyrics or
//     audio to look finished)
import type { StyleProfile } from '../style/profile';

export const IDLE_AUTO = [
  'sig-daydream', // soft gradient haze
  'sig-lowtide', // caustics
  'sig-northern', // glacier
  'sig-candle', // candlelight
  'sig-lullaby', // cel sky
  'sig-latewindow', // rain on glass
  'sig-chrome', // starfield
  'sig-totality', // eclipse
  'sig-aura', // ink in water
] as const;

export interface IdlePackInfo {
  id: string;
  profile: StyleProfile | Partial<StyleProfile> | undefined;
}

/** one scene and one look: the pack is a single picture */
export function fixedPicture(p: IdlePackInfo | undefined): boolean {
  const pr = p?.profile;
  if (!pr) return false;
  const one = (v: unknown) => Array.isArray(v) && v.length === 1;
  return one(pr.scenes) && one(pr.looks);
}

/** local day number (changes at midnight) */
export function dayIndex(d: Date): number {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
}

/**
 * @param choice     the setting: a pack id or 'auto'
 * @param activePack the pack the user chose for their songs
 * @param find       pack by id (built-in and own)
 * @param day        dayIndex(now)
 * @returns the pack id to show
 */
export function idlePackId(choice: string, activePack: string, find: (id: string) => IdlePackInfo | undefined, day: number): string {
  if (choice !== 'auto' && fixedPicture(find(choice))) return choice;
  if (fixedPicture(find(activePack))) return activePack;
  const pool = IDLE_AUTO.filter((id) => fixedPicture(find(id)));
  if (!pool.length) return 'auto';
  return pool[((day % pool.length) + pool.length) % pool.length]!;
}
