// "Şekil eşleme" (shape match) — a pen circle draws itself round the old line's hero word, then
// glides and opens up into the frame of the new line: the old words fall away outside it, the
// new ones are revealed inside it from the middle out, and the ring lets go once the line is
// framed. The iris / match-shape cut of Saul Bass's title sequences. For section changes.
import { boundsCentre, easeInOut3, easeOut3, smooth, span01, type Transition, type TransitionMeta } from './types';

export const shapeMatch: Transition = {
  apply(f, p) {
    const H = p.viewport.height;
    const [bx, by] = boundsCentre(f.in.bounds);
    const bw = (f.in.bounds[2] - f.in.bounds[0]) / 2;
    const bh = (f.in.bounds[3] - f.in.bounds[1]) / 2;
    const rEnd = Math.max(Math.hypot(bw, bh) * 1.06, H * 0.16);
    let sx = bx, sy = by, r0 = rEnd * 0.4;
    const out = f.out;
    const hw = out ? out.words[out.hero] ?? out.words[0] : null;
    if (hw) { sx = hw.x; sy = hw.y; r0 = Math.max(hw.halfW, hw.halfH) * 1.18; }
    const draw = easeOut3(span01(p.progress, 0, 0.3));
    const g = easeInOut3(span01(p.progress, 0.3, 0.85));
    const cx = sx + (bx - sx) * g;
    const cy = sy + (by - sy) * g;
    const r = r0 + (rEnd - r0) * g;
    if (p.progress > 0 && p.progress < 1) {
      f.shape = {
        cx, cy, r, width: H * (0.005 + 0.003 * p.intensity), sweep: draw, angle: 1.9,
        opacity: 1 - smooth(span01(p.progress, 0.82, 1)),
      };
    }
    if (out) {
      // words other than the circled one leave first, the circled one as the ring opens
      out.words.forEach((w, i) => {
        const k = i === out.hero ? span01(p.progress, 0.32, 0.6) : span01(p.progress, 0.12, 0.42);
        w.target.pose.opacity *= 1 - smooth(k);
      });
      if (p.progress >= 1) out.group.opacity = 0;
    }
    if (p.progress < 1) {
      // revealed from the centre out as the ring passes them
      for (const w of f.in.words) {
        const d = Math.hypot(w.x - cx, w.y - cy);
        const k = smooth(span01(r - d + w.halfW, 0, Math.max(1, w.halfW * 1.6)));
        const a = g >= 1 ? 1 : k * smooth(span01(p.progress, 0.3, 0.6));
        w.target.pose.opacity *= a;
        w.target.pose.scaleX *= 0.94 + 0.06 * a;
        w.target.pose.scaleY *= 0.94 + 0.06 * a;
      }
    }
  },
};

export const shapeMatchMeta: TransitionMeta = {
  label: 'Şekil eşleme',
  bestFor: ['verse', 'chorus', 'bridge', 'intro'],
  energy: [0.15, 0.9],
  isBig: false,
  families: ['cinematic', 'editorial'],
  directions: ['in'],
  cameraModes: ['static', 'track'],
  durationBeats: 2,
  transition: { lead: 0.5, ownsEntrance: true },
  transitionUse: { at: 'block', otherwise: 1 },
};
