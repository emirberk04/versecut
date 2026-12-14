// Next-line preview ("ghost") after a breath, and in-line preview of a line's unsung words
// (lineGhost, at the end of this file).
//
// When the screen has been empty for a while (a breath between lyric parts), the next line used
// to pop in with its first word. Title designers and lyric-video editors pre-lay the next phrase
// instead: it is already there, quiet, in its final composition, and each word comes to full
// strength as it is sung — the eye reads ahead and the words land "on" the voice. Here:
//
//   • WHEN (ghostWindow): the previous line left into a breath (timeline.lineTimeline.breathAfter)
//     and the sung gap is ≥ max(GHOST.minGapSec, GHOST.minGapBeats beats) (0.6 s: short breaths too); not on fast-sung lines
//     (≥ 3.2 words / s) or fast songs (a line merely grouped into phrases still gets one), not when a transition owns the line's entry (world turn), not
//     over the opening title card or an instrumental window (they own their stretch; the ghost
//     starts when they end).
//   • LEAD: ≈ 1 s before the first sung word (clamped to 1–2 beats), never more than
//     GHOST.maxGapShare of the empty stretch (the breath stays a breath); shorter than
//     GHOST.minShowSec → no ghost. It fades in gently (out ease); nothing big moves.
//   • LOOK (GHOST_LOOKS, by the song's edit family): cinematic a soft, slightly small blurred
//     plate; dreamy softer, rising into place; editorial outline only (the outline → fill idea);
//     neon the unlit glass of the sign (TextMaterials.unlitOpacity path); raw flat and dim;
//     kinetic drifting slowly into position. The hero is a touch stronger.
//   • RESOLVE (resolveFromGhost): a ghosted word does not replay an entrance that contradicts an
//     already visible word (from afar, from behind the camera, spins, flips, slides…). It keeps
//     a small share of its entrance's motion (GHOST_MOTION), faded in from the ghost pose so
//     nothing jumps, while opacity / blur / outline go from the ghost to full by the entrance's
//     readable point (readable.ts) — the word is fully readable exactly when it is sung (Paket
//     8b), never dips below the ghost (no invisible frame), letterforms untouched, no clip.
//
// Pure (no three / troika at runtime): TextLayer calls it every frame from the song time, so
// seeking into the middle of a ghost gives the same picture as playing through.
import type { LyricLine, LyricWord, MotionDirection, PlanLine } from '../../core/types';
import type { StyleFamily } from '../../plan/styleKit';
import { lineSungEnd } from '../../plan/PlanBuilder';
import { FAST_WORDS_PER_SEC, isFastReveal, lineHoldBeats, lineTimeline } from '../../director/timeline';
import { lineReadLeads } from '../../director/readLead';
import { clamp01, getEase } from './easing';
import type { WordTarget } from './entrances/types';

export const GHOST = {
  /** the sung gap (previous line's sung end → first word) must be at least this long… */
  minGapSec: 0.6,
  /** …and this many beats (the line before must also have left into a breath, > 1 beat) */
  minGapBeats: 1,
  /** head start before the first sung word, seconds, clamped to [1, 2] beats */
  leadSec: 1.0,
  leadBeats: [1, 2] as [number, number],
  /** the ghost takes at most this share of the empty screen before the line (the breath stays) */
  maxGapShare: 0.45,
  /** a ghost shown for less than this is no preview — skip it */
  minShowSec: 0.25,
  /** fade-in: this share of the ghost's time, clamped (seconds) */
  fadeShare: 0.55,
  fadeSec: [0.25, 0.6] as [number, number],
  /** songs sung faster than this (words / s over the lines) get no ghosts */
  fastSongWps: FAST_WORDS_PER_SEC,
  /** the hero's ghost is this much stronger (opacity ×) */
  heroBoost: 1.35,
  /** after this share of the readable point the ghost styling (blur / outline) is gone */
  rampMin: 0.12,
  /** `&ghost=force`: thresholds dropped, this is the shortest ghost */
  forceMinShowSec: 0.15,
} as const;

export interface GhostLook {
  /** opacity of a ghosted word (× heroBoost for the hero) */
  opacity: number;
  /** blur, word units (1 em = 100) */
  blur: number;
  /** 0..1 outline only */
  stroke: number;
  /** uniform scale of the ghost (resolves to 1) */
  scale: number;
  /** drift into place during the ghost window, em, along the line's entrance direction */
  drift: number;
  /** neon: unlit glass of the sign */
  unlit: boolean;
}

