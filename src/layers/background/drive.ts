// What the background reacts to, per frame (pure functions + one small envelope follower).
//
// Section → (warmth, level), derived from the plan and the song time (seek-safe, no history):
//
//  | section        | warm | level | notes                                                  |
//  |----------------|------|-------|--------------------------------------------------------|
//  | intro          | 0.15 | 0.45  |                                                        |
//  | verse          | 0    | 0.55  | coolest, calmest                                       |
//  | chorus         | 1    | 0.8   | +0.04 per repeat (max +0.08): later choruses richer    |
//  | last chorus    | 1    | 1     | most intense (level only: the palette is the chorus's) |
//  | bridge         | 0.45 | 0.6   |                                                        |
//  | outro          | 0.3  | 0.4   |                                                        |
//  | instrumental   | 0.5  | 0.7   |                                                        |
//
//  Song arc (src/plan/arc.ts) on top of the table — one image of the whole song:
//
//  | arc stage | level × | background chroma | warm                                         |
//  |-----------|---------|-------------------|----------------------------------------------|
//  | open      | 0.90    | 0.82 (narrow)     | table                                        |
//  | build     | 1       | 1                 | table                                        |
//  | break     | 0.82    | 0.50 (washed out) | 0.30 (neither verse nor chorus: a new light) |
//  | peak      | 1       | 1                 | table (last chorus: level 1)                 |
//  | resolve   | 0.88    | 0.80              | 0.15 (back to the open's light: a callback)  |
//
//  Chroma scales only the background roles (deep / mid / accent / glow); text and hero keep
//  their contrast. It blends with the same section transitions as warm / level.
//
//  Transitions: into a chorus the change lands on its first line (starts SECTION_LEAD_CHORUS
//  before it, takes 0.9 s: the one strong move); every other change is a slow 2.5 s drift.
//  Breaths (frame.breath) lower the level by up to 18 % (smoothed).
//
// Audio → reaction (docs "Sese tepki eşlemesi"), all smoothed, never strobing:
// (package 22: one job per instrument, src/core/audio/parts.ts)
//   bass   → the light: slow swell (attack 0.12 s, release 0.7 s)
//   kick   → the movement: the scene plane is pushed a little, particles with it (`pulse`)
//   snare  → the cuts: `beat` is counted so that every even number is a back-beat, so scenes that
//            cut every 2 / 4 / 8 beats cut ON the snare
//   hero word → spark envelope (release 0.35 s) → a subset of particles flare; u_words
//   RMS    → speed of `travel` (attack 0.4 s, release 1.5 s)
//   treble → twinkle
// Musical events (package 2B, frame.music → applyMusic below): a build lifts the level slowly, a
// sudden silence dims to near-dark (≥ 0.15), a drop snaps level + warmth up and lets go slowly.
// "Only one big thing at a time": while another layer owns the big-move slot or trauma is high,
// calm → 1 and every reaction is scaled by (1 − 0.75 · calm); motion slows a little.
import { DEFAULT_TEXT_BOX } from './textBox';
import { REST_STORY } from './story';
import { songArc, type ArcStage, type SongArc } from '../../plan/arc';
import { lchToSrgb, srgbToLch } from '../shared/color';
import type { PaletteRoles } from '../shared/palette';
import type { DirectorFrame, MusicEventState, Plan, SectionKind } from '../../core/types';
import type { SceneDrive } from './scenes/types';
import { payoffGlow, payoffHold, payoffImpact } from '../../plan/payoff';

export interface SectionBlock {
  /** song time of the block's first line */
  start: number;
  section: SectionKind;
  lastChorus: boolean;
  /** chorus repeat index (0 = first), −1 outside choruses */
  occurrence: number;
  /** song arc of the block (absent: no arc) */
  arc?: { stage: ArcStage; level: number; sat: number };
}

export interface SectionTarget {
  warm: number;
  level: number;
  /** chroma × of the background roles (absent = 1: no arc) */
  sat?: number;
}

/** warm of the arc's break / resolve (see the table above) */
export const ARC_WARM = { break: 0.3, resolve: 0.15 } as const;

