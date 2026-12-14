// Payoff planner (package 3) — WHERE the song's big moments are expected, from the plan alone.
//
// "The hook arriving must reach the listener" (Adele singing the title of "Set Fire to the
// Rain"), and doing it at the wrong spot looks bad. So the two questions are answered by
// different sources:
//   WHERE  → the lyrics (this file, pure and deterministic): the first title word of the hook
//            line in every chorus, chorus entries, the first line after an instrumental.
//   HOW BIG → the live audio (src/director/payoff.ts): the lift around the planned moment,
//            learned chorus by chorus.
//
// What the craft and the MIR literature say, and what follows from it here:
//   • Murch, "In the Blink of an Eye": emotion decides a cut before rhythm does (51 % vs 10 %)
//     → the place comes from the lyric's emotional peak (the hook), never from loudness alone.
//   • Chion, "Audio-Vision" (points of synchronisation): a few strong sync points carry a
//     sequence; their force is their rarity → at most one payoff per chorus occurrence.
//   • Huron, "Sweet Anticipation" (ITPRA): the response to an event is shaped by the tension
//     before it → a planned anticipation window (contrast by subtraction), then the release.
//   • Goto (RefraiD, IEEE TASLP 2006): the chorus is found by REPETITION, not by loudness →
//     candidates are repeat groups of the lyrics (plan.hook, chorus blocks).
//   • Van Balen et al. (ISMIR 2013), Sloboda (1991) / Grewe et al. (2007): choruses are louder,
//     brighter and fuller than their verses; chills follow crescendos, sudden dynamic changes
//     and new voices entering → the live evidence is a RELATIVE lift of level / bass / fullness /
//     brightness / hit density against the bars before, not a drum-only drop test.
//   • Foote (ICME 2000) novelty: a boundary shows as "the near future differs from the recent
//     past" → causal use costs the length of the "future" window, so the hit is committed from
//     the prior (+ what was learned from earlier choruses) and confirmed / corrected after.
//   • Yadati et al. (ISMIR 2014): a drop = build-up + discontinuity with the bass returning →
//     the existing drop detector (src/core/audio/musicEvents.ts) is the strongest evidence.
//
//   candidate          | where                                             | base prior
//   -------------------+---------------------------------------------------+-----------
//   hook               | first hook line of a chorus block (plan.hook, and  | 0.50 (+0.15 when the
//                      | every line singing the whole title): on its first | hook carries the title)
//                      | title word, else word 0                           |
//   chorus             | first line of a chorus block without a hook line  | 0.45
//   hook (no chorus)   | first hook line of a non-chorus block             | 0.40
//   entry              | first text line after an instrumental gap ≥ 6 s   | 0.25 (fires only with
//                      | (not the song's first line), in a block that has  | live evidence: build,
//                      | no candidate of its own                           | pre-drop gap or a drop)
//
//   + arc stage (peak +0.20, open −0.15, break −0.10, resolve −0.20), later chorus +0.05, the
//   hit is the block's first line +0.05, a gap before the hit word +0.05, the block starts after
//   an instrumental +0.10. Each candidate also carries the arc stage's cap (open 0.5 … peak 1).
//   Candidates closer than PAYOFF_PLAN.minGapSec keep the stronger one; one per block.
//
//   Verse lines are never candidates (except the two cases above). Line-synced lyrics lower
//   the trust (word times are estimates): × 0.9 on a line's first word, × 0.8 inside the line.
import type { Plan, PlanLine } from '../core/types';
import { lineSungEnd } from './PlanBuilder';
import { songArc, type ArcStage } from './arc';
import { keyWordsOf, titleTokens } from './signature';
import { normalizeWord } from './stopwords';

export type PayoffSource = 'hook' | 'chorus' | 'entry' | 'drop';

