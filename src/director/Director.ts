// Director — runs every frame. Takes the plan, the song position and the live beat / audio
// data and decides what is on screen; every layer receives the same DirectorFrame.
//
// Design rule: the frame is DERIVED FROM THE SONG TIME, not from accumulated events.
//   • which line is up, word entrance / exit progress, breaths, hero flash and the scripted
//     part of trauma are pure functions of (plan, song time, beat length)
//     → seeking backwards rebuilds the exact picture, pausing freezes it.
//   • the only state kept between frames: the previous time (for dt / jump detection), live
//     trauma added through addTrauma() (decays with song time, cleared on a jump), runtime
//     big-move claims, the per-line hero cache (see resolveHero), the camera style latch and
//     the answer to the last live drop (package 2B, cleared on a jump) and the payoff tracker
//     (package 3, ./payoff.ts: decisions per planned candidate; live evidence cleared on a jump).
//   • camera cues (frame.camera) come from ./cameraCues.ts: a schedule that is a pure function
//     of (plan, beat length, camera style, resolved heroes), sampled at the song time. The
//     style follows input.mood until the mood locks (confidence ≥ 0.7), then stays for the
//     song, so the camera language does not flip mid-song.
//
//   • vocal styles (Stage 3b, DirectorWord.vocal / vocalProgress / unitIndex): the static
//     detection of src/plan/vocal.ts, re-run per line with the live beat length (memoised per
//     line; the camera schedule uses the same result), then refined with live audio:
//       – hold check: while a held / melisma word — or a hold candidate (normal word of ≤ 2
//         syllables lasting ≥ 1 beat and ≥ 0.5 s) — is sung, RMS and onsets are collected.
//         Once 60 % of the word has played: RMS stayed ≥ 75 % of its level at the word's start
//         (and ≥ 60 % of the song's running level) with no new onset → strength +0.3, and a
//         candidate becomes `held` (0.45); the same with at most one onset per beat → +0.15;
//         RMS fell below 40 % of the start level → strength × 0.6 (the "hold" is silence).
//       – shout check: a short normal word (≤ 2 syllables, ≤ 1.5 beats) that is the line's hero
//         or last word, with an onset of strength ≥ 0.7 and RMS ≥ 1.3 × the running level
//         within −30…+120 ms of its start → `shout` (0.5–1), plus a trauma kick and a focused
//         zoom-punch cue (reason 'shout'). A statically detected shout is strengthened (+0.2).
//     The verdicts are cached per line:word for the rest of the song (like the heroes), so a
//     seek back shows the same picture; a jump only drops the measurement in progress. The
//     camera schedule itself stays a pure function of the static detection; live hold verdicts
//     only change the text treatment (a late camera push into the word read as a snap).
//   • DirectorLine.cameraMode is the schedule's mode in effect (plan mode after the downgrade
//     for the live camera style / budget — see src/plan/cameraMode.ts).
//
//   • line-to-line transitions (Stage 6D, PlanLine.transitionIn): inside the window of
//     timeline.transitionSpan() both lines are in frame.lines (out-line first, phase 'exit',
//     exitProgress = window progress; in-line with its words). Outside windows nothing overlaps,
//     and across a breath only `acrossBreath` transitions (world turn) run, without overlap.
//     World turns accumulate: frame.worldRoll is the camera's roll now (the turn in progress
//     eased), DirectorLine.worldRoll the world a line is set in. All pure in song time.
//   • musical events (package 2B, frame.music — see ./musicState.ts for the reaction table):
//     instrumental windows are pure in (plan, tempo, song time). Build / silence / drop are LIVE
//     (input.music): they cannot be rebuilt after a seek, so a jump drops the last drop and holds
//     the silence back until the detector has reported none; paused playback reports neither
//     build nor silence. Scripted events (demo, `&music=`) are pure in song time and pass as is.
//     The reactions themselves are pure in (frame.music, song time): build → push-in cue +
//     trauma floor, silence → the camera clock stops + no shake, drop → kick + flash + a crash
//     zoom (when the budget / arc / style allow a big move, decided once per drop) or a punch.
//
//   • director moments (package 11C, ./moments.ts): TWO clocks. `songTime` (t) is the music;
//     `frame.time` (p) is the PICTURE — the same value except in a freeze frame (sudden silence:
//     it slows to a stop, then catches up; at once on a hit, and by the next sung word at the
//     latest). What is drawn (lines, words, world turns, camera cues, beat phase) is built at p;
//     what answers the music (events, payoffs, flashes, kicks, blackout) at t. Blackouts, the
//     single light and the title drop come from the camera schedule (pure in the plan). A blackout's
//     reopen is committed to the flash governor; no white flash hits in the dark or right after it.
//   • camera languages: `still` (style.locked) never moves — no cues, no answer to drops /
//     payoffs / builds / shouts, trauma × traumaScale; the single-light block is locked off too.
//
// Inputs must be on the SONG timeline: `songTime` from songTimeAt() (LRC offset applied) and
// the beat grid converted with gridToSongTime() (src/core/timing/wordTiming.ts).
import type {
  AudioFrame, BeatGrid, BeatState, BigMoveState, CameraCueState, DirectorFrame, DirectorLine, DirectorTransition, DirectorWord, EntranceTiming,
  LyricLine, LyricWord, MotionChoice, MusicEventState, Plan, PlanLine, SongMood, VocalInfo,
} from '../core/types';
import { countSyllables } from '../core/timing/syllables';
import { rescoreHeroWithBeat } from '../plan/hero';
import { shotPlan } from './shots';
import { isArcStage, songArc } from '../plan/arc';
import { getMotionOverrides } from '../debug/overrides';
import { isStopword, normalizeWord } from '../plan/stopwords';
import { detectLineVocals, isHoldStyle, stretchVowel, vocalClock } from '../plan/vocal';
import { BIG_MOVE_COOLDOWN_BEATS, BigMoveBudget, type BigMoveClaim } from './bigMoves';
import { MOMENTS, NO_MOMENTS, PictureClock, blackoutAt, lightAt, resumeOnset, titleDropAt } from './moments';
import {
  buildCameraSchedule, cameraCuesAt, cameraStyleById, cameraStyleFor, forcedLanguage, shoutKick, type BeatClock, type CameraSchedule, type CameraStyle,
} from './cameraCues';
import {
  FALLBACK_BEAT_SEC, WORD_LEAD_SEC, entranceSeconds, lineHoldBeats, lineTimeline, transitionSpan,
  wordClockAt, type TransitionSpan,
} from './timeline';
import { lineReadLeads, type LineReadLeads } from './readLead';
import { transitionReadableAt } from '../layers/text/transitions/readable';
import {
  MUSIC_REACTION, buildPushCue, buildTrauma, debugMusicAt, dropCue, dropKick, instrumentalAt, instrumentalWindows,
  type DropReaction, type InstrumentalWindow, type SongMusicEvents,
} from './musicState';
import { PAYOFF, PayoffTracker, payoffHitSec, payoffKick } from './payoff';
import { PartsTracker, singingAt } from '../core/audio/parts';
import { Trauma, shakeAt } from './trauma';
import { FLASH_LIMIT, FlashGovernor } from './flashGovernor';
import { motionScale, planStyle } from '../plan/profile';

export interface DirectorInput {
  /** seconds, LRC offset applied */
  songTime: number;
  playing: boolean;
  /** beat grid on the song timeline (gridToSongTime), or null */
  grid: BeatGrid | null;
  audio: AudioFrame | null;
  /** song identity (MoodEstimator.update()); passed through as frame.mood and picks the camera language */
  mood?: SongMood | null;
  /**
   * Package 2B: musical events on the song timeline — live (AudioEngine.getMusicEvents() moved by
   * main.ts) or scripted (demo). Absent / null: only the plan's instrumental windows are reported.
   */
  music?: SongMusicEvents | null;
  /**
   * Package 3: false while the lyric timing cannot be trusted (the LRC offset is being changed,
   * …) → no payoff moments. Absent = trusted.
   */
  lyricsTrusted?: boolean;
  /**
   * Package 6A comfort settings. `calm` 0..1 is the EASED calm-mode level (main.ts eases the
   * toggle over ~0.6 s so switching never pops); `flashLimit` gates every flash through the
   * flash governor (WCAG 2.3.1). Absent = calm 0, limiter on.
   */
  comfort?: { calm: number; flashLimit: boolean };
}

/**
 * Package 6A — calm mode, frame part: how much of each camera move survives at full calm (the
 * plan part — no big moves, soft transitions — comes from the calm plan). Moves not listed keep
 * 1 (slow, gentle: push-in, pull-back, arc, drift, boom, rack focus and the focus moves).
 */
