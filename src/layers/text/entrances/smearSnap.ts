// "Smear karesi" (smear-snap) — the classic animation smear (Chuck Jones / Warner; Ben Hill on
// anticipation and overshoot; the Spider-Verse multiples, docs E11): the word pulls back a hair
// (anticipation), then crosses the gap so fast that for two drawn frames (24 fps) it leaves
// 3 fading copies behind it along its path — drawn speed, not blur — overshoots and settles.
// Letterforms are never stretched (no scaleX): the smear is made of whole copies.
//   direction  side the word comes from ('left' = from the right … like mask-up)
//   intensity → distance and overshoot
// Exit: the same backwards (a short smear on the way out).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

const ANTIC = 0.12;
const SMEAR_FRAMES = 2;
const FPS = 24;

function axis(direction: string): [number, number] {
  switch (direction) {
    case 'down': return [0, 1];
    case 'left': return [1, 0];
    case 'right': return [-1, 0];
    default: return [0, -1];
  }
}

export const smearSnap: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const pose = target.pose;
    if (p <= 0) { pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const em = target.em;
    const [ax, ay] = axis(params.direction);
    const dist = (0.9 + 0.5 * k) * em;
    // anticipation: from the start position, 0.04 em further out
    const a = getEase('sine.out')(clamp01(p / ANTIC));
    const q = clamp01((p - ANTIC) / (1 - ANTIC));
    const rush = getEase(`back.out(${(0.7 + 0.5 * k).toFixed(2)})`)(q);
    const off = p < ANTIC ? dist + 0.04 * em * a : dist * (1 + 0.04 * em / dist) * (1 - rush);
    pose.x = ax * off;
    pose.y = ay * off;
    // the smear: two frames right after the rush starts
    const copies = target.copies;
    if (!copies) return;
    const smearP = (SMEAR_FRAMES / FPS) / Math.max(params.durationSec, 1e-3);
    const inSmear = p >= ANTIC && p < ANTIC + smearP;
    const speed = dist * 0.22;
    copies.forEach((c, i) => {
      if (!inSmear) { c.pose.opacity = 0; return; }
      c.pose.x = ax * speed * (i + 1);
      c.pose.y = ay * speed * (i + 1);
      c.pose.opacity = 0.5 * (1 - i / copies.length);
    });
  },
};

export const smearSnapMeta: EntranceMeta = {
  label: 'Smear karesi',
  copies: 3,
  bestFor: ['chorus', 'verse'],
  energy: [0.45, 1],
  isBig: false,
  role: 'any',
  directions: ['up', 'down', 'left', 'right'],
  families: ['kinetic'],
};
