// Payoff tracker (package 3) — makes the song's planned big moments land, sized by the live audio.
//
// The plan says WHERE (src/plan/payoff.ts: hook word of every chorus, chorus entries, first line
// after an instrumental). This file decides, per candidate, HOW BIG — and when not at all:
//
//   time →      at − anticipation          at                at + abort     at + confirm      until
//               |  anticipate (planned)    |  hit ───────────┼──────────────┼─ afterglow ─────|
//   strength    expected E                 committed S0      (abort → 0)    verdict → S
//
//   E   (expected, before the hit)  min(cap, prior × trust × learn)
//         learn = what the earlier payoffs of this song measured: unknown 0.8 ("unproven"),
//         a clear lift 1.0 (later choruses commit fully at the planned time), no lift 0.65.
//   S0  (committed on the hit word)  min(cap, E + PRE_BOOST × pre-evidence)
//         pre-evidence = a build-up heard in the last seconds, or a pre-drop gap that just ended.
//         S0 < FIRE_MIN → nothing happens ("skipped"); a live drop within ±DROP_NEAR_SEC can
//         still fire it late, at the drop. 'entry' candidates (first line after an instrumental)
//         are held under FIRE_MIN on purpose: they need a build, a pre-drop gap or a drop.
//         A sudden silence ON the planned word means "not yet": wait up to WAIT_SEC for the drop
//         and hit there; no drop → aborted.
//   abort (ABORT_SEC after the hit)  the level fell ≥ ABORT_DB against the bars before (the band
//         dropped out instead of lifting): the hit is cut short, no afterglow.
//   verdict (one bar after the hit)  lift 0..1 = noisy-OR of the gain-independent changes
//         "after vs the two bars before": level, bass power, fullness, brightness, hit density;
//         a live drop within ±DROP_NEAR_SEC counts as 0.6 + 0.4 × its strength.
//           lift ≥ LIFT_GOOD → "fired":   S = max(S0, min(cap, prior × trust + LIFT_ADD × lift))
//           lift <  LIFT_GOOD → "modest":  S = S0 × (MODEST_FLOOR … 1)   (the afterglow shrinks)
//           level fell ≥ LATE_ABORT_DB    → "aborted"
//           no audio / not enough frames  → "prior" (S = S0)
//         The measured lift is what the next candidates learn from.
//
//   Ballads (Adele): the hook prior alone commits a medium payoff (0.65 × 0.8 ≈ 0.5) and a vocal
//   / harmonic lift (level + fullness + brightness, no drums needed) confirms it; the camera
//   answer stays a punch (no crash zoom in the ballad style), strength capped at BALLAD_CAP.
//
//   Pure drops (source 'drop'): a strong live drop inside an instrumental window that belongs to
//   no candidate → one payoff per window at the drop, strength = drop strength × the arc cap.
//
// Wrong-spot guards: only planned candidates ever fire (never a verse line); nothing without
// synced lyrics; line-synced timing lowers the trust; ≤ 1 per block (planner) and ≤ 1 drop per
// instrumental; abort / modest as above; `&payoff=off` switches everything off.
//
// Seek-safe: the picture is a pure function of (candidate, decision, song time). A candidate the
// playhead did not play through (seek into its afterglow) gets the prior-only decision
// (E, "prior"), which is deterministic. On a jump the audio history and any measurement in
// progress are dropped; finished verdicts and what was learned are facts about the song and stay.
import type { AudioFrame, MusicEventState, PayoffState, Plan } from '../core/types';
import { PAYOFF_PLAN, candidateTime, forcedCandidate, planPayoffs, type PayoffCandidate, type PayoffSource } from '../plan/payoff';