export const CALM_CAMERA: Partial<Record<CameraCueState['id'], number>> = {
  'crash-zoom': 0, 'whip-pan': 0, roll: 0, 'dolly-zoom': 0, 'step-zoom': 0, 'dutch-in': 0,
  'zoom-punch': 0.12, handheld: 0.35,
  // package 11C: no lens cranks, bulges or whole-world turns; the long take only floats
  'snap-zoom': 0, 'fisheye-push': 0, carousel: 0, overhead: 0, 'wide-reveal': 0.4, 'split-diopter': 0.5, oner: 0.5,
};

export interface DirectorOptions {
  /**
   * grid is used when its confidence reaches this (and until it falls under BEAT_UNLOCK_RATIO
   * of it). Default 0.35: in the 10-song test beat-less songs sat at 0.25–0.5 with a jumping
   * tempo (now scaled down by the estimator's agreement factor), clear beats at ≥ 0.7.
   */
  minBeatConfidence?: number;
  /** which entrance ids are "big moves" (pass the text registry's lookup). Default: none. */
  isBigEntrance?: (id: string) => boolean;
  /** trauma lost per second. Default 1.6. */
  traumaDecayPerSec?: number;
  /** shake noise frequency, Hz. Default 14. */
  shakeFrequency?: number;
  /** force a camera style instead of deriving it from the mood (debug panel / tests) */
  cameraStyle?: CameraStyle;
  /** mood confidence at which the camera style is latched for the song. Default 0.7. */
  styleLockConfidence?: number;
  /** package 6A: flash governor (main.ts passes the shared `liveFlash`); default: an own instance */
  flash?: FlashGovernor;
}

/** A song-time step larger than this (or negative) is a seek, not playback. */
const JUMP_SEC = 0.5;
/** hero flash length, seconds */
export const FLASH_SEC = 0.12;

/** Trauma kick of a hero hit for a line intensity (verse ≈ 0.15, chorus ≈ 0.4, last chorus 0.6). */
export function heroKick(intensity: number): number {
  return 0.6 * Math.max(0, Math.min(1, intensity)) ** 1.5;
}

/** live vocal refinement thresholds (see the file header) */
export const LIVE_VOCAL = {
  decideAt: 0.6, minCovered: 0.45, startWindowSec: 0.15, onsetGraceSec: 0.2,
  sustainRatio: 0.75, songRatio: 0.6, fadeRatio: 0.4,
  confirmStrong: 0.3, confirmWeak: 0.15, fadeFactor: 0.6, promoteStrength: 0.45,
  candidateBeats: 1, candidateSec: 0.5,
  shoutBefore: 0.03, shoutAfter: 0.12, shoutOnset: 0.7, shoutRmsRatio: 1.3, shoutMaxBeats: 1.5, shoutCueSec: 0.3,
  /** seconds of the running RMS level (EMA) */
  levelSec: 4,
  /** below this RMS nothing is judged */
  floor: 0.02,
} as const;

interface LiveVerdict {
  /** added to a static hold's strength */
  holdAdd?: number;
  /** multiplies a static hold's strength */
  holdMul?: number;
  /** a normal word confirmed as held */
  promote?: boolean;
  /** song time of the promotion verdict */
  promoteAt?: number;
  /** live shout strength */
  shout?: number;
}

interface HoldMeasure {
  key: string; covered: number; rmsSum: number; startSum: number; startCovered: number; onsets: number; lastOnsetAt: number; done: boolean;
}

interface ShoutMeasure { key: string; peakOnset: number; peakRms: number; done: boolean }

/** a locked grid stays locked until its confidence falls under this share of the lock threshold */
export const BEAT_UNLOCK_RATIO = 0.6;

const EMPTY_BEAT: BeatState = {
  bpm: null, beatSec: FALLBACK_BEAT_SEC, confidence: 0, locked: false, phase: 0, index: 0, pulse: 0,
};

export class Director {
  private plan: Plan | null = null;
  /** indices of lines that have words, ascending */
  private textLines: number[] = [];
  private heroCache = new Map<number, number>();
  private lastTime: number | null = null;
  private liveTrauma: Trauma;
  private budget = new BigMoveBudget();
  private lastFrame: DirectorFrame | null = null;
  private lastBlock = -1;
  private forcedStyle: CameraStyle | null;
  private latchedStyle: CameraStyle | null = null;
  private styleLock: number;
  private schedule: CameraSchedule | null = null;
  private scheduleKey = '';
  /** static vocal styles per line for the words / beat length they were detected with */
  private vocalCache = new Map<number, { words: readonly LyricWord[]; beatSec: number; vocals: (VocalInfo | null)[] }>();
  /** readability leads per text line (readLead.ts), memoised on (words, beat length, hero, previous line) */
  private readCache = new Map<number, { pl: string; words: readonly LyricWord[]; prev: readonly LyricWord[] | null; beatSec: number; hero: number; leads: LineReadLeads }>();
  /** position of a lyric line in textLines */
  private posOf = new Map<number, number>();
  /** live verdicts per `line:word`, kept for the song */
  private liveVocal = new Map<string, LiveVerdict>();
  private holdMeasure: HoldMeasure | null = null;
  private shoutMeasure: ShoutMeasure | null = null;
  /** running RMS level of the song (EMA), null until audio arrives */
  private level: number | null = null;
  /** Stage 6D: world roll (radians) a text line (by position in textLines) is set in */
  private rollOfPos: number[] = [];
  /** positions (in textLines) of the lines that come in with a world turn */
  private turnPositions: number[] = [];

  /** package 2B: plan-derived instrumental windows for the tempo they were built with */
  private instr: InstrumentalWindow[] = [];
  private instrKey = '';
  /** live drop sequence number to ignore (the one current at the last seek, or a stale one) */
  private ignoreDropSeq: number | null = null;
  private seenDropSeq: number | null = null;
  /** after a seek: no silence until the detector has reported none */
  private silenceHeld = false;
  /** how the drop at `at` is answered (decided once, when first seen) */
  private dropDecision: { at: number; kind: DropReaction; strength: number; block: number } | null = null;
  /** package 3: the song's payoff moments (src/director/payoff.ts) and the camera answer to the one in progress */
  private payoff = new PayoffTracker();
  /** package 22: kick → background, snare → cuts, bass → light, voice → type */
  private readonly parts = new PartsTracker();
  private payoffDecision: { key: string; kind: DropReaction } | null = null;
  /** package 6A: every flash passes through here (WCAG 2.3.1) */
  readonly flash: FlashGovernor;
  /** the mood the camera style was latched on (re-resolved when the camera pool changes live) */
  private latchedMood: SongMood | null = null;
  /** package 6A: world roll carried across a live plan swap (the new plan's turns start from here) */
  private rollOffset = 0;

  private minConfidence: number;
  private beatLatched = false;
  private isBig: (id: string) => boolean;
  private decay: number;
  private shakeFrequency: number;
  /** package 11C: the picture clock (freeze frame in a sudden silence) and its last value */
  private picture = new PictureClock();
  private lastPicture = 0;

  constructor(options: DirectorOptions = {}) {
    this.minConfidence = options.minBeatConfidence ?? 0.35;
    this.isBig = options.isBigEntrance ?? (() => false);
    this.decay = options.traumaDecayPerSec ?? 1.6;
    this.shakeFrequency = options.shakeFrequency ?? 14;
    this.liveTrauma = new Trauma(this.decay);
    this.forcedStyle = options.cameraStyle ?? null;
    this.styleLock = options.styleLockConfidence ?? 0.7;
    this.flash = options.flash ?? new FlashGovernor();
  }

