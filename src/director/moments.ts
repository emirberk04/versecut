// Director moments (package 11C, docs/genisletme-hareket.md §2 T1, §5 C2 / C4 / C5 / C8) — the
// "reduction is an action" half of the edit language: moments in which the Director takes
// things AWAY (the picture, the light, the motion) instead of adding a move.
//
//   moment           | what                                              | when (all planned, pure in the song)
//   -----------------+---------------------------------------------------+-----------------------------------------------------
//   blackout beat    | hard cut to black for 1–2 beats, reopened in ONE   | a block boundary into a chorus (or into the bridge)
//   (T1, big)        | cut on the new section's first word                | with room after the last sung word; ≤ 2 per song,
//                    |                                                   | ≥ 30 s apart; costs the new block one big move and
//                    |                                                   | keeps the camera's big moves a cooldown away
//   breath blackout  | a long breath (≥ 2 bars, not an instrumental)      | `still` camera language only; every such breath
//   (C8)             | falls to black instead of to the dimmed scene      |
//   single light     | one section all but black, one pool of light on    | the arc's break (bridge), one block per song; the
//   (C2)             | the sung word, travelling word to word             | camera is locked off for it
//   title drop       | the line that first sings the song's name is held  | first hook line carrying the title; once
//   (C4)             | like a title card: the camera stands still         |
//   freeze frame     | sudden silence: the picture clock slows to a stop  | live (music.silence ≥ 0.5 for ≥ FREEZE.rampFrom);
//   (C5)             | and holds — every layer freezes, grain flows       | see pictureClock() below
//
//   chance of a blackout beat / a single-light section per camera language (× the kit's lean:
//   raw · cinematic · editorial for the blackout, cinematic · raw · dreamy for the light):
//
//     language | ballad  groove  bounce  hype  heavy  still  oner
//     ---------+--------------------------------------------------
//     blackout |  .30     .40     .25    .45   .55    .85    .20
//     light    |  .70     .40     .15    .20   .30    .80    .50
//
// Everything here is a pure function of (plan, line timelines, beat length, camera language, kit)
// and the song time: seek-safe, the same song always gets the same moments. The one live moment
// (freeze frame) keeps two numbers of state and is cleared on a seek.
import { WORD_LEAD_MS } from '../core/timing/wordTiming';
import type { FrameLight, FrameTitleDrop, Plan, PlanLine } from '../core/types';
import type { SongArc } from '../plan/arc';
import { planPayoffs } from '../plan/payoff';
import { BIG_MOVE_BUDGET, mixSeed } from '../plan/PlanBuilder';
import { phraseChunks } from '../plan/phrases';
import { budgetFor } from '../plan/profile';
import { rng } from '../plan/seed';
import { STYLE_FAMILIES, familyAffinity, type StyleFamily, type StyleKit } from '../plan/styleKit';
import { MUSIC_REACTION } from './musicState';
import type { LineTimeline } from './timeline';

export type CameraLanguageId = 'ballad' | 'groove' | 'bounce' | 'hype' | 'heavy' | 'still' | 'oner';