/** Tuning table of the live side. Seconds, dB. */
export const PAYOFF = {
  FIRE_MIN: 0.35,
  /** expected strength of an 'entry' candidate without live evidence (< FIRE_MIN) */
  ENTRY_MAX: 0.3,
  /** anticipation only for candidates expected at least this strong */
  ANTICIPATE_FROM: 0.45,
  ANTICIPATE_BEATS: 4, ANTICIPATE_BEATS_BIG: 8, BIG_FROM: 0.75, ANTICIPATE_SEC: [1.2, 3.6] as [number, number],
  /** the anticipation never starts sooner than this after the previous payoff's hit */
  ANTICIPATE_AFTER_HIT_SEC: 4,
  HIT_BEATS: 2, HIT_SEC: [0.6, 1.2] as [number, number],
  AFTERGLOW_FADE_SEC: 2,
  LEARN: { unknown: 0.8, lo: 0.65, hi: 1 },
  PRE_BOOST: 0.25, BUILD_LOOKBACK_SEC: 1.5, SILENCE_BEFORE_SEC: 0.4, SILENCE_PRE: 0.6,
  /** the hit snaps to a beat of the locked grid within this */
  SNAP_SEC: 0.09,
  /** the playhead must cross the hit within this to commit live (else: prior-only) */
  LATE_SEC: 0.25,
  WAIT_SEC: 0.8, WAIT_SILENCE: 0.5,
  DROP_NEAR_SEC: 0.35, DROP_LATE_MIN: 0.45, DROP_LATE_ADD: 0.5,
  ABORT_SEC: 0.15, ABORT_DB: 8, ABORT_FADE_SEC: 0.12,
  LATE_ABORT_DB: 4,
  /** evidence windows: the two bars before (ending a little before the hit) vs the bar after */
  BEFORE_BEATS: 8, BEFORE_SEC: [2.5, 4.5] as [number, number], BEFORE_GAP_SEC: 0.12,
  CONFIRM_BEATS: 4, CONFIRM_SEC: [1.2, 2.4] as [number, number],
  /** share of a window that must be covered by audio frames */
  COVERAGE: 0.5,
  LIFT: {
    levelDb: [1, 5] as [number, number], bassDb: [2, 9] as [number, number], fullness: [0.03, 0.2] as [number, number],
    brightDb: [1.5, 6] as [number, number], hitRatio: [1.25, 2.2] as [number, number], hitMinRate: 2,
    weights: { level: 0.7, bass: 0.6, full: 0.5, bright: 0.35, hits: 0.5 },
  },
  LIFT_GOOD: 0.4, LIFT_ADD: 0.3, MODEST_FLOOR: 0.6,
  VERDICT_BLEND_SEC: 0.5,
  BALLAD_CAP: 0.75,
  /** pure drop payoffs */
  DROP: { minStrength: 0.55, hitNearSec: 1.5 },
  historySec: 12,
  /** reactions of the Director */
  KICK: [0.25, 0.65] as [number, number], FLASH_MAX: 0.85,
  CRASH_FROM: 0.7, PULL_BACK: [0.25, 0.7] as [number, number],
} as const;

export type PayoffVerdict = 'pending' | 'waiting' | 'fired' | 'modest' | 'aborted' | 'prior' | 'skipped' | 'forced';

export interface PayoffEvidence {
  dLevel: number | null; dBass: number | null; dFull: number | null; dBright: number | null; hitRatio: number | null;
  /** strength of a live drop within ±DROP_NEAR_SEC, null when none */
  drop: number | null;
  build: number; silenceBefore: boolean;
}

export interface PayoffDecision {
  id: number;
  source: PayoffSource;
  lineIndex: number; wordIndex: number; keyWords: number[];
  at: number;
  until: number;
  /** expected strength before the hit, committed strength at the hit, final strength */
  expected: number; s0: number; strength: number;
  verdict: PayoffVerdict;
  /** song time the verdict / abort was reached (strength blends / fades from there) */
  verdictAt: number | null;
  lift: number | null;
  evidence: PayoffEvidence;
  /** committed while the playhead crossed the hit (live evidence may still arrive) */
  live: boolean;
}

export interface PayoffInput {
  t: number;
  dt: number;
  playing: boolean;
  jumped: boolean;
  beatSec: number;
  /** locked grid on the song timeline: beats at phaseSec + k·beatSec (null: not locked) */
  phaseSec: number | null;
  audio: AudioFrame | null;
  music: MusicEventState;
  /** the camera style is 'ballad' (strength cap, see the header) */
  ballad: boolean;
  /** false: the lyric timing cannot be trusted right now (offset being changed …) → no payoffs */
  lyricsTrusted?: boolean;
  /** debug `&payoff=`: 'off' | 'force' | '<lineIndex>' */
  mode?: string;
}