/** Tuning table of the planner. */
export const PAYOFF_PLAN = {
  PRIOR: { hook: 0.5, title: 0.15, chorus: 0.45, hookOutside: 0.4, entry: 0.25 },
  BONUS: { laterChorus: 0.05, blockFirst: 0.05, gapBefore: 0.05, afterInstrumental: 0.1 },
  STAGE_ADD: { open: -0.15, build: 0, peak: 0.2, break: -0.1, resolve: -0.2 } as Record<ArcStage, number>,
  STAGE_CAP: { open: 0.5, build: 0.85, peak: 1, break: 0.55, resolve: 0.4 } as Record<ArcStage, number>,
  TRUST: { word: 1, lineFirst: 0.9, lineInner: 0.8 },
  /** line-synced lyrics: a title word later than this index is not used as the hit (the line start is) */
  lineSyncedMaxWord: 2,
  /** a line singing the whole title in a 'resolve' block: stage bonus / cap instead of the resolve ones */
  LATE_TITLE: { add: -0.05, cap: 0.7 },
  /** two candidates closer than this: the stronger one stays */
  minGapSec: 10,
  /** a raw gap this long before a line is an instrumental (same as MUSIC_REACTION.INSTRUMENTAL.minSec) */
  instrumentalSec: 6,
  /** a pause this long before the hit word counts as "space before the hit" */
  gapBeforeSec: 0.5,
  /** the afterglow lasts to the end of the block, at most this long */
  maxAfterglowSec: 24,
} as const;