export const MOMENTS = {
  BLACKOUT: {
    /** dark for this many beats: 2 when the gap allows, else 1; clamped to `sec` */
    beats: [1, 2] as [number, number],
    sec: [0.3, 1.2] as [number, number],
    maxPerSong: 2,
    minApartSec: 30,
    /** the last sung word keeps at least this long before the cut to black */
    afterSungSec: 0.08,
    /** a longer gap is an instrumental / a long breath: not a "beat" of darkness */
    maxGapSec: 5,
    /** no white flash for this long after the reopen: the cut from black is the flash */
    noFlashAfterSec: 0.2,
    /** relative-luminance jump reported to the flash governor for the reopen */
    delta: 0.3,
    families: ['raw', 'cinematic', 'editorial'] as StyleFamily[],
    chance: { ballad: 0.3, groove: 0.4, bounce: 0.25, hype: 0.45, heavy: 0.55, still: 0.85, oner: 0.2 } as Record<CameraLanguageId, number>,
  },
  BREATH: {
    /** sung end → next onset of at least this many beats … */
    minBeats: 8,
    /** fall to black over 2 beats, clamped (starts when the line is gone) */
    fallBeats: 2,
    fallSec: [0.5, 1.2] as [number, number],
    /** back in this long, ending as the next line's first word starts to appear */
    openSec: 0.12,
    delta: 0.2,
  },
  LIGHT: {
    ambient: 0.05,
    inSec: 0.8,
    outSec: 0.5,
    /** the light travels to the next word in this share of the gap, clamped */
    travelGapShare: 0.7,
    travelSec: [0.18, 0.6] as [number, number],
    /** it leaves this share of the travel before the word is sung: the word is lit when it is heard (readLead.ts) */
    leadShare: 0.8,
    /** coming on at a line's first word */
    onSec: [0.04, 0.4] as [number, number],
    /** camera trauma inside the section */
    traumaScale: 0.2,
    families: ['cinematic', 'raw', 'dreamy'] as StyleFamily[],
    chance: { ballad: 0.7, groove: 0.4, bounce: 0.15, hype: 0.2, heavy: 0.3, still: 0.8, oner: 0.5 } as Record<CameraLanguageId, number>,
  },
  FREEZE: {
    /** silence level that freezes */
    minSilence: 0.5,
    /** the picture clock slows from full speed (this long after the silence began) … */
    rampFrom: 0.15,
    /** … to a stop here: a silence shorter than this only slows the picture, a longer one freezes it */
    rampTo: 0.35,
    /** catch-up when the music returns, seconds */
    releaseSec: 0.12,
  },
} as const;

export interface BlackoutSpan {
  kind: 'beat' | 'breath';
  /** black from here (beat: a cut; breath: the fall starts) */
  start: number;
  /** fully dark from here (beat: = start) */
  dark: number;
  /** the reopen: the picture is back at this time (beat: a cut at `open`; breath: ramp over [openStart, open]) */
  openStart: number;
  open: number;
  /** the block that opens / the line whose first word opens it */
  blockIndex: number;
  lineIndex: number;
}

export interface LightTarget { time: number; lineIndex: number; wordIndex: number; toWordIndex?: number; travelSec: number; off?: boolean }

export interface LightSection {
  blockIndex: number;
  lines: number[];
  /** amount ramps in over [start, start + inSec], out over [end − outSec, end] (cut: outSec 0) */
  start: number;
  inSec: number;
  end: number;
  outSec: number;
  /** where the light is, ascending by time (`off`: the light goes out — between lines) */
  targets: LightTarget[];
}

export interface TitleDrop { lineIndex: number; wordIndex: number; toWordIndex: number }

export interface MomentPlan {
  blackouts: BlackoutSpan[];
  light: LightSection | null;
  titleDrop: (TitleDrop & { start: number; end: number; at: number }) | null;
}

export const NO_MOMENTS: MomentPlan = { blackouts: [], light: null, titleDrop: null };

/** kit lean around 1 for a family list (neutral kit → exactly 1), like cameraCues.moveLean */
export function familyLean(kit: StyleKit | null | undefined, families: readonly StyleFamily[]): number {
  if (!kit) return 1;
  let mean = 0;
  for (const f of STYLE_FAMILIES) mean += familyAffinity(kit, [f]);
  mean /= STYLE_FAMILIES.length;
  return (familyAffinity(kit, families) / mean) ** 1.5;
}

/** The line that sings the song's name for the first time (null: the hook does not carry the title). */
export function titleDropOf(plan: Plan | null): TitleDrop | null {
  if (!plan || plan.hook?.reason !== 'title') return null;
  for (const c of planPayoffs(plan)) {
    if (c.source !== 'hook' || c.keyWords.length === 0) continue;
    // the name as sung: a line-synced payoff may land on the line's first word (its time is the
    // only sure one), but what is SET as the title is always the title
    const keys = plan.lines[c.lineIndex]?.signature?.keyWords ?? c.keyWords;
    return { lineIndex: c.lineIndex, wordIndex: Math.min(...keys), toWordIndex: Math.max(...keys) };
  }
  return null;
}