interface Sample { t: number; dt: number; level: number; bass: number; bright: number; full: number; hit: boolean }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampTo = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));
const ramp = (v: number, r: readonly [number, number]) => clamp01((v - r[0]) / (r[1] - r[0]));
const smooth = (p: number) => { const x = clamp01(p); return x * x * (3 - 2 * x); };
const r2 = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

/** learn factor from the lifts measured so far in this song (pure) */
export function learnFactor(lifts: readonly number[]): number {
  const L = PAYOFF.LEARN;
  if (lifts.length === 0) return L.unknown;
  const mean = lifts.reduce((a, b) => a + b, 0) / lifts.length;
  return L.lo + (L.hi - L.lo) * clamp01(mean / PAYOFF.LIFT_GOOD);
}

/** lift 0..1 from the measured changes (pure; null inputs are skipped) */
export function liftScore(e: Pick<PayoffEvidence, 'dLevel' | 'dBass' | 'dFull' | 'dBright' | 'hitRatio' | 'drop'>): number {
  const L = PAYOFF.LIFT;
  let miss = 1;
  const add = (v: number | null, r: readonly [number, number], w: number) => { if (v !== null) miss *= 1 - w * ramp(v, r); };
  add(e.dLevel, L.levelDb, L.weights.level);
  add(e.dBass, L.bassDb, L.weights.bass);
  add(e.dFull, L.fullness, L.weights.full);
  add(e.dBright, L.brightDb, L.weights.bright);
  add(e.hitRatio, L.hitRatio, L.weights.hits);
  let lift = 1 - miss;
  // the band getting quieter is not a lift, whatever else changed
  if (e.dLevel !== null && e.dLevel < 0) lift *= clamp01(1 + e.dLevel / PAYOFF.LATE_ABORT_DB);
  if (e.drop !== null) lift = Math.max(lift, 0.6 + 0.4 * clamp01(e.drop));
  return clamp01(lift);
}

export class PayoffTracker {
  private plan: Plan | null = null;
  private candidates: PayoffCandidate[] = [];
  private forcedKey = '';
  private decisions = new Map<number, PayoffDecision>();
  /** pure drop payoffs (id < 0), newest last */
  private drops: PayoffDecision[] = [];
  private lifts = new Map<number, number>();
  private history: Sample[] = [];
  /** recent build-up value (max, decays over BUILD_LOOKBACK_SEC) and when a silence was last heard */
  private buildRecent = 0;
  private silenceLastAt = -Infinity;
  private seenDropAt: number | null = null;
  private prevT = -Infinity;
  private records: Record<string, unknown>[] = [];

  setPlan(plan: Plan | null): void {
    this.plan = plan;
    this.candidates = planPayoffs(plan);
    this.forcedKey = '';
    this.decisions.clear();
    this.drops = [];
    this.lifts.clear();
    this.resetLive();
    this.prevT = -Infinity;
    this.records = [];
  }

  /**
   * Package 6A: the same song re-planned under another style profile. Candidates come from the
   * lyrics, sections and hook only (the profile cannot move them), so every decision, lift and
   * live measurement stays; only the plan reference and the candidate list are refreshed.
   */
  swapPlan(plan: Plan | null): void {
    this.plan = plan;
    this.candidates = planPayoffs(plan);
    this.forcedKey = '';
  }

  private resetLive(): void {
    this.history = [];
    this.buildRecent = 0;
    this.silenceLastAt = -Infinity;
    this.seenDropAt = null;
  }

  /** candidates in use (the plan's, or the forced one of `&payoff=<line>`) */
  list(): readonly PayoffCandidate[] {
    return this.candidates;
  }

  decision(id: number): PayoffDecision | undefined {
    return this.decisions.get(id);
  }

  /** decisions made since the last call, as song-log records ({ t: 'payoff', … }) */
  takeRecords(): Record<string, unknown>[] {
    const r = this.records;
    this.records = [];
    return r;
  }

  /** the next candidate after song time t and what it is expected to be (panel) */
  next(t: number): { candidate: PayoffCandidate; at: number; expected: number } | null {
    if (!this.plan) return null;
    for (const c of this.candidates) {
      const at = this.decisions.get(c.id)?.at ?? candidateTime(this.plan, c);
      if (at > t) return { candidate: c, at, expected: this.expected(c, false) };
    }
    return null;
  }

