// "Uzatma" — a held word / vowel ("looove", the line's last word held over beats).
//
// The variants, their short / long pools and which one a word gets: ./heldVariants.ts. Shared craft rules (v2, 8 Dec 2026 — v1's rubber stretch looked cheap):
//   • never distort the letterforms: no NON-uniform scaling of glyphs; duration is drawn with
//     space, copies, uniform size, motion and light;
//   • the sung fill: the word starts dimmed and a lit edge crosses it LINEARLY with the voice
//     (Apple Music Sing style); lit letters lift a hair and glow, the held letters a bit more;
//     a word already shown lit is never dimmed afterwards (holds found live only add light);
//   • envelope: quick attack, sustain, ease-in-out release — exactly at rest at progress 1.
// Strength scales everything: a weak (unconfirmed) hold stays subtle.
import { HELD_VARIANTS, multiplyCount, multiplyIndex, type HeldVariant } from './heldVariants';
import { clamp01, easeOutBack, easeOutCubic, easeOutExpo, smoothstep, type VocalMeta, type VocalTreatment } from './types';
import type { WordTarget } from '../entrances/types';
import type { VocalState } from '../../shared/vocalState';

/** opacity of the not-yet-sung part */
export const HELD_DIM = 0.45;
/** opacity of the empty outline (pour) */
const POUR_LINE = 0.6;
/** tracking added between neighbouring letters at full hold, × em, for a strength */
export const heldTracking = (strength: number) => 0.05 + 0.11 * strength;
const ATTACK_SEC = 0.25;
const RELEASE_SEC = 0.35;
const LIFT_EM = 0.06;
const VOWEL_LIFT_EM = 0.03;
/** multiply: a copy slides out in this long, with a pop */
const COPY_SEC = 0.14;
const COPY_POP_SEC = 0.22;
/** multiply: copies overlap their neighbour slightly, like a typed "llll" */
const COPY_STEP = 0.92;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** 0 → 1 envelope over the hold: quick attack, sustain, eased release ending at 0. Seconds. */
export function heldEnvelope(p: number, durSec: number): number {
  if (p <= 0 || p >= 1) return 0;
  const t = p * durSec;
  const attack = 1 - (1 - clamp01(t / Math.min(ATTACK_SEC, 0.3 * durSec))) ** 3;
  const rel = Math.min(RELEASE_SEC, 0.25 * durSec);
  const release = easeInOutCubic(clamp01((t - (durSec - rel)) / rel));
  return attack * (1 - release);
}

/** 0 → 1 over the release window (multiply: the copies fold back) */
function releaseAmount(p: number, durSec: number): number {
  const t = p * durSec;
  const rel = Math.min(0.3, 0.25 * durSec);
  return easeInOutCubic(clamp01((t - (durSec - rel)) / rel));
}

/** how far the hold has opened: keeps growing (slower and slower) for the whole hold */
export const heldOpen = (p: number) => 1 - (1 - clamp01(p)) ** 2;

