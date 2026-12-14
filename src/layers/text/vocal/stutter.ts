// Stutter — "I-I-I", "go go go": the word is chopped into repeats. Each repeat flashes the
// word in and flickers it down; the earlier repeats stay behind as offset ghost copies
// (echoes, stacked up-left), and on the last repeat the ghosts collapse into the word, which
// lands with a small punch. Ends at rest.
import { clamp01, easeOutBack, easeOutCubic, smoothstep, type VocalMeta, type VocalTreatment } from './types';

const LAND_SEC = 0.18;
const COLLAPSE_SEC = 0.16;
export const STUTTER_ECHOES = 3;

export const stutter: VocalTreatment = {
  apply(target, v, ctx) {
    const p = v.progress;
    if (p >= 1) return;
    const env = 1 - smoothstep(0.9, 1, p);
    const U = v.units.length;
    const last = U - 1;
    const k = Math.min(v.unitIndex, last);
    const pose = target.pose;
    if (k < 0) {
      pose.opacity *= 0.3;
      return;
    }
    const unit = v.units[k];
    const since = ctx.time - unit.start;
    if (k < last) {
      const q = clamp01(since / Math.max(0.05, unit.end - unit.start));
      pose.opacity *= q < 0.5 ? 1 : 0.4 + 0.6 * (1 - env);
      const s = 1 + 0.12 * v.strength * (1 - easeOutCubic(clamp01(q * 2))) * env;
      pose.scaleX *= s;
      pose.scaleY *= s;
      pose.whiten = Math.max(pose.whiten, 0.4 * (1 - q) * env);
    } else {
      const q = clamp01(since / LAND_SEC);
      const s = 1 + 0.2 * v.strength * (1 - easeOutBack(q, 2)) * env;
      pose.scaleX *= s;
      pose.scaleY *= s;
      pose.whiten = Math.max(pose.whiten, 0.6 * (1 - q) * env);
    }
    const echoes = target.echoes;
    if (!echoes) return;
    const collapse = k === last ? clamp01(since / COLLAPSE_SEC) : 0;
    const em = target.em;
    for (const e of echoes) {
      // echo j = the repeat j+1 steps back
      const j = e.index;
      if (j >= k) continue;
      const off = (j + 1) * (1 - easeOutCubic(collapse));
      e.pose.x = -off * em * 0.24;
      e.pose.y = off * em * 0.15;
      e.pose.z = -4 * (j + 1);
      e.pose.opacity = Math.max(0, (0.5 - 0.13 * j) * (1 - collapse) * env);
      e.pose.whiten = 0.15;
    }
  },
};

export const stutterMeta: VocalMeta = {
  label: 'Kekeleme (stutter)',
  perGlyph: false,
  echoes: STUTTER_ECHOES,
  maxWidth: () => 1.25,
};