  private expected(c: PayoffCandidate, ballad: boolean, forced = false): number {
    if (forced) return Math.min(1, Math.max(c.prior, 0.85));
    const earlier: number[] = [];
    for (const [id, lift] of this.lifts) if (id < c.id) earlier.push(lift);
    let e = Math.min(c.cap, c.prior * c.trust * learnFactor(earlier));
    // a line after an instrumental is only a place to LOOK: it never fires from the plan alone
    if (c.source === 'entry') e = Math.min(e, PAYOFF.ENTRY_MAX);
    return ballad ? Math.min(e, PAYOFF.BALLAD_CAP) : e;
  }

  /** The frame's payoff state (null: nothing). Call once per Director frame. */
  update(inp: PayoffInput): PayoffState | null {
    const P = PAYOFF;
    const plan = this.plan;
    const mode = inp.mode;
    if (!plan || mode === 'off' || inp.lyricsTrusted === false) { this.prevT = inp.t; return null; }
    const forced = mode === 'force' || (mode !== undefined && /^\d+$/.test(mode));
    const key = mode && /^\d+$/.test(mode) ? mode : '';
    if (key !== this.forcedKey) {
      this.forcedKey = key;
      const one = key ? forcedCandidate(plan, Number(key)) : null;
      this.candidates = key ? (one ? [one] : []) : planPayoffs(plan);
      this.decisions.clear();
      this.lifts.clear();
    }
    const t = inp.t;
    const prevT = inp.jumped ? -Infinity : this.prevT;
    this.prevT = t;

    // ---- live observations ------------------------------------------------------------
    if (inp.jumped) {
      this.resetLive();
      // decisions ahead of the new position that were never measured are made again when reached
      for (const [id, d] of this.decisions) {
        const measured = d.verdict === 'fired' || d.verdict === 'modest' || d.verdict === 'aborted';
        if (d.at > t && !measured) this.decisions.delete(id);
        // a measured moment played again shows its final size from the first frame (an aborted one: nothing)
        else if (measured) d.verdictAt = null;
      }
    }
    const tb = inp.audio?.timbre;
    if (inp.playing && !inp.jumped && inp.dt > 0) {
      if (tb) {
        this.history.push({ t, dt: inp.dt, level: tb.levelDb, bass: tb.levelDb + tb.bassDb, bright: tb.brightDb, full: tb.fullness, hit: tb.hit });
        while (this.history.length && this.history[0].t < t - P.historySec) this.history.shift();
      }
      this.buildRecent = Math.max(inp.music.build, this.buildRecent - inp.dt / P.BUILD_LOOKBACK_SEC);
      if (inp.music.silence > 0) this.silenceLastAt = t;
    }
    // a drop reported this frame (live: detected a little late; scripted: on its own time)
    const dropAt = inp.music.dropAt;
    const newDrop = dropAt !== null && dropAt !== this.seenDropAt && !inp.jumped && t - dropAt < 1 ? { at: dropAt, strength: inp.music.dropStrength } : null;
    if (dropAt !== this.seenDropAt) this.seenDropAt = dropAt;

    // ---- candidates: commit / wait / abort / confirm -----------------------------------
    for (const c of this.candidates) {
      let d = this.decisions.get(c.id);
      if (!d) {
        const at = this.snap(candidateTime(plan, c), inp);
        if (t < at) continue;
        const live = inp.playing && !inp.jumped && prevT < at && t - at <= P.LATE_SEC;
        d = this.commit(c, at, inp, live, forced);
        this.decisions.set(c.id, d);
        if (live) this.log(d, c, 'commit');
      }
      if (!d.live) continue;
      // a drop near the planned moment: evidence for a committed hit, a late hit for a skipped / waiting one
      if (newDrop && Math.abs(newDrop.at - d.at) <= P.DROP_NEAR_SEC + (d.verdict === 'waiting' ? P.WAIT_SEC : 0)) {
        d.evidence.drop = newDrop.strength;
        if ((d.verdict === 'skipped' && newDrop.strength >= P.DROP_LATE_MIN) || d.verdict === 'waiting') {
          d.s0 = d.strength = Math.min(this.capOf(c, inp.ballad), Math.max(d.s0, c.prior * c.trust + P.DROP_LATE_ADD * newDrop.strength));
          d.at = newDrop.at;
          d.verdict = 'pending';
          this.log(d, c, 'late');
        }
      }
      if (d.verdict === 'waiting' && t - d.at > P.WAIT_SEC) { d.s0 = 0; this.settle(d, c, 'aborted', t, 'silence'); }
      if (d.verdict !== 'pending') continue;
      const since = t - d.at;
      const beforeSec = clampTo(P.BEFORE_BEATS * inp.beatSec, P.BEFORE_SEC);
      if (d.verdictAt === null && since >= P.ABORT_SEC && since < P.ABORT_SEC + 0.2 && d.evidence.drop === null) {
        const b = this.window(d.at - beforeSec, d.at - P.BEFORE_GAP_SEC);
        const a = this.window(d.at + 0.02, d.at + P.ABORT_SEC);
        if (b && a && a.level - b.level <= -P.ABORT_DB) {
          d.evidence.dLevel = a.level - b.level;
          this.settle(d, c, 'aborted', t, 'level fell');
          continue;
        }
      }
      const confirmSec = clampTo(P.CONFIRM_BEATS * inp.beatSec, P.CONFIRM_SEC);
      if (since >= confirmSec) {
        const b = this.window(d.at - beforeSec, d.at - P.BEFORE_GAP_SEC);
        const a = this.window(d.at, d.at + confirmSec);
        if (!b || !a) {
          if (d.evidence.drop !== null) this.verdict(d, c, liftScore(d.evidence), t, inp.ballad);
          else this.settle(d, c, 'prior', t, 'no audio');
          continue;
        }
        const e = d.evidence;
        e.dLevel = a.level - b.level; e.dBass = a.bass - b.bass; e.dFull = a.full - b.full; e.dBright = a.bright - b.bright;
        e.hitRatio = a.hitRate >= P.LIFT.hitMinRate || b.hitRate >= P.LIFT.hitMinRate ? a.hitRate / Math.max(0.5, b.hitRate) : null;
        if (e.dLevel <= -P.LATE_ABORT_DB && e.drop === null) this.settle(d, c, 'aborted', t, 'no lift, level fell');
        else this.verdict(d, c, liftScore(e), t, inp.ballad);
      }
    }

    // ---- pure drops in an instrumental window --------------------------------------------
    const instr = inp.music.instrumental;
    if (newDrop && instr && newDrop.strength >= P.DROP.minStrength && !forced) {
      const nearCandidate = this.candidates.some((c) => Math.abs((this.decisions.get(c.id)?.at ?? candidateTime(plan, c)) - newDrop.at) <= P.DROP.hitNearSec);
      const inWindow = this.drops.some((d) => d.at >= instr.start && d.at <= instr.end);
      if (!nearCandidate && !inWindow) {
        const s = Math.min(newDrop.strength, inp.ballad ? P.BALLAD_CAP : 1);
        const d: PayoffDecision = {
          id: -1 - this.drops.length, source: 'drop', lineIndex: -1, wordIndex: -1, keyWords: [], at: newDrop.at, until: Math.min(instr.end, newDrop.at + 8),
          expected: 0, s0: s, strength: s, verdict: 'fired', verdictAt: null, lift: null, live: true,
          evidence: { dLevel: null, dBass: null, dFull: null, dBright: null, hitRatio: null, drop: newDrop.strength, build: this.buildRecent, silenceBefore: false },
        };
        this.drops.push(d);
        this.log(d, null, 'drop');
      }
    }
    if (inp.jumped) this.drops = this.drops.filter((d) => d.at <= t);

    return this.stateAt(t, inp, forced);
  }