  /**
   * New song / new plan (null = nothing to show). Clears all per-song state.
   *
   * Package 6A `{ live: true }`: the SAME song re-planned under another style profile / calm
   * mode. The song's live state stays — resolved heroes, live vocal verdicts, the running level,
   * the beat latch, payoff decisions and what they learned, big-move claims, the drop answer,
   * the song clock (no jump) — and the world keeps its current roll (the new plan's world turns
   * continue from it). The camera schedule is rebuilt (new style pool / motion level).
   */
  setPlan(plan: Plan | null, opts: { live?: boolean } = {}): void {
    const live = !!opts.live && !!plan && !!this.plan && plan.lyrics === this.plan.lyrics;
    if (live) {
      const beatSec = this.lastFrame?.beat.beatSec ?? FALLBACK_BEAT_SEC;
      const t = this.lastTime ?? 0;
      const before = this.worldRollAt(t, beatSec).roll;
      this.rollOffset = 0;
      this.assignPlan(plan!);
      this.rollOffset = before - this.worldRollAt(t, beatSec).roll;
      this.assignPlan(plan!);
      this.budget.scale = motionScale(planStyle(plan)).budget;
      this.schedule = null;
      this.scheduleKey = '';
      this.instrKey = '';
      this.payoff.swapPlan(plan);
      // the camera language re-resolves under the new pool from the mood it latched on
      if (this.latchedStyle && this.latchedMood) this.latchedStyle = cameraStyleFor(this.latchedMood, planStyle(plan).profile.camera, plan!.seed, plan!.styleKit);
      return;
    }
    this.rollOffset = 0;
    this.assignPlan(plan);
    this.budget.scale = motionScale(planStyle(plan)).budget;
    this.flash.reset();
    this.parts.reset();
    this.latchedMood = null;
    this.heroCache.clear();
    this.lastTime = null;
    this.liveTrauma.reset();
    this.budget.reset();
    this.lastFrame = null;
    this.lastBlock = -1;
    this.latchedStyle = null;
    this.schedule = null;
    this.scheduleKey = '';
    this.vocalCache.clear();
    this.readCache.clear();
    this.liveVocal.clear();
    this.holdMeasure = null;
    this.shoutMeasure = null;
    this.level = null;
    this.beatLatched = false;
    this.instr = [];
    this.instrKey = '';
    this.ignoreDropSeq = this.seenDropSeq = null;
    this.silenceHeld = false;
    this.dropDecision = null;
    this.payoff.setPlan(plan);
    this.payoffDecision = null;
    this.picture.reset();
  }

  /** plan + its text lines and the world roll each line is set in (offset: carried over a live swap) */
  private assignPlan(plan: Plan | null): void {
    this.plan = plan;
    this.textLines = [];
    if (plan) plan.lyrics.lines.forEach((l, i) => { if (l.words.length > 0 && plan.lines[i]) this.textLines.push(i); });
    this.posOf = new Map(this.textLines.map((idx, pos) => [idx, pos]));
    this.readCache.clear();
    this.rollOfPos = [];
    this.turnPositions = [];
    let roll = this.rollOffset;
    this.textLines.forEach((idx, pos) => {
      const deg = pos > 0 ? plan!.lines[idx].transitionIn?.turnDeg ?? 0 : 0;
      if (deg) { roll += (deg * Math.PI) / 180; this.turnPositions.push(pos); }
      this.rollOfPos.push(roll);
    });
  }

  /** Package 3: the payoff tracker (candidates, decisions — debug panel, tests). */
  getPayoffs(): PayoffTracker {
    return this.payoff;
  }

  /**
   * Static vocal styles of a line's words at a beat length (src/plan/vocal.ts), memoised until
   * the words are re-quantized or the tempo changes. Pure in (words, beatSec).
   */
  lineVocals(lineIndex: number, beatSec: number): (VocalInfo | null)[] {
    const plan = this.plan;
    const line = plan?.lyrics.lines[lineIndex];
    if (!plan || !line) return [];
    const hit = this.vocalCache.get(lineIndex);
    if (hit && hit.words === line.words && hit.beatSec === beatSec) return hit.vocals;
    const vocals = detectLineVocals(line, { beatSec, wordSynced: plan.lyrics.wordSynced });
    this.vocalCache.set(lineIndex, { words: line.words, beatSec, vocals });
    return vocals;
  }

  /** Force a camera style (null = back to the mood-derived one). */
  setCameraStyle(style: CameraStyle | null): void {
    this.forcedStyle = style;
  }

  /** Camera style in use (forced, latched or derived from the last mood). */
  cameraStyle(mood: SongMood | null = this.lastFrame?.mood ?? null): CameraStyle {
    if (this.forcedStyle) return this.forcedStyle;
    const language = forcedLanguage(getMotionOverrides().cam); // debug `&cam=still|oner|ballad|…`
    if (language) return cameraStyleById(language);
    if (this.latchedStyle) return this.latchedStyle;
    // package 6A: the profile's camera pool narrows the language (the mood still picks inside it)
    // (package 11C: the kit turns it into `still` / `oner` only once the mood has settled — one switch)
    const settled = !!mood && (!!mood.locked || mood.confidence >= this.styleLock);
    const style = cameraStyleFor(mood, planStyle(this.plan).profile.camera, this.plan?.seed ?? 0, settled ? this.plan?.styleKit : null);
    if (settled) { this.latchedStyle = style; this.latchedMood = mood; }
    return style;
  }

  /** The song's line-based camera cues for the current tempo / style (debug panel, tests). */
  getCameraSchedule(): CameraSchedule | null {
    return this.schedule;
  }

  getPlan(): Plan | null {
    return this.plan;
  }

  /** Add live trauma (e.g. a strong onset). Scripted hero hits are added automatically. */
  addTrauma(amount: number): void {
    this.liveTrauma.add(amount);
  }

  /**
   * A layer asks for a big move starting now (camera crash zoom, world turn…). Granted only
   * when the section block has budget left, nobody else is mid-move and the cooldown passed.
   */
  requestBigMove(owner: string, durationSec: number): boolean {
    const f = this.lastFrame;
    if (!f || this.lastBlock < 0) return false;
    return this.budget.request(owner, f.songTime ?? f.time, durationSec, this.lastBlock, f.bigMove);
  }

  /**
   * Hero word of a line including the live "on beat" bonus (CLAUDE.md §4). Resolved the first
   * time the line is needed (as the upcoming line) with the grid known at that moment, then
   * cached for the rest of the song: the hero never changes while the line is on screen and a
   * seek back shows the same hero. Without a locked grid this is the plan's static hero.
   */
  resolveHero(lineIndex: number, grid: BeatGrid | null): number {
    const cached = this.heroCache.get(lineIndex);
    if (cached !== undefined) return cached;
    const plan = this.plan;
    const pl = plan?.lines[lineIndex];
    if (!plan || !pl) return -1;
    const hero = rescoreHeroWithBeat(pl.heroScores, plan.lyrics.lines[lineIndex].words, grid);
    this.heroCache.set(lineIndex, hero);
    return hero;
  }