/** The block that gets the single light: the arc's first break block with at least two text lines, by a seeded draw. */
export function lightBlockOf(
  plan: Plan | null, arc: SongArc | null, language: CameraLanguageId, kit: StyleKit | null | undefined, force?: string,
): number {
  if (!plan || !arc || (force && force !== 'light')) return -1;
  const text = arc.blocks.filter((b) => !b.instrumental && b.textLines.length >= 2);
  const block = text.find((b) => b.stage === 'break');
  if (force) return (block ?? text[Math.min(1, text.length - 1)])?.blockIndex ?? -1;
  if (!block) return -1;
  const L = MOMENTS.LIGHT;
  const draw = rng(mixSeed(plan.seed, 0x11c2))();
  return draw < Math.min(0.95, L.chance[language] * familyLean(kit, L.families)) ? block.blockIndex : -1;
}

export interface MomentLine { lineIndex: number; plan: PlanLine; tl: LineTimeline }

export interface MomentInput {
  plan: Plan;
  /** text lines in song order with their timelines (the camera schedule's) */
  lines: readonly MomentLine[];
  beatSec: number;
  language: CameraLanguageId;
  kit: StyleKit | null | undefined;
  arc: SongArc | null;
  /** package 6A motion level (budget scale; calm = 0 → no blackout beats) */
  motionK: number;
  /** big text moves already counted per block */
  used: ReadonlyMap<number, number>;
  isBigEntrance: (id: string) => boolean;
  /** the single-light block (lightBlockOf), −1 = none */
  lightBlock: number;
  /** debug `&moment=`: blackout = every boundary with room · light = always one · off = no moments */
  force?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const LEAD = WORD_LEAD_MS / 1000;

/** All planned moments of a song at a beat length. Pure. */
export function planMoments(input: MomentInput): MomentPlan {
  const { plan, lines, beatSec, arc } = input;
  const out: MomentPlan = { blackouts: [], light: null, titleDrop: null };
  const lyric = plan.lyrics.lines;
  const n = lines.length;
  if (n === 0 || input.force === 'off') return out;
  const all = input.force === 'blackout';
  const firstWord = (l: MomentLine): number => lyric[l.lineIndex].words[0].start;

  // ---- T1 blackout beat -------------------------------------------------------------------
  const B = MOMENTS.BLACKOUT;
  const hits = new Set(planPayoffs(plan).map((c) => c.lineIndex));
  interface Cand { k: number; score: number; start: number; open: number }
  const cands: Cand[] = [];
  for (let k = 1; k < n; k++) {
    const a = lines[k - 1];
    const b = lines[k];
    if (a.plan.blockIndex === b.plan.blockIndex) continue;
    const intoChorus = b.plan.section === 'chorus' && a.plan.section !== 'chorus';
    const intoBridge = b.plan.section === 'bridge';
    if (!intoChorus && !intoBridge && !all) continue;
    if (b.plan.transitionIn || input.isBigEntrance(b.plan.heroEntrance.id)) continue; // that move is the cut
    if (b.plan.blockIndex === input.lightBlock) continue; // the light section comes on by itself
    const stage = arc?.at(b.lineIndex) ?? null;
    if (!all && stage && (stage.stage === 'open' || stage.stage === 'resolve' || stage.camBudget < 1)) continue;
    if (!all && (input.used.get(b.plan.blockIndex) ?? 0) >= budgetFor(BIG_MOVE_BUDGET[b.plan.section], input.motionK)) continue;
    const open = firstWord(b) - LEAD;
    const gap = open - a.tl.sungEnd - B.afterSungSec;
    if (gap > B.maxGapSec) continue;
    const beats = gap >= B.beats[1] * beatSec ? B.beats[1] : B.beats[0];
    const dur = clamp(beats * beatSec, B.sec[0], B.sec[1]);
    if (gap < dur) continue;
    const score = (intoChorus ? 1 : 0.7) + (stage?.stage === 'peak' ? 0.5 : 0) + (hits.has(b.lineIndex) ? 0.3 : 0);
    cands.push({ k, score, start: open - dur, open });
  }
  cands.sort((x, y) => y.score - x.score || x.k - y.k);
  const chance = Math.min(0.95, B.chance[input.language] * familyLean(input.kit, B.families));
  const taken: Cand[] = [];
  for (const c of cands) {
    // own draw per boundary, so one decision never shifts another
    const draw = rng(mixSeed(plan.seed, 0x11c1, lines[c.k].lineIndex))();
    if (!all && draw >= chance * Math.min(1, c.score)) continue;
    if (!all && taken.some((t) => Math.abs(t.open - c.open) < B.minApartSec)) continue;
    taken.push(c);
    if (!all && taken.length >= B.maxPerSong) break;
  }
  for (const c of taken) {
    const b = lines[c.k];
    out.blackouts.push({ kind: 'beat', start: c.start, dark: c.start, openStart: c.open, open: c.open, blockIndex: b.plan.blockIndex, lineIndex: b.lineIndex });
  }

  // ---- C8 breath blackout: the `still` language only ----------------------------------------
  if (input.language === 'still') {
    const R = MOMENTS.BREATH;
    const I = MUSIC_REACTION.INSTRUMENTAL;
    const instrumental = clamp(I.minBeats * beatSec, I.minBeatsSec[0], I.minBeatsSec[1]);
    for (let k = 0; k + 1 < n; k++) {
      const a = lines[k];
      const b = lines[k + 1];
      if (out.blackouts.some((x) => x.lineIndex === b.lineIndex)) continue;
      if (b.plan.blockIndex === input.lightBlock || a.plan.blockIndex === input.lightBlock) continue;
      const gap = firstWord(b) - a.tl.sungEnd;
      if (gap < R.minBeats * beatSec || gap >= instrumental) continue;
      const fall = clamp(R.fallBeats * beatSec, R.fallSec[0], R.fallSec[1]);
      const open = b.tl.appear;
      if (open - R.openSec - a.tl.exitEnd < fall + 0.4) continue;
      out.blackouts.push({
        kind: 'breath', start: a.tl.exitEnd, dark: a.tl.exitEnd + fall, openStart: open - R.openSec, open,
        blockIndex: b.plan.blockIndex, lineIndex: b.lineIndex,
      });
    }
  }
  out.blackouts.sort((x, y) => x.start - y.start);

  // ---- C2 single light ---------------------------------------------------------------------
  if (input.lightBlock >= 0) {
    const L = MOMENTS.LIGHT;
    const idx = lines.map((l, k) => ({ l, k })).filter(({ l }) => l.plan.blockIndex === input.lightBlock);
    if (idx.length > 0) {
      const first = idx[0];
      const last = idx[idx.length - 1];
      const prev = first.k > 0 ? lines[first.k - 1] : null;
      const next = last.k + 1 < n ? lines[last.k + 1] : null;
      const start = Math.max(prev ? prev.tl.exitStart : -Infinity, first.l.tl.appear - L.inSec);
      const end = next ? next.tl.appear : last.l.tl.exitEnd + L.outSec;
      // a blackout beat into the next block: the light is cut by it, no fade
      const cut = next ? out.blackouts.find((x) => x.lineIndex === next.lineIndex && x.kind === 'beat') : undefined;
      const targets: LightTarget[] = [];
      for (const { l } of idx) {
        const words = lyric[l.lineIndex].words;
        const chunks = phraseChunks(words, beatSec);
        chunks.forEach((ch, c) => {
          const sung = words[ch.from].start;
          const prevSung = c > 0 ? words[chunks[c - 1].from].start : -Infinity;
          const travelSec = c === 0
            ? clamp(0.9 * (sung - l.tl.appear), L.onSec[0], L.onSec[1])
            : clamp(L.travelGapShare * (sung - prevSung), L.travelSec[0], L.travelSec[1]);
          const time = c === 0 ? l.tl.appear : Math.max(sung - L.leadShare * travelSec, prevSung + 0.05);
          targets.push({
            time, lineIndex: l.lineIndex, wordIndex: ch.from, ...(ch.to > ch.from ? { toWordIndex: ch.to } : {}),
            travelSec,
          });
        });
        const lw = chunks[chunks.length - 1];
        targets.push({ time: l.tl.exitEnd, lineIndex: l.lineIndex, wordIndex: lw.from, ...(lw.to > lw.from ? { toWordIndex: lw.to } : {}), travelSec: 0.3, off: true });
      }
      targets.sort((x, y) => x.time - y.time);
      out.light = {
        blockIndex: input.lightBlock, lines: idx.map(({ l }) => l.lineIndex), start, inSec: Math.max(0.05, first.l.tl.appear - start),
        end: cut ? cut.start : end, outSec: cut ? 0 : L.outSec, targets,
      };
    }
  }

  // ---- C4 title drop -----------------------------------------------------------------------
  const td = titleDropOf(plan);
  if (td) {
    const l = lines.find((x) => x.lineIndex === td.lineIndex);
    const w = lyric[td.lineIndex]?.words[td.wordIndex];
    if (l && w) out.titleDrop = { ...td, start: l.tl.appear, end: l.tl.exitEnd, at: w.start };
  }
  return out;
}

const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** Blackout level 0..1 at song time `t` and the span it belongs to (null: none). Pure. */
export function blackoutAt(m: MomentPlan, t: number): { level: number; span: BlackoutSpan | null } {
  for (const b of m.blackouts) {
    if (t < b.start) break;
    if (t >= b.open) continue;
    if (b.kind === 'beat') return { level: 1, span: b };
    // breath: power2 fall, short ramp back
    const fall = b.dark > b.start ? clamp((t - b.start) / (b.dark - b.start), 0, 1) : 1;
    const back = b.open > b.openStart ? clamp((t - b.openStart) / (b.open - b.openStart), 0, 1) : (t >= b.openStart ? 1 : 0);
    return { level: (1 - (1 - fall) ** 2) * (1 - back), span: b };
  }
  return { level: 0, span: null };
}

/** frame.light at song time `t` (null outside the section). Pure. */
export function lightAt(m: MomentPlan, t: number): FrameLight | null {
  const s = m.light;
  if (!s || t < s.start || t >= s.end) return null;
  const amount = Math.min(smooth((t - s.start) / s.inSec), s.outSec > 0 ? smooth((s.end - t) / s.outSec) : 1);
  let at = -1;
  for (let i = 0; i < s.targets.length && s.targets[i].time <= t; i++) at = i;
  const pick = (x: LightTarget) => ({ lineIndex: x.lineIndex, wordIndex: x.wordIndex, ...(x.toWordIndex !== undefined ? { toWordIndex: x.toWordIndex } : {}) });
  if (at < 0) {
    return { amount, ambient: MOMENTS.LIGHT.ambient, target: null, from: null, since: s.start, travelSec: 0.3, blockIndex: s.blockIndex };
  }
  const cur = s.targets[at];
  const prev = at > 0 ? s.targets[at - 1] : null;
  return {
    amount, ambient: MOMENTS.LIGHT.ambient,
    target: cur.off ? null : pick(cur),
    // the light comes on where it is needed after a dark gap; it goes out where it was
    from: cur.off ? pick(cur) : prev && !prev.off ? pick(prev) : null,
    since: cur.time, travelSec: cur.travelSec, blockIndex: s.blockIndex,
  };
}

/** frame.titleDrop at song time `t` (null outside the line). Pure. */
export function titleDropAt(m: MomentPlan, t: number): FrameTitleDrop | null {
  const d = m.titleDrop;
  if (!d || t < d.start || t >= d.end) return null;
  return {
    lineIndex: d.lineIndex, wordIndex: d.wordIndex, toWordIndex: d.toWordIndex, at: d.at, start: d.start, end: d.end,
    progress: d.end > d.start ? (t - d.start) / (d.end - d.start) : 1,
  };
}

// ---- C5 freeze frame ------------------------------------------------------------------------

/**
 * The picture clock (DirectorFrame.time). Normally the song time; in a sudden silence it slows
 * from full speed (FREEZE.rampFrom after the silence began) to a stop (FREEZE.rampTo) and holds —
 * a speed ramp into a freeze frame, so a gap shorter than the ramp only eases the picture and a
 * real stop freezes it. When the silence ends the clock catches up over FREEZE.releaseSec.
 * Monotone (never runs backwards); a seek clears it.
 */
export class PictureClock {
  /** seconds the picture is behind the song */
  private held = 0;
  private releaseAt: number | null = null;
  private heldAtRelease = 0;
  private last: number | null = null;