  private capOf(c: PayoffCandidate, ballad: boolean): number {
    return ballad ? Math.min(c.cap, PAYOFF.BALLAD_CAP) : c.cap;
  }

  private snap(at: number, inp: PayoffInput): number {
    if (inp.phaseSec === null || !(inp.beatSec > 0)) return at;
    const k = Math.round((at - inp.phaseSec) / inp.beatSec);
    const beat = inp.phaseSec + k * inp.beatSec;
    return Math.abs(beat - at) <= PAYOFF.SNAP_SEC ? beat : at;
  }

  private commit(c: PayoffCandidate, at: number, inp: PayoffInput, live: boolean, forced: boolean): PayoffDecision {
    const P = PAYOFF;
    const expected = this.expected(c, inp.ballad, forced);
    const silenceBefore = live && inp.t - this.silenceLastAt <= P.SILENCE_BEFORE_SEC;
    const build = live ? this.buildRecent : 0;
    const pre = Math.max(build, silenceBefore ? P.SILENCE_PRE : 0);
    const s0 = forced ? expected : Math.min(this.capOf(c, inp.ballad), expected + P.PRE_BOOST * pre);
    let verdict: PayoffVerdict = forced ? 'forced' : live ? 'pending' : 'prior';
    if (!forced) {
      if (live && inp.music.silence >= P.WAIT_SILENCE && inp.music.dropAt !== at) verdict = 'waiting';
      else if (s0 < P.FIRE_MIN) verdict = 'skipped';
    }
    // a drop already reported for this very moment (scripted events, a detector ahead of the word)
    const dropNow = live && inp.music.dropAt !== null && Math.abs(inp.music.dropAt - at) <= P.DROP_NEAR_SEC ? inp.music.dropStrength : null;
    return {
      id: c.id, source: c.source, lineIndex: c.lineIndex, wordIndex: c.wordIndex, keyWords: c.keyWords, at, until: Math.max(c.until, at + 1),
      expected, s0, strength: s0, verdict, verdictAt: null, lift: null, live: live && !forced,
      evidence: { dLevel: null, dBass: null, dFull: null, dBright: null, hitRatio: null, drop: dropNow, build, silenceBefore },
    };
  }