  update(input: DirectorInput): DirectorFrame {
    const t = input.songTime;
    const rawDt = this.lastTime === null ? 0 : t - this.lastTime;
    const jumped = this.lastTime === null || rawDt < -1e-4 || rawDt > JUMP_SEC;
    const dt = jumped ? 0 : Math.max(0, rawDt);
    this.lastTime = t;
    const plan0 = this.plan;

    let beat = this.beatState(t, input.grid);
    const grid = beat.locked ? input.grid : null;
    // package 6A: the flash governor's window follows the song clock (cleared on a jump)
    this.flash.enabled = input.comfort?.flashLimit ?? true;
    this.flash.begin(t, jumped);

    if (jumped) {
      this.liveTrauma.reset();
      this.budget.rewindTo(t);
      this.holdMeasure = null;
      this.shoutMeasure = null;
    } else {
      this.liveTrauma.update(dt);
    }

    // package 2B: what the music is doing (live / scripted) + the plan's instrumental windows
    const music = this.musicState(input, t, jumped, beat);
    const style = this.cameraStyle(input.mood ?? null);
    // memoised: built here so the lines know the holds and the flashes know the blackouts
    const holds = this.cameraSchedule(beat.beatSec, beat.locked, style).holds;

    // package 11C: the picture clock (freeze frame). `p` is what is drawn, `t` is the music.
    const hit = music.dropAt !== null && t >= music.dropAt && t - music.dropAt < 0.3;
    const resumeBy = music.silenceAt !== null && plan0 ? resumeOnset(plan0.lyrics.lines, this.textLines, music.silenceAt) : null;
    const pic = this.picture.update(t, music.silence, music.silenceAt, jumped, resumeBy, hit);
    const p = pic.time;
    const pdt = jumped ? 0 : Math.max(0, Math.min(p - this.lastPicture, Math.max(dt, 0.1)));
    this.lastPicture = p;
    if (p !== t) beat = this.beatState(p, input.grid);

    const frame: DirectorFrame = {
      time: p, dt: pdt, songTime: t, frozen: pic.frozen, playing: input.playing, jumped, beat, audio: input.audio,
      section: null, activeLineIndex: -1, lines: [], upcoming: null, breath: true,
      trauma: 0, shake: { x: 0, y: 0, rot: 0 }, flash: 0,
      bigMove: { remaining: 0, owner: null, cooldownUntil: -Infinity },
      camera: [], mood: input.mood ?? null, music, cameraLanguage: style.id,
      parts: { ...this.parts.update({
        dt: pdt, jumped, playing: input.playing, beat, audio: input.audio,
        singing: !!plan0 && singingAt(plan0.lyrics.lines, this.textLines, t),
      }) },
    };

    const plan = this.plan;
    let scripted = 0;
    let block = -1;
    const planned: BigMoveClaim[] = [];
    if (plan && this.textLines.length > 0) {
      const lines = plan.lyrics.lines;
      // last text line whose first word has started to appear
      let lo = 0;
      let hi = this.textLines.length - 1;
      let pos = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (this.lineAppear(this.textLines[mid], beat.beatSec) <= p) { pos = mid; lo = mid + 1; } else hi = mid - 1;
      }
      const curIdx = pos >= 0 ? this.textLines[pos] : -1;
      const nextIdx = pos + 1 < this.textLines.length ? this.textLines[pos + 1] : -1;

      if (nextIdx >= 0) frame.upcoming = { lineIndex: nextIdx, heroWordIndex: this.resolveHero(nextIdx, grid), worldRoll: this.rollOfPos[pos + 1] };

      // Stage 6D: transition windows into the next line / into the current one
      const spanN = nextIdx >= 0 ? this.spanInto(pos + 1, beat.beatSec) : null;
      const spanC = pos >= 1 ? this.spanInto(pos, beat.beatSec) : null;
      let pair: { outPos: number; inPos: number; span: TransitionSpan } | null = null;
      if (pos >= 0 && spanN?.overlap && p >= spanN.start) pair = { outPos: pos, inPos: pos + 1, span: spanN };
      else if (spanC?.overlap && p < spanC.end) pair = { outPos: pos - 1, inPos: pos, span: spanC };

      if (pair) {
        const outIdx = this.textLines[pair.outPos];
        const inIdx = this.textLines[pair.inPos];
        const inPl = plan.lines[inIdx];
        const tr = this.transitionState(inPl, pair.span, p, 'in', outIdx);
        const dlo = this.buildLine(lines[outIdx], plan.lines[outIdx], this.resolveHero(outIdx, grid), p, beat.beatSec);
        dlo.phase = 'exit';
        dlo.exitProgress = tr.progress;
        dlo.transition = { ...tr, role: 'out', partner: inIdx };
        dlo.worldRoll = this.rollOfPos[pair.outPos];
        const inHero = this.resolveHero(inIdx, grid);
        const inLine = lines[inIdx];
        if (input.playing && !jumped && dt > 0 && input.audio && p >= this.lineAppear(inIdx, beat.beatSec)) this.listen(inIdx, inLine, inHero, t, dt, beat.beatSec, input.audio);
        const dli = this.buildLine(inLine, inPl, inHero, p, beat.beatSec, tr.ownsEntrance ? pair.span.start : null);
        dli.transition = tr;
        this.keepMatched(dli, inPl, pair.span, p);
        dli.worldRoll = this.rollOfPos[pair.inPos];
        frame.lines.push(dlo, dli);
        frame.breath = false;
        frame.activeLineIndex = p >= this.lineAppear(inIdx, beat.beatSec) ? inIdx : -1;
        frame.section = inPl.section;
        block = inPl.blockIndex;
        if (pair.inPos === pos + 1) {
          const after = pos + 2 < this.textLines.length ? this.textLines[pos + 2] : -1;
          frame.upcoming = after >= 0 ? { lineIndex: after, heroWordIndex: this.resolveHero(after, grid), worldRoll: this.rollOfPos[pos + 2] } : null;
        }
        scripted = Math.max(this.heroHit(dli, inPl, inHero, t, frame), this.transitionKick(inPl, pair.span, t));
      } else if (curIdx >= 0) {
        const line = lines[curIdx];
        const pl = plan.lines[curIdx];
        const tl = lineTimeline(line, nextIdx >= 0 ? lines[nextIdx] : null, beat.beatSec, holds.get(curIdx) ?? lineHoldBeats(pl, line), {
          line: this.lineLead(curIdx, beat.beatSec), next: nextIdx >= 0 ? this.lineLead(nextIdx, beat.beatSec) : undefined,
        });
        if (p < tl.exitEnd) {
          const hero = this.resolveHero(curIdx, grid);
          if (input.playing && !jumped && dt > 0 && input.audio) this.listen(curIdx, line, hero, t, dt, beat.beatSec, input.audio);
          // a line handing over through a transition does not exit on its own
          const exiting = p >= tl.exitStart && !spanN?.overlap;
          const exitSpan = tl.exitEnd - tl.exitStart;
          // across a breath (world turn) the transition only brings the in-line
          const across = spanC && !spanC.overlap && p >= spanC.start && p < spanC.end ? spanC : null;
          const dl = this.buildLine(line, pl, hero, p, beat.beatSec, across && pl.transitionIn?.ownsEntrance ? across.start : null);
          dl.phase = exiting ? 'exit' : 'in';
          dl.exitProgress = exiting ? (exitSpan > 0 ? Math.min(1, (p - tl.exitStart) / exitSpan) : 1) : 0;
          dl.worldRoll = this.rollOfPos[pos];
          if (across) dl.transition = this.transitionState(pl, across, p, 'in', -1);
          if (spanC?.overlap) this.keepMatched(dl, pl, spanC, p);
          frame.lines.push(dl);
          frame.breath = false;
          frame.activeLineIndex = exiting ? -1 : curIdx;
          frame.section = pl.section;
          block = pl.blockIndex;
          scripted = Math.max(this.heroHit(dl, pl, hero, t, frame), across ? this.transitionKick(pl, across, t) : 0);
        }
      }
      if (frame.section === null) {
        const ref = nextIdx >= 0 ? nextIdx : curIdx;
        if (ref >= 0) { frame.section = plan.lines[ref].section; block = plan.lines[ref].blockIndex; }
      }
      // package 12A: the column of lines set down before a chorus, gone on the chorus' first word
      if (curIdx >= 0) frame.docked = this.dockedAt(pos, p, t, beat.beatSec, grid);
      const wr = this.worldRollAt(p, beat.beatSec);
      if (wr.roll !== 0 || wr.turn !== undefined) frame.worldRoll = wr.roll;
      if (wr.turn !== undefined) frame.worldTurn = wr.turn;

      // big text moves of this block that have started (budget bookkeeping)
      if (block >= 0) {
        for (let k = Math.min(pos + 1, this.textLines.length - 1); k >= 0; k--) {
          const pl = plan.lines[this.textLines[k]];
          if (pl.blockIndex !== block) { if (k > pos) continue; break; }
          if (pl.transitionIn?.big) {
            const sp = this.spanInto(k, beat.beatSec);
            if (sp && sp.start <= p) planned.push({ owner: 'text', blockIndex: block, start: sp.start, end: sp.end });
          }
          if (k > pos || !this.isBig(pl.heroEntrance.id)) continue;
          const line = lines[pl.lineIndex];
          const hi = this.resolveHero(pl.lineIndex, grid);
          if (!line.words[hi]) continue;
          const rl = this.leadsOf(pl.lineIndex, beat.beatSec, hi);
          const start = rl.appear[hi];
          if (start <= p) planned.push({ owner: 'text', blockIndex: block, start, end: start + rl.durSec[hi] });
        }
      }
    }

    // package 3: the payoff moment in progress (planned from the lyrics, sized by the audio)
    const payoff = this.payoff.update({
      t, dt, playing: input.playing, jumped, beatSec: beat.beatSec,
      phaseSec: beat.locked && grid && grid.phaseMs !== null ? grid.phaseMs / 1000 : null,
      audio: input.audio, music, ballad: style.id === 'ballad', mode: getMotionOverrides().payoff, lyricsTrusted: input.lyricsTrusted,
    });
    music.payoff = payoff;
    if (jumped) this.payoffDecision = null;