export const GHOST_LOOKS: Readonly<Record<StyleFamily, GhostLook>> = {
  // a rack-focus plate: soft, a touch small, the word sharpens into place as it is sung
  cinematic: { opacity: 0.22, blur: 7, stroke: 0, scale: 0.975, drift: 0, unlit: false },
  // softer still, floating up into its place
  dreamy: { opacity: 0.2, blur: 10, stroke: 0, scale: 1, drift: 0.08, unlit: false },
  // the outline is set, the ink fills it as it is sung (outline-fill's idea)
  editorial: { opacity: 0.5, blur: 0, stroke: 1, scale: 1, drift: 0, unlit: false },
  // the unlit sign: glass tubes waiting for the current
  neon: { opacity: 0.16, blur: 0, stroke: 0, scale: 1, drift: 0, unlit: true },
  // flat, dim, honest
  raw: { opacity: 0.2, blur: 0, stroke: 0, scale: 1, drift: 0, unlit: false },
  // already moving: a slow drift towards its slot
  kinetic: { opacity: 0.24, blur: 0, stroke: 0, scale: 1, drift: 0.28, unlit: false },
};

/** without the neon material the neon kit's ghost is a flat dim plate */
export const GHOST_NEON_FALLBACK: GhostLook = { ...GHOST_LOOKS.raw, opacity: 0.18 };

/**
 * Share of an entrance's own motion a ghosted word keeps while it resolves (offsets, rotations,
 * scale away from 1, depth). The big, contradicting entrances keep only a hint of their
 * character; the gentle ones keep a little more. Unknown ids → GHOST_MOTION_DEFAULT.
 */
export const GHOST_MOTION: Readonly<Record<string, number>> = {
  'from-behind-camera': 0.06, 'from-afar': 0.1, 'spin-in': 0.1, 'flip-3d': 0.14, 'turn-y': 0.14,
  'glitch-in': 0.15, 'slide-blur': 0.22, 'slice-in': 0.22, 'echo-trail': 0.22, 'drop-bounce': 0.22,
  'rise-tilt': 0.25, 'zoom-punch': 0.3, 'elastic-pop': 0.3, liquid: 0.3,
  'mask-up': 0.35, 'letter-rise': 0.35, 'split-center': 0.35, 'tracking-in': 0.35, 'sweep-reveal': 0.35,
  'blur-in': 0.35, 'outline-fill': 0.35, typewriter: 0.35, 'random-letters': 0.35,
  // the scramble would turn a word the viewer already reads into noise: it settles in place
  scramble: 0,
  // Paket 11A: cuts have no motion to share; the light / iris / bars masks are dropped on a
  // ghost (the word is already seen), only their brightness / ink reads through
  'cut-on': 0, 'quick-cut-in': 0, 'syllable-step': 0.5, 'bass-bars': 0.2, 'kirlian-burn': 0.3,
  'light-pen': 0.35, searchlight: 0.35, 'smear-snap': 0.15, stamp: 0.3, 'ink-bloom': 0.35,
  expose: 0.35, 'iris-in': 0.35, 'scratch-etch': 0.2, typeset: 0.25,
};
export const GHOST_MOTION_DEFAULT = 0.25;
/** entrances that do not run at all on a ghosted word (resolved from their rest pose) */
export const GHOST_SETTLE: ReadonlySet<string> = new Set(['scramble', 'quick-cut-in', 'cut-on']);
/** the entrance's motion fades in over this much progress (continuity with the ghost pose) */
export const GHOST_MOTION_IN = 0.18;

/** `line`: only the next-line preview after a breath (the old behaviour, for A/B) */
export type GhostMode = 'auto' | 'off' | 'force' | 'line';

export interface GhostWindow {
  lineIndex: number;
  /** song time the ghost starts to fade in */
  start: number;
  /** song time the first word's entrance starts (the line is on screen from here) */
  full: number;
  /** the first word's sung onset */
  onset: number;
  /** fade-in length, seconds */
  fadeSec: number;
  /** per word: song time its entrance starts (readLead.ts; = the Director's appear times) */
  appear: number[];
}