  private verdict(d: PayoffDecision, c: PayoffCandidate, lift: number, t: number, ballad: boolean): void {
    const P = PAYOFF;
    d.lift = lift;
    this.lifts.set(c.id, lift);
    if (lift >= P.LIFT_GOOD) {
      d.strength = Math.max(d.s0, Math.min(this.capOf(c, ballad), c.prior * c.trust + P.LIFT_ADD * lift));
      this.settle(d, c, 'fired', t, 'lift');
    } else {
      d.strength = d.s0 * (P.MODEST_FLOOR + (1 - P.MODEST_FLOOR) * (lift / P.LIFT_GOOD));
      this.settle(d, c, 'modest', t, 'little lift');
    }
  }

  private settle(d: PayoffDecision, c: PayoffCandidate, verdict: PayoffVerdict, t: number, why: string): void {
    d.verdict = verdict;
    d.verdictAt = t;
    d.live = false;
    if (verdict === 'aborted') { d.strength = 0; this.lifts.set(c.id, 0); }
    this.log(d, c, why);
  }

  /** mean features of the audio frames in [t0, t1); null when too little of it is covered */
  private window(t0: number, t1: number): { level: number; bass: number; bright: number; full: number; hitRate: number } | null {
    let n = 0, cov = 0, level = 0, bass = 0, bright = 0, full = 0, hits = 0;
    for (const s of this.history) {
      if (s.t < t0 || s.t >= t1) continue;
      n++; cov += s.dt; level += s.level; bass += s.bass; bright += s.bright; full += s.full;
      if (s.hit) hits++;
    }
    const span = t1 - t0;
    if (n < 3 || span <= 0 || cov < PAYOFF.COVERAGE * span) return null;
    return { level: level / n, bass: bass / n, bright: bright / n, full: full / n, hitRate: hits / cov };
  }

  private log(d: PayoffDecision, c: PayoffCandidate | null, why: string): void {
    const e = d.evidence;
    const earlier: number[] = [];
    if (c) for (const [id, lift] of this.lifts) if (id < c.id) earlier.push(lift);
    this.records.push({
      t: 'payoff', ev: why, id: d.id, source: d.source, line: d.lineIndex, word: d.wordIndex,
      text: c && this.plan ? this.plan.lyrics.lines[c.lineIndex]?.words[c.wordIndex]?.text ?? null : null,
      at: r2(d.at), prior: c ? r2(c.prior) : null, trust: c ? r2(c.trust) : null, cap: c ? r2(c.cap) : null, learn: c ? r2(learnFactor(earlier)) : null,
      reasons: c?.reasons ?? [], expected: r2(d.expected), s0: r2(d.s0), strength: r2(d.strength), verdict: d.verdict, lift: r2(d.lift),
      dLevel: r2(e.dLevel), dBass: r2(e.dBass), dFull: r2(e.dFull), dBright: r2(e.dBright), hitRatio: r2(e.hitRatio), drop: r2(e.drop),
      build: r2(e.build), silenceBefore: e.silenceBefore,
    });
  }

