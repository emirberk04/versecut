// Melisma — one word sung over several notes / syllable fragments. The letters ride a soft
// wave that travels across the word, each sung fragment (unit) kicks a bounce through the
// held vowel (lift + glow, never a glyph stretch: letterforms are not distorted). Fades in over the first
// 8 % and out over the last 15 %, so the word starts and ends at rest.
import { rng } from '../../../plan/seed';
import { clamp01, smoothstep, type VocalMeta, type VocalTreatment } from './types';

const WAVE_HZ = 1.6;
const BOUNCE_SEC = 0.13;

export const melisma: VocalTreatment = {
  apply(target, v, ctx) {
    const p = v.progress;
    if (p >= 1 || p <= 0) return;
    const env = smoothstep(0, 0.08, p) * (1 - smoothstep(0.85, 1, p));
    if (env <= 0) return;
    const em = target.em;
    const amp = em * (0.05 + 0.08 * v.strength) * env;
    const u = v.unitIndex >= 0 ? v.units[Math.min(v.unitIndex, v.units.length - 1)] : null;
    const since = u ? ctx.time - u.start : Infinity;
    const imp = since >= 0 && since < 2 ? Math.exp(-since / BOUNCE_SEC) * env : 0;
    // each fragment bounces in a slightly different direction (deterministic)
    const tilt = u ? (rng(ctx.seed + v.unitIndex * 7919)() - 0.5) * 0.08 : 0;
    const phase = 2 * Math.PI * WAVE_HZ * ctx.time;
    const glyphs = target.glyphs;
    if (glyphs && glyphs.length) {
      for (const g of glyphs) {
        g.pose.y += amp * Math.sin(phase - g.index * 0.8);
        if (g.index >= v.stretchRange[0] && g.index < v.stretchRange[1]) {
          g.pose.y += imp * em * 0.18 * v.strength;
          g.pose.rotZ += tilt * imp;
          g.pose.whiten = Math.max(g.pose.whiten, 0.35 * imp);
        }
      }
    } else {
      target.pose.y += amp * 0.6 * Math.sin(phase) + imp * em * 0.08;
      target.pose.whiten = Math.max(target.pose.whiten, 0.2 * v.strength * env);
    }
    target.pose.whiten = Math.max(target.pose.whiten, 0.12 * clamp01(imp));
  },
};

export const melismaMeta: VocalMeta = {
  label: 'Melisma',
  perGlyph: true,
  echoes: 0,
  maxWidth: () => 1.05,
};
