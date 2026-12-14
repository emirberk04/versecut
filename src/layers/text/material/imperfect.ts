// Deliberate imperfections — the controlled faults that make an edit look made by hand (pure,
// tested). All bounded, deterministic (seed / song time), seek-safe, and OFF for kits where they
// do not belong: a clean neon or cinematic song stays clean.
//
//   twos     animation "on twos": entrance / exit drawings held for two 24 fps frames (12 fps),
//            the Spider-Verse rhythm. Progress is quantised (entrances stay pure functions);
//            linear progress (scramble, typewriter, held fill) and the camera are never stepped.
//   misreg   print misregistration: a second ink plate of the word 1–3 px out of register,
//            nudged on beats (locked grid only), calmer while another layer has the big moment.
//   hand     a hand-lettered hero (Caveat / Mr Dafoe / Permanent Marker) written on with a pen-tip mask, ≤ 3 a song.
//   wobble   ink / edge character: each letter sits a hair off its baseline and angle, fixed
//            per word (not animated noise): ≤ 0.6°, ≤ 0.01 em.
//   timing   a tiny human offset (15–25 ms) on word entrances — never on payoff words.
import type { Plan } from '../../../core/types';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../../plan/styleKit';
import { planPayoffs } from '../../../plan/payoff';
import type { FontEntry } from '../fonts';
import { hueDelta, lchToSrgb, srgbToLch, type RGB } from '../../shared/color';

export const IMPERFECTIONS = ['twos', 'misreg', 'hand', 'wobble', 'timing'] as const;
export type Imperfection = (typeof IMPERFECTIONS)[number];
export type ImperfectProfile = Record<Imperfection, boolean>;

const NONE: ImperfectProfile = { twos: false, misreg: false, hand: false, wobble: false, timing: false };

/** Kits each imperfection belongs to (the song's primary family must be one of them). */
export const IMPERFECT_KITS: Readonly<Record<Imperfection, readonly StyleFamily[]>> = {
  twos: ['raw', 'editorial', 'kinetic'],
  misreg: ['raw', 'editorial'],
  hand: ['editorial', 'kinetic', 'dreamy'],
  wobble: ['raw', 'editorial'],
  timing: ['raw', 'editorial', 'kinetic'],
};

/** Scenes that are prints themselves: misregistration belongs to them whatever the kit (not neon / cinematic). */
export const MISREG_SCENES: ReadonlySet<string> = new Set(['riso', 'halftone']);
/** Print scenes where misregistration needs a hand-made kit too. */
export const MISREG_KIT_SCENES: ReadonlySet<string> = new Set(['cut-paper', 'type-wall']);
/** Kits that stay clean, whatever the scene. */
export const CLEAN_KITS: ReadonlySet<StyleFamily> = new Set(['neon', 'cinematic']);

export interface ProfileInput {
  kit: StyleKit | null | undefined;
  /** the song's chosen background scene (null until chosen) */
  sceneId?: string | null;
  /** 0..1 light paper */
  paper?: number;
  /** `&imperfect=` (debug): off | all | one imperfection (only that one on) */
  forced?: string | null;
}

/** Which imperfections the song gets. */
export function imperfectionProfile(input: ProfileInput): ImperfectProfile {
  const f = input.forced;
  if (f === 'off') return { ...NONE };
  if (f === 'all') return { twos: true, misreg: true, hand: true, wobble: true, timing: true };
  if (f && (IMPERFECTIONS as readonly string[]).includes(f)) return { ...NONE, [f]: true };
  const kit = input.kit;
  if (!kit) return { ...NONE };
  const p = kit.primary;
  const clean = CLEAN_KITS.has(p);
  const in_ = (k: Imperfection) => !clean && IMPERFECT_KITS[k].includes(p);
  const scene = input.sceneId ?? '';
  const printKit = in_('misreg');
  const misreg = !clean && (MISREG_SCENES.has(scene) || (printKit && (MISREG_KIT_SCENES.has(scene) || (input.paper ?? 0) >= 0.5)));
  return { twos: in_('twos'), misreg, hand: in_('hand'), wobble: in_('wobble'), timing: in_('timing') };
}

export function describeProfile(p: ImperfectProfile): string {
  const on = IMPERFECTIONS.filter((k) => p[k]);
  return on.length ? on.join('+') : 'yok';
}

// ---- on twos -----------------------------------------------------------------------------

export const TWOS_FPS = 12;
/** entrances whose progress is linear by design (scramble, typewriter): never stepped */
export const LINEAR_ENTRANCES: ReadonlySet<string> = new Set(['scramble', 'typewriter']);

/**
 * Hold a linear 0..1 progress on twos: the move is cut into its 12 fps drawings (round(dur·12),
 * at least 1) and each drawing is held. Rounds UP so the first drawing shows on the first frame
 * (a word never appears late); 0 stays 0 and 1 stays 1.
 */