  /** strength of a decision at song time t (blend to the verdict / fade of an abort); 0 = nothing shown */
  private strengthAt(d: PayoffDecision, t: number): number {
    const P = PAYOFF;
    if (d.verdict === 'skipped' || d.verdict === 'waiting') return 0;
    if (d.verdict === 'aborted') {
      if (d.verdictAt === null || d.source === 'drop') return 0;
      return d.s0 * clamp01(1 - (t - d.verdictAt) / P.ABORT_FADE_SEC);
    }
    if (d.verdictAt === null || d.strength === d.s0) return d.verdict === 'pending' ? d.s0 : d.strength;
    return d.s0 + (d.strength - d.s0) * clamp01((t - d.verdictAt) / P.VERDICT_BLEND_SEC);
  }

  private stateAt(t: number, inp: PayoffInput, forced: boolean): PayoffState | null {
    const P = PAYOFF;
    const plan = this.plan!;
    const hitSec = clampTo(P.HIT_BEATS * inp.beatSec, P.HIT_SEC);
    const shown = (d: PayoffDecision): PayoffState | null => {
      if (t < d.at || t >= d.until) return null;
      const strength = this.strengthAt(d, t);
      if (strength <= 0.001) return null;
      const hit = t < d.at + hitSec;
      const env = hit ? 1 - (t - d.at) / hitSec : clamp01((d.until - t) / P.AFTERGLOW_FADE_SEC);
      return {
        phase: hit ? 'hit' : 'afterglow', strength, at: d.at, lineIndex: d.lineIndex, wordIndex: d.wordIndex, source: d.source, env,
        from: d.at, until: d.until, keyWords: d.keyWords, verdict: d.verdict,
      };
    };
    // the newest decision that is showing wins (a drop in an instrumental included)
    let best: PayoffState | null = null;
    let prevHit = -Infinity;
    for (const c of this.candidates) {
      const d = this.decisions.get(c.id);
      if (d) {
        if (d.verdict !== 'skipped' && d.verdict !== 'waiting') prevHit = Math.max(prevHit, d.at);
        const s = shown(d);
        if (s && (!best || s.at > best.at)) best = s;
        continue;
      }
      // not reached yet: the anticipation of the next candidate
      const at = this.snap(candidateTime(plan, c), inp);
      const expected = this.expected(c, inp.ballad, forced);
      if (expected < P.ANTICIPATE_FROM) break;
      const beats = expected >= P.BIG_FROM ? P.ANTICIPATE_BEATS_BIG : P.ANTICIPATE_BEATS;
      const from = Math.max(at - clampTo(beats * inp.beatSec, P.ANTICIPATE_SEC), prevHit + P.ANTICIPATE_AFTER_HIT_SEC);
      if (t >= from && t < at && at - from >= 0.5) {
        return {
          phase: 'anticipate', strength: expected, at, lineIndex: c.lineIndex, wordIndex: c.wordIndex, source: c.source,
          env: smooth((t - from) / (at - from)), from, until: c.until, keyWords: c.keyWords,
        };
      }
      break;
    }
    for (const d of this.drops) {
      const s = shown(d);
      if (s && (!best || s.at > best.at)) best = s;
    }
    return best;
  }
}

/** trauma kick of a payoff hit for its strength */
export function payoffKick(strength: number): number {
  const [lo, hi] = PAYOFF.KICK;
  return lo + (hi - lo) * clamp01(strength);
}

/** length of the hit phase at a beat length */
export function payoffHitSec(beatSec: number): number {
  return clampTo(PAYOFF.HIT_BEATS * beatSec, PAYOFF.HIT_SEC);
}

export { PAYOFF_PLAN };
