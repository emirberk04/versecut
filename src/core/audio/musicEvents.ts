// Live musical EVENTS: build-up, sudden silence, drop / big entry (package 2B).
//
// Beat, energy and timbre say what the song is like; an editor also cuts to what HAPPENS in it:
// tension rises through a build-up, the picture holds its breath in the gap right before a drop,
// and the drop is the big hit. The song file is not available (DRM), so this runs causally on
// the same per-frame features as everything else (FrameTimbre, src/core/audio/timbre.ts).
//
// Sources for the feature choice (causal versions of what the offline literature uses):
// Yadati et al., "Detecting drops in electronic dance music" (ISMIR 2014) — a drop is a
// timbre / energy discontinuity with the bass returning, preceded by a build; Böck & Schedl's
// spectral-flux family for the onset-rate ("snare roll") cue; the riser as a rising high-band
// share is the standard build-up production device (filter sweep / noise riser / pitch rise).
//
// Everything is gain-independent: only dB DIFFERENCES against the song's own recent level
// (Sound Check, the volume slider or a −18 dB master give the same events), plus ratios.
//
//   build-up (0..1, smooth)   evidence over the last BUILD.windowBeats (≈ 2 bars), 8 segments:
//       riser      high-band share (brightDb) keeps rising: fitted rise ≥ 3 dB … 10 dB, and
//                  most segment steps go up (a single step = a section change, not a riser)
//       roll       percussive hits accelerate: rate of the last quarter ÷ rate of the first
//                  half ≥ 1.4 … 2.5 (snare roll doubling), last quarter ≥ 5 hits / s
//       crescendo  level keeps rising 3 … 9 dB (same monotony rule)
//       bass-out   the low band has left (≥ 8 dB under its own running level): the classic
//                  filtered build — only supports another cue, never fires alone
//       roll-bed   hits denser than the song before (same ratio) over a bed whose bass has left:
//                  the snare-roll breakdown that does not accelerate any more
//     Segments use the MEDIAN (the bed between the drum hits). The cues combine as a noisy-OR
//     (BUILD.weights); evidence must last BUILD.sustainShare of the window to count (a blip or a
//     one-beat hat roll is no build), then the build holds while the passage stays "up" against
//     the song before it (see BUILD.brightHoldDb). Followed with a slow attack / faster release,
//     held through the pre-drop gap and cleared by the drop.
//
//   sudden silence (0..1 + start)   level falls ≥ SILENCE.dropDb under the local level (median
//     of the previous 3 s) within SILENCE.fallSec, from a passage that was at body level, and
//     stays there ≥ SILENCE.minSec. A slow fade never qualifies. After SILENCE.maxSec it is a
//     stop, not a pre-drop gap, and the value fades out. Gaps that belong to the groove
//     (≥ SILENCE.grooveCount in SILENCE.grooveWindowSec) are ignored.
//
//   drop / big entry (event + strength)   the mean of the newest DROP.afterSec against the
//     LOUDEST DROP.afterSec of the ≈ 2 bars before it (before the gap, when there was one):
//     level jump, bass-power jump, fullness jump → `jump` 0..1. Three ways to fire:
//       after a silence   the band is back at (about) its level  → 0.45 + 0.30·jump + 0.25·build
//       after a build     jump ≥ DROP.buildMinJump               → 0.30 + 0.40·jump + 0.30·build
//       plain entry       jump ≥ DROP.plainMinJump               → 0.50·jump   (modest)
//     Comparing against the loudest moment makes an ordinary kick a non-event; DROP.debounceBeats (4 bars)
//     between two drops. False alarms are worse than misses (same rule as the vocal styles):
//     with the song's timbre energy known (setContext, src/plan/mood.ts timbreEnergy) quiet
//     songs lose the plain entry and get their strengths scaled down (DROP.quiet).
//     The event is known DROP.afterSec late (it has to be confirmed); dropAt is the time the
//     jump happened, snapped to the beat grid when one is within DROP.snapSec.
//
// Time base: whatever the caller feeds (seconds, monotonic). AudioEngine feeds the
// latency-compensated audio clock (performance.now() ms / 1000); main.ts moves the event
// times onto the song timeline for the Director.
import type { FrameTimbre } from '../types';

