// "Kameranın arkasından" (from behind the camera) — the §5 hero entrance: the word starts big
// enough to fill the screen, white-hot, slightly tilted, and shrinks into place (expo.out).
// A BIG move: it is limited by the per-section budget (chorus / drop moments).
//   intensity 0 → starts at ×3.2, 1 → ×6 of its rest size (a hero is already ~60–80 % of the
//   screen width in center-hero, so it overfills the frame); flash and tilt grow with it.
// Exit: holds, then rushes back towards the camera and fades (expo.in).
import { rng } from '../../../plan/seed';
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const fromBehindCamera: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'expo.out')(p);
    const from = 3.2 + 2.8 * k;
    const s = 1 + (from - 1) * (1 - e);
    target.pose.scaleX = s;
    target.pose.scaleY = s;
    target.pose.rotZ = (rng(params.seed)() - 0.5) * 0.3 * k * (1 - e); // ≤ ±8.6°
    target.pose.opacity = clamp01(p / 0.1);
    // short white flash while it is still huge
    target.pose.whiten = (1 - clamp01(p / 0.4)) * (0.6 + 0.4 * k);
  },
};

export const fromBehindCameraMeta: EntranceMeta = {
  label: 'Kameranın arkasından',
  bestFor: ['chorus', 'bridge'],
  energy: [0.55, 1],
  isBig: true,
  ownsScale: true,
  role: 'hero',
  weight: 1.4,
  directions: ['in'],
  families: ['cinematic', 'raw', 'kinetic'],
};