export function onTwos(progress: number, durSec: number, fps = TWOS_FPS): number {
  if (!(progress > 0)) return 0;
  if (progress >= 1) return 1;
  const n = Math.max(1, Math.round(durSec * fps));
  return Math.min(1, Math.ceil(progress * n - 1e-9) / n);
}

// ---- misregistration -----------------------------------------------------------------------

export const MISREG = { minPx: 1, maxPx: 3, basePx: [1.4, 2.4], jitterPx: 0.8, calmKeep: 0.25 } as const;

const hash = (a: number, b: number): number => {
  let h = Math.imul((a | 0) ^ 0x7f4a7c15, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return ((h >>> 0) % 100003) / 100003;
};

/**
 * Offset of the second plate in screen pixels (+y up). A fixed direction and size per song /
 * line (the press is out of register the same way for a whole print run), nudged on each beat
 * when the grid is locked; `calm` (0..1, another layer owns the big moment) keeps the nudge
 * small. Always 1–3 px.
 */
export function misregOffset(seed: number, beat: { index: number; locked: boolean }, calm = 0): { x: number; y: number } {
  const ang = (hash(seed, 1) * 2 - 1) * 0.9 + (hash(seed, 2) < 0.5 ? Math.PI * 0.25 : -Math.PI * 0.75);
  const [b0, b1] = MISREG.basePx;
  let x = Math.cos(ang) * (b0 + (b1 - b0) * hash(seed, 3));
  let y = Math.sin(ang) * (b0 + (b1 - b0) * hash(seed, 3));
  if (beat.locked) {
    const k = MISREG.jitterPx * (1 - (1 - MISREG.calmKeep) * Math.max(0, Math.min(1, calm)));
    x += (hash(seed ^ 0x3b, beat.index) * 2 - 1) * k;
    y += (hash(seed ^ 0x5d, beat.index) * 2 - 1) * k;
  }
  const len = Math.hypot(x, y);
  const clamped = Math.max(MISREG.minPx, Math.min(MISREG.maxPx, len));
  const s = len > 1e-6 ? clamped / len : 0;
  return len > 1e-6 ? { x: x * s, y: y * s } : { x: MISREG.minPx, y: 0 };
}

/** the second plate's ink: a riso spot colour (OKLCh lightness / chroma, min hue distance from the type) */
export const PLATE_INK = { L: 0.68, C: 0.17, minHueDeg: 60, turnDeg: 150 } as const;

/**
 * The second plate's ink from the palette roles: the cover colour furthest in hue from the hero
 * type (so the misregistered edge reads as another ink, not a shadow), pushed to a fluorescent
 * spot ink; a cover without such a colour gets the type's hue turned by PLATE_INK.turnDeg.
 */
export function plateInk(roles: { hero: RGB; accent: RGB; glow: RGB; mid: RGB }): RGB {
  const hh = srgbToLch(roles.hero);
  let best: number | null = null;
  let bestD = -1;
  for (const c of [roles.accent, roles.glow, roles.mid]) {
    const l = srgbToLch(c);
    if (l[1] < 0.04) continue;
    const d = hh[1] < 0.03 ? 180 : Math.abs(hueDelta(hh[2], l[2]));
    if (d > bestD) { bestD = d; best = l[2]; }
  }
  const hue = best !== null && bestD >= PLATE_INK.minHueDeg ? best : (hh[2] + PLATE_INK.turnDeg) % 360;
  return lchToSrgb([PLATE_INK.L, PLATE_INK.C, hue]);
}

// ---- wobble ------------------------------------------------------------------------------

/** per-letter bounds: rotation (degrees) and baseline shift (em) */
export const WOBBLE = { maxDeg: 0.6, maxEm: 0.01 } as const;

/** The wobble of one letter (the shader uses the same bounds; this mirror is for tests / docs). */
export function letterWobble(seed: number, letter: number): { deg: number; em: number } {
  return { deg: (hash(seed, letter * 2) * 2 - 1) * WOBBLE.maxDeg, em: (hash(seed, letter * 2 + 1) * 2 - 1) * WOBBLE.maxEm };
}

// ---- imperfect timing ----------------------------------------------------------------------

export const HUMAN_MS = { min: 15, max: 25 } as const;

/**
 * Human offset of one word's entrance, seconds (+ = later). 0 on payoff words (the hit lands
 * exactly). Magnitude 15–25 ms, never more than 25 ms (word-synced timing stays true).
 */
export function humanOffset(seed: number, lineIndex: number, wordIndex: number, isPayoff: boolean): number {
  if (isPayoff) return 0;
  const h = hash(seed ^ 0x41b7, lineIndex * 131 + wordIndex);
  const mag = HUMAN_MS.min + (HUMAN_MS.max - HUMAN_MS.min) * hash(seed ^ 0x2219, lineIndex * 131 + wordIndex);
  return (h < 0.5 ? -mag : mag) / 1000;
}

/**
 * Shift a linear entrance progress by a time offset (s) for an entrance of `durSec`; an early
 * offset (< 0) can only show once the word is visible (progress > 0): it starts a little ahead.
 */
export function shiftProgress(progress: number, offsetSec: number, durSec: number): number {
  if (!(progress > 0) || progress >= 1 || !(durSec > 0)) return progress;
  return Math.max(0, Math.min(1, progress - offsetSec / durSec));
}

/** Payoff words of the plan (line → word indices) — never offset, never hand-lettered over. */
export function payoffWords(plan: Plan | null): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const c of planPayoffs(plan)) {
    const s = out.get(c.lineIndex) ?? new Set<number>();
    s.add(c.wordIndex);
    for (const k of c.keyWords) s.add(k);
    out.set(c.lineIndex, s);
  }
  return out;
}