/** Tuning table. Times in seconds, levels in dB. */
export const MUSIC_EVENTS = {
  /** history kept, seconds */
  historySec: 10,
  /** audio heard before anything is judged, seconds */
  warmupSec: 3,
  /** running body level: follows the 0.3 s level up in `up` s, down in `down` s */
  body: { smoothSec: 0.3, upSec: 1.5, downSec: 25 },
  /** length of a beat while the tempo is unknown */
  fallbackBeatSec: 0.5,
  BUILD: {
    windowBeats: 8, windowSec: [3, 6] as [number, number],
    everySec: 0.1,
    riserDb: [3, 8] as [number, number], crescDb: [3, 9] as [number, number],
    /** share of the 7 segment steps that must rise: 0 at lo, full at hi */
    monotone: [0.5, 0.8] as [number, number], stepDb: 0.2,
    /** one step may carry this share of the whole change: full score at lo, none at hi */
    stepShare: [0.45, 0.65] as [number, number],
    brightFloorDb: -40,
    rollRatio: [1.4, 2.5] as [number, number], rollMinRate: 5, rollFromRate: 1.5, rollStep: 1.15,
    bassPresentDb: 25,
    bassOutDb: [8, 18] as [number, number], bassOutNeeds: 0.2,
    weights: { riser: 0.8, roll: 0.7, cresc: 0.5, bassOut: 0.3, rollBed: 0.6 },
    /** raw evidence below this is no build; it must last this share of the window to count */
    floor: 0.25, sustainShare: 0.3,
    /**
     * a build that has registered holds while the passage stays "up" against the song before it
     * (brighter by brightHoldDb, bass out, or hits denser by rollRatio): fully for half a window
     * after the last rising evidence, then fading over the next one
     */
    brightHoldDb: [4, 12] as [number, number], baselineSec: 12,
    attackSec: 0.7, releaseSec: 0.5,
    /** no new build this long after a drop */
    afterDropSec: 2,
    /** internal values under this are reported as 0 (the rest is rescaled to 0..1) */
    report: 0.05,
  },
  SILENCE: {
    dropDb: 28, hysteresisDb: 6, minSec: 0.12, rampSec: 0.05,
    fallSec: 0.25, fallDb: 16,
    /** the passage before must be within this of the body level */
    bodyWithinDb: 12,
    localSec: 3,
    maxSec: 3, fadeSec: 1,
    grooveCount: 3, grooveWindowSec: 8,
  },
  DROP: {
    afterSec: 0.11, afterMinSec: 0.07, onsetLookbackSec: 0.3,
    /** the jump is measured against the loudest afterSec of this stretch before it (≈ 2 bars) */
    beforeBeats: 8, beforeSec: [3, 5] as [number, number],
    levelDb: [2, 10] as [number, number], bassDb: [4, 16] as [number, number], fullness: [0.05, 0.3] as [number, number],
    /** a silence that ended at most this long before the jump is its context */
    silenceWithinSec: 0.3,
    /** after a silence the band must be back within this of the level before the gap */
    reentryDb: 4,
    buildMin: 0.4, buildLookbackSec: 1.5, buildMinJump: 0.3,
    plainMinJump: 0.6,
    minStrength: 0.3,
    debounceBeats: 16, debounceSec: [5, 12] as [number, number],
    snapSec: 0.08,
    /** song timbre energy: at `lo` strengths × `scale` and no plain entries, full from `hi` */
    quiet: { lo: 0.25, hi: 0.45, scale: 0.5, plainFrom: 0.4 },
  },
} as const;

export interface MusicFeatureFrame {
  /** seconds, monotonic */
  t: number;
  /** null = digital silence */
  timbre: FrameTimbre | null;
}

/** beat grid on the same clock as the frames (beats at phaseSec + k·beatSec), or null */
export interface MusicGrid { beatSec: number; phaseSec: number }

export interface LiveMusicEvents {
  /** 0..1 build-up tension */
  build: number;
  /** time the build in progress began to register, null when none */
  buildSince: number | null;
  /** 0..1 sudden silence now */
  silence: number;
  /** time the silence began, null when not silent */
  silenceAt: number | null;
  /** time of the last drop, null if none since the last reset */
  dropAt: number | null;
  dropStrength: number;
  /** what the drop followed (debug / log) */
  dropKind: 'silence' | 'build' | 'entry' | null;
  /** counts drops since construction (a new value = a new event) */
  dropSeq: number;
}