    // camera cues: schedule (memoised) sampled at t; big cues count against the block budget
    const schedule = this.cameraSchedule(beat.beatSec, beat.locked, style);
    const clock: BeatClock | null = beat.locked && grid && grid.bpm && grid.phaseMs !== null
      ? { phaseSec: grid.phaseMs / 1000, beatSec: beat.beatSec, bpm: grid.bpm, backbeat: this.parts.parts.backbeat } : null;
    // sampled at the picture clock: in a sudden silence the camera freezes with everything else
    const cam = cameraCuesAt(schedule, p, clock, this.decay);
    frame.camera = cam.cues;
    // package 11C moments. The blackout runs on the music (its reopen is the cut on the new
    // section's first word); the light and the title drop belong to the picture.
    const moments = schedule.moments;
    const black = blackoutAt(moments, t);
    frame.blackout = black.level;
    // a drop heard in the dark opens the picture: the hit is the cut, wherever the plan put it
    if (black.span && music.dropAt !== null && t >= music.dropAt && music.dropAt >= black.span.start) {
      frame.blackout = black.level = 0;
      this.flash.commit(`blackout-drop:${music.dropAt}`, music.dropAt, MOMENTS.BLACKOUT.delta);
    } else if (black.span) {
      frame.blackoutKind = black.span.kind;
      // the reopen is a full-frame jump that cannot be attenuated: it counts, the others yield
      this.flash.commit(`blackout:${black.span.open}`, black.span.open, black.span.kind === 'beat' ? MOMENTS.BLACKOUT.delta : MOMENTS.BREATH.delta);
    }
    frame.light = lightAt(moments, p);
    frame.titleDrop = titleDropAt(moments, p);
    // `still`, or the single-light section: the camera answers nothing
    const locked = !!style.locked || frame.light !== null;
    for (const dl of frame.lines) {
      // package 12A: the picture cuts back on with its words standing there, nothing fades in
      for (const b of moments.blackouts) {
        if (p < b.start) continue;
        for (const w of dl.words) if (w.appearTime >= b.start && w.appearTime < b.open + WORD_LEAD_SEC && w.visible) w.enterProgress = 1;
      }
      dl.cameraMode = schedule.lines.find((l) => l.lineIndex === dl.lineIndex)?.mode ?? 'static';
      if (getMotionOverrides().shots !== 'off') dl.shot = shotPlan(this.plan, style.id, (input.comfort?.calm ?? 0) > 0.5).get(dl.lineIndex);
      // shouts found live: a short focused punch (the static ones are in the schedule)
      const statics = this.lineVocals(dl.lineIndex, beat.beatSec);
      for (const w of dl.words) {
        // holds confirmed live only strengthen the text treatment: a camera push decided 60 %
        // into the word and released at its end was a sudden in-and-out snap (removed)
        if (locked || w.vocal?.style !== 'shout' || statics[w.index]) continue;
        const start = dl.line.words[w.index].start;
        if (p < start || p >= start + LIVE_VOCAL.shoutCueSec) continue;
        const cue: CameraCueState = {
          id: 'zoom-punch', reason: 'shout', start, duration: LIVE_VOCAL.shoutCueSec,
          progress: (p - start) / LIVE_VOCAL.shoutCueSec, intensity: Math.min(1, schedule.style.follow.snap * (0.6 + 0.4 * w.vocal.strength)),
          sign: 1, seed: dl.plan.variantSeed, big: false,
          focus: { mode: 'word', lineIndex: dl.lineIndex, wordIndex: w.index, since: start, prevWordIndex: -1 },
        };
        frame.camera.push(cue);
      }
    }
    scripted = Math.max(scripted, cam.trauma);
    for (const c of cam.claims) if (c.blockIndex === block) planned.push(c);
    const cooldown = BIG_MOVE_COOLDOWN_BEATS * beat.beatSec;
    const seed = plan?.seed ?? 0;

    this.lastBlock = block;

    // build-up: the camera creeps in with the tension
    if (music.build > 0 && !locked) frame.camera.push(buildPushCue(music.build, music.buildSince ?? t, t, seed));

    // package 3 — payoff. Anticipation: a slow step back (unless a build already creeps in);
    // hit: kick + one flash + crash zoom / focused punch, then stillness (no beat punches) for
    // the hit window; the payoff owns the big-move slot meanwhile (see frame.bigMove below).
    let payoffOwnsDrop = false;
    let payoffOwns = false;
    if (payoff) {
      const P = PAYOFF;
      const hitSec = payoffHitSec(beat.beatSec);
      const key = `${payoff.source}:${payoff.lineIndex}:${payoff.wordIndex}:${payoff.lineIndex < 0 ? payoff.at : ''}`;
      const crashSec = Math.min(MUSIC_REACTION.DROP.crashSec[1], Math.max(MUSIC_REACTION.DROP.crashSec[0], MUSIC_REACTION.DROP.crashBeats * beat.beatSec));
      if (this.payoffDecision?.key !== key && t >= payoff.at - 0.12 * crashSec - 0.05) {
        const pre = this.budget.state(t, frame.section, block, planned, cooldown);
        this.payoffDecision = { key, kind: locked ? 'none' : this.decidePayoff(payoff.at, payoff.strength, pre, schedule, planned, t) };
      }
      const kind = this.payoffDecision?.key === key ? this.payoffDecision.kind : null;
      if (kind) payoff.reaction = kind;
      if (payoff.phase === 'anticipate') {
        if (!locked && music.build <= 0 && !frame.camera.some((c) => c.big)) {
          // 'pull-back' driven so its amount FOLLOWS the anticipation (inverse of its ease-out)
          const e = Math.min(1, Math.max(0, payoff.env));
          frame.camera.push({
            id: 'pull-back', reason: 'payoff', start: payoff.from, duration: Math.max(0.1, payoff.at - payoff.from),
            progress: 0.45 * (1 - Math.cbrt(1 - e)), intensity: P.PULL_BACK[0] + (P.PULL_BACK[1] - P.PULL_BACK[0]) * payoff.strength,
            sign: seed & 1 ? 1 : -1, seed, big: false,
          });
        }
      } else {
        const since = t - payoff.at;
        payoffOwnsDrop = music.dropAt !== null && Math.abs(music.dropAt - payoff.at) <= 0.5;
        scripted = Math.max(scripted, payoffKick(payoff.strength) - this.decay * since);
        // ONE flash: a hero word landing right after the hit keeps its kick but does not flash again
        if (since > FLASH_SEC && since < 2 * hitSec) frame.flash = 0;
        const peak = Math.min(P.FLASH_MAX, payoff.strength);
        if (since < FLASH_SEC) frame.flash = Math.max(frame.flash, Math.max(0, 1 - since / FLASH_SEC) * peak * this.flashGate(`payoff:${payoff.at}`, payoff.at, peak));
        if (since < hitSec) {
          // stillness after the hit: the beat punches wait (the "hold" of a speed ramp)
          frame.camera = frame.camera.filter((c) => !(c.id === 'zoom-punch' && c.reason === 'beat'));
          payoffOwns = true;
        }
      }
      if (kind && kind !== 'none') {
        const cue = dropCue(kind, payoff.at, payoff.strength, beat.beatSec, t, seed);
        if (cue && (payoff.phase !== 'anticipate' || kind === 'crash')) {
          cue.reason = 'payoff';
          if (kind === 'punch' && payoff.lineIndex >= 0) {
            cue.focus = { mode: 'word', lineIndex: payoff.lineIndex, wordIndex: payoff.wordIndex, since: payoff.at, prevWordIndex: -1 };
          }
          frame.camera.push(cue);
        }
      }
    }

    // drop: kick + one flash + a crash zoom / punch (decided once per drop)
    if (payoffOwnsDrop) music.dropReaction = 'none';
    else if (music.dropAt !== null && t >= music.dropAt - 0.2) {
      if (this.dropDecision?.at !== music.dropAt) {
        const pre = this.budget.state(t, frame.section, block, planned, cooldown);
        this.dropDecision = { at: music.dropAt, block, ...this.decideDrop(music.dropAt, music.dropStrength, pre, schedule, planned, t) };
        if (locked) this.dropDecision.kind = 'none';
      }
      const d = this.dropDecision;
      const since = t - d.at;
      if (since >= 0) {
        scripted = Math.max(scripted, dropKick(d.strength) - this.decay * since);
        const peak = Math.min(MUSIC_REACTION.DROP.flashMax, d.strength);
        if (since < FLASH_SEC) frame.flash = Math.max(frame.flash, Math.max(0, 1 - since / FLASH_SEC) * peak * this.flashGate(`drop:${d.at}`, d.at, peak));
      }
      const cue = dropCue(d.kind, d.at, d.strength, beat.beatSec, t, seed);
      if (cue) {
        // the drop's own move replaces the beat punches while it runs
        frame.camera = frame.camera.filter((c) => !(c.id === 'zoom-punch' && c.reason === 'beat'));
        frame.camera.push(cue);
      }
      if (d.kind === 'crash' && d.block === block) {
        const dur = Math.min(MUSIC_REACTION.DROP.crashSec[1], Math.max(MUSIC_REACTION.DROP.crashSec[0], MUSIC_REACTION.DROP.crashBeats * beat.beatSec));
        const start = d.at - 0.12 * dur;
        if (start <= t) planned.push({ owner: 'camera', blockIndex: block, start, end: start + dur });
      }
      music.dropReaction = d.kind;
    }