/** one gesture over the whole hold: up fast, down slowly, exactly 0 at both ends */
function pluck(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  const up = 0.22;
  return p < up ? easeOutCubic(p / up) : 1 - easeInOutCubic((p - up) / (1 - up));
}
const hash01 = (seed: number, i: number) => {
  let h = Math.imul((seed | 0) ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const inRange = (i: number, r: [number, number]) => i >= r[0] && i < r[1];

/** Variant from the context (TextLayer picks it); unknown → 'track'. */
const variantOf = (v: string | undefined): HeldVariant => (HELD_VARIANTS as readonly string[]).includes(v ?? '') ? v as HeldVariant : 'track';

/** letter positions for each variant; returns the indices that count as "held" for light */
function layout(variant: HeldVariant, target: WordTarget, v: VocalState, env: number, time: number, dur: number, late: number, seed: number): { held: [number, number]; lift: number } {
  const glyphs = target.glyphs!;
  const n = glyphs.length;
  const em = target.em;
  const p = v.progress;
  const s = v.strength;
  switch (variant) {
    case 'multiply': {
      const dupes = target.dupes ?? [];
      const src = multiplyIndex(target.text, v.stretchRange);
      const g0 = glyphs[src];
      const count = Math.min(dupes.length, multiplyCount(dur, s));
      if (!g0 || count === 0) return layout('track', target, v, env, time, dur, late, seed);
      const step = (g0.bounds[2] - g0.bounds[0]) * COPY_STEP;
      const fold = 1 - releaseAmount(p, dur);
      const t = p * dur;
      let extra = 0;
      const amounts: number[] = [];
      for (let k = 0; k < count; k++) {
        const at = (0.06 + 0.7 * (k / count)) * dur;
        const a = easeOutExpo(clamp01((t - at) / COPY_SEC)) * fold;
        amounts.push(a);
        extra += step * a;
      }
      for (const g of glyphs) g.pose.x += (g.index > src ? extra : 0) - extra / 2;
      let cum = 0;
      for (const d of dupes) {
        const k = d.index;
        if (k >= count || d.source !== src) continue;
        const a = amounts[k];
        cum += step * a;
        if (a <= 0) continue;
        const age = t - (0.06 + 0.7 * (k / count)) * dur;
        const pop = 1 - easeOutCubic(clamp01(age / COPY_POP_SEC));
        d.pose.x = cum - extra / 2;
        // folding back they fade well before they overlap (a pile of half-shown letters is a smear)
        d.pose.opacity = clamp01(a * 1.6) * clamp01((fold - 0.55) / 0.45);
        const sc = 1 + 0.22 * s * pop * fold;
        d.pose.scaleX = sc;
        d.pose.scaleY = sc;
        d.pose.whiten = 0.55 * pop;
        d.pose.y = em * LIFT_EM * env * 0.5;
      }
      return { held: [src, src + 1], lift: 0.5 };
    }
    case 'swell': {
      const grow = heldOpen(p) * env;
      const breathe = 1 + 0.03 * s * Math.sin(2 * Math.PI * 0.8 * time) * env;
      const k = (1 + (0.25 + 0.3 * s) * grow) * breathe;
      let total = 0;
      for (const g of glyphs) if (inRange(g.index, v.stretchRange)) total += (g.bounds[2] - g.bounds[0]) * (k - 1);
      let cum = 0;
      for (const g of glyphs) {
        const extra = inRange(g.index, v.stretchRange) ? (g.bounds[2] - g.bounds[0]) * (k - 1) : 0;
        g.pose.x += cum + extra / 2 - total / 2;
        cum += extra;
        if (extra !== 0) { g.pose.scaleX *= k; g.pose.scaleY *= k; } // uniform
      }
      return { held: v.stretchRange, lift: 0.6 };
    }
    case 'wave': {
      const A = em * (0.05 + 0.07 * s) * env * Math.sqrt(heldOpen(p));
      for (const g of glyphs) {
        const ph = 2 * Math.PI * 0.7 * time - g.index * 0.9;
        g.pose.y += A * Math.sin(ph);
        g.pose.rotZ += 0.05 * s * env * Math.cos(ph);
      }
      return { held: v.stretchRange, lift: 0.5 };
    }
    case 'push': {
      const k = 1 + (0.12 + 0.12 * s) * heldOpen(p) * env;
      target.pose.scaleX *= k; // uniform: the whole word comes forward
      target.pose.scaleY *= k;
      target.pose.z += em * 0.4 * heldOpen(p) * env;
      return { held: v.stretchRange, lift: 0.7 };
    }
    case 'arc': {
      // the baseline bends into an arch: middle up, ends where they were, each letter on its tangent
      const k = heldOpen(p) * env;
      const half = Math.max(1, target.width / 2);
      const rise = Math.min(em * (0.16 + 0.14 * s), half * 0.22) * k;
      const mid = (target.bounds[0] + target.bounds[2]) / 2;
      for (const g of glyphs) {
        const u = Math.max(-1, Math.min(1, ((g.bounds[0] + g.bounds[2]) / 2 - mid) / half));
        g.pose.y += rise * (1 - u * u) - rise * 0.35;
        g.pose.rotZ += Math.atan((-2 * u * rise) / half);
      }
      return { held: v.stretchRange, lift: 0.3 };
    }
    case 'climb': {
      // one letter after another goes up a step and stays; released, all fall together
      const up = 0.72;
      for (const g of glyphs) {
        const at = (g.index / n) * up;
        const a = easeOutBack(clamp01((p - at) / Math.max(0.06, Math.min(0.2, 0.22 / dur))), 1.2);
        g.pose.y += em * (0.12 + 0.1 * s) * (0.35 + 0.65 * (g.index / Math.max(1, n - 1))) * a * env;
      }
      return { held: v.stretchRange, lift: 0.2 };
    }
    case 'drift': {
      const k = heldOpen(p) * env;
      for (const g of glyphs) {
        const h = hash01(seed, g.index), h2 = hash01(seed, g.index + 31), h3 = hash01(seed, g.index + 67);
        const ph = 2 * Math.PI * ((0.16 + 0.1 * h) * time + h2);
        g.pose.x += em * k * ((g.index - (n - 1) / 2) * 0.035 + 0.03 * Math.sin(ph));
        g.pose.y += em * k * ((h - 0.5) * (0.2 + 0.16 * s) + 0.03 * Math.cos(ph * 1.3));
        g.pose.rotZ += k * ((h3 - 0.5) * 0.28 + 0.03 * Math.sin(ph * 0.8));
      }
      return { held: v.stretchRange, lift: 0.3 };
    }
    case 'pour':
      return { held: v.stretchRange, lift: 0.35 };
    case 'snap': {
      // springs open on the attack, draws together for the rest of the note
      const k = pluck(p) * late;
      const gap = em * (0.04 + 0.08 * s) * k;
      for (const g of glyphs) g.pose.x += (g.index - (n - 1) / 2) * gap;
      return { held: v.stretchRange, lift: 0.5 };
    }
    case 'hop': {
      const t = clamp01(p / 0.62);
      const y = 4 * t * (1 - t);
      const t2 = clamp01((p - 0.62) / 0.24);
      const second = 4 * t2 * (1 - t2) * 0.18;
      for (const g of glyphs) if (inRange(g.index, v.stretchRange)) g.pose.y += em * (0.09 + 0.08 * s) * (y + second) * late;
      return { held: v.stretchRange, lift: 0.2 };
    }
    case 'lean': {
      for (const g of glyphs) {
        const k = pluck(clamp01((p - 0.22 * (g.index / Math.max(1, n - 1))) / 0.78)) * late;
        g.pose.rotZ -= (0.16 + 0.12 * s) * k;
        g.pose.x += em * 0.05 * k;
      }
      return { held: v.stretchRange, lift: 0.3 };
    }
    case 'gleam':
      return { held: [0, n], lift: 0 };
    default: {
      const gap = em * heldTracking(s) * heldOpen(p) * env;
      for (const g of glyphs) g.pose.x += (g.index - (n - 1) / 2) * gap;
      return { held: v.stretchRange, lift: 1 };
    }
  }
}

/** a hold known before its word started dims the unsung part; a later one never does */
const EARLY_KNOWN = 0.03;

/**
 * Envelope of a hold that became known part-way (live promotion): it starts from the moment it
 * was known with its own attack, so nothing jumps (tracking, lift, glow) when it switches on.
 */
function lateAttack(p: number, knownAt: number, durSec: number): number {
  if (knownAt <= EARLY_KNOWN) return 1;
  return easeOutCubic(clamp01(((p - knownAt) * durSec) / ATTACK_SEC));
}

export const held: VocalTreatment = {
  apply(target, v, ctx) {
    const p = v.progress;
    if (p >= 1) return;
    // 10-song test round 3: the word used to appear fully lit, then dim at the hold's start and
    // light up again letter by letter. Dimming is only allowed when the word has never been
    // shown lit: the hold was known before the word (then the word is dim from its first frame,
    // also when a phrase reveal shows it early); a hold found live part-way only adds light.
    const dimmed = v.knownAtProgress <= EARLY_KNOWN;
    if (p <= 0) {
      if (dimmed && variantOf(ctx.variant) === 'pour' && target.glyphs?.length) {
        for (const g of target.glyphs) { g.pose.stroke = 1; g.pose.opacity *= POUR_LINE; }
      } else if (dimmed) target.pose.opacity *= HELD_DIM; // pre-roll: shown before it is sung
      return;
    }
    const dur = Math.max(0.05, v.end - v.start);
    const late = lateAttack(p, v.knownAtProgress, dur);
    const env = heldEnvelope(p, dur) * late;
    const s = v.strength;
    const em = target.em;
    const sweep = clamp01(p / 0.92);
    const dim = dimmed ? HELD_DIM : 1;
    const glyphs = target.glyphs;
    if (!glyphs || !glyphs.length) {
      // whole-word fallback (glyphs not split yet): fill, lift, glow — still no distortion
      target.pose.opacity *= dim + (1 - dim) * sweep;
      target.pose.y += em * LIFT_EM * env;
      target.pose.whiten = Math.max(target.pose.whiten, 0.18 * env * s);
      return;
    }
    const variant = variantOf(ctx.variant);
    const { held: hr, lift } = layout(variant, target, v, env, ctx.time, dur, late, ctx.seed);
    // the sung fill + light over the (possibly wider) word
    let left = Infinity, right = -Infinity;
    for (const g of glyphs) {
      const sc = g.pose.scaleX || 1;
      const c = (g.bounds[0] + g.bounds[2]) / 2 + g.pose.x;
      const hw = ((g.bounds[2] - g.bounds[0]) * sc) / 2;
      left = Math.min(left, c - hw);
      right = Math.max(right, c + hw);
    }
    for (const d of target.dupes ?? []) {
      if (d.pose.opacity <= 0) continue;
      const g = glyphs[d.source];
      if (!g) continue;
      const c = (g.bounds[0] + g.bounds[2]) / 2 + d.pose.x;
      right = Math.max(right, c + (g.bounds[2] - g.bounds[0]) / 2);
    }
    const X = left + (right - left) * sweep;
    for (const g of glyphs) {
      const isHeld = inRange(g.index, hr);
      const w = (g.bounds[2] - g.bounds[0]) * (g.pose.scaleX || 1);
      const c = (g.bounds[0] + g.bounds[2]) / 2 + g.pose.x;
      const lit = sweep >= 1 ? 1 : smoothstep(c - w / 2, c + w / 2, X);
      if (variant === 'pour' && dimmed) {
        // an empty outline that the note fills with ink
        g.pose.stroke = Math.max(g.pose.stroke, 1 - lit);
        g.pose.opacity *= POUR_LINE + (1 - POUR_LINE) * lit;
      } else {
        g.pose.opacity *= dim + (1 - dim) * lit;
      }
      g.pose.y += em * env * lit * lift * (LIFT_EM * (0.5 + 0.5 * s) + (isHeld ? VOWEL_LIFT_EM * s : 0));
      if (variant === 'gleam') {
        // a bright band rides the edge of the fill
        const near = 1 - clamp01(Math.abs(c - X) / (em * 0.55));
        g.pose.whiten = Math.max(g.pose.whiten, env * near * near * (0.35 + 0.45 * s));
      }
      g.pose.whiten = Math.max(g.pose.whiten, env * lit * (isHeld ? 0.32 : 0.18) * (0.4 + 0.6 * s));
    }
  },
};

export const heldMeta: VocalMeta = {
  label: 'Uzatma (held)',
  perGlyph: true,
  echoes: 0,
  // track variant; the TextLayer widens the focus box per variant (heldVariantMaxWidth)
  maxWidth: (s) => 1 + heldTracking(s) / 0.55 + 0.02,
};
