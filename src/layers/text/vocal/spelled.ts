// Spelled word — "L-O-V-E", "R.E.S.P.E.C.T": letters are sung one by one, so they appear one
// by one, each on its unit time with a big pop (from ~1.8× with a back-ease landing, white hot
// for a moment). Letters not sung yet wait as faint ghosts so the word's shape is there. In the
// last 10 % the full word assembles (everything shown, one small unified pulse) and ends at rest.
// Separators (- . space) belong to the letter before them.
import { clamp01, easeOutBack, smoothstep, type VocalMeta, type VocalTreatment } from './types';

export const SPELLED_GHOST = 0.1;
const POP_SEC = 0.22;

const isLetter = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** unit index of every character: letters in order, mapped proportionally when counts differ */
export function spelledUnitMap(text: string, unitCount: number): number[] {
  const chars = [...text];
  const letters = chars.filter(isLetter).length || 1;
  const out: number[] = [];
  let ord = -1;
  for (const c of chars) {
    if (isLetter(c)) ord++;
    const o = Math.max(0, ord);
    out.push(unitCount === letters ? o : Math.min(unitCount - 1, Math.floor((o * unitCount) / letters)));
  }
  return out;
}

export const spelled: VocalTreatment = {
  apply(target, v, ctx) {
    const p = v.progress;
    if (p >= 1) return;
    const U = v.units.length;
    const assemble = smoothstep(0.9, 1, p);
    const glyphs = target.glyphs;
    if (glyphs && glyphs.length) {
      const map = spelledUnitMap(target.text, U);
      for (const g of glyphs) {
        const u = map[g.index] ?? 0;
        const unit = v.units[u];
        const started = v.unitIndex >= u || ctx.time >= unit.start;
        const vis = started ? 1 : SPELLED_GHOST;
        g.pose.opacity *= vis + (1 - vis) * assemble;
        if (!started) continue;
        const q = clamp01((ctx.time - unit.start) / POP_SEC);
        const pop = (1 - easeOutBack(q, 2)) * (1 - assemble);
        const s = 1 + 0.8 * v.strength * pop;
        g.pose.scaleX *= s;
        g.pose.scaleY *= s;
        g.pose.y += target.em * 0.2 * pop;
        g.pose.whiten = Math.max(g.pose.whiten, 0.8 * (1 - q) * (1 - assemble), u === v.unitIndex ? 0.2 * (1 - assemble) : 0);
      }
    } else {
      const shown = v.unitIndex < 0 ? 0 : (v.unitIndex + 1) / U;
      target.pose.opacity *= SPELLED_GHOST + (1 - SPELLED_GHOST) * Math.max(shown, assemble);
      if (v.unitIndex >= 0) {
        const q = clamp01((ctx.time - v.units[Math.min(v.unitIndex, U - 1)].start) / POP_SEC);
        const s = 1 + 0.15 * v.strength * (1 - easeOutBack(q, 2)) * (1 - assemble);
        target.pose.scaleX *= s;
        target.pose.scaleY *= s;
      }
    }
    // the assembled word gives one small unified pulse
    const pulse = 1 + 0.06 * Math.sin(Math.PI * assemble);
    target.pose.scaleX *= pulse;
    target.pose.scaleY *= pulse;
  },
};

export const spelledMeta: VocalMeta = {
  label: 'Harf harf (spelled)',
  perGlyph: true,
  echoes: 0,
  maxWidth: () => 1.1,
};