export const SECTION_LEAD_CHORUS = 0.2;
export const SECTION_FADE_CHORUS = 0.9;
export const SECTION_LEAD = 0.6;
export const SECTION_FADE = 2.5;

const TARGETS: Record<SectionKind, SectionTarget> = {
  intro: { warm: 0.15, level: 0.45 },
  verse: { warm: 0, level: 0.55 },
  chorus: { warm: 1, level: 0.8 },
  bridge: { warm: 0.45, level: 0.6 },
  outro: { warm: 0.3, level: 0.4 },
  instrumental: { warm: 0.5, level: 0.7 },
};

/** the idle picture (no song): the pack's picture as its preview shows it — a chorus moment, a little calmer */
export const IDLE_TARGET: SectionTarget = { warm: 0.85, level: 0.75 };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number) => { const x = clamp01(t); return x * x * (3 - 2 * x); };

/** One entry per section block of the plan, in song order. */
export function sectionBlocks(plan: Plan | null, arcIn?: SongArc | null): SectionBlock[] {
  if (!plan) return [];
  const arc = arcIn === undefined ? songArc(plan) : arcIn;
  const out: SectionBlock[] = [];
  let lastBlock = -1;
  for (const pl of plan.lines) {
    if (pl.blockIndex === lastBlock) continue;
    lastBlock = pl.blockIndex;
    const line = plan.lyrics.lines[pl.lineIndex];
    if (!line) continue;
    const a = arc?.at(pl.lineIndex);
    out.push({
      start: line.start, section: pl.section, lastChorus: pl.flags.isLastChorus, occurrence: pl.chorusOccurrence,
      ...(a && a.blockIndex >= 0 ? { arc: { stage: a.stage, level: a.level, sat: a.sat } } : {}),
    });
  }
  return out;
}

export function sectionTarget(b: SectionBlock | null): SectionTarget {
  const base = sectionTableTarget(b);
  const a = b?.arc;
  if (!a) return base;
  const warm = a.stage === 'break' ? ARC_WARM.break : a.stage === 'resolve' ? ARC_WARM.resolve : base.warm;
  return { warm, level: base.level * a.level, sat: a.sat };
}

function sectionTableTarget(b: SectionBlock | null): SectionTarget {
  if (!b) return TARGETS.intro;
  if (b.section === 'chorus') {
    if (b.lastChorus) return { warm: 1, level: 1 };
    return { warm: TARGETS.chorus.warm, level: TARGETS.chorus.level + 0.04 * Math.min(2, Math.max(0, b.occurrence)) };
  }
  return TARGETS[b.section];
}

/** Background roles with their chroma scaled (the arc's break / open); text + hero untouched. */
export function scaleBackgroundChroma(r: PaletteRoles, k: number): PaletteRoles {
  if (!(k < 0.999)) return r;
  const out = { ...r };
  for (const key of ['deep', 'mid', 'accent', 'glow'] as const) {
    const c = srgbToLch(r[key]);
    out[key] = lchToSrgb([c[0], c[1] * Math.max(0, k), c[2]]);
  }
  return out;
}

/** Warmth + level at song time `t` (transitions included). Pure. */
/** index of the section block at song time t (−1 before the first), same lead as sectionAt */
export function sectionIndexAt(blocks: readonly SectionBlock[], t: number): number {
  let i = -1;
  for (let k = 0; k < blocks.length; k++) {
    const lead = blocks[k].section === 'chorus' ? SECTION_LEAD_CHORUS : SECTION_LEAD;
    if (blocks[k].start - lead <= t) i = k;
    else break;
  }
  return i;
}

