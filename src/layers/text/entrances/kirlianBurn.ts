// "Kirlian yanığı" (kirlian-burn) — Tom Kan & Gaspar Noé, Enter the Void titles (Thorsten
// Fleisch's Kirlian electrophotographs; docs E3): the word first exists only as a flickering
// electric corona around its letterforms; the discharge collapses inwards and burns the letters
// in. The chaos (corona flicker, a few crack lines across the hero) lives in the first 150 ms of
// real time; after that the corona only decays. Letterforms are never distorted: the halo is
// troika's outline pass (≤ 0.12 em), the fill grows from its cores (Pose.bleed erodes the edge).
//   intensity → corona brightness and halo size
// Exit: the letters burn back out into the corona and it dies.
import { clamp01, getEase } from '../easing';
import { GLITCH_SEC } from './glitchIn';
import type { Entrance, EntranceMeta } from './types';

const HALO_EM = [0.08, 0.12] as const;

export const kirlianBurn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const pose = target.pose;
    if (p <= 0) { pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const win = Math.min(0.5, GLITCH_SEC / Math.max(params.durationSec, 1e-3));
    // the fill gathers from the letter cores after the discharge window
    const fill = getEase(params.easing ?? 'expo.out')(clamp01((p - win * 0.6) / (1 - win * 0.6)));
    pose.bleed = 1 - fill;
    pose.blur = target.em * (HALO_EM[0] + (HALO_EM[1] - HALO_EM[0]) * k) * (1 - fill) ** 1.5;
    // corona: full inside the window, then decays with the fill (flicker scales with it in the shader)
    pose.corona = p < win ? 1 : 0.6 * (1 - fill) ** 2;
    pose.whiten = (0.35 + 0.3 * k) * (1 - fill) ** 2;
    pose.opacity = clamp01(p / Math.max(0.02, win * 0.4));
  },
};

export const kirlianBurnMeta: EntranceMeta = {
  label: 'Kirlian yanığı',
  bestFor: ['chorus', 'bridge'],
  energy: [0.45, 1],
  isBig: false,
  role: 'hero',
  directions: ['in'],
  families: ['neon', 'raw'],
};