export const NO_MUSIC_EVENTS: LiveMusicEvents = {
  build: 0, buildSince: null, silence: 0, silenceAt: null, dropAt: null, dropStrength: 0, dropKind: null, dropSeq: 0,
};

interface Row {
  t: number; level: number; low: number; bright: number; full: number; hit: boolean; audible: boolean;
  /** means of level / low over the trailing DROP.afterSec (the same smoothing on both sides of a jump) */
  levelA: number; lowA: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ramp = (v: number, r: readonly [number, number]) => clamp01((v - r[0]) / (r[1] - r[0]));

function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  values.sort((a, b) => a - b);
  return values[Math.min(values.length - 1, Math.max(0, Math.round(p * (values.length - 1))))];
}

/**
 * Evenly spaced values → total fitted change (slope × span), share of rising steps and the share
 * of the whole range that the largest single step covers (≈ 1 = a step: a section change).
 */
function trend(v: readonly number[], stepDb: number): { rise: number; monotone: number; biggestStep: number } {
  const n = v.length;
  if (n < 3) return { rise: 0, monotone: 0, biggestStep: 1 };
  let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
  let min = Infinity; let max = -Infinity; let big = 0;
  for (let i = 0; i < n; i++) {
    sx += i; sy += v[i]; sxx += i * i; sxy += i * v[i];
    if (v[i] < min) min = v[i];
    if (v[i] > max) max = v[i];
    if (i > 0) big = Math.max(big, v[i] - v[i - 1]);
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const rise = slope * (n - 1);
  const need = Math.max(stepDb, 0.04 * rise);
  let up = 0;
  for (let i = 1; i < n; i++) if (v[i] - v[i - 1] > need) up++;
  return { rise, monotone: up / (n - 1), biggestStep: max > min ? big / (max - min) : 1 };
}

export class MusicEventDetector {
  private rows: Row[] = [];
  private heard = 0;
  private lastT = NaN;
  private smooth = NaN;
  private body = NaN;
  private bodyLow = NaN;
  private energy: number | null = null;

  private build = 0;
  private buildRaw = 0;
  private buildSince: number | null = null;
  /** strongest rising evidence of the build in progress, and when rising evidence was last seen */
  private buildPeak = 0;
  private buildTrendAt = -Infinity;
  private risingSince: number | null = null;
  /** slow baselines of the song before the build (frozen during one) */
  private baseBright = NaN;
  private baseHits = NaN;
  private lastBuildEval = -Infinity;
  /** recent build values (t, v) for the drop's look-back */
  private buildTrail: { t: number; v: number }[] = [];
  /** debug: the last evidence terms */
  buildTerms = { riser: 0, roll: 0, cresc: 0, bassOut: 0, rollBed: 0 };

  private quietSince: number | null = null;
  private quietThr = NaN;
  private quietLocal = NaN;
  private silent = false;
  private silenceEndedAt = -Infinity;
  private silenceStartedAt = -Infinity;
  private silenceLocal = NaN;
  private silenceStarts: number[] = [];

  private dropAt: number | null = null;
  private dropStrength = 0;
  private dropKind: LiveMusicEvents['dropKind'] = null;
  private dropSeq = 0;
  private lastDropT = -Infinity;
  private out: LiveMusicEvents = { ...NO_MUSIC_EVENTS };

  /**
   * Forget the events and the short history (track change). `keepLevel` (a seek inside the same
   * song): the running body level is a property of the song and stays.
   */
  reset(options: { keepLevel?: boolean } = {}): void {
    this.rows = [];
    this.lastT = NaN;
    this.smooth = NaN;
    if (!options.keepLevel) { this.body = NaN; this.bodyLow = NaN; this.heard = 0; this.energy = null; }
    this.build = this.buildRaw = 0;
    this.buildSince = null;
    this.buildPeak = 0;
    this.buildTrendAt = -Infinity;
    this.risingSince = null;
    this.baseBright = this.baseHits = NaN;
    this.lastBuildEval = -Infinity;
    this.buildTrail = [];
    this.buildTerms = { riser: 0, roll: 0, cresc: 0, bassOut: 0, rollBed: 0 };
    this.quietSince = null;
    this.silent = false;
    this.silenceEndedAt = this.silenceStartedAt = -Infinity;
    this.silenceStarts = [];
    this.dropAt = null;
    this.dropStrength = 0;
    this.dropKind = null;
    this.lastDropT = -Infinity;
    this.out = { ...NO_MUSIC_EVENTS, dropSeq: this.dropSeq };
  }

  /** The song's timbre energy 0..1 (null = unknown): quiet songs fire fewer, weaker drops. */
  setContext(ctx: { energy: number | null } | null): void {
    this.energy = ctx?.energy ?? null;
  }

  get state(): LiveMusicEvents {
    return this.out;
  }

  /** dB of the running body level (NaN until heard) — debug */
  get bodyLevelDb(): number {
    return this.body;
  }

  push(frame: MusicFeatureFrame, grid: MusicGrid | null = null): LiveMusicEvents {
    const M = MUSIC_EVENTS;
    const t = frame.t;
    if (!Number.isNaN(this.lastT) && t <= this.lastT) return this.out;
    const dt = Number.isNaN(this.lastT) ? 0 : Math.min(0.25, t - this.lastT);
    // a stall (hidden window) breaks the history: judge nothing across it
    if (!Number.isNaN(this.lastT) && t - this.lastT > 0.5) { this.rows = []; this.quietSince = null; this.silent = false; this.smooth = NaN; }
    this.lastT = t;
    const tb = frame.timbre;
    const beatSec = grid && grid.beatSec > 0 ? grid.beatSec : M.fallbackBeatSec;

    // ---- level bookkeeping -------------------------------------------------------------
    const floorDb = Number.isNaN(this.body) ? -200 : this.body - 60;
    const level = tb ? Math.max(tb.levelDb, floorDb) : floorDb;
    const row: Row = {
      t, level, audible: !!tb,
      low: tb ? level + tb.bassDb : floorDb - 20, bright: tb ? tb.brightDb : NaN, full: tb ? tb.fullness : 0, hit: !!tb?.hit,
      levelA: 0, lowA: 0,
    };
    this.rows.push(row);
    {
      let n = 0; let sl = 0; let sb = 0;
      for (let i = this.rows.length - 1; i >= 0 && this.rows[i].t > t - M.DROP.afterSec; i--) { n++; sl += this.rows[i].level; sb += this.rows[i].low; }
      row.levelA = sl / n; row.lowA = sb / n;
    }
    while (this.rows.length > 0 && t - this.rows[0].t > M.historySec) this.rows.shift();

    if (tb) {
      this.smooth = Number.isNaN(this.smooth) ? level : this.smooth + (level - this.smooth) * (1 - Math.exp(-dt / M.body.smoothSec));
      if (Number.isNaN(this.body)) { this.body = this.smooth; this.bodyLow = row.low; }
      else if (!this.silent && this.quietSince === null) {
        const tau = this.smooth > this.body ? M.body.upSec : M.body.downSec;
        this.body += (this.smooth - this.body) * (1 - Math.exp(-dt / tau));
        const tauL = row.low > this.bodyLow ? M.body.upSec : M.body.downSec;
        this.bodyLow += (row.low - this.bodyLow) * (1 - Math.exp(-dt / tauL));
      }
      if (level > this.body - 30) this.heard += dt;
    }
    const ready = this.heard >= M.warmupSec;

    // ---- silence -------------------------------------------------------------------------
    let silence = 0;
    if (ready) silence = this.stepSilence(row);

    // ---- drop ----------------------------------------------------------------------------
    if (ready && !this.silent) this.stepDrop(t, beatSec, grid);

    // ---- build ---------------------------------------------------------------------------
    if (ready && t - this.lastBuildEval >= M.BUILD.everySec) {
      this.lastBuildEval = t;
      // the gap before a drop holds the tension; otherwise re-measure
      if (!this.silent && this.quietSince === null) this.buildRaw = t - this.lastDropT < M.BUILD.afterDropSec ? 0 : this.measureBuild(t, beatSec);
    }
    if (!this.silent) {
      const target = this.buildRaw >= M.BUILD.floor ? this.buildRaw : 0;
      const tau = target > this.build ? M.BUILD.attackSec : M.BUILD.releaseSec;
      this.build += (target - this.build) * (1 - Math.exp(-dt / tau));
    }
    // continuous from 0 (no step when it starts to register)
    const build = clamp01((this.build - M.BUILD.report) / (1 - M.BUILD.report));
    if (build > 0) { if (this.buildSince === null) this.buildSince = t; } else this.buildSince = null;
    this.buildTrail.push({ t, v: build });
    while (this.buildTrail.length > 0 && t - this.buildTrail[0].t > M.DROP.buildLookbackSec + 4) this.buildTrail.shift();

    this.out = {
      build, buildSince: this.buildSince, silence, silenceAt: silence > 0 ? this.silenceStartedAt : null,
      dropAt: this.dropAt, dropStrength: this.dropStrength, dropKind: this.dropKind, dropSeq: this.dropSeq,
    };
    return this.out;
  }

  /** median level of the audible rows in [from, to) */
  private medianLevel(from: number, to: number): number {
    const v: number[] = [];
    for (const r of this.rows) if (r.t >= from && r.t < to) v.push(r.level);
    return percentile(v, 0.5);
  }

  private stepSilence(row: Row): number {
    const S = MUSIC_EVENTS.SILENCE;
    const t = row.t;
    if (this.quietSince === null) {
      const local = this.medianLevel(t - S.localSec, t - 0.05);
      if (Number.isNaN(local) || local < this.body - S.bodyWithinDb) return 0;
      if (row.level > local - S.dropDb) return 0;
      // sudden: it was still up shortly before
      let before = -Infinity;
      for (const r of this.rows) if (r.t >= t - S.fallSec - 0.1 && r.t < t - 0.01) before = Math.max(before, r.level);
      if (before < local - S.dropDb + S.fallDb) return 0;
      this.quietSince = t;
      this.quietLocal = local;
      this.quietThr = local - S.dropDb;
      return 0;
    }
    if (row.level > this.quietThr + S.hysteresisDb) {
      if (this.silent) { this.silenceEndedAt = t; this.silenceLocal = this.quietLocal; }
      this.silent = false;
      this.quietSince = null;
      return 0;
    }
    const dur = t - this.quietSince;
    if (dur < S.minSec) return 0;
    if (!this.silent) {
      this.silent = true;
      this.silenceStartedAt = this.quietSince;
      this.silenceStarts.push(this.quietSince);
    }
    while (this.silenceStarts.length > 0 && t - this.silenceStarts[0] > S.grooveWindowSec) this.silenceStarts.shift();
    if (this.silenceStarts.length >= S.grooveCount) return 0; // gaps of the groove itself
    const up = clamp01((dur - S.minSec) / S.rampSec);
    const stale = clamp01(1 - (dur - S.maxSec) / S.fadeSec);
    return up * stale;
  }

  private stepDrop(t: number, beatSec: number, grid: MusicGrid | null): void {
    const D = MUSIC_EVENTS.DROP;
    const debounce = Math.min(D.debounceSec[1], Math.max(D.debounceSec[0], D.debounceBeats * beatSec));
    if (t - this.lastDropT < debounce) return;
    const t0 = t - D.afterSec; // the jump, if there is one, happened here
    // context: a confirmed silence that ended right at the jump (and was a gap, not a stop)
    const sinceSil = t0 - this.silenceEndedAt;
    const silDur = this.silenceEndedAt - this.silenceStartedAt;
    const afterSilence = sinceSil >= -0.06 && sinceSil <= D.silenceWithinSec && silDur <= MUSIC_EVENTS.SILENCE.maxSec + MUSIC_EVENTS.SILENCE.fadeSec
      && this.silenceStarts.length < MUSIC_EVENTS.SILENCE.grooveCount;
    const beforeEnd = afterSilence ? this.silenceStartedAt : t0;
    const beforeStart = beforeEnd - Math.min(D.beforeSec[1], Math.max(D.beforeSec[0], D.beforeBeats * beatSec));

    // after a gap the "after" span starts where the sound came back (confirmed a little sooner)
    const afterStart = afterSilence ? Math.max(t0, this.silenceEndedAt - 1e-6) : t0;
    if (t - afterStart < D.afterMinSec) return;
    let nA = 0; let aLevel = 0; let aLow = 0; let aFull = 0;
    const bLevel: number[] = []; const bLow: number[] = []; let bFull = 0; let bLoud = 0;
    for (const r of this.rows) {
      if (r.t >= afterStart) { nA++; aLevel += r.level; aLow += r.low; aFull += r.full; }
      else if (r.t >= beforeStart + D.afterSec && r.t < beforeEnd) {
        bLevel.push(r.levelA); bLow.push(r.lowA); bFull += r.full;
        if (r.level > this.body - 30) bLoud++;
      }
    }
    // the passage before must be music (not a pause being resumed, not the very start)
    if (nA < 2 || bLevel.length < 20 || bLoud < 0.5 * bLevel.length) return;
    aLevel /= nA; aLow /= nA; aFull /= nA;
    const nB = bLevel.length;
    const dLevel = aLevel - Math.max(...bLevel);
    const dLow = aLow - Math.max(...bLow);
    const dFull = aFull - bFull / nB;
    const jl = ramp(dLevel, D.levelDb);
    const jb = ramp(dLow, D.bassDb);
    const jump = clamp01(0.6 * Math.max(jl, jb) + 0.25 * Math.min(jl, jb) + 0.15 * ramp(dFull, D.fullness));

    let built = 0;
    for (const b of this.buildTrail) if (b.t >= beforeEnd - D.buildLookbackSec && b.t <= t) built = Math.max(built, b.v);

    let strength = 0;
    let kind: LiveMusicEvents['dropKind'] = null;
    const e = this.energy;
    const quietSong = e === null ? 1 : D.quiet.scale + (1 - D.quiet.scale) * ramp(e, [D.quiet.lo, D.quiet.hi]);
    if (afterSilence && aLevel >= this.silenceLocal - D.reentryDb) {
      strength = 0.45 + 0.3 * jump + 0.25 * built;
      kind = 'silence';
    } else if (!afterSilence && built >= D.buildMin && jump >= D.buildMinJump) {
      strength = 0.3 + 0.4 * jump + 0.3 * built;
      kind = 'build';
    } else if (!afterSilence && jump >= D.plainMinJump && (e === null || e >= D.quiet.plainFrom)) {
      strength = 0.5 * jump;
      kind = 'entry';
    }
    strength = clamp01(strength * quietSong);
    if (!kind || strength < D.minStrength) return;

    // when: where the sound came back, else the steepest rise of the last moments (the condition
    // can become true a few frames after the jump itself)
    let at = t0;
    if (afterSilence) at = Math.max(t0, this.silenceEndedAt);
    else {
      let best = -Infinity;
      for (let i = this.rows.length - 1; i > 0 && this.rows[i].t > t - D.onsetLookbackSec; i--) {
        const rise = this.rows[i].level - this.rows[i - 1].level + (this.rows[i].low - this.rows[i - 1].low);
        if (rise > best) { best = rise; at = this.rows[i].t; }
      }
    }
    const raw = at;
    if (grid && grid.beatSec > 0) {
      const k = Math.round((raw - grid.phaseSec) / grid.beatSec);
      const beat = grid.phaseSec + k * grid.beatSec;
      if (Math.abs(beat - raw) <= D.snapSec) at = beat;
    }
    this.dropAt = at;
    this.dropStrength = strength;
    this.dropKind = kind;
    this.dropSeq++;
    this.lastDropT = t;
    this.build = this.buildRaw = 0;
    this.buildSince = null;
    this.buildPeak = 0;
    this.risingSince = null;
    this.baseBright = this.baseHits = NaN; // the drop is a new passage: new baselines
  }

  private measureBuild(t: number, beatSec: number): number {
    const B = MUSIC_EVENTS.BUILD;
    const win = Math.min(B.windowSec[1], Math.max(B.windowSec[0], B.windowBeats * beatSec));
    const from = t - win;
    if (this.rows.length === 0 || this.rows[0].t > from + 0.2) return 0; // not enough history
    const SEG = 8;
    // per segment: MEDIAN of level and high-band share (the bed between the drum hits — a mean
    // in dB is pinned by the kicks), mean of the low band, hit count
    const brightV: number[][] = Array.from({ length: SEG }, () => []);
    const levelV: number[][] = Array.from({ length: SEG }, () => []);
    const low = new Array<number>(SEG).fill(0);
    const hits = new Array<number>(SEG).fill(0);
    for (const r of this.rows) {
      if (r.t < from) continue;
      const s = Math.min(SEG - 1, Math.floor(((r.t - from) / win) * SEG));
      if (r.hit) hits[s]++;
      if (!r.audible) continue;
      brightV[s].push(r.bright); levelV[s].push(r.level); low[s] += r.low;
    }
    const bright: number[] = [];
    const level: number[] = [];
    for (let s = 0; s < SEG; s++) {
      const n = brightV[s].length;
      if (n < 3) return 0; // a hole (silence) in the window: nothing to fit
      bright.push(percentile(brightV[s], 0.5)); level.push(percentile(levelV[s], 0.5)); low[s] /= n;
    }
    // a high band that is not really there (solo piano: −60 … −80 dB) only wanders: floor it
    for (let s = 0; s < SEG; s++) bright[s] = Math.max(bright[s], B.brightFloorDb);
    const tb = trend(bright, B.stepDb);
    const tl = trend(level, B.stepDb);
    // gradual: one step carrying most of the change is a section change, not a rise
    const gradual = (x: { biggestStep: number }) => 1 - ramp(x.biggestStep, B.stepShare);
    const riser = ramp(tb.rise, B.riserDb) * ramp(tb.monotone, B.monotone) * gradual(tb);
    const cresc = ramp(tl.rise, B.crescDb) * ramp(tl.monotone, B.monotone) * gradual(tl);
    const segSec = win / SEG;
    const rateEnd = (hits[6] + hits[7]) / (2 * segSec);
    const rateMid = (hits[4] + hits[5]) / (2 * segSec);
    const rateStart = (hits[0] + hits[1] + hits[2] + hits[3]) / (4 * segSec);
    // acceleration of a pulse that was already there (hits appearing from nothing = an entry)
    // … and progressive (start < middle < end): a one-beat hat roll in a trap beat is not a build
    const roll = rateEnd >= B.rollMinRate && rateStart >= B.rollFromRate && rateMid >= B.rollStep * rateStart && rateEnd >= B.rollStep * rateMid
      ? ramp(rateEnd / rateStart, B.rollRatio) : 0;
    const lowNow = (low[4] + low[5] + low[6] + low[7]) / 4;
    const other = Math.max(riser, roll, cresc);
    // only where the song has a bass to lose
    const bassGone = this.bodyLow >= this.body - B.bassPresentDb ? ramp(this.bodyLow - lowNow, B.bassOutDb) : 0;
    const bassOut = other >= B.bassOutNeeds ? bassGone : 0;
    // a dense roll over a bed whose bass has left (the snare-roll breakdown), against the song before it
    const dense = rateEnd >= B.rollMinRate && !Number.isNaN(this.baseHits) ? ramp(rateEnd / Math.max(1, this.baseHits), B.rollRatio) : 0;
    const rollBed = Math.min(dense, clamp01(2 * bassGone));
    this.buildTerms = { riser, roll, cresc, bassOut, rollBed };
    const W = B.weights;
    // noisy-OR: every cue alone is a (weaker) build, together they approach 1
    const rising = 1 - (1 - W.riser * riser) * (1 - W.roll * roll) * (1 - W.cresc * cresc) * (1 - W.bassOut * bassOut) * (1 - W.rollBed * rollBed);

    // baselines of the song outside builds
    const brightNow = (bright[6] + bright[7]) / 2;
    const inBuild = this.buildPeak > 0;
    if (Number.isNaN(this.baseBright)) { this.baseBright = (bright[0] + bright[1]) / 2; this.baseHits = rateStart; }
    else if (!inBuild && rising < B.floor) {
      const k = 1 - Math.exp(-B.everySec / B.baselineSec);
      this.baseBright += (brightNow - this.baseBright) * k;
      this.baseHits += (rateEnd - this.baseHits) * k;
    }
    // rising evidence counts once it has lasted (a blip is not a build)
    if (rising >= B.floor) { if (this.risingSince === null) this.risingSince = t; } else this.risingSince = null;
    if (this.risingSince !== null && t - this.risingSince >= B.sustainShare * win) { this.buildPeak = Math.max(this.buildPeak, rising); this.buildTrendAt = t; }
    if (this.buildPeak === 0) return 0;
    const up = Math.max(ramp(brightNow - this.baseBright, B.brightHoldDb), bassGone, ramp(rateEnd / Math.max(1, this.baseHits), B.rollRatio));
    const age = (t - this.buildTrendAt) / win;
    const held = this.buildPeak * up * clamp01(1.5 - age);
    const raw = Math.max(this.buildTrendAt === t ? rising : 0, held);
    if (raw < B.floor) this.buildPeak = 0;
    return raw;
  }
}
