// Automatic lyric sync (package 8): keeps measuring where the singing heard live sits against
// the lyric timing (lag.ts) and corrects the lyric clock — conservatively. Pure (no DOM, no
// audio objects); the caller feeds vocal samples and song positions. Unit-tested.
//
// Rule of the house: a false correction is worse than none. A single window is never believed
// (its peak looks just as sharp on a song it gets wrong); what is believed is AGREEMENT — the
// same offset from several windows in a row. Tables at the top.
import type { LyricLine } from '../types';
import { buildExpected, type ExpectedCurves } from './expected';
import { ObservedTrack, runLagJob, type LagJob, type LagJobResult, type LagResult, type LevelWindow } from './lag';

export const AUTO_SYNC = {
  /** seconds of song position compared per estimate (line-synced lyrics have few events: longer) */
  WINDOW_SEC: { word: 16, line: 40 },
  /** an estimate every this many seconds of playback */
  EVERY_SEC: { word: 2, line: 3 },
  /** offsets searched around the current one, ± seconds */
  RANGE_SEC: 2.5,
  /** until something is agreed on: a wide look for records timed to another cut */
  WIDE_RANGE_SEC: 8,
  WIDE_EVERY_SEC: { word: 6, line: 10 },
  /** a far offset must beat the best score near the record's own timing by this factor … */
  WIDE_FACTOR: 1.3,
  /** … in this many wide looks in a row, all within WIDE_AGREE_SEC (repeating songs alias) */
  WIDE_LOOKS: { word: 2, line: 3 },
  WIDE_AGREE_SEC: 0.15,
  /** and every later estimate around it must still beat the near score by this factor */
  ALIAS_FACTOR: 1.2,
  /** weight of the onset correlation (the rest is activity) */
  ONSET_WEIGHT: { word: 0.6, line: 0.5 },

  // ---- is one estimate usable at all? ----
  /** share of the window that must have been heard */
  MIN_HEARD: 0.75,
  /** expected singing inside the window, seconds */
  MIN_VOCAL_SEC: 4,
  /** expected onsets inside the window */
  MIN_ONSETS: { word: 8, line: 5 },
  MIN_SCORE: { word: 0.12, line: 0.1 },
  MIN_Z: 2.5,

  // ---- agreement ----
  // Neighbouring estimates share most of their window, so their agreement alone proves little
  // (a guitar ballad gave four neighbours in a row the same wrong offset). Two ways to be believed:
  //  fast — a run of STRONG estimates (a peak that towers over every other offset) that agree;
  //  slow — INDEPENDENT_N estimates whose windows do not overlap agree, and so do most between.
  /** a strong estimate: score ≥ this × the second peak, and z at least STRONG_Z */
  // (10 Dec 2026, 12 songs heard live: with 1.5 / 4 / 4 one of 120 wrong-lyrics pairings "agreed"
  // on +1.09 s after 150 s; with the values below none did in 258 min, and the songs that lock
  // still do, ~6 s later.)
  STRONG_RATIO: 1.7,
  STRONG_Z: 4.5,
  /** fast: of the last FAST_N estimates at least FAST_MIN are strong, and every usable one agrees */
  FAST_N: 6,
  FAST_MIN: 5,
  /** slow: this many non-overlapping windows */
  INDEPENDENT_N: 3,
  /** … and this share of all estimates between them usable and in agreement */
  BETWEEN_SHARE: 0.6,
  /** agreeing = within this many seconds of each other */
  CONSENSUS_SPREAD_SEC: { word: 0.1, line: 0.15 },

  // ---- acting ----
  /** the lyric clock is left alone while the agreed offset is closer than this to the applied one */
  DEAD_ZONE_SEC: { word: 0.1, line: 0.25 },
  /** after a first correction the dead zone grows by this factor */
  RELOCK_DEAD_ZONE: 1.5,
  /** corrections up to this size are slewed, larger ones wait for a breath and jump */
  SLEW_MAX_SEC: 0.35,
  SLEW_PER_SEC: 0.12,
  /** a jump waits at most this long for a moment without a line on screen */
  JUMP_WAIT_SEC: 8,
  /**
   * A move larger than this is the costliest thing to get wrong: it is only made when a second
   * agreement, reached on music heard a full window later, names the same offset.
   */
  LARGE_MOVE_SEC: 0.5,
  LARGE_CONFIRM_SEC: 0.15,
  /**
   * The second word does not have to be a full agreement again (live, 10 Dec 2026: the right
   * offset was found after 35–100 s and then waited in vain for a second run of strong
   * estimates). Once a window of new music has passed: at least CONFIRM_MIN usable estimates
   * since the first word, CONFIRM_SHARE of them at the same offset. Given up after CONFIRM_GIVE_UP
   * windows.
   */
  CONFIRM_MIN: 4,
  CONFIRM_SHARE: 0.7,
  CONFIRM_GIVE_UP: 4,
  /** never more than this away from the user's own setting */
  MAX_ABS_SEC: 8.5,
} as const;