  reset(): void {
    this.held = 0;
    this.releaseAt = null;
    this.heldAtRelease = 0;
    this.last = null;
  }

  /**
   * @param t         song time
   * @param silence   frame.music.silence (0..1) and when it began (null: none)
   * @param jumped    a seek: the picture is the song again
   * @param resumeBy  sung onset the picture must have caught up with (resumeOnset), null = none
   * @param hit       a drop lands now: the picture cuts back at once instead of catching up
   * @returns the picture time and how frozen it is (0..1)
   */
  update(
    t: number, silence: number, silenceAt: number | null, jumped: boolean, resumeBy: number | null = null, hit = false,
  ): { time: number; frozen: number } {
    const F = MOMENTS.FREEZE;
    if (jumped) this.reset();
    let pic = t;
    let frozen = 0;
    // the next word waits for nobody: it must be readable when it is sung (readLead.ts)
    const due = resumeBy !== null && t >= resumeBy - LEAD - F.releaseSec - 0.02;
    if (!hit && !due && silence >= F.minSilence && silenceAt !== null && t >= silenceAt) {
      pic = freezeTime(t, silenceAt);
      this.releaseAt = null;
      this.held = Math.max(0, t - pic);
      frozen = clamp((t - silenceAt - F.rampFrom) / (F.rampTo - F.rampFrom), 0, 1);
    } else if (this.held > 0) {
      if (this.releaseAt === null) { this.releaseAt = t; this.heldAtRelease = this.held; }
      const k = hit ? 1 : clamp((t - this.releaseAt) / F.releaseSec, 0, 1);
      this.held = this.heldAtRelease * (1 - k);
      pic = t - this.held;
      if (k >= 1) { this.held = 0; this.releaseAt = null; }
    }
    if (this.last !== null && pic < this.last) pic = Math.min(t, this.last);
    this.last = pic;
    return { time: pic, frozen };
  }
}

/**
 * The sung onset a freeze that began at `silenceAt` must be over for: the first word after the
 * stop, when the lyrics agree that the voice rests there (the previous word is over). Words due
 * INSIDE a digital silence mean the lyric timing is off — they cannot be sung, the freeze holds.
 */
export function resumeOnset(
  lines: readonly { words: readonly { start: number; end: number }[] }[], textLines: readonly number[], silenceAt: number,
): number | null {
  let prevEnd = -Infinity;
  const from = silenceAt + MOMENTS.FREEZE.rampFrom;
  for (const i of textLines) {
    const ws = lines[i].words;
    if (ws.length === 0) continue;
    if (ws[ws.length - 1].start <= from) { prevEnd = ws[ws.length - 1].end; continue; }
    for (const w of ws) {
      if (w.start > from) return prevEnd <= from ? w.start : null;
      prevEnd = w.end;
    }
  }
  return null;
}

/** Picture time during a silence that began at `silenceAt` (pure): full speed → stop between rampFrom and rampTo. */
export function freezeTime(t: number, silenceAt: number): number {
  const F = MOMENTS.FREEZE;
  const a = silenceAt + F.rampFrom;
  const span = F.rampTo - F.rampFrom;
  if (t <= a) return t;
  const u = Math.min(1, (t - a) / span);
  return a + (u - (u * u) / 2) * span;
}