export interface GhostInput {
  lineIndex: number;
  line: LyricLine;
  pl: PlanLine;
  hero: number;
  beatSec: number;
  /** the text line before (null: the first one) and its plan line */
  prev: LyricLine | null;
  prevPlan: PlanLine | null;
  /** stretches owned by something else (title card, instrumental windows): the ghost starts after them */
  owned?: readonly { start: number; end: number; /** overlapping it cancels the ghost (title card) */ skip?: boolean }[];
  /** the song is sung fast (songWordRate ≥ GHOST.fastSongWps) */
  songFast?: boolean;
  mode?: GhostMode;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** When the line's ghost shows (null: no ghost). Pure in its input. */
export function ghostWindow(g: GhostInput): GhostWindow | null {
  const mode = g.mode ?? 'auto';
  const words = g.line.words;
  if (mode === 'off' || words.length === 0) return null;
  const force = mode === 'force';
  // a transition that brings the line across the breath (world turn) owns its entry
  if (g.pl.transitionIn?.acrossBreath && g.prev) return null;
  const leads = lineReadLeads(g.line, g.pl, g.hero, g.beatSec, g.prev);
  // sung fast (≥ FAST_WORDS_PER_SEC): the words come too quickly to pre-read. A line the Director
  // only reveals by phrase (phrases.ts groups) still gets its ghost — each phrase resolves from it.
  if (!force && (isFastReveal(words, false) || g.songFast)) return null;
  const onset = words[0].start;
  const full = leads.appear[0];
  let emptyFrom = 0;
  let gap = onset;
  if (g.prev && g.prev.words.length) {
    const tl = lineTimeline(g.prev, g.line, g.beatSec, lineHoldBeats(g.prevPlan ?? undefined, g.prev), { next: leads.lead[0] });
    if (!tl.breathAfter) return null;
    emptyFrom = tl.exitEnd;
    gap = onset - lineSungEnd(g.prev);
  }
  if (!force && gap < Math.max(GHOST.minGapSec, GHOST.minGapBeats * g.beatSec)) return null;
  const lead = clamp(GHOST.leadSec, GHOST.leadBeats[0] * g.beatSec, GHOST.leadBeats[1] * g.beatSec);
  let start = Math.max(onset - lead, full - GHOST.maxGapShare * Math.max(0, full - emptyFrom), emptyFrom);
  // the card / an instrumental moment own their stretch: the ghost waits for them to end
  for (const o of g.owned ?? []) {
    if (!(o.start < full && o.end > start)) continue;
    if (o.skip && !force) return null;
    start = Math.max(start, o.end);
  }
  if (full - start < (force ? GHOST.forceMinShowSec : GHOST.minShowSec)) return null;
  const fadeSec = clamp(GHOST.fadeShare * (full - start), GHOST.fadeSec[0], Math.min(GHOST.fadeSec[1], full - start));
  return { lineIndex: g.lineIndex, start, full, onset, fadeSec, appear: leads.appear };
}

/** 0..1 strength of the ghost at song time `t` (0 before it starts; out-eased fade-in) */
export function ghostEnvelope(w: GhostWindow, t: number): number {
  if (t < w.start) return 0;
  return getEase('power2.out')(clamp01((t - w.start) / Math.max(1e-3, w.fadeSec)));
}

/** 0..1 how far the ghost has drifted into place (1 at `full`; sine in-out) */
export function ghostDrift(w: GhostWindow, t: number): number {
  return getEase('sine.inOut')(clamp01((t - w.start) / Math.max(1e-3, w.full - w.start)));
}

/** Unit vector (word units, +y up) the kinetic ghost drifts FROM, for an entrance direction. */
export function driftVector(direction: MotionDirection): [number, number] {
  switch (direction) {
    case 'down': return [0, 1];
    case 'left': return [1, 0];
    case 'right': return [-1, 0];
    default: return [0, -1];
  }
}

/** Words per second over the lyric lines (first → last word start), 0 when unknown. */
export function songWordRate(lines: readonly { words: readonly LyricWord[] }[]): number {
  let gaps = 0;
  let span = 0;
  for (const l of lines) {
    const w = l.words;
    if (w.length < 2) continue;
    const d = w[w.length - 1].start - w[0].start;
    if (!(d > 0)) continue;
    gaps += w.length - 1;
    span += d;
  }
  return span >= 4 ? gaps / span : 0;
}

/** opacity of a word's ghost */
export function ghostOpacity(look: GhostLook, isHero: boolean): number {
  return Math.min(look.stroke > 0 ? 0.75 : 0.42, look.opacity * (isHero ? GHOST.heroBoost : 1));
}

/**
 * Pose of a ghosted word (not sung yet): at rest in its slot, faint, styled by the look.
 * `env` 0..1 fade-in, `drift` 0..1 progress of the drift into place (1 = in place).
 */
export function poseGhost(t: WordTarget, look: GhostLook, env: number, drift: number, dir: [number, number]): void {
  const p = t.pose;
  p.opacity = ghostOpacity(look, t.isHero) * env;
  p.blur = look.blur;
  p.stroke = look.stroke;
  p.scaleX = p.scaleY = look.scale;
  const d = look.drift * t.em * (1 - drift);
  p.x = dir[0] * d;
  p.y = dir[1] * d;
  if (t.glyphs) for (const g of t.glyphs) { g.pose.opacity = 1; g.pose.clip = null; }
}

/** how much of the entrance's motion a ghosted word keeps at progress `p` (0 at p = 0) */
export function ghostMotionWeight(entranceId: string, p: number): number {
  const m = GHOST_MOTION[entranceId] ?? GHOST_MOTION_DEFAULT;
  const x = clamp01(p / GHOST_MOTION_IN);
  return m * x * x * (3 - 2 * x);
}

/**
 * A ghosted word being sung: the entrance has written its pose for progress `p`; keep a share of
 * its motion (faded in from the ghost), and bring opacity / blur / outline from the ghost to
 * full by `readable` (the entrance's readable point, readable.ts). Never below the ghost; no clip;
 * the entrance's whole-word copies stay hidden (the ghost already shows the word).
 */
export function resolveFromGhost(t: WordTarget, entranceId: string, p: number, readable: number, look: GhostLook, strength = 1): void {
  const w = ghostMotionWeight(entranceId, p);
  const floor = ghostOpacity(look, t.isHero) * strength;
  const e = getEase('power2.out')(clamp01(p / Math.max(GHOST.rampMin, readable)));
  const ramp = floor + (1 - floor) * e;
  const pose = t.pose;
  pose.x *= w; pose.y *= w; pose.z *= w;
  pose.rotX *= w; pose.rotY *= w; pose.rotZ *= w;
  const s = look.scale + (1 - look.scale) * e;
  pose.scaleX = s * (1 + (pose.scaleX - 1) * w);
  pose.scaleY = s * (1 + (pose.scaleY - 1) * w);
  pose.opacity = ramp;
  pose.clip = null;
  // Paket 11A: masks off (the word is already seen as a ghost); ink / corona / pen fade with the motion share
  if (pose.light) pose.light = null;
  if (pose.circleClip) pose.circleClip = null;
  if (pose.bleed) pose.bleed *= w;
  if (pose.corona) pose.corona *= w;
  if (pose.glowHead) pose.glowHead = null;
  if (t.bars) for (const b of t.bars) b.opacity = 0;
  pose.blur = Math.max(pose.blur * w, look.blur * (1 - e));
  pose.stroke = Math.max(pose.stroke * w, look.stroke * (1 - e));
  // a flash the entrance carries is halved and faded in with the motion
  const x = clamp01(p / GHOST_MOTION_IN);
  pose.whiten *= 0.5 * x * x * (3 - 2 * x);
  if (t.glyphs) {
    for (const g of t.glyphs) {
      const gp = g.pose;
      gp.x *= w; gp.y *= w; gp.z *= w;
      gp.rotX *= w; gp.rotY *= w; gp.rotZ *= w;
      gp.scaleX = 1 + (gp.scaleX - 1) * w;
      gp.scaleY = 1 + (gp.scaleY - 1) * w;
      // letters the entrance has not brought yet stay at the ghost (product ≥ the floor)
      gp.opacity = Math.max(ramp > 0 ? floor / ramp : 0, Math.min(1, gp.opacity));
      gp.clip = null;
      gp.blur *= w;
      gp.stroke *= w;
    }
  }
  if (t.copies) for (const c of t.copies) c.pose.opacity = 0;
}

/** Keep a word that was a ghost at least as visible as its ghost (word × each letter ≥ floor). */
export function floorAtGhost(t: WordTarget, floor: number): void {
  if (!(floor > 0)) return;
  t.pose.opacity = Math.max(t.pose.opacity, floor);
  if (t.glyphs) for (const g of t.glyphs) g.pose.opacity = Math.max(g.pose.opacity, floor / t.pose.opacity);
}

/** Composite opacity floor check (tests): lowest letter opacity of a posed word (word × letter). */
export function minShownOpacity(t: WordTarget): number {
  if (!t.glyphs || t.glyphs.length === 0) return t.pose.opacity;
  let m = Infinity;
  for (const g of t.glyphs) m = Math.min(m, t.pose.opacity * g.pose.opacity);
  return m;
}

// ---- in-line preview --------------------------------------------------------------------
//
// Once a line is on screen, its words that are not sung yet wait in their final slots as
// ghosts (the song's ghost look, a bit fainter than the pre-line ghost so the sung word leads)
// and each resolves from its ghost on its sung time (resolveFromGhost) — on EVERY line, not only
// after a breath. Rules:
//   • a word appearing within GHOST_INLINE.minAheadSec of the line's appearance (the first word,
//     a phrase group arriving with it) plays its own entrance as before: one entrance per line
//     keeps its character, and the hero still lands on its sung moment;
//   • a line that came in through a transition: the ghosts arrive with it (the transition moves
//     them with the line);
//   • journey lines (words scattered in 3D): only the next GHOST_INLINE.journeyAhead targets;
//   • the hand-lettered hero is written on by its pen (no ghost) on a line without a pre-line ghost;
//   • after a pre-line ghost (ghostWindow) the same ghosts simply carry on (strength 1).
// Pure in (appear times, pre-line window, song time): seek-safe.

export const GHOST_INLINE = {
  /** opacity × of an in-line ghost (the line came in without a pre-line ghost) */
  strength: 0.8,
  /** fade-in from the line's appearance, seconds (power2.out: half-way in ≈ 50 ms) */
  fadeSec: 0.2,
  /** a word appearing less than this after its ghost would start plays its own entrance */
  minAheadSec: 0.15,
  /** journey lines: only this many targets ahead of the word being sung wait as ghosts */
  journeyAhead: 2,
} as const;

export interface LineGhost {
  /** per word: song time its ghost starts (Infinity: no ghost — plays its own entrance) */
  from: number[];
  /** per word: song time it starts to resolve (its entrance start); the drift ends here */
  until: number[];
  fadeSec: number;
  /** opacity × of the ghosts */
  strength: number;
  /** the line came in as a pre-line ghost */
  pre: boolean;
}

export interface LineGhostInput {
  /** per word: entrance start (DirectorWord.appearTime) */
  appear: readonly number[];
  /** the line's pre-line ghost (ghostWindow), null: none */
  pre: GhostWindow | null;
  mode?: GhostMode;
  journey?: boolean;
  /** word indices that never ghost in-line (hand-lettered hero) */
  exempt?: readonly number[];
}

export function lineGhost(g: LineGhostInput): LineGhost | null {
  const mode = g.mode ?? 'auto';
  const n = g.appear.length;
  if (mode === 'off' || n === 0) return null;
  const pre = g.pre;
  if (!pre && mode === 'line') return null;
  let line0 = Infinity;
  for (const a of g.appear) line0 = Math.min(line0, a);
  const start = pre ? pre.start : line0;
  const from: number[] = [];
  const until: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = g.appear[i];
    let f = start;
    if (g.journey && i >= GHOST_INLINE.journeyAhead) f = Math.max(f, g.appear[i - GHOST_INLINE.journeyAhead]);
    const ok = a - f >= GHOST_INLINE.minAheadSec && !(!pre && g.exempt?.includes(i));
    from.push(ok ? f : Infinity);
    until.push(a);
  }
  if (!from.some(Number.isFinite)) return null;
  return { from, until, fadeSec: pre ? pre.fadeSec : GHOST_INLINE.fadeSec, strength: pre ? 1 : GHOST_INLINE.strength, pre: !!pre };
}

/** the word waits as a ghost and resolves from it */
export const isGhosted = (g: LineGhost | null, i: number): boolean => !!g && Number.isFinite(g.from[i]);

/** 0..strength: the word's ghost at song time `t` (0 before it starts; held at its resolve point after) */
export function ghostStrengthAt(g: LineGhost, i: number, t: number): number {
  const f = g.from[i];
  if (!(t >= f)) return 0;
  const x = Math.min(t, g.until[i]) - f;
  return g.strength * getEase('power2.out')(clamp01(x / Math.max(1e-3, g.fadeSec)));
}

/** strength of the ghost the word resolves from (its floor while resolving: no dip) */
export function ghostFloor(g: LineGhost, i: number): number {
  return ghostStrengthAt(g, i, g.until[i]);
}

/** 0..1 how far the word's ghost has drifted into place (1 when it starts to resolve) */
export function ghostDriftAt(g: LineGhost, i: number, t: number): number {
  const f = g.from[i];
  const u = g.until[i];
  if (!(u > f)) return 1;
  return getEase('sine.inOut')(clamp01((t - f) / (u - f)));
}
