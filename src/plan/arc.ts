// Song-long arc (dramaturgy) — pure and deterministic: plan → one arc stage per section block.
//
// Master title designers build a whole piece around one central idea and a dramatic arc (Saul
// Bass: The Man with the Golden Arm, Anatomy of a Murder). Every line of our edit is good on its
// own; this module gives the whole song a shape that every layer can lean on, so the edit
// opens small, grows chorus by chorus, breaks in the bridge, peaks in the last chorus and
// resolves back to where it started.
//
//   stage    | where                                        | richness        | cam budget | decor ×  | unlocks
//   ---------+----------------------------------------------+-----------------+------------+----------+----------------------------------------
//   open     | every block before the first chorus          | 0.12 → 0.25     | 0          | 0.62     | –            (doodles only, close and sparse)
//   build    | verses between choruses                      | 0.35 + .1/chor. | 1          | 0.80     | emoji
//            | chorus #k (not the last)                     | 0.55 → 0.85     | 1 / sect.  | 0.9 → 1  | k=0: emoji pairs bigCamera
//            |                                              |                 |            |          | k≥1: + cameraTurns bigDecor
//   break    | bridge                                       | 0.30            | 1          | 0.62     | emoji        (empty space, desaturated, drift camera)
//   peak     | last chorus (the only chorus of a 1-chorus   | 1               | section    | 1.10     | everything + emblemBig
//            | song)                                        |                 |            |          |
//   resolve  | outro / any block after the last chorus      | 0.20            | 0          | 0.62     | emoji        (callback to the open)
//
//   Songs without a chorus (all verse + instrumentals, e.g. Radiohead "Nude"): the first block
//   opens, the blocks rise gently with song position (0.2 → 0.7), the last-but-one block is a
//   soft peak (richness 0.72: no big decor, no camera turns, no big emblem) and the last block
//   resolves. Two blocks: open + build; one block: build.
//
// "cam budget" caps the section's BIG_MOVE_BUDGET for the camera (src/director/cameraCues.ts);
// "decor ×" scales the hand-drawn target and concept chance (src/layers/decor/schedule.ts); the
// background reads stage + richness (src/layers/background/drive.ts). `richness` is the one
// number a layer can scale by. The arc never overrides the existing rules — it only holds back
// (open / break / resolve) or lets the late choruses use what the rules already allow.
//
// Seek-safe: everything is derived from the plan (block order) and the song time; no state.
// Debug: `&arc=<stage>` forces one stage on every block (`songArc(plan, { force })`).
import type { Plan, SectionKind } from '../core/types';

export const ARC_STAGES = ['open', 'build', 'peak', 'break', 'resolve'] as const;
export type ArcStage = (typeof ARC_STAGES)[number];

/** Features a block may use (on top of the hand-drawn marks, which every block has). */
export type ArcUnlock =
  | 'emoji'        // special (animated) emoji
  | 'pairs'        // a second decor item on a line (a doodle beside a concept item)
  | 'bigDecor'     // silhouettes, full-screen emoji rain / rise
  | 'bigCamera'    // crash zoom, whip pan, dolly zoom, journeys
  | 'cameraTurns'  // rolls, rolling reveals
  | 'emblemBig';   // the song emblem at silhouette scale

export interface ArcStageSpec {
  /** max big camera moves of a block in this stage (× the section's own budget, never above it) */
  camBudget: number;
  /** × hand-drawn target / concept chance of the decor schedule */
  decor: number;
  /** background: × level, chroma of the background roles (1 = as is) */
  level: number;
  sat: number;
  unlocks: readonly ArcUnlock[];
}

/** Tuning table (see the header). `build` is refined per block in songArc(). */
export const ARC_TABLE: Record<ArcStage, ArcStageSpec> = {
  open: { camBudget: 0, decor: 0.62, level: 0.9, sat: 0.82, unlocks: [] },
  build: { camBudget: 1, decor: 0.8, level: 1, sat: 1, unlocks: ['emoji'] },
  break: { camBudget: 1, decor: 0.62, level: 0.82, sat: 0.5, unlocks: ['emoji'] },
  peak: { camBudget: Infinity, decor: 1.1, level: 1, sat: 1, unlocks: ['emoji', 'pairs', 'bigDecor', 'bigCamera', 'cameraTurns', 'emblemBig'] },
  resolve: { camBudget: 0, decor: 0.62, level: 0.88, sat: 0.8, unlocks: ['emoji'] },
};

/** richness of the stages (build: per block, see songArc) */
export const ARC_RICHNESS = { openFrom: 0.12, openTo: 0.25, verseBuild: 0.35, verseStep: 0.1, chorusFrom: 0.55, chorusTo: 0.85, break: 0.3, peak: 1, resolve: 0.2, softPeak: 0.72 } as const;