export type AutoSyncMode = 'auto' | 'off' | 'force';

export interface AutoSyncEstimate {
  /** player position at which it was made, seconds */
  at: number;
  /** measured total lyric offset (lyric time = position + offset), seconds; null = nothing to compare */
  offset: number | null;
  score: number;
  second: number;
  z: number;
  vocalSec: number;
  onsets: number;
  heardSec: number;
  /** passed the single-estimate gate */
  usable: boolean;
  /** why not (first failing check) */
  reject: string | null;
  wide?: boolean;
}

export interface AutoSyncState {
  /** correction applied now, seconds (on top of the user's offset) */
  applied: number;
  /** correction being moved to (= applied when settled) */
  goal: number;
  /** 0..1: how much the last estimates agree (0 = nothing usable) */
  confidence: number;
  /** agreed total offset of the last consensus, seconds (null = none yet) */
  agreed: number | null;
  status: 'off' | 'no-lyrics' | 'listening' | 'undecided' | 'confirming' | 'locked' | 'moving' | 'manual';
  last: AutoSyncEstimate | null;
}

export interface AutoSyncUpdate {
  /** raw player position (no offsets), seconds */
  position: number;
  playing: boolean;
  /** the user's own offset, seconds (lyric time = position + userOffset + applied) */
  userOffset: number;
  /** nothing is on screen (a jump would not be seen) */
  breath: boolean;
  /** seconds since the last update (wall clock) */
  dt: number;
}

/**
 * Where the correlation of an estimate is computed. Without one AutoSync computes it itself, inside
 * update() (tests, fallback). The app gives it a worker (WorkerLagEngine.ts): a wide look over a
 * 40 s window is milliseconds of pure arithmetic that has no business inside a frame.
 */
export interface LagEngine {
  /** new song (or none): the curves every later job is compared with */
  load(expected: ExpectedCurves | null): void;
  /** Compute `job` over `win` and hand the result to `done` — later, or at once. */
  run(win: LevelWindow, job: LagJob, done: (res: LagJobResult) => void): void;
}

