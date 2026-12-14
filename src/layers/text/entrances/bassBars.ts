// "Bass çubukları" (bass-bars) — Saul Bass, Psycho (1960) titles (docs E4): flat bars in the
// palette accent carry the word in. Two carrier bars slide in from opposite sides and meet at
// the word's middle (one just above the other, never crossing), then part vertically — the word
// opens between them — and run on out of frame along the word's top and bottom edges. Two
// hairlines follow each carrier a little later and further out (Bass's layered formation). The
// bars are separate graphic elements the viewer sees; they never cross each other, and they are
// gone (opacity 0) before the word rests, so nothing sits on a landed word.
//   direction 'right' the upper carrier comes from the left (default), 'left' mirrored
//   intensity → bar thickness and travel speed
// Exit: played backwards — the bars come back, close over the word and take it away.
import { clamp01, getEase } from '../easing';
import { OPEN_EM } from './stagger';
import type { Entrance, EntranceMeta, Rect } from './types';

/** carrier / hairline thickness, em */
const CARRIER_EM = [0.045, 0.07] as const;
const HAIR_EM = 0.018;
/** bars run this far past the word on each side, em */
const OVER_EM = 0.6;
/** gap between a bar and the word box once parted, em */
const PAD_EM = 0.08;

export const bassBars: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const k = params.intensity;
    const p = clamp01(progress);
    const [minX, minY, maxX, maxY] = target.bounds;
    const em = target.em;
    const open = OPEN_EM * em;
    const cy = (minY + maxY) / 2;
    const wTot = maxX - minX + 2 * OVER_EM * em;
    const thick = (CARRIER_EM[0] + (CARRIER_EM[1] - CARRIER_EM[0]) * k) * em;
    const hair = HAIR_EM * em;
    const pad = PAD_EM * em;
    const fromLeft = params.direction !== 'left';
    // phases: meet (0 → .36), part (.28 → .74), run out (.62 → 1)
    const meet = getEase('power3.out')(clamp01(p / 0.36));
    const part = getEase('expo.out')(clamp01((p - 0.28) / 0.46));
    const top = cy + (maxY + pad - cy) * part; // lower edge of the upper carrier
    const bot = cy - (cy - minY + pad) * part; // upper edge of the lower carrier
    const gap = 0.02 * em;
    // horizontal travel: in from the side, rest centred on the word, out through the other side
    const span = wTot + 0.2 * em;
    const slide = (dir: 1 | -1, lag: number) => {
      const m = getEase('power3.out')(clamp01((p - lag) / 0.36));
      const o = getEase('power2.in')(clamp01((p - 0.62 - lag * 0.5) / 0.38));
      return dir * (-(1 - m) * span + o * span);
    };
    const x0 = minX - OVER_EM * em;
    const bars = target.bars;
    if (bars && bars.length) {
      const upDir: 1 | -1 = fromLeft ? 1 : -1;
      const specs: [number, number, number, number][] = [
        // [x offset, y bottom, height, opacity]
        [slide(upDir, 0), top + gap / 2, thick, 1],
        [slide(upDir === 1 ? -1 : 1, 0), bot - gap / 2 - thick, thick, 1],
        [slide(upDir, 0.08), top + gap / 2 + thick + 0.06 * em, hair, 0.85],
        [slide(upDir === 1 ? -1 : 1, 0.08), bot - gap / 2 - thick - 0.06 * em - hair, hair, 0.85],
      ];
      const fade = 1 - clamp01((p - 0.9) / 0.1);
      bars.forEach((b, i) => {
        const s = specs[i];
        if (!s) { b.opacity = 0; return; }
        const len = i < 2 ? wTot : wTot * 0.62;
        const xs = x0 + s[0] + (i >= 2 ? (upDir === 1) === (i === 2) ? wTot * 0.38 : 0 : 0);
        b.rect = [xs, s[1], xs + len, s[1] + s[2]];
        b.opacity = p <= 0 ? 0 : s[3] * fade * clamp01(meet * 3);
      });
    }
    // the word opens between the carriers (vertical axis only — the cross axis stays open)
    const clip: Rect = [minX - open, bot, maxX + open, top];
    if (part <= 0 || p <= 0) target.pose.opacity = 0;
    else target.pose.clip = clip;
  },
};

export const bassBarsMeta: EntranceMeta = {
  label: 'Bass çubukları',
  bars: 4,
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0.2, 0.85],
  isBig: false,
  role: 'hero',
  directions: ['right', 'left'],
  families: ['cinematic', 'editorial'],
};