// ---- hand-lettered hero --------------------------------------------------------------------

/** at most this many hand-lettered heroes a song (1 + one per HAND.linesPer lines, capped) */
export const HAND = { max: 3, linesPer: 24, minGapLines: 8, writeSec: [0.45, 1.1] } as const;
/** handwriting faces (fonts.json ids), with the kits they suit */
export const HAND_FACES: readonly { id: string; families: StyleFamily[] }[] = [
  { id: 'caveat', families: ['editorial', 'dreamy'] },
  { id: 'mr-dafoe', families: ['kinetic', 'neon'] },
  { id: 'permanent-marker', families: ['raw'] },
];

export interface HandInput {
  plan: Plan;
  kit: StyleKit | null | undefined;
  /** the profile says hand-lettering belongs to this song (or it is forced) */
  enabled: boolean;
  /** `&imperfect=hand`: every eligible hero line */
  forceAll?: boolean;
  /** face lookup + cmap lock (the whole lyrics, as drawn) */
  fonts: readonly FontEntry[];
  available: (font: FontEntry) => boolean;
  random: () => number;
}

export interface HandPlan {
  font: FontEntry | null;
  lines: Set<number>;
}

/**
 * Which heroes are written by hand. Candidates: the hero carries the line's concept, or the line
 * is a payoff candidate (chorus / entry) — never a hook signature line (its faces are fixed for
 * every repeat). Rare (≤ HAND.max, ≥ HAND.minGapLines apart), the strongest first: last-chorus
 * payoff > concept hero in a chorus > other concept heroes. The face is the kit's handwriting
 * face that passes the cmap lock; none → no hand lettering.
 */
export function planHandHeroes(input: HandInput): HandPlan {
  const { plan, kit } = input;
  const none: HandPlan = { font: null, lines: new Set() };
  if (!input.enabled) return none;
  const faces = HAND_FACES
    .map((f) => ({ font: input.fonts.find((x) => x.id === f.id), w: familyAffinity(kit, f.families) }))
    .filter((f): f is { font: FontEntry; w: number } => !!f.font && input.available(f.font))
    .sort((a, b) => b.w - a.w);
  const font = faces[0]?.font ?? null;
  if (!font) return none;

  const payoff = new Map<number, number>();
  for (const c of planPayoffs(plan)) {
    if (c.source === 'hook') continue;
    payoff.set(c.lineIndex, Math.max(payoff.get(c.lineIndex) ?? 0, c.prior + (c.stage === 'peak' ? 0.5 : 0)));
  }
  const cands: { line: number; score: number }[] = [];
  plan.lines.forEach((pl, i) => {
    const words = plan.lyrics.lines[i]?.words ?? [];
    if (pl.signature || pl.heroWordIndex < 0 || words.length === 0) return;
    const concept = pl.conceptWordIndex === pl.heroWordIndex;
    const pay = payoff.get(i);
    if (!concept && pay === undefined && !input.forceAll) return;
    // the hero must be a real word (letters), not a one-letter interjection
    const hero = words[pl.heroWordIndex]?.text ?? '';
    if ([...hero].filter((c) => /\p{L}/u.test(c)).length < 3) return;
    const score = (pay ?? 0) * 2 + (concept ? 1 : 0) + (pl.section === 'chorus' ? 0.4 : 0) + 0.3 * input.random();
    cands.push({ line: i, score });
  });
  if (input.forceAll) return { font, lines: new Set(cands.map((c) => c.line)) };
  const max = Math.min(HAND.max, 1 + Math.floor(plan.lines.length / HAND.linesPer));
  cands.sort((a, b) => b.score - a.score);
  const lines = new Set<number>();
  for (const c of cands) {
    if (lines.size >= max) break;
    if ([...lines].some((l) => Math.abs(l - c.line) < HAND.minGapLines)) continue;
    lines.add(c.line);
  }
  return { font, lines };
}

/** Write-on duration of a hand-lettered word (s): its sung length, bounded. */
export function handWriteSec(wordDurSec: number): number {
  const [a, b] = HAND.writeSec;
  return Math.max(a, Math.min(b, wordDurSec));
}
