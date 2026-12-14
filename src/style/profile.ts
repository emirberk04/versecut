// Style profile: what a pack (or the user's customization) is allowed to change.
//
// A profile never locks the edit to one look: every field NARROWS a pool the engine already
// chooses from (type systems, scenes, looks, camera styles …). 'auto' = the engine's own choice,
// i.e. today's behaviour. Inside a narrowed pool the song's seed + mood still pick, so two songs
// under the same pack stay related but different (CLAUDE.md §1 "yön ilkesi").
//
// Contract between the engine (reads the active profile, src/style/store.ts) and the UI (writes
// packs / pins / customizations). Ids are the engine's own ids:
//   kit           src/plan/styleKit.ts STYLE_FAMILIES
//   typeSystems   src/data/fonts.json → systems[].id
//   scenes        src/layers/background/scenes SCENE_IDS
//   looks         src/layers/postfx/looks.ts LookId (not 'neutral')
//   camera        src/director/cameraCues.ts CameraStyleId
import type { StyleFamily } from '../plan/styleKit';

export type Pool = 'auto' | string[];

export type MotionLevel = 'auto' | 'subtle' | 'normal' | 'bold';
export type DecorLevel = 'auto' | 'off' | 'sparse' | 'normal' | 'dense';
export type PolarityChoice = 'auto' | 'dark' | 'light';

export interface StyleProfile {
  /** edit family the whole plan leans to (fonts, entrances, transitions, camera, look, scene) */
  kit: 'auto' | StyleFamily;
  /** approved type pairings (fonts.json systems) the song may use; still cmap-locked */
  typeSystems: Pool;
  /** background scenes the song may use */
  scenes: Pool;
  /** post-processing looks the song may use */
  looks: Pool;
  /** camera languages (CameraStyleId) the song may use */
  camera: Pool;
  /** text motion: entrance size / big-move budget. subtle = fewer big moves, bold = more */
  motion: MotionLevel;
  /** emoji + hand-drawn decor density */
  decor: DecorLevel;
  /** dark background + light type, light paper + dark ink, or the song's own decision */
  polarity: PolarityChoice;
  /** palette source: the song's own mood (default), the album cover, or fixed colours (hex, first = dominant) */
  palette: 'auto' | 'cover' | string[];
}

export const AUTO_PROFILE: StyleProfile = {
  kit: 'auto',
  typeSystems: 'auto',
  scenes: 'auto',
  looks: 'auto',
  camera: 'auto',
  motion: 'auto',
  decor: 'auto',
  polarity: 'auto',
  palette: 'auto',
};

export type LocalizedText = { en: string; tr: string };

export interface Pack {
  id: string;
  name: LocalizedText;
  /** one line under the name */
  tagline: LocalizedText;
  /** fields left out stay 'auto' */
  profile: Partial<StyleProfile>;
  builtIn: boolean;
  /** custom packs: the built-in pack it was derived from (for "reset") */
  basedOn?: string;
}

/** fill the missing fields of a partial profile with 'auto' */
export function resolveProfile(p: Partial<StyleProfile> | null | undefined): StyleProfile {
  return { ...AUTO_PROFILE, ...(p ?? {}) };
}

/** stable key of a profile: the engine rebuilds the plan only when this changes */
export function profileKey(p: StyleProfile): string {
  return JSON.stringify([p.kit, p.typeSystems, p.scenes, p.looks, p.camera, p.motion, p.decor, p.polarity, p.palette]);
}