export interface PayoffCandidate {
  /** position in the list (song order) */
  id: number;
  lineIndex: number;
  /** the word the hit lands on (index into line.words) */
  wordIndex: number;
  /** words that get the text treatment (the title words; else just the hit word) */
  keyWords: number[];
  source: Exclude<PayoffSource, 'drop'>;
  blockIndex: number;
  chorusOccurrence: number;
  stage: ArcStage;
  /** 0..1 how sure the PLAN is that this is a big moment */
  prior: number;
  /** strength cap of the arc stage */
  cap: number;
  /** 0..1 trust in the timing of the hit word (word-synced 1, line-synced estimates lower) */
  trust: number;
  /** song time the afterglow ends (end of the block, capped) — from the planned word time */
  until: number;
  /** why (debug / log) */
  reasons: string[];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Song time of a candidate's hit word with the lyrics as they are now (re-quantized live). */
export function candidateTime(plan: Plan, c: Pick<PayoffCandidate, 'lineIndex' | 'wordIndex'>): number {
  const line = plan.lyrics.lines[c.lineIndex];
  return line?.words[c.wordIndex]?.start ?? line?.start ?? 0;
}

/** title words of a hook line: its signature's key words, else found from the title itself (forced candidates) */
function hookKeyWords(plan: Plan, pl: PlanLine, tokens: readonly string[] = plan.hook?.title ? titleTokens(plan.hook.title) : []): number[] {
  const line = plan.lyrics.lines[pl.lineIndex];
  const sig = pl.signature?.keyWords?.filter((k) => k >= 0 && k < line.words.length) ?? [];
  if (sig.length) return sig;
  return tokens.length ? keyWordsOf(line, tokens, pl.heroWordIndex) : [];
}

function build(plan: Plan): PayoffCandidate[] {
  const P = PAYOFF_PLAN;
  const lines = plan.lyrics.lines;
  if (!plan.lyrics.synced) return [];
  const text: PlanLine[] = plan.lines.filter((pl) => (lines[pl.lineIndex]?.words.length ?? 0) > 0);
  if (text.length === 0) return [];
  const arc = songArc(plan);
  const hook = new Set(plan.hook?.lineIndices ?? []);
  const title = plan.hook?.reason === 'title';
  // every line that sings the whole title counts as a hook line, also when its other words differ
  // from the repeat group's (a chorus that changes its pickup, a varied last chorus)
  const tokens = title && plan.hook?.title ? titleTokens(plan.hook.title) : [];
  /** indices of the title words when the line sings the whole title in order, else [] */
  const titleRun = (pl: PlanLine): number[] => {
    if (!tokens.length) return [];
    const words = lines[pl.lineIndex].words.map((w) => normalizeWord(w.text));
    for (let i = 0; i + tokens.length <= words.length; i++) {
      if (tokens.every((tk, k) => words[i + k] === tk)) return tokens.map((_, k) => i + k);
    }
    return [];
  };
  if (tokens.length) for (const pl of text) if (titleRun(pl).length) hook.add(pl.lineIndex);

  // text lines per block, in song order
  const blocks = new Map<number, PlanLine[]>();
  for (const pl of text) {
    const b = blocks.get(pl.blockIndex);
    if (b) b.push(pl); else blocks.set(pl.blockIndex, [pl]);
  }
  /** raw pause before a text line (previous text line's sung end → this line's start) */
  const pauseBefore = (pl: PlanLine): number => {
    const k = text.indexOf(pl);
    return k > 0 ? lines[pl.lineIndex].start - lineSungEnd(lines[text[k - 1].lineIndex]) : lines[pl.lineIndex].start;
  };

  const out: PayoffCandidate[] = [];
  for (const [blockIndex, bl] of blocks) {
    const first = bl[0];
    const ab = arc.at(first.lineIndex);
    const chorus = first.section === 'chorus';
    const hookLine = bl.find((pl) => hook.has(pl.lineIndex));
    const afterInstr = first !== text[0] && pauseBefore(first) >= P.instrumentalSec;
    let pl: PlanLine;
    let source: PayoffCandidate['source'];
    let prior: number;
    const reasons: string[] = [];
    if (hookLine) {
      pl = hookLine;
      source = 'hook';
      prior = chorus ? P.PRIOR.hook : P.PRIOR.hookOutside;
      reasons.push(chorus ? 'hook' : 'hook outside chorus');
      if (title) { prior += P.PRIOR.title; reasons.push('title'); }
    } else if (chorus) {
      pl = first; source = 'chorus'; prior = P.PRIOR.chorus; reasons.push('chorus entry');
    } else if (afterInstr) {
      pl = first; source = 'entry'; prior = P.PRIOR.entry; reasons.push('after instrumental');
    } else continue;

    const line = lines[pl.lineIndex];
    // the hit lands on the first TITLE word when the line sings the whole title; a hook without it
    // (and a chorus entry) on the line's first word. Line-synced lyrics: a word deep in the line is
    // only an estimate → the line's start (the one trusted time).
    let keys = source === 'hook' && title ? titleRun(pl) : [];
    if (keys.length && !plan.lyrics.wordSynced && keys[0] > P.lineSyncedMaxWord) keys = [];
    const wordIndex = keys.length ? keys[0] : 0;
    const stage = ab.stage;
    // the title sung after the last detected chorus is most likely a varied chorus, not an outro
    const lateTitle = stage === 'resolve' && keys.length > 0;
    prior += lateTitle ? P.LATE_TITLE.add : P.STAGE_ADD[stage];
    if (stage !== 'build') reasons.push(stage);
    if (chorus && pl.chorusOccurrence >= 1 && stage !== 'peak') { prior += P.BONUS.laterChorus; reasons.push(`chorus #${pl.chorusOccurrence + 1}`); }
    if (pl === first && source !== 'entry') { prior += P.BONUS.blockFirst; reasons.push('block start'); }
    if (afterInstr && source !== 'entry') { prior += P.BONUS.afterInstrumental; reasons.push('after instrumental'); }
    const w = line.words[wordIndex];
    const prevEnd = wordIndex > 0 ? line.words[wordIndex - 1].end : line.start - pauseBefore(pl);
    if (w.start - prevEnd >= P.gapBeforeSec) { prior += P.BONUS.gapBefore; reasons.push('gap before'); }

    const trust = plan.lyrics.wordSynced ? P.TRUST.word : wordIndex === 0 ? P.TRUST.lineFirst : P.TRUST.lineInner;
    const blockEnd = lineSungEnd(lines[bl[bl.length - 1].lineIndex]);
    out.push({
      id: 0, lineIndex: pl.lineIndex, wordIndex, keyWords: keys.length ? keys : [wordIndex], source, blockIndex,
      chorusOccurrence: pl.chorusOccurrence, stage, prior: clamp01(prior), cap: lateTitle ? P.LATE_TITLE.cap : P.STAGE_CAP[stage], trust,
      until: Math.min(blockEnd + 0.5, w.start + P.maxAfterglowSec), reasons,
    });
  }
  out.sort((a, b) => candidateTime(plan, a) - candidateTime(plan, b));
  // too close together: the stronger one stays (ties: the earlier)
  const kept: PayoffCandidate[] = [];
  for (const c of out) {
    const prev = kept[kept.length - 1];
    if (prev && candidateTime(plan, c) - candidateTime(plan, prev) < P.minGapSec) {
      if (c.prior * c.trust > prev.prior * prev.trust) kept[kept.length - 1] = c;
      continue;
    }
    kept.push(c);
  }
  kept.forEach((c, i) => { c.id = i; });
  return kept;
}

const cache = new WeakMap<Plan, PayoffCandidate[]>();

/** The song's payoff candidates in song order. Pure; cached per plan object. */
export function planPayoffs(plan: Plan | null): PayoffCandidate[] {
  if (!plan) return [];
  let c = cache.get(plan);
  if (!c) cache.set(plan, (c = build(plan)));
  return c;
}

/** debug `&payoff=<lineIndex>`: one forced candidate on that line (its hook key word / first word). */
export function forcedCandidate(plan: Plan, lineIndex: number): PayoffCandidate | null {
  const pl = plan.lines[lineIndex];
  const line = plan.lyrics.lines[lineIndex];
  if (!pl || !line || line.words.length === 0) return null;
  const keys = hookKeyWords(plan, pl);
  const wordIndex = keys[0] ?? 0;
  const block = songArc(plan).at(lineIndex);
  return {
    id: 0, lineIndex, wordIndex, keyWords: keys.length ? keys : [wordIndex], source: pl.section === 'chorus' ? 'chorus' : 'entry',
    blockIndex: pl.blockIndex, chorusOccurrence: pl.chorusOccurrence, stage: block.stage, prior: 1, cap: 1, trust: 1,
    until: Math.min(block.end + 0.5, line.words[wordIndex].start + PAYOFF_PLAN.maxAfterglowSec), reasons: ['forced'],
  };
}

// ---------------------------------------------------------------------------------------
// Envelopes for the consumers (pure in the frame's payoff state + song time)

/** What a layer needs from frame.music.payoff (structural: no import of core/types needed by callers). */
export interface PayoffLike {
  phase: 'anticipate' | 'hit' | 'afterglow';
  strength: number;
  at: number;
  env: number;
}

/** 0..1 how far the anticipation has pulled things back (0 outside the anticipation). */
export function payoffHold(p: PayoffLike | null | undefined): number {
  return p && p.phase === 'anticipate' ? clamp01(p.env) * clamp01(p.strength) : 0;
}

/** 0..1 the hit itself: strength at the hit, decaying with `tau` seconds (0 before / long after). */
export function payoffImpact(p: PayoffLike | null | undefined, t: number, tau = 0.22): number {
  if (!p || p.phase === 'anticipate') return 0;
  const age = t - p.at;
  if (age < 0 || age > 6 * tau) return 0;
  return clamp01(p.strength) * Math.exp(-age / tau);
}

/** 0..1 the sustained lift after the hit (full during the hit, then the afterglow envelope). */
export function payoffGlow(p: PayoffLike | null | undefined): number {
  if (!p || p.phase === 'anticipate') return 0;
  return clamp01(p.strength) * (p.phase === 'hit' ? 1 : clamp01(p.env));
}
