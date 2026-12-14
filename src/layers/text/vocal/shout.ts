// Shout — short, very loud accented word ("STOP!"). Hard scale slam (from ~1.5× down with a
// back-ease squash), a short whiten and a decaying rotational / lateral jitter (the "trauma
// feel" on the text itself; the Director owns real trauma). All within the first ~0.4 s.
import { clamp01, easeOutBack, smoothstep, type VocalMeta, type VocalTreatment } from './types';

export const shout: VocalTreatment = {
  apply(target, v, ctx) {
    const p = v.progress;
    if (p >= 1) return;
    const q = ctx.time - v.start;
    if (q < 0) return;
    const env = 1 - smoothstep(0.9, 1, p);
    const slamSec = Math.max(0.06, Math.min(0.16, 0.4 * (v.end - v.start)));
    const a = clamp01(q / slamSec);
    const s = 1 + 0.5 * v.strength * (1 - easeOutBack(a, 2.5)) * env;
    const pose = target.pose;
    pose.scaleX *= s;
    pose.scaleY *= s;
    pose.whiten = Math.max(pose.whiten, 0.9 * (1 - clamp01(q / 0.25)) * env);
    const j = (1 - clamp01(q / 0.4)) ** 2 * v.strength * env;
    const sd = (ctx.seed % 997) * 0.37;
    pose.rotZ += j * 0.06 * Math.sin(q * 90 + sd);
    pose.x += j * target.em * 0.05 * Math.sin(q * 77 + sd * 1.3);
    pose.y += j * target.em * 0.03 * Math.sin(q * 64 + sd * 0.7);
  },
};

export const shoutMeta: VocalMeta = {
  label: 'Bağırma (shout)',
  perGlyph: false,
  echoes: 0,
  maxWidth: () => 1,
};