    frame.bigMove = this.budget.state(t, frame.section, block, planned, cooldown);
    // the payoff takes the "one big thing" slot for its hit window (it costs no block budget);
    // a big camera / text move running then IS the hit and keeps the slot
    if (payoffOwns && frame.bigMove.owner === null) frame.bigMove = { ...frame.bigMove, owner: 'payoff' };
    // build: a trauma floor that rises with the tension; silence: everything holds still
    frame.trauma = Math.max(Math.min(1, scripted + this.liveTrauma.value), buildTrauma(music.build)) * (1 - music.silence);
    // package 11C: the locked-off languages barely shake; nothing flashes in the dark
    frame.trauma *= Math.min(style.traumaScale ?? 1, 1 - (1 - MOMENTS.LIGHT.traumaScale) * (frame.light?.amount ?? 0));
    if (black.level > 0) frame.flash = 0;
    // package 6A calm mode (eased level): no flashes, no shake, violent camera moves fade out
    const calm = Math.min(1, Math.max(0, input.comfort?.calm ?? 0));
    if (calm > 0) {
      frame.flash *= 1 - calm;
      frame.trauma *= 1 - calm;
      frame.blackout *= 1 - calm; // no cut to black (the calm plan has no blackout beats either)
      for (const c of frame.camera) {
        const k = CALM_CAMERA[c.id];
        if (k !== undefined) c.intensity *= 1 - (1 - k) * calm;
      }
    }
    frame.shake = shakeAt(frame.trauma, p, this.shakeFrequency, seed);
    this.lastFrame = frame;
    return frame;
  }

  /** frame.music of this frame: the live / scripted events filtered for seeks and pauses + the instrumental window. */
  private musicState(input: DirectorInput, t: number, jumped: boolean, beat: BeatState): MusicEventState {
    const key = `${beat.locked ? beat.beatSec : 0}|${this.textLines.length}`;
    if (key !== this.instrKey) {
      this.instrKey = key;
      this.instr = instrumentalWindows(this.plan, this.textLines, beat.locked ? beat.beatSec : null);
    }
    const out: MusicEventState = {
      build: 0, dropAt: null, dropStrength: 0, silence: 0, silenceAt: null, instrumental: instrumentalAt(this.instr, t), buildSince: null,
    };
    const src = debugMusicAt(getMotionOverrides().music, t) ?? input.music ?? null;
    if (!src) return out;
    if (src.scripted) {
      if (jumped) this.dropDecision = null;
      out.build = src.build; out.buildSince = src.buildSince ?? null;
      out.silence = src.silence; out.silenceAt = src.silenceAt;
      out.dropAt = src.dropAt; out.dropStrength = src.dropStrength;
      return out;
    }
    // live: nothing survives a seek
    const seq = src.dropSeq ?? null;
    if (jumped) {
      this.ignoreDropSeq = seq;
      this.seenDropSeq = seq;
      this.silenceHeld = true;
      this.dropDecision = null;
    }
    if (src.silence === 0) this.silenceHeld = false;
    if (seq !== this.seenDropSeq) {
      this.seenDropSeq = seq;
      // a drop that is not "now" (clock mapping glitch, long stall): never shown
      if (src.dropAt === null || t - src.dropAt > MUSIC_REACTION.DROP.maxAgeSec || src.dropAt - t > 0.25) this.ignoreDropSeq = seq;
    }
    if (src.dropAt !== null && seq !== this.ignoreDropSeq) { out.dropAt = src.dropAt; out.dropStrength = src.dropStrength; }
    if (input.playing) {
      out.build = src.build; out.buildSince = src.build > 0 ? src.buildSince ?? null : null;
      if (!this.silenceHeld && src.silence > 0) { out.silence = src.silence; out.silenceAt = src.silenceAt; }
    }
    return out;
  }

  /** How a drop is answered with the camera (see the table in ./musicState.ts). */
  private decideDrop(
    dropAt: number, strengthIn: number, pre: BigMoveState, schedule: CameraSchedule, planned: readonly BigMoveClaim[], t: number,
  ): { kind: DropReaction; strength: number } {
    const D = MUSIC_REACTION.DROP;
    const arc = this.plan ? songArc(this.plan, { force: arcOverride() }).atTime(dropAt) : null;
    const modest = schedule.style.id === 'ballad' || arc?.stage === 'open' || arc?.stage === 'resolve';
    const strength = modest ? Math.min(strengthIn, D.modest) : strengthIn;
    // a big camera cue of the schedule at the drop, or a big text move running: that is the hit
    for (const c of schedule.claims) if (c.start - D.nearBigSec <= dropAt && dropAt < c.end) return { kind: 'none', strength };
    for (const c of planned) if (c.start - D.nearBigSec <= dropAt && dropAt < c.end) return { kind: 'none', strength };
    const big = !modest && strength >= D.crashFrom && (!arc || arc.unlocks.has('bigCamera'))
      && pre.remaining > 0 && pre.owner === null && t >= pre.cooldownUntil;
    return { kind: big ? 'crash' : 'punch', strength };
  }

  /**
   * Camera answer to a payoff hit: a crash zoom when it is strong and the song may (not a ballad,
   * the arc unlocks big camera, block budget, free owner, no cooldown), else a punch focused on
   * the word; nothing when a scheduled big camera cue or a big text move is the hit already.
   */
  private decidePayoff(at: number, strength: number, pre: BigMoveState, schedule: CameraSchedule, planned: readonly BigMoveClaim[], t: number): DropReaction {
    const D = MUSIC_REACTION.DROP;
    // … also one that starts right after it (a crash zoom on the line's hero word): the camera hits once
    const ahead = 2 * payoffHitSec(schedule.beatSec);
    for (const c of schedule.claims) if (c.start - Math.max(D.nearBigSec, ahead) <= at && at < c.end) return 'none';
    for (const c of planned) if (c.start - D.nearBigSec <= at && at < c.end) return 'none';
    const arc = this.plan ? songArc(this.plan, { force: arcOverride() }).atTime(at) : null;
    const big = schedule.style.id !== 'ballad' && strength >= PAYOFF.CRASH_FROM && (!arc || arc.unlocks.has('bigCamera'))
      && pre.remaining > 0 && pre.owner === null && t >= pre.cooldownUntil;
    return big ? 'crash' : 'punch';
  }

  /**
   * Readability leads of a text line (readLead.ts) for a hero (default: the resolved one, else the
   * plan's). Memoised; pure in (words, beat length, hero, previous line).
   */
  private leadsOf(idx: number, beatSec: number, hero?: number): LineReadLeads {
    const plan = this.plan!;
    const h = hero ?? this.heroCache.get(idx) ?? plan.lines[idx].heroWordIndex;
    const line = plan.lyrics.lines[idx];
    const pos = this.posOf.get(idx) ?? -1;
    const prev = pos > 0 ? plan.lyrics.lines[this.textLines[pos - 1]] : null;
    const hit = this.readCache.get(idx);
    const pl = this.litPlan(plan.lines[idx]);
    if (hit && hit.pl === pl.entrance.id && hit.words === line.words && hit.beatSec === beatSec && hit.hero === h && hit.prev === (prev?.words ?? null)) return hit.leads;
    const leads = lineReadLeads(line, pl, h, beatSec, prev);
    this.readCache.set(idx, { pl: pl.entrance.id, words: line.words, prev: prev?.words ?? null, beatSec, hero: h, leads });
    return leads;
  }

  /** song time a text line's first word starts to appear (readability lead included) */
  private lineAppear(idx: number, beatSec: number): number {
    return this.leadsOf(idx, beatSec).appear[0];
  }

  /** head start of a text line's first word before it is sung, seconds (readLead.ts; tests, debug) */
  lineLead(idx: number, beatSec: number): number {
    const line = this.plan!.lyrics.lines[idx];
    return line.words[0].start - this.lineAppear(idx, beatSec);
  }

  /**
   * Package 12A: in the single-light section nothing performs: the words just come into the light
   * (`searchlight` for the hero, a plain exposure for the others). Same object outside of it.
   */
  private litPlan(pl: PlanLine): PlanLine {
    const s = this.schedule?.moments.light;
    if (!s || s.blockIndex !== pl.blockIndex || pl.titleDrop) return pl;
    return {
      ...pl, entrance: { ...pl.entrance, id: LIGHT_ENTRANCE.word }, heroEntrance: { ...pl.heroEntrance, id: LIGHT_ENTRANCE.hero, direction: 'right' },
    };
  }

  /** Package 12A match-cut: the shared word came over from the line before, it stands there until (and after) it is sung. */
  private keepMatched(dl: DirectorLine, pl: PlanLine, span: TransitionSpan, p: number): void {
    const m = pl.transitionIn?.match;
    const w = m ? dl.words[m[1]] : undefined;
    if (!w || w.visible && w.enterProgress >= 1) return;
    w.appearTime = Math.min(w.appearTime, span.start);
    w.visible = p >= span.start;
    w.enterProgress = 1;
  }

  /** Package 12A: lines of the current dock group already set down at picture time p. */
  private dockedAt(pos: number, p: number, t: number, beatSec: number, grid: BeatGrid | null): DirectorFrame['docked'] {
    const plan = this.plan!;
    const until = plan.lines[this.textLines[pos]].dock?.until;
    if (until === undefined || t >= (plan.lyrics.lines[until]?.words[0]?.start ?? 0) - WORD_LEAD_SEC || p >= this.lineAppear(until, beatSec)) return undefined;
    const out: NonNullable<DirectorFrame['docked']> = [];
    for (let k = pos; k >= 0; k--) {
      const idx = this.textLines[k];
      const d = plan.lines[idx].dock;
      if (d?.until !== until) break;
      if (d.row === null || k + 1 >= this.textLines.length) continue;
      const next = this.textLines[k + 1];
      const span = this.spanInto(k + 1, beatSec);
      const since = span?.overlap ? span.end : lineTimeline(plan.lyrics.lines[idx], plan.lyrics.lines[next], beatSec, lineHoldBeats(plan.lines[idx], plan.lyrics.lines[idx]), {
        line: this.lineLead(idx, beatSec), next: this.lineLead(next, beatSec),
      }).exitEnd;
      if (p >= since) out.push({ lineIndex: idx, heroWordIndex: this.resolveHero(idx, grid), row: d.row, since, flown: !!span?.overlap });
    }
    return out.length ? out : undefined;
  }

  /** Window of the transition into the text line at `pos` (null: none / not applicable now). */
  private spanInto(pos: number, beatSec: number): TransitionSpan | null {
    const plan = this.plan;
    if (!plan || pos <= 0 || pos >= this.textLines.length) return null;
    const idx = this.textLines[pos];
    const tr = plan.lines[idx].transitionIn;
    if (!tr) return null;
    const prev = this.textLines[pos - 1];
    const next = pos + 1 < this.textLines.length ? this.textLines[pos + 1] : -1;
    const lines = plan.lyrics.lines;
    return transitionSpan(lines[prev], plan.lines[prev], lines[idx], next >= 0 ? lines[next] : null, tr, beatSec, {
      prev: this.lineLead(prev, beatSec), line: this.lineLead(idx, beatSec), next: next >= 0 ? this.lineLead(next, beatSec) : undefined,
      readable: transitionReadableAt(tr.id),
    });
  }

  private transitionState(inPl: PlanLine, span: TransitionSpan, t: number, role: 'in' | 'out', partner: number): DirectorTransition {
    const tr = inPl.transitionIn!;
    const len = span.end - span.start;
    return {
      id: tr.id, role, progress: len > 0 ? Math.min(1, Math.max(0, (t - span.start) / len)) : 1, start: span.start, end: span.end,
      direction: tr.direction, intensity: inPl.intensity, seed: inPl.variantSeed, partner, overlap: span.overlap,
      ownsEntrance: !!tr.ownsEntrance,
    };
  }

  /** scripted trauma of a transition with a kick (shatter…), a pure function of the time since it started */
  private transitionKick(pl: PlanLine, span: TransitionSpan, t: number): number {
    const k = pl.transitionIn?.kick ?? 0;
    if (!k || t < span.start) return 0;
    return Math.max(0, k * pl.intensity - this.decay * (t - span.start));
  }

  /** scripted hero hit: trauma kick + white flash, both pure functions of the time since the hit */
  private heroHit(dl: DirectorLine, pl: PlanLine, hero: number, t: number, frame: DirectorFrame): number {
    const hw = dl.words[hero];
    if (!hw || !hw.visible) return 0;
    // the hit is the sung onset (the entrance may have started earlier to be readable by then)
    const hitAt = Math.max(hw.appearTime, dl.line.words[hero].start - WORD_LEAD_SEC);
    const since = t - hitAt;
    if (since < 0) return 0;
    const peak = pl.intensity ** 2;
    frame.flash = since < FLASH_SEC ? Math.max(0, 1 - since / FLASH_SEC) * peak * this.flashGate(`hero:${dl.lineIndex}`, hitAt, peak) : 0;
    return Math.max(0, heroKick(pl.intensity) - this.decay * since);
  }

  /** package 6A: amplitude scale of a white flash of `peak` (0..1) at song time `at` (WCAG governor) */
  private flashGate(key: string, at: number, peak: number): number {
    if (peak <= 0) return 1;
    // package 11C: the cut from black IS the flash — no white one in the dark or right after it
    for (const b of this.schedule?.moments.blackouts ?? []) if (at >= b.start && at < b.open + MOMENTS.BLACKOUT.noFlashAfterSec) return 0;
    // … and the one light is the only light in its section (a white flash washed the dark out)
    if ((lightAt(this.schedule?.moments ?? NO_MOMENTS, at)?.amount ?? 0) > 0) return 0;
    return this.flash.gate(key, at, peak * FLASH_LIMIT.FLASH_GAIN);
  }

  /** World roll now (sum of completed world turns + the one in progress, eased) and that turn's progress. */
  private worldRollAt(t: number, beatSec: number): { roll: number; turn?: number } {
    const plan = this.plan;
    let roll = this.rollOffset;
    if (!plan) return { roll };
    for (const pos of this.turnPositions) {
      const idx = this.textLines[pos];
      const rad = ((plan.lines[idx].transitionIn?.turnDeg ?? 0) * Math.PI) / 180;
      const sp = this.spanInto(pos, beatSec);
      const appear = this.lineAppear(idx, beatSec);
      const start = sp?.start ?? appear;
      const end = sp?.end ?? appear;
      if (t >= end) { roll += rad; continue; }
      if (t > start) {
        const p = (t - start) / (end - start);
        const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2; // power3.inOut
        return { roll: roll + rad * e, turn: p };
      }
      break;
    }
    return { roll };
  }

  private cameraSchedule(beatSec: number, beatLocked: boolean, style: CameraStyle): CameraSchedule {
    // heroCache.size: a newly resolved hero can move a crash zoom of that (not yet shown) line;
    // timing: the words are re-quantized while the live grid improves
    let timing = 0;
    const lyricLines = this.plan?.lyrics.lines;
    if (lyricLines) for (const i of this.textLines) { const w = lyricLines[i].words; timing += w[0].start + w[w.length - 1].end; }
    const key = `${beatSec}|${beatLocked}|${this.heroCache.size}|${timing}|${JSON.stringify(style)}`;
    if (!this.schedule || key !== this.scheduleKey) {
      const plan = this.plan;
      this.schedule = buildCameraSchedule({
        plan, textLines: this.textLines, beatSec, beatLocked, style,
        heroOf: (i) => this.heroCache.get(i) ?? plan?.lines[i]?.heroWordIndex ?? -1,
        isBigEntrance: this.isBig,
        vocalsOf: (i) => this.lineVocals(i, beatSec),
        // the song arc (debug `&arc=` forces a stage)
        arc: plan ? songArc(plan, { force: arcOverride() }) : null,
        leadOf: (i) => this.lineLead(i, beatSec),
        forceMoment: getMotionOverrides().moment,
      });
      this.scheduleKey = key;
    }
    return this.schedule;
  }

  /** Static vocal style + the live verdict for that word (if any). */
  private refined(v: VocalInfo | null, lineIndex: number, wordIndex: number, word: LyricWord): VocalInfo | null {
    const live = this.liveVocal.get(`${lineIndex}:${wordIndex}`);
    if (!live) return v;
    if (!v) {
      if (live.promote) return { style: 'held', strength: LIVE_VOCAL.promoteStrength, stretchRange: stretchVowel(word.text), knownAt: live.promoteAt };
      if (live.shout !== undefined) return { style: 'shout', strength: live.shout };
      return null;
    }
    if (isHoldStyle(v) && (live.holdAdd !== undefined || live.holdMul !== undefined)) {
      return { ...v, strength: Math.min(1, Math.max(0, (v.strength + (live.holdAdd ?? 0)) * (live.holdMul ?? 1))) };
    }
    if (v.style === 'shout' && live.shout !== undefined) return { ...v, strength: Math.min(1, Math.max(v.strength, live.shout)) };
    return v;
  }

  /** Live vocal refinement: measure the word being sung (see the file header). Playback only. */
  private listen(lineIndex: number, line: LyricLine, hero: number, t: number, dt: number, beatSec: number, audio: AudioFrame): void {
    const L = LIVE_VOCAL;
    this.level = this.level === null ? audio.rms : this.level + (audio.rms - this.level) * (1 - Math.exp(-dt / L.levelSec));
    const level = this.level;
    const statics = this.lineVocals(lineIndex, beatSec);
    const words = line.words;

    // ---- shout: around the start of a word ------------------------------------------------
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (t < w.start - L.shoutBefore) break;
      if (t > w.start + L.shoutAfter + 0.1) continue;
      const key = `${lineIndex}:${i}`;
      const v = statics[i] ?? null;
      const dur = w.end - w.start;
      const eligible = (v === null || v.style === 'shout') && (i === hero || i === words.length - 1)
        && countSyllables(w.text) <= 2 && dur <= L.shoutMaxBeats * beatSec && this.liveVocal.get(key)?.shout === undefined;
      if (!eligible) continue;
      if (this.shoutMeasure?.key !== key) this.shoutMeasure = { key, peakOnset: 0, peakRms: 0, done: false };
      const m = this.shoutMeasure;
      if (m.done) continue;
      if (t <= w.start + L.shoutAfter) {
        if (audio.onset) m.peakOnset = Math.max(m.peakOnset, audio.onsetStrength);
        m.peakRms = Math.max(m.peakRms, audio.rms);
      } else {
        m.done = true;
        if (level > L.floor && m.peakOnset >= L.shoutOnset && m.peakRms >= L.shoutRmsRatio * level) {
          const found = Math.min(1, 0.5 + 0.5 * ((m.peakOnset - L.shoutOnset) / (1 - L.shoutOnset)));
          const strength = v ? Math.min(1, v.strength + 0.2) : found;
          this.liveVocal.set(key, { ...this.liveVocal.get(key), shout: strength });
          if (!v) this.liveTrauma.add(shoutKick(strength));
        }
      }
      break;
    }

    // ---- hold: the word being sung ----------------------------------------------------------
    let cur = -1;
    for (let i = 0; i < words.length; i++) if (words[i].start <= t && t < words[i].end) cur = i;
    if (cur < 0) return;
    const w = words[cur];
    const v = statics[cur] ?? null;
    const dur = w.end - w.start;
    // promoting a normal word on the mix's RMS alone is weak evidence (the band keeps sounding
    // when the voice stops): never a function word ("the", "your"), and only where a singer
    // really lands a note — the line's last word, or (real word timing only) a clause end.
    // With line-synced lyrics the word spans are estimates, so only the last word qualifies.
    const lineSynced = !this.plan?.lyrics.wordSynced;
    const landing = cur === words.length - 1 || (!lineSynced && /[,;:.!?…]["'’”)\]]*$/.test(w.text));
    const candidate = v === null && landing && !isStopword(normalizeWord(w.text))
      && countSyllables(w.text) <= 2 && dur >= Math.max(L.candidateSec, L.candidateBeats * beatSec);
    if (!isHoldStyle(v) && !candidate) return;
    const key = `${lineIndex}:${cur}`;
    if (this.holdMeasure?.key !== key) {
      const known = this.liveVocal.get(key);
      const done = !!known && (known.holdAdd !== undefined || known.holdMul !== undefined || known.promote !== undefined);
      this.holdMeasure = { key, covered: 0, rmsSum: 0, startSum: 0, startCovered: 0, onsets: 0, lastOnsetAt: -1, done };
    }
    const m = this.holdMeasure;
    if (m.done) return;
    m.covered += dt;
    m.rmsSum += audio.rms * dt;
    if (t - w.start <= L.startWindowSec) { m.startSum += audio.rms * dt; m.startCovered += dt; }
    if (audio.onset && audio.time !== m.lastOnsetAt && t - w.start > L.onsetGraceSec) { m.onsets++; m.lastOnsetAt = audio.time; }
    if (t < w.start + L.decideAt * dur) return;
    m.done = true;
    if (m.covered < L.minCovered * dur || m.startCovered <= 0) return; // joined too late (seek into the word)
    const start = m.startSum / m.startCovered;
    const mean = m.rmsSum / m.covered;
    if (start <= L.floor) return;
    const sustained = mean >= L.sustainRatio * start && mean >= L.songRatio * level;
    const prev = this.liveVocal.get(key);
    if (sustained && m.onsets === 0) {
      this.liveVocal.set(key, v ? { ...prev, holdAdd: L.confirmStrong } : { ...prev, promote: true, promoteAt: t });
    } else if (v && sustained && m.onsets <= Math.floor(m.covered / beatSec)) {
      this.liveVocal.set(key, { ...prev, holdAdd: L.confirmWeak });
    } else if (v && mean < L.fadeRatio * start) {
      this.liveVocal.set(key, { ...prev, holdMul: L.fadeFactor });
    } else if (!v) {
      this.liveVocal.set(key, { ...prev, promote: false });
    }
  }

  private beatState(t: number, grid: BeatGrid | null): BeatState {
    // hysteresis: a grid locks at minConfidence and only lets go under BEAT_UNLOCK_RATIO of it, so
    // a confidence hovering around the threshold (ballads) does not rebuild the cue schedule
    const usable = !!grid && grid.bpm !== null && grid.bpm > 0 && grid.phaseMs !== null;
    const need = this.beatLatched ? this.minConfidence * BEAT_UNLOCK_RATIO : this.minConfidence;
    this.beatLatched = usable && grid!.confidence >= need;
    if (!grid || grid.bpm === null || grid.phaseMs === null || !this.beatLatched) {
      return grid && grid.bpm ? { ...EMPTY_BEAT, bpm: grid.bpm, confidence: grid.confidence } : EMPTY_BEAT;
    }
    const beatSec = 60 / grid.bpm;
    const beats = (t - grid.phaseMs / 1000) / beatSec;
    const index = Math.floor(beats);
    const phase = beats - index;
    return { bpm: grid.bpm, beatSec, confidence: grid.confidence, locked: true, phase, index, pulse: Math.exp(-5 * phase) };
  }

  /**
   * `ownsFrom` (Stage 6D): a transition brings the line's first words in — the words that appear
   * with the line are shown from this song time on, already at rest (the transition moves them).
   */
  private buildLine(line: LyricLine, pl: PlanLine, hero: number, t: number, beatSec: number, ownsFrom: number | null = null): DirectorLine {
    const timing = (c: MotionChoice): EntranceTiming => ({
      id: c.id,
      durationBeats: c.durationBeats,
      durationSec: entranceSeconds(c.durationBeats, beatSec),
      direction: c.direction,
      intensity: pl.intensity,
    });
    const lit = this.litPlan(pl);
    const normal = timing(lit.entrance);
    const heroTiming = timing(lit.heroEntrance);
    const statics = this.lineVocals(pl.lineIndex, beatSec);
    // readability lead (readLead.ts): every entrance starts early enough to be legible when its
    // word is sung; fast-sung lines are revealed by phrase with short entrances
    const rl = this.leadsOf(pl.lineIndex, beatSec, hero);
    const lineAppear = rl.appear[0] ?? line.start;
    const words: DirectorWord[] = line.words.map((w, i) => {
      let entrance = i === hero ? heroTiming : normal;
      if (rl.durSec[i] !== undefined && rl.durSec[i] !== entrance.durationSec) entrance = { ...entrance, durationSec: rl.durSec[i] };
      let c = wordClockAt(w, t, entrance.durationSec, rl.appear[i] ?? w.start - WORD_LEAD_SEC);
      if (ownsFrom !== null && c.appearTime <= lineAppear + 1e-3) {
        const appearTime = Math.min(c.appearTime, ownsFrom);
        c = { ...c, appearTime, visible: t >= appearTime, enterProgress: t >= appearTime ? 1 : 0 };
      }
      const dw: DirectorWord = {
        index: i, text: w.text, isHero: i === hero, held: w.held, entrance,
        appearTime: c.appearTime, enterProgress: c.enterProgress, visible: c.visible,
        sung: c.sung, sungProgress: c.sungProgress,
      };
      const vocal = this.refined(statics[i] ?? null, pl.lineIndex, i, w);
      if (vocal) {
        const vc = vocalClock(vocal, w, t);
        dw.vocal = vocal;
        dw.vocalProgress = vc.progress;
        if (vc.unitIndex !== undefined) dw.unitIndex = vc.unitIndex;
      }
      return dw;
    });
    return { lineIndex: pl.lineIndex, line, plan: pl, heroWordIndex: hero, phase: 'in', exitProgress: 0, words };
  }
}

/** package 12A: entrances of the single-light section */
const LIGHT_ENTRANCE = { word: 'expose', hero: 'searchlight' };

/** debug `&arc=<stage>` (src/debug/overrides.ts) */
function arcOverride() {
  const a = getMotionOverrides().arc;
  return isArcStage(a) ? a : null;
}