const clock = (): number => globalThis.performance?.now() ?? 0;

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export class AutoSync {
  mode: AutoSyncMode;
  private expected: ExpectedCurves | null = null;
  private track: ObservedTrack | null = null;
  private kind: 'word' | 'line' = 'word';
  private applied = 0;
  private goal = 0;
  private goalSince = 0;
  private history: AutoSyncEstimate[] = [];
  private lastEstimateAt = NaN;
  private lastWideAt = NaN;
  /** centre of the normal search when a wide look found the record far off (null = applied) */
  private wideCentre: number | null = null;
  private wideLooks: number[] = [];
  private agreed: number | null = null;
  private confidence = 0;
  private lockConfidence = 0;
  private locks = 0;
  private manual = false;
  private lastPosition = NaN;
  private playedSec = 0;
  private fresh: AutoSyncEstimate[] = [];
  /** a large move waiting for its second agreement: the wanted correction and where it was first agreed */
  private pending: { wanted: number; at: number } | null = null;
  private engine: LagEngine | null = null;
  /** an estimate is being computed by the engine */
  private waiting = false;
  /** a computed estimate, applied by the next update() */
  private ready: { u: AutoSyncUpdate; job: LagJob; res: LagJobResult; epoch: number } | null = null;
  /** bumped whenever the estimates in flight no longer describe the present (new song, seek, the user's hand) */
  private epoch = 0;
  /** how long the last estimate took to compute, ms (0 = not measured), and where */
  lastComputeMs = 0;

  constructor(mode: AutoSyncMode = 'auto') {
    this.mode = mode;
  }

  /**
   * Compute estimates elsewhere (a worker). The decisions are the same as without an engine: the
   * result is applied by the first update() after it arrives, with the position and offsets of
   * the update that asked for it. null = compute inside update() again.
   */
  setEngine(engine: LagEngine | null): void {
    this.engine = engine;
    this.epoch++;
    this.waiting = false;
    this.ready = null;
    engine?.load(this.expected);
  }

  /** an engine is computing the estimates (debug / log) */
  get offThread(): boolean {
    return this.engine !== null;
  }

  /** New song (or new lyrics for it). `prior`: the correction this song ended with last time. */
  setLyrics(lines: readonly LyricLine[] | null, wordSynced: boolean, durationSec: number, prior = 0): void {
    const usable = !!lines && lines.filter((l) => l.text.trim()).length >= 4;
    this.expected = usable ? buildExpected(lines!, wordSynced, durationSec) : null;
    this.track = usable ? new ObservedTrack(Math.max(durationSec, lines![lines!.length - 1].end)) : null;
    this.kind = wordSynced ? 'word' : 'line';
    const p = Number.isFinite(prior) ? Math.max(-AUTO_SYNC.MAX_ABS_SEC, Math.min(AUTO_SYNC.MAX_ABS_SEC, prior)) : 0;
    this.applied = this.goal = this.mode === 'off' ? 0 : p;
    this.history = [];
    this.fresh = [];
    this.lastEstimateAt = NaN;
    this.lastWideAt = NaN;
    this.wideCentre = null;
    this.wideLooks = [];
    this.agreed = null;
    this.confidence = 0;
    this.lockConfidence = 0;
    this.locks = 0;
    this.manual = false;
    this.lastPosition = NaN;
    this.playedSec = 0;
    this.pending = null;
    this.epoch++;
    this.waiting = false;
    this.ready = null;
    this.engine?.load(this.expected);
  }

  /** The user moved the offset by hand: their ear wins for the rest of this song. */
  userAdjusted(): void {
    if (this.mode === 'force') return;
    this.manual = true;
    this.goal = this.applied;
    // an estimate still being computed must not move anything after the user's hand
    this.epoch++;
    this.waiting = false;
    this.ready = null;
  }

  /** One vocal-like level sample heard at `position` (raw player position, seconds). */
  observe(position: number, v: number): void {
    this.track?.add(position, v);
  }

  /** Estimates made since the last call (for the log). */
  takeEstimates(): AutoSyncEstimate[] {
    const f = this.fresh;
    this.fresh = [];
    return f;
  }

  get state(): AutoSyncState {
    const status: AutoSyncState['status'] = this.mode === 'off' ? 'off' : !this.expected ? 'no-lyrics' : this.manual ? 'manual'
      : Math.abs(this.goal - this.applied) > 1e-4 ? 'moving' : this.pending ? 'confirming' : this.agreed !== null ? 'locked'
        : this.history.length ? 'undecided' : 'listening';
    const confidence = this.agreed !== null ? Math.max(this.confidence, this.lockConfidence) : this.confidence;
    return { applied: this.applied, goal: this.goal, confidence, agreed: this.agreed, status, last: this.history[this.history.length - 1] ?? null };
  }

  /** Call every frame. Returns the correction to apply now, seconds. */
  update(u: AutoSyncUpdate): number {
    if (this.mode === 'off' || !this.expected || !this.track) return (this.applied = this.goal = 0);
    // a seek: the estimates in hand describe another part of the song — still valid for the
    // record's offset, but the agreement must be built again from where we are now
    if (!Number.isNaN(this.lastPosition) && Math.abs(u.position - this.lastPosition) > 1.5) {
      this.history = [];
      this.lastEstimateAt = NaN;
      this.epoch++;
      this.waiting = false;
      this.ready = null;
    }
    // an estimate the engine finished since the last frame
    if (this.ready) {
      const d = this.ready;
      this.ready = null;
      if (d.epoch === this.epoch && !this.manual) this.finish(d.u, d.job, d.res);
    }
    if (u.playing && !Number.isNaN(this.lastPosition)) this.playedSec += Math.max(0, Math.min(0.5, u.position - this.lastPosition));
    this.lastPosition = u.position;

    if (u.playing && !this.manual && !this.waiting && (Number.isNaN(this.lastEstimateAt) || u.position - this.lastEstimateAt >= AUTO_SYNC.EVERY_SEC[this.kind] || u.position < this.lastEstimateAt)) {
      this.lastEstimateAt = u.position;
      this.estimate(u);
    }
    this.move(u);
    return this.applied;
  }

  private gate(r: LagResult | null, windowSec: number): { usable: boolean; reject: string | null } {
    const k = this.kind;
    if (!r) return { usable: false, reject: 'not heard' };
    if (r.heardSec < AUTO_SYNC.MIN_HEARD * windowSec) return { usable: false, reject: 'heard' };
    if (r.vocalSec < AUTO_SYNC.MIN_VOCAL_SEC) return { usable: false, reject: 'vocal' };
    if (r.onsets < AUTO_SYNC.MIN_ONSETS[k]) return { usable: false, reject: 'onsets' };
    if (r.score < AUTO_SYNC.MIN_SCORE[k]) return { usable: false, reject: 'score' };
    if (r.z < AUTO_SYNC.MIN_Z) return { usable: false, reject: 'z' };
    return { usable: true, reject: null };
  }

  private toEstimate(at: number, r: LagResult | null, windowSec: number): AutoSyncEstimate {
    const g = this.gate(r, windowSec);
    return {
      at, offset: r ? r.offset : null, score: r?.score ?? 0, second: r?.second ?? 0, z: r?.z ?? 0,
      vocalSec: r?.vocalSec ?? 0, onsets: r?.onsets ?? 0, heardSec: r?.heardSec ?? 0, usable: g.usable, reject: g.reject,
    };
  }

  /** Ask for one estimate: what to search is fixed here, from the state of this frame. */
  private estimate(u: AutoSyncUpdate): void {
    const k = this.kind;
    const win = AUTO_SYNC.WINDOW_SEC[k];
    const to = u.position;
    const from = to - win;
    if (to < 6) return;
    const total = u.userOffset + this.applied;
    const centre = this.wideCentre ?? total;
    // the record may be timed to another cut: look wide until something is agreed on
    const wideDue = this.agreed === null && this.wideCentre === null
      && (Number.isNaN(this.lastWideAt) || to - this.lastWideAt >= AUTO_SYNC.WIDE_EVERY_SEC[k] || to < this.lastWideAt);
    const job: LagJob = {
      from, to, centre, range: AUTO_SYNC.RANGE_SEC, onsetWeight: AUTO_SYNC.ONSET_WEIGHT[k],
      // a far offset keeps having to prove itself against the record's own timing
      nearCentre: this.wideCentre !== null ? u.userOffset : null,
      wide: wideDue ? { centre: total, range: AUTO_SYNC.WIDE_RANGE_SEC, minHeardSec: 0.8 * win } : null,
    };
    if (!this.engine) {
      this.finish(u, job, runLagJob(this.track!.window(from, to, false), this.expected!, job, clock));
      return;
    }
    const epoch = this.epoch;
    const asked = { ...u };
    this.waiting = true;
    this.engine.run(this.track!.window(from, to), job, (res) => {
      if (epoch !== this.epoch) return; // another song, a seek or the user's hand since: not wanted any more
      this.waiting = false;
      this.ready = { u: asked, job, res, epoch };
    });
  }

  /** The estimate asked for by update `u` is computed: file it and decide. */
  private finish(u: AutoSyncUpdate, job: LagJob, res: LagJobResult): void {
    const k = this.kind;
    const win = AUTO_SYNC.WINDOW_SEC[k];
    const to = job.to;
    const r = res.r;
    this.lastComputeMs = res.ms;
    const est = this.toEstimate(to, r, win);
    if (job.nearCentre !== null && r && est.usable) {
      const near = res.near;
      if (near && r.score < AUTO_SYNC.ALIAS_FACTOR * Math.max(near.score, 0.05)) {
        est.usable = false;
        est.reject = 'alias';
      }
    }
    this.history.push(est);
    this.fresh.push(est);
    const keep = Math.ceil((AUTO_SYNC.INDEPENDENT_N * win) / AUTO_SYNC.EVERY_SEC[k]) + 4;
    if (this.history.length > keep) this.history.splice(0, this.history.length - keep);

    if (job.wide && res.wideRan && r) {
      const total = job.wide.centre;
      this.lastWideAt = to;
      const w = res.wide;
      const we = this.toEstimate(to, w, win);
      we.wide = true;
      this.fresh.push(we);
      const far = !!w && we.usable && Math.abs(w.offset - total) > AUTO_SYNC.RANGE_SEC - 0.2 && w.score >= AUTO_SYNC.WIDE_FACTOR * Math.max(r.score, 0.05);
      if (far && (!this.wideLooks.length || Math.abs(w!.offset - this.wideLooks[0]) <= AUTO_SYNC.WIDE_AGREE_SEC)) this.wideLooks.push(w!.offset);
      else this.wideLooks = far ? [w!.offset] : [];
      if (this.wideLooks.length >= AUTO_SYNC.WIDE_LOOKS[k]) {
        this.wideCentre = median(this.wideLooks);
        this.wideLooks = [];
        this.history = [];
      }
    }
    if (this.pending && this.confirmPending(u)) return;
    this.decide(u);
  }

  /** A large move is waiting: do the estimates made since say the same? true = handled (moved or still waiting). */
  private confirmPending(u: AutoSyncUpdate): boolean {
    const p = this.pending!;
    const k = this.kind;
    const win = AUTO_SYNC.WINDOW_SEC[k];
    if (u.position < p.at) { this.pending = null; return false; } // sought back: start over
    if (u.position - p.at < win) return true;
    const since = this.history.filter((e) => e.at > p.at && e.usable);
    const same = since.filter((e) => Math.abs(e.offset! - u.userOffset - p.wanted) <= AUTO_SYNC.LARGE_CONFIRM_SEC);
    if (since.length >= AUTO_SYNC.CONFIRM_MIN && same.length >= AUTO_SYNC.CONFIRM_SHARE * since.length) {
      const total = median(same.map((e) => e.offset!));
      this.pending = null;
      this.agreed = total;
      this.confidence = this.lockConfidence = Math.min(0.9, 0.6 + 0.3 * (same.length / since.length));
      this.goal = Math.max(-AUTO_SYNC.MAX_ABS_SEC, Math.min(AUTO_SYNC.MAX_ABS_SEC, total - u.userOffset));
      this.goalSince = this.playedSec;
      this.history = [];
      this.wideCentre = null;
      this.locks++;
      return true;
    }
    if (u.position - p.at >= AUTO_SYNC.CONFIRM_GIVE_UP * win) { this.pending = null; return false; }
    return false; // a full second agreement (decide) may still confirm it
  }

  /** The offset the recent estimates agree on (seconds, total), or null. Sets `confidence`. */
  private consensus(): number | null {
    const k = this.kind;
    const limit = AUTO_SYNC.CONSENSUS_SPREAD_SEC[k];
    const h = this.history;
    const spreadOf = (v: number[]) => Math.max(...v) - Math.min(...v);
    this.confidence = 0;
    if (!h.length) return null;

    // fast: a run of strong estimates
    const recent = h.slice(-AUTO_SYNC.FAST_N);
    const usable = recent.filter((e) => e.usable).map((e) => e.offset!);
    const strong = recent.filter((e) => e.usable && e.z >= AUTO_SYNC.STRONG_Z && e.score >= AUTO_SYNC.STRONG_RATIO * Math.max(e.second, 0.02));
    this.confidence = Math.min(0.45, 0.1 * usable.length);
    // `force` (debug): any agreeing run counts, strong or not
    const strongEnough = this.mode === 'force' || strong.length >= AUTO_SYNC.FAST_MIN;
    if (recent.length >= AUTO_SYNC.FAST_N && strongEnough && usable.length >= AUTO_SYNC.FAST_N - 1 && spreadOf(usable) <= limit) {
      this.confidence = Math.min(1, 0.75 + 0.05 * strong.length);
      return median(usable);
    }

    // slow: windows that share no music
    const win = AUTO_SYNC.WINDOW_SEC[k];
    const picks: AutoSyncEstimate[] = [];
    for (let i = h.length - 1; i >= 0 && picks.length < AUTO_SYNC.INDEPENDENT_N; i--) {
      if (!picks.length || h[i].at <= picks[picks.length - 1].at - win) picks.push(h[i]);
    }
    if (picks.length < AUTO_SYNC.INDEPENDENT_N || picks.some((e) => !e.usable)) return null;
    const offs = picks.map((e) => e.offset!);
    if (spreadOf(offs) > limit) { this.confidence = Math.max(this.confidence, 0.3); return null; }
    const mid = median(offs);
    const between = h.filter((e) => e.at >= picks[picks.length - 1].at);
    const agreeing = between.filter((e) => e.usable && Math.abs(e.offset! - mid) <= limit).length;
    if (agreeing < AUTO_SYNC.BETWEEN_SHARE * between.length) { this.confidence = Math.max(this.confidence, 0.4); return null; }
    this.confidence = Math.min(0.9, 0.55 + 0.35 * (agreeing / between.length));
    return mid;
  }

  private decide(u: AutoSyncUpdate): void {
    const k = this.kind;
    const agreedTotal = this.consensus();
    if (agreedTotal === null) return;
    const wanted = Math.max(-AUTO_SYNC.MAX_ABS_SEC, Math.min(AUTO_SYNC.MAX_ABS_SEC, agreedTotal - u.userOffset));
    const dead = AUTO_SYNC.DEAD_ZONE_SEC[k] * (this.locks > 0 ? AUTO_SYNC.RELOCK_DEAD_ZONE : 1);
    const delta = Math.abs(wanted - this.goal);
    if (delta > AUTO_SYNC.LARGE_MOVE_SEC && this.mode !== 'force') {
      const p = this.pending;
      if (!p || Math.abs(p.wanted - wanted) > AUTO_SYNC.LARGE_CONFIRM_SEC || u.position < p.at) {
        // first word of a large move (or a second word that says something else): wait for another
        this.pending = { wanted, at: u.position };
        this.history = [];
        return;
      }
      // the same offset again — but only music the first agreement did not hear counts
      if (u.position - p.at < AUTO_SYNC.WINDOW_SEC[k]) return;
    }
    this.pending = null;
    this.agreed = agreedTotal;
    this.lockConfidence = this.confidence;
    if (delta >= dead) {
      this.goal = wanted;
      this.goalSince = this.playedSec;
      // the next move must be earned by fresh evidence
      this.history = [];
      this.wideCentre = null;
    }
    this.locks++;
  }

  private move(u: AutoSyncUpdate): void {
    const d = this.goal - this.applied;
    if (Math.abs(d) < 1e-4) { this.applied = this.goal; return; }
    if (!u.playing) return;
    if (Math.abs(d) <= AUTO_SYNC.SLEW_MAX_SEC) {
      const step = AUTO_SYNC.SLEW_PER_SEC * Math.max(0, Math.min(0.1, u.dt));
      this.applied += Math.sign(d) * Math.min(Math.abs(d), step);
    } else if (u.breath || this.playedSec - this.goalSince >= AUTO_SYNC.JUMP_WAIT_SEC) {
      this.applied = this.goal;
    }
  }
}
