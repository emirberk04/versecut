// Engine side of the style profile (src/style/profile.ts) — package 6A.
//
// A profile NARROWS the pools the engine already chooses from; inside a pool the song's seed +
// mood still pick with the usual weights (familyAffinity, mood tables). This module holds the
// pure helpers every selector uses, and the per-plan record of which profile a plan was built
// with (a WeakMap, so src/core/types.ts' Plan stays as it is):
//
//   field        engine choice                                    where
//   -----------  -----------------------------------------------  -------------------------------------
//   kit          plan.styleKit (forced, fully leaning)            PlanBuilder (forceKit path)
//   typeSystems  the song's type system (cmap lock still applies)  TextLayer → chooseTypeSystem({pool})
//   scenes       background scene at the mood lock                 SceneTimeline → selectScene({pool})
//   looks        post-processing look at the mood lock             LookTimeline → selectLook(…, pool)
//   camera       camera language (CameraStyleId)                   Director → cameraStyleFor(mood, pool)
//   motion       big-move budget, big / transition rates, size     PlanBuilder + BigMoveBudget + cameraCues
//   decor        decor density / off                               DecorLayer → buildDecorSchedule
//   polarity     paper polarity                                    BackgroundLayer → choosePolarity({force})
//   palette      fixed colours instead of the cover                BackgroundLayer → PaletteTimeline override
//
// Calm mode (comfort setting) is part of the engine style too: a calm plan has no big moves
// (budget 0), soft transitions only (morph or a cut), no journey lines, no violent entrances;
// the live part (flash, shake, camera cue strengths) is eased frame by frame (src/stage/comfort.ts).
import type { Plan } from '../core/types';
import { AUTO_PROFILE, type MotionLevel, type Pool, type StyleProfile } from '../style/profile';

export interface EngineStyle {
  profile: StyleProfile;
  /** calm mode (resolved: system Reduce Motion already applied) */
  calm: boolean;
}

export const AUTO_STYLE: EngineStyle = Object.freeze({ profile: AUTO_PROFILE, calm: false }) as EngineStyle;

/** Stable key of an engine style: main.ts rebuilds the plan only when this changes. */
export function engineStyleKey(s: EngineStyle): string {
  const p = s.profile;
  return JSON.stringify([p.kit, p.typeSystems, p.scenes, p.looks, p.camera, p.motion, p.decor, p.polarity, p.palette, s.calm]);
}

// ---- per-plan record ---------------------------------------------------------------------

const STYLE_OF = new WeakMap<Plan, EngineStyle>();

/** Remember the style a plan was built with (PlanBuilder does this). */
export function attachStyle(plan: Plan, style: EngineStyle): void {
  STYLE_OF.set(plan, style);
}

/** The style a plan was built with; AUTO for plans built without one (tests, old callers). */
export function planStyle(plan: Plan | null | undefined): EngineStyle {
  return (plan && STYLE_OF.get(plan)) || AUTO_STYLE;
}

// ---- pools -------------------------------------------------------------------------------

/** The allowed ids of a pool among `all` (order of `all`); null = 'auto' (no narrowing). Unknown ids are dropped; a pool with no known id is null (never an empty pool). */
export function narrowPool<T extends string>(pool: Pool | null | undefined, all: readonly T[]): T[] | null {
  if (!pool || pool === 'auto') return null;
  const set = new Set(pool);
  const out = all.filter((id) => set.has(id));
  return out.length ? out : null;
}

/** true when `id` may be used under the pool ('auto' allows everything). */
export function inPool(pool: Pool | null | undefined, id: string): boolean {
  return !pool || pool === 'auto' || pool.includes(id);
}

// ---- motion level ------------------------------------------------------------------------

export interface MotionScale {
  /** × the section block's big-move budget (BIG_MOVE_BUDGET), see budgetFor() */
  budget: number;
  /** × the selection weight of big options (entrances, transitions) */
  bigWeight: number;
  /** × the chance that a line change is a designed transition (capped) */
  transitionRate: number;
  /** × the line intensity (last chorus keeps 1 except for subtle) */
  intensity: number;
}

/**
 * Motion level → scales (tune here). Subtle halves the big moves and quietens the edit, bold
 * raises them — always inside the edit rules: one big thing at a time and the cooldowns stay
 * (they live in the Director / camera schedule, untouched by these numbers).
 */
export const MOTION_SCALE: Record<Exclude<MotionLevel, 'auto'> | 'calm', MotionScale> = {
  normal: { budget: 1, bigWeight: 1, transitionRate: 1, intensity: 1 },
  subtle: { budget: 0.5, bigWeight: 0.4, transitionRate: 0.6, intensity: 0.85 },
  bold: { budget: 1.5, bigWeight: 1.7, transitionRate: 1.35, intensity: 1.1 },
  calm: { budget: 0, bigWeight: 0, transitionRate: 0.5, intensity: 0.8 },
};

export function motionScale(style: EngineStyle): MotionScale {
  if (style.calm) return MOTION_SCALE.calm;
  const m = style.profile.motion;
  return m === 'auto' ? MOTION_SCALE.normal : MOTION_SCALE[m];
}

/**
 * Big moves a block may hold at a scale: base × scale, rounded a little down (subtle: verse 1 → 0,
 * chorus 3 → 1; bold: verse 1 → 1, chorus 3 → 4). Scale 1 returns the base unchanged.
 */
export function budgetFor(base: number, scale: number): number {
  if (scale === 1) return base;
  return Math.max(0, Math.floor(base * scale + 0.25));
}

// ---- calm --------------------------------------------------------------------------------

/** entrances a calm plan never uses (fast spikes, glitch, flights out of / into the camera) */
export const CALM_EXCLUDED_ENTRANCES: ReadonlySet<string> = new Set([
  'glitch-in', 'zoom-punch', 'from-behind-camera', 'spin-in', 'from-afar', 'slice-in',
  // Paket 11A: hard cuts / discharges / slams
  'quick-cut-in', 'kirlian-burn', 'smear-snap', 'stamp', 'scratch-etch',
]);
/** the only designed transitions a calm plan keeps (in-place wipe); everything else is a cut */
/**
 * Calm stand-ins for the excluded entrances where a composition fixes them (the hook signature's
 * logo keeps its layout and rhythm, only the violent arrival is replaced by a quiet one).
 */
export const CALM_ENTRANCE_SUBSTITUTE: Readonly<Record<string, string>> = {
  'zoom-punch': 'blur-in', 'from-afar': 'blur-in', 'from-behind-camera': 'blur-in', 'spin-in': 'blur-in',
  'glitch-in': 'mask-up', 'slice-in': 'slide-blur',
  'quick-cut-in': 'blur-in', 'kirlian-burn': 'blur-in', 'smear-snap': 'slide-blur', stamp: 'blur-in', 'scratch-etch': 'mask-up',
};

export const CALM_TRANSITIONS: ReadonlySet<string> = new Set(['morph', 'match-cut', 'lap-dissolve-luma', 'call-response']);
