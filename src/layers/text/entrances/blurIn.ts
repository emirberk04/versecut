// "Bulanıktan netleşme" (out of focus → sharp) — emotional / slow parts. The word appears as
// a soft blur that pulls into focus (blur ≈ 20 px → 0, power2.out) while fading in and
// settling from a hair larger. Blur is the Pose `blur` field (TextLayer: troika outlineBlur
// halo + fading sharp fill).
//   intensity 0 → blur 0.12 em, 1 → 0.26 em (~20 px at a typical verse size)
// Exit: drifts out of focus and fades (power2.in).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const blurIn: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const e = getEase(params.easing ?? 'power2.out')(p);
    target.pose.blur = target.em * (0.12 + 0.14 * k) * (1 - e);
    target.pose.opacity = clamp01(e * 1.4);
    const s = 1 + (0.04 + 0.06 * k) * (1 - e);
    target.pose.scaleX = s;
    target.pose.scaleY = s;
  },
};

export const blurInMeta: EntranceMeta = {
  label: 'Bulanıktan netleşme',
  bestFor: ['verse', 'intro', 'bridge', 'outro'],
  energy: [0, 0.55],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['dreamy', 'cinematic'],
};