export interface ArcBlock {
  blockIndex: number;
  section: SectionKind;
  stage: ArcStage;
  /** 0..1: how much of everything this block may use */
  richness: number;
  unlocks: ReadonlySet<ArcUnlock>;
  /** max big camera moves (camera share), see ARC_TABLE */
  camBudget: number;
  /** × hand-drawn density / concept chance */
  decor: number;
  /** background level ×, background chroma × */
  level: number;
  sat: number;
  /** k-th block of its stage (build #k: chorus occurrence for choruses), 0-based */
  step: number;
  /** song seconds: first line start, last text line end (instrumental blocks: their line span) */
  start: number;
  end: number;
  /** plan line indices of the block's lines with words (empty for instrumental blocks) */
  textLines: number[];
  /** a block without sung words (instrumental gap): it carries the stage of the text block before it */
  instrumental: boolean;
}

export interface SongArc {
  /** one per section block, in song order (blockIndex = position) */
  blocks: ArcBlock[];
  /** the song has at least one chorus block */
  hasChorus: boolean;
  /** `&arc=` forced stage, null = the song's own arc */
  forced: ArcStage | null;
  /** arc of the block a plan line is in */
  at(lineIndex: number): ArcBlock;
  /** arc of the block at song time t (the block whose span contains t, else the last one before t) */
  atTime(t: number): ArcBlock;
}