export function sectionAt(blocks: readonly SectionBlock[], t: number): SectionTarget {
  let i = -1;
  for (let k = 0; k < blocks.length; k++) {
    const lead = blocks[k].section === 'chorus' ? SECTION_LEAD_CHORUS : SECTION_LEAD;
    if (blocks[k].start - lead <= t) i = k;
    else break;
  }
  if (i < 0) return sectionTarget(null);
  const cur = blocks[i];
  const prev = sectionTarget(i > 0 ? blocks[i - 1] : null);
  const next = sectionTarget(cur);
  const chorus = cur.section === 'chorus';
  const k = smooth((t - (cur.start - (chorus ? SECTION_LEAD_CHORUS : SECTION_LEAD))) / (chorus ? SECTION_FADE_CHORUS : SECTION_FADE));
  const out: SectionTarget = { warm: prev.warm + (next.warm - prev.warm) * k, level: prev.level + (next.level - prev.level) * k };
  if (prev.sat !== undefined || next.sat !== undefined) out.sat = (prev.sat ?? 1) + ((next.sat ?? 1) - (prev.sat ?? 1)) * k;
  return out;
}

/**
 * Package 2B — the music's events on top of the section target (frame.music, pure in song time):
 *   build    level creeps towards full: + MUSIC_DRIVE.buildLevel × build of the remaining headroom
 *   silence  dims to near-dark: level → MUSIC_DRIVE.silenceFloor (never black: no black flash)
 *   drop     snaps level and warmth towards full by the drop's strength, holds dropHoldSec, then
 *            lets go with dropReleaseSec — one step up and a slow way back, never a strobe
 *
 * Package 3 — the payoff (frame.music.payoff, src/plan/payoff.ts):
 *   anticipate  the level sinks by up to payoffDim × strength (contrast by subtraction)
 *   hit         level and warmth SNAP towards full by the strength (the palette goes to its chorus
 *               key at once instead of gliding there), one spark burst
 *   afterglow   payoffGlow × strength of that lift stays for the block
 */
export const MUSIC_DRIVE = { buildLevel: 0.35, silenceFloor: 0.15, dropHoldSec: 1, dropReleaseSec: 2.5, payoffDim: 0.3, payoffGlow: 0.4 } as const;

/** 0..1 envelope of a drop at song time t (0 before it) */
export function dropEnvelope(music: MusicEventState | null | undefined, t: number): number {
  if (!music || music.dropAt === null) return 0;
  const since = t - music.dropAt;
  if (since < 0) return 0;
  const k = since <= MUSIC_DRIVE.dropHoldSec ? 1 : Math.exp(-(since - MUSIC_DRIVE.dropHoldSec) / MUSIC_DRIVE.dropReleaseSec);
  return clamp01(music.dropStrength) * k;
}

/**
 * `gains` (package 6A): × the drop jump / payoff lift — the flash governor's scale of the same hit
 * (and calm mode). Default 1 (unchanged).
 */
export function applyMusic(
  section: SectionTarget, music: MusicEventState | null | undefined, t: number, gains: { drop: number; payoff: number } = { drop: 1, payoff: 1 },
): SectionTarget {
  if (!music) return section;
  const e = dropEnvelope(music, t) * gains.drop;
  const p = music.payoff ?? null;
  if (music.build <= 0 && music.silence <= 0 && e <= 0 && !p) return section;
  let level = section.level + (1 - section.level) * MUSIC_DRIVE.buildLevel * clamp01(music.build);
  level += (1 - level) * e;
  let warm = section.warm + (1 - section.warm) * e;
  if (p) {
    level *= 1 - MUSIC_DRIVE.payoffDim * payoffHold(p);
    // the hit decays into the afterglow share (no second step when the hit window ends)
    const lift = Math.max(payoffImpact(p, t, 0.6) * gains.payoff, MUSIC_DRIVE.payoffGlow * payoffGlow(p));
    level += (1 - level) * lift;
    warm += (1 - warm) * Math.max(payoffImpact(p, t, 1.2), payoffGlow(p));
  }
  const s = clamp01(music.silence);
  level += (Math.min(level, MUSIC_DRIVE.silenceFloor) - level) * s;
  return { ...section, level, warm };
}

/** 0..1: how much the background should hold back (another layer owns the big moment). */
export function calmTarget(frame: Pick<DirectorFrame, 'bigMove' | 'trauma'>): number {
  // a payoff is everybody's moment: the background does not step back for it
  const owner = frame.bigMove.owner && frame.bigMove.owner !== 'background' && frame.bigMove.owner !== 'payoff' ? 0.65 : 0;
  return Math.max(owner, smooth((frame.trauma - 0.25) / 0.45));
}

