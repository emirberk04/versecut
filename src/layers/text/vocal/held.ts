// "Uzatma" — a held word / vowel ("looove", the line's last word held over beats).
//
// Five variants (./heldVariants.ts says which one a word gets and why): track · multiply ·
// swell · wave · push. Shared craft rules (v2, 8 Dec 2026 — v1's rubber stretch looked cheap):
//   • never distort the letterforms: no NON-uniform scaling of glyphs; duration is drawn with
//     space, copies, uniform size, motion and light;
//   • the sung fill: the word starts dimmed and a lit edge crosses it LINEARLY with the voice
//     (Apple Music Sing style); lit letters lift a hair and glow, the held letters a bit more;
//     a word already shown lit is never dimmed afterwards (holds found live only add light);
//   • envelope: quick attack, sustain, ease-in-out release — exactly at rest at progress 1.
// Strength scales everything: a weak (unconfirmed) hold stays subtle.
import { HELD_VARIANTS, multiplyCount, multiplyIndex, type HeldVariant } from './heldVariants';
import { clamp01, easeOutCubic, easeOutExpo, smoothstep, type VocalMeta, type VocalTreatment } from './types';
import type { WordTarget } from '../entrances/types';
import type { VocalState } from '../../shared/vocalState';

/** opacity of the not-yet-sung part */
export const HELD_DIM = 0.45;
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

const inRange = (i: number, r: [number, number]) => i >= r[0] && i < r[1];

/** Variant from the context (TextLayer picks it); unknown → 'track'. */
const variantOf = (v: string | undefined): HeldVariant => (HELD_VARIANTS as readonly string[]).includes(v ?? '') ? v as HeldVariant : 'track';

/** letter positions for each variant; returns the indices that count as "held" for light */
function layout(variant: HeldVariant, target: WordTarget, v: VocalState, env: number, time: number, dur: number): { held: [number, number]; lift: number } {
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
      if (!g0 || count === 0) return layout('track', target, v, env, time, dur);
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
        d.pose.opacity = clamp01(a * 1.6);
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
      if (dimmed) target.pose.opacity *= HELD_DIM; // pre-roll: shown before it is sung
      return;
    }
    const dur = Math.max(0.05, v.end - v.start);
    const env = heldEnvelope(p, dur) * lateAttack(p, v.knownAtProgress, dur);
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
    const { held: hr, lift } = layout(variantOf(ctx.variant), target, v, env, ctx.time, dur);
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
      g.pose.opacity *= dim + (1 - dim) * lit;
      g.pose.y += em * env * lit * lift * (LIFT_EM * (0.5 + 0.5 * s) + (isHeld ? VOWEL_LIFT_EM * s : 0));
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
