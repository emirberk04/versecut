// Shot logic (user, 22 Dec 2026: "geniş plan, yakın plan ve sert kesme sırayla gelsin; kamera her
// satırda aynı şekilde süzülmesin"). Every line gets a SHOT, chosen the way an editor cuts a
// sequence: a size, a place in the frame, and whether the picture gets there by a hard cut.
//
//   · a block opens on the WIDE (where are we), then sizes alternate — never the same one twice;
//   · hook lines and lines with a strong hero go CLOSE; the odd line starts wide and cuts in on
//     its hero word (`cutIn`);
//   · how often it cuts depends on the camera language; a ballad mostly breathes, `oner` never
//     cuts, a calm picture never cuts. A line that has a transition of its own keeps it;
//   · a camera-led line (track) may be told in cuts as well: close, close, then the whole line.
//
// Pure in (plan, style): seek-safe. The CameraLayer turns it into framings and never crops.
import type { Plan, PlanLine } from '../core/types';
import { songArc, type ArcStage } from '../plan/arc';
import { rng } from '../plan/seed';
import { mixSeed } from '../plan/PlanBuilder';
import type { CameraStyleId } from './cameraCues';

export type ShotSize = 'wide' | 'medium' | 'close';
export interface Shot {
  size: ShotSize;
  /** the picture cuts to this line (else it moves there) */
  cut: boolean;
  /** starts wide and cuts in when the hero word is sung */
  cutIn: boolean;
  /** −1 / 0 / 1: which side of the frame the line is set towards (only while there is room) */
  side: -1 | 0 | 1;
}

/** share of the lines the picture cuts to: [static lines, camera-led lines] */
const CUT_SHARE: Record<CameraStyleId, [number, number]> = {
  ballad: [0.25, 0.1], groove: [0.5, 0.3], bounce: [0.65, 0.4], hype: [0.85, 0.55], heavy: [0.85, 0.55], still: [1, 0], oner: [0, 0],
};
const STAGE_CUT: Partial<Record<ArcStage, number>> = { open: 0.7, break: 0.3, resolve: 0.4, peak: 1.15 };
const CUT_IN: Partial<Record<ArcStage, number>> = { build: 0.3, peak: 0.35 };

/** layouts whose place in the frame is the point: no reframing */
const COMPOSED = new Set(['corner-caption', 'billing-block', 'giant-back', 'echo-grid', 'edge-vertical', 'kruger-bar']);
const REST: Shot = { size: 'medium', cut: false, cutIn: false, side: 0 };

const memo = new WeakMap<Plan, Map<string, Map<number, Shot>>>();

export function shotPlan(plan: Plan | null, style: CameraStyleId, calm = false): Map<number, Shot> {
  if (!plan) return new Map();
  let per = memo.get(plan);
  if (!per) memo.set(plan, (per = new Map()));
  const key = `${style}${calm ? 'c' : ''}`;
  let out = per.get(key);
  if (!out) per.set(key, (out = build(plan, style, calm)));
  return out;
}

function build(plan: Plan, style: CameraStyleId, calm: boolean): Map<number, Shot> {
  const arc = songArc(plan);
  const out = new Map<number, Shot>();
  const lines = plan.lines.filter((l) => (plan.lyrics.lines[l.lineIndex]?.words.length ?? 0) > 0);
  let prev: ShotSize | null = null;
  let block = NaN;
  lines.forEach((pl: PlanLine, k) => {
    // one stream per line: changing one line's rules never reshuffles the others
    const r = rng(mixSeed(plan.seed, 0x5407 + pl.lineIndex));
    const [u, v, w, x] = [r(), r(), r(), r()];
    const first = pl.blockIndex !== block;
    block = pl.blockIndex;
    const stage = arc.at(pl.lineIndex).stage;
    const mode = pl.cameraMode ?? 'static';
    const owned = !!pl.transitionIn || !!lines[k + 1]?.transitionIn;
    // package 22: a verse holds its picture, the cutting starts with the chorus
    const verse = pl.section === 'verse' && arc.hasChorus;
    if (pl.titleDrop || pl.posterHold || mode === 'journey') { out.set(pl.lineIndex, REST); prev = 'medium'; return; }
    const share = calm ? 0 : CUT_SHARE[style][mode === 'static' ? 0 : 1] * (STAGE_CUT[stage] ?? 1) * (verse ? 0.35 : 1);
    const cut = !pl.transitionIn && u < share;
    // a line that comes back stands in the same frame each time, so its growth is seen
    if (pl.recall) { out.set(pl.lineIndex, { ...REST, cut: cut || pl.recall.n > 0 && !pl.transitionIn && !calm && style !== 'oner' && style !== 'ballad' }); prev = 'medium'; return; }
    if (mode !== 'static' || owned || COMPOSED.has(pl.layoutId) || style === 'oner') {
      out.set(pl.lineIndex, { ...REST, cut });
      prev = 'medium';
      return;
    }
    const n = plan.lyrics.lines[pl.lineIndex].words.length;
    let size: ShotSize;
    if (first) size = 'wide';
    else {
      const close = (pl.signature ? 0.9 : 0.35) + (n <= 4 ? 0.35 : 0) + (pl.conceptId ? 0.2 : 0);
      const wide = pl.signature ? 0 : 0.35 + (n >= 7 ? 0.25 : 0);
      const pool = ([['wide', wide], ['medium', 0.3], ['close', close]] as [ShotSize, number][]).filter(([s]) => s !== prev && !(verse && s === 'close'));
      let t = v * pool.reduce((s, p) => s + p[1], 0);
      size = pool[pool.length - 1][0];
      for (const [s, p] of pool) { t -= p; if (t <= 0) { size = s; break; } }
    }
    const cutIn = !calm && !verse && style !== 'ballad' && size === 'wide' && pl.heroWordIndex >= 2 && w < (CUT_IN[stage] ?? 0);
    out.set(pl.lineIndex, { size, cut, cutIn, side: pl.signature || size === 'medium' ? 0 : x < 0.34 ? -1 : x < 0.68 ? 1 : 0 });
    prev = cutIn ? 'close' : size;
  });
  return out;
}