/** Smoothed followers of the audio / frame signals (wall-clock dt, so pause / seek do not matter). */
export class Envelopes {
  bass = 0;
  spark = 0;
  rms = 0;
  treble = 0;
  calm = 0;
  breath = 0;
  text = 0;
  /** package 3: particle flare of a payoff hit */
  burst = 0;

  reset(): void {
    this.bass = this.spark = this.rms = this.treble = this.calm = this.breath = this.text = this.burst = 0;
  }

  step(frame: DirectorFrame, dt: number): void {
    const a = frame.audio;
    const follow = (cur: number, target: number, attack: number, release: number) => {
      const tau = target > cur ? attack : release;
      return cur + (target - cur) * (1 - Math.exp(-dt / tau));
    };
    this.bass = follow(this.bass, clamp01(a?.bass ?? 0), 0.12, 0.7);
    this.rms = follow(this.rms, clamp01(a?.rms ?? 0), 0.4, 1.5);
    this.treble = follow(this.treble, clamp01(a?.treble ?? 0), 0.08, 0.4);
    // a hero word being sung (never an onset: what flares is what is said)
    let hit = 0;
    for (const l of frame.lines) {
      const at = l.line.words[l.heroWordIndex]?.start ?? Infinity;
      if (frame.time >= at && frame.time - at < 0.12) hit = 0.45 + 0.45 * l.plan.intensity;
    }
    this.spark = Math.max(hit, follow(this.spark, 0, 1, 0.35));
    // package 3: the payoff hit flares the particles once (kept through `calm`, see computeDrive)
    this.burst = Math.max(payoffImpact(frame.music?.payoff, frame.time, 0.3), follow(this.burst, 0, 1, 0.35));
    this.calm = follow(this.calm, calmTarget(frame), 0.08, 0.6);
    this.breath = follow(this.breath, frame.breath ? 1 : 0, 0.8, 0.5);
    this.text = follow(this.text, frame.lines.length > 0 && !frame.breath ? 1 : 0, 0.3, 0.8);
    if (frame.jumped) {
      this.breath = frame.breath ? 1 : 0;
      this.text = frame.lines.length > 0 && !frame.breath ? 1 : 0;
    }
  }
}

/** travel speed (song seconds of motion per second): section level, loudness, calm */
export function travelSpeed(level: number, rms: number, calm: number): number {
  return (0.55 + 0.35 * level + 0.5 * rms) * (1 - 0.4 * calm);
}

/** Assemble the SceneDrive of this frame (pure). */
export function computeDrive(
  frame: DirectorFrame, section: SectionTarget, env: Envelopes, travel: number, energy: number, out?: SceneDrive,
): SceneDrive {
  const k = 1 - 0.75 * env.calm;
  const d = out ?? ({} as SceneDrive);
  d.time = frame.time;
  d.travel = travel;
  d.energy = clamp01(energy);
  d.level = clamp01(section.level * (1 - 0.18 * env.breath));
  d.warm = clamp01(section.warm);
  d.bass = clamp01(env.bass) * k;
  d.pulse = clamp01(frame.parts?.kick ?? 0) * k;
  d.snare = clamp01(frame.parts?.snare ?? 0) * k;
  d.spark = Math.max(clamp01(env.spark) * k, clamp01(env.burst));
  d.treble = clamp01(env.treble) * k;
  d.calm = clamp01(env.calm);
  d.text = clamp01(env.text);
  // even numbers = back-beats: whatever cuts every 2, 4, 8 beats cuts on the snare
  d.beat = frame.beat.locked ? frame.beat.index + frame.beat.phase + (frame.parts?.backbeat ?? 0) : 0;
  d.beatLocked = frame.beat.locked ? 1 : 0;
  d.textBox ??= [...DEFAULT_TEXT_BOX];
  d.textBoxSection ??= [...DEFAULT_TEXT_BOX];
  d.aspect ??= 16 / 9;
  d.story ??= { ...REST_STORY };
  return d;
}