const NEUTRAL: ArcBlock = {
  blockIndex: -1, section: 'verse', stage: 'build', richness: 0.5, unlocks: new Set<ArcUnlock>(['emoji', 'pairs', 'bigDecor', 'bigCamera', 'cameraTurns']),
  camBudget: Infinity, decor: 1, level: 1, sat: 1, step: 0, start: 0, end: 0, textLines: [], instrumental: false,
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function makeBlock(base: Omit<ArcBlock, 'unlocks' | 'camBudget' | 'decor' | 'level' | 'sat'>, unlocks?: readonly ArcUnlock[], over: Partial<ArcStageSpec> = {}): ArcBlock {
  const spec = { ...ARC_TABLE[base.stage], ...over };
  return { ...base, unlocks: new Set(unlocks ?? spec.unlocks), camBudget: spec.camBudget, decor: spec.decor, level: spec.level, sat: spec.sat };
}

export interface SongArcOptions {
  /** debug `&arc=`: this stage on every block */
  force?: ArcStage | null;
}

/** Build the song's arc. Pure; cached per plan object (see songArc). */
export function buildArc(plan: Plan | null, opts: SongArcOptions = {}): SongArc {
  const blocks: ArcBlock[] = [];
  const byLine = new Map<number, number>();
  if (plan) {
    const lyr = plan.lyrics.lines;
    for (const pl of plan.lines) {
      const line = lyr[pl.lineIndex];
      if (!line) continue;
      let b = blocks[pl.blockIndex];
      if (!b) {
        for (let k = blocks.length; k <= pl.blockIndex; k++) {
          blocks[k] = {
            ...NEUTRAL, blockIndex: k, section: pl.section, start: line.start, end: line.end, textLines: [], instrumental: true, step: 0,
          };
        }
        b = blocks[pl.blockIndex];
        b.section = pl.section;
      }
      b.end = Math.max(b.end, line.end);
      if (line.words.length) {
        if (!b.textLines.length) b.start = line.start;
        b.textLines.push(pl.lineIndex);
        b.instrumental = false;
      }
      byLine.set(pl.lineIndex, pl.blockIndex);
    }
  }
  const text = blocks.filter((b) => !b.instrumental);
  const chorus = text.filter((b) => b.section === 'chorus');
  const hasChorus = chorus.length > 0;
  const chorusN = chorus.length;
  const songEnd = text.length ? text[text.length - 1].end : 1;

  const stageOf = new Map<number, ArcBlock>();
  if (hasChorus) {
    const first = chorus[0].blockIndex;
    const last = chorus[chorusN - 1].blockIndex;
    const opens = text.filter((b) => b.blockIndex < first);
    let k = 0;
    let verseBuilds = 0;
    let breaks = 0;
    for (const b of text) {
      const base = { ...b };
      if (b.blockIndex < first) {
        const i = opens.indexOf(b);
        const r = ARC_RICHNESS.openFrom + (ARC_RICHNESS.openTo - ARC_RICHNESS.openFrom) * (opens.length > 1 ? i / (opens.length - 1) : 0);
        stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'open', richness: r, step: i }));
      } else if (b.section === 'chorus') {
        const isLast = b.blockIndex === last;
        if (isLast) {
          stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'peak', richness: ARC_RICHNESS.peak, step: 0 }));
        } else {
          const r = ARC_RICHNESS.chorusFrom + (ARC_RICHNESS.chorusTo - ARC_RICHNESS.chorusFrom) * (chorusN > 2 ? k / (chorusN - 2) : 0);
          const unlocks: ArcUnlock[] = k === 0 ? ['emoji', 'pairs', 'bigCamera'] : ['emoji', 'pairs', 'bigCamera', 'cameraTurns', 'bigDecor'];
          stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'build', richness: r, step: k }, unlocks, {
            camBudget: k === 0 ? 1 : Infinity, decor: 0.9 + 0.1 * clamp01(k / 2),
          }));
          k++;
        }
      } else if (b.blockIndex > last) {
        stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'resolve', richness: ARC_RICHNESS.resolve, step: 0 }));
      } else if (b.section === 'bridge') {
        stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'break', richness: ARC_RICHNESS.break, step: breaks++ }));
      } else {
        const r = Math.min(ARC_RICHNESS.chorusFrom, ARC_RICHNESS.verseBuild + ARC_RICHNESS.verseStep * Math.max(0, k - 1));
        stageOf.set(b.blockIndex, makeBlock({ ...base, stage: 'build', richness: r, step: verseBuilds++ }));
      }
    }
  } else if (text.length === 1) {
    const b = text[0];
    stageOf.set(b.blockIndex, makeBlock({ ...b, stage: 'build', richness: 0.4, step: 0 }));
  } else if (text.length > 1) {
    // no chorus: a gentle rise with song position, a soft peak on the last-but-one block, a resolve
    const n = text.length;
    text.forEach((b, i) => {
      const p = clamp01((b.start + b.end) / 2 / songEnd);
      if (i === 0) stageOf.set(b.blockIndex, makeBlock({ ...b, stage: 'open', richness: ARC_RICHNESS.openFrom, step: 0 }));
      else if (i === n - 1 && n >= 3) stageOf.set(b.blockIndex, makeBlock({ ...b, stage: 'resolve', richness: ARC_RICHNESS.resolve, step: 0 }));
      else if (i === n - 2 && n >= 3) {
        stageOf.set(b.blockIndex, makeBlock({ ...b, stage: 'peak', richness: ARC_RICHNESS.softPeak, step: 0 }, ['emoji', 'pairs', 'bigCamera'], { camBudget: 1, decor: 1 }));
      } else {
        const r = 0.2 + 0.4 * p;
        stageOf.set(b.blockIndex, makeBlock({ ...b, stage: 'build', richness: r, step: i - 1 }, ['emoji'], { decor: 0.7 + 0.25 * r }));
      }
    });
  }

  // instrumental blocks carry the stage of the text block before them (the first: of the next)
  const out: ArcBlock[] = blocks.map((b) => stageOf.get(b.blockIndex) ?? b);
  for (let i = 0; i < out.length; i++) {
    if (!out[i].instrumental) continue;
    let src: ArcBlock | undefined;
    for (let j = i - 1; j >= 0 && !src; j--) if (!out[j].instrumental) src = out[j];
    for (let j = i + 1; j < out.length && !src; j++) if (!out[j].instrumental) src = out[j];
    const b = blocks[i];
    out[i] = src ? { ...src, blockIndex: b.blockIndex, section: b.section, start: b.start, end: b.end, textLines: [], instrumental: true } : { ...b };
  }

  const force = opts.force ?? null;
  const final = force
    ? out.map((b) => makeBlock({ ...b, stage: force, richness: force === 'peak' ? 1 : force === 'build' ? 0.6 : force === 'break' ? ARC_RICHNESS.break : force === 'resolve' ? ARC_RICHNESS.resolve : ARC_RICHNESS.openFrom }))
    : out;

  const atTime = (t: number): ArcBlock => {
    let cur: ArcBlock | null = null;
    for (const b of final) {
      if (b.start <= t) cur = b;
      else break;
    }
    return cur ?? final[0] ?? NEUTRAL;
  };
  return {
    blocks: final,
    hasChorus,
    forced: force,
    at: (lineIndex) => {
      const bi = byLine.get(lineIndex);
      return (bi !== undefined ? final[bi] : undefined) ?? NEUTRAL;
    },
    atTime,
  };
}

const cache = new WeakMap<Plan, Map<string, SongArc>>();

/** The song's arc, cached per plan (and forced stage). Pure for a given plan object. */
export function songArc(plan: Plan | null, opts: SongArcOptions = {}): SongArc {
  if (!plan) return buildArc(null, opts);
  const key = opts.force ?? '';
  let m = cache.get(plan);
  if (!m) cache.set(plan, (m = new Map()));
  let a = m.get(key);
  if (!a) m.set(key, (a = buildArc(plan, opts)));
  return a;
}

export function isArcStage(v: unknown): v is ArcStage {
  return typeof v === 'string' && (ARC_STAGES as readonly string[]).includes(v);
}

/** Short debug description: "peak 1.00 [emoji pairs …]" */
export function describeArc(b: ArcBlock): string {
  return `${b.stage}${b.step ? `#${b.step}` : ''} ${b.richness.toFixed(2)}`;
}
