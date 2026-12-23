// Scene lifecycle for one song (like the look, CLAUDE.md §4: fixed for the song):
//   1. as soon as the lyrics are there → the OPENING scene, chosen from what is already known
//      (genre, words, style kit): the song starts in its own world, not in the same grey gradient
//      as every other song. Before that (or without a plan) the neutral scene;
//   2. the first frame the mood is settled (moodSettled, src/plan/mood.ts: locked — the same
//      rule and the same moment as the look and the camera style) → selectScene() once and
//      crossfade ~1 s to it — usually the opening scene simply stays (SCENE_KEEP). Without audio the MoodEstimator locks on genre + lyrics after
//      NO_AUDIO_LOCK_SEC of playback. (Until 8 Dec 2026 the scene also fell back at "song time
//      ≥ 30 s": a seek to 0:30 chose the scene from 0.2 s of audio, before the mood locked.)
//   3. the scene never changes again until the track changes (section changes only move its
//      parameters, drive.ts).
// `&scene=` (or the debug panel, setForce) locks that scene immediately (no fade). The mood lock is reported separately
// (`moodLocked`, `justLocked`) because the palette is re-toned by the mood at the same moment.
// Package 6A: the style profile narrows the candidates (setProfile: scene pool + paper polarity).
// A profile change after the lock re-selects at once — from the mood it locked on, so the same
// song under the same profile always lands on the same scene — and crossfades ~1 s from the
// scene on screen (`from`); a change during a crossfade waits for it to finish.
import type { StyleKit } from '../../plan/styleKit';
import type { Polarity } from '../shared/polarity';
import type { SongMood } from '../../core/types';
import { LOCK_CONFIDENCE, moodSettled } from '../../plan/mood';
import { NEUTRAL_SCENE, isSceneId, type SceneId, type SceneVariation } from './scenes';
import { neutralVariation, selectScene, type SceneChoice } from './selectScene';

export const SCENE_LOCK_CONFIDENCE = LOCK_CONFIDENCE;
export const SCENE_CROSSFADE_SEC = 1;

export interface SceneFrame {
  neutral: { id: SceneId; variation: SceneVariation };
  /** package 6A: the scene faded FROM (the previous choice after a live re-selection; null = neutral) */
  from: SceneChoice | null;
  /** chosen scene (null until locked) */
  choice: SceneChoice | null;
  /** 0..1 neutral → choice (eased) */
  fade: number;
  /** the mood is locked (palette may be toned by it) */
  moodLocked: boolean;
  /** true on the one frame the mood lock happened */
  justLocked: boolean;
  /** Stage 6D: paper polarity of the song (decided at the lock; 'dark' before) */
  polarity: Polarity;
}

/** @deprecated use moodSettled (src/plan/mood.ts); `time` no longer matters */
export function moodReady(mood: SongMood | null, _time?: number): boolean {
  return moodSettled(mood);
}

export class SceneTimeline {
  private seed = 0;
  private choice: SceneChoice | null = null;
  private lockTime = NaN;
  private moodLocked = false;
  private neutral: SceneFrame['neutral'] = { id: NEUTRAL_SCENE, variation: neutralVariation(0) };
  private motifCounts: Record<string, number> | null = null;
  private wordRate = 0;
  private kit: StyleKit | null = null;
  private force: SceneId | undefined;
  private lastMood: SongMood | null = null;
  /** Stage 6D: paper polarity, decided at the lock by `polarityFor` (dark before / without it) */
  private polarity: Polarity = 'dark';
  polarityFor: ((mood: SongMood | null) => Polarity) | null = null;
  /** package 6A: profile scene pool (null = every scene) */
  private pool: SceneId[] | null = null;
  /** the mood the scene was chosen with at the lock (live re-selections use it) */
  private lockMood: SongMood | null = null;
  /** previous choice faded out after a live re-selection */
  private from: SceneChoice | null = null;
  /** a re-selection waiting for the running crossfade */
  private pendingReselect = false;
  /** wall-clock seconds of the last update / of the live re-selection */
  private wall = 0;
  private liveStart = 0;
  /** the choice came from a one-scene profile, before the mood lock */
  private early = false;
  /** no update since the track changed */
  private fresh = true;

  constructor(force?: string) {
    this.force = isSceneId(force) ? force : undefined;
  }

  get forced(): SceneId | undefined {
    return this.force;
  }

  /**
   * Debug panel: force a scene mid-song (instant), or back to automatic (undefined): the mood
   * choice is made again right away if the mood is already settled, else at lock time as usual.
   */
  setForce(id: string | undefined | null): void {
    const next = isSceneId(id) ? id : undefined;
    if (next === this.force) return;
    this.force = next;
    this.choice = next
      ? selectScene(null, this.seed, { force: next })
      : this.moodLocked ? selectScene(this.lastMood, this.seed, this.lyricOpts()) : null;
    this.lockTime = -Infinity;
  }

  /** New track (seed = songSeed). */
  reset(seed: number): void {
    this.seed = seed;
    this.choice = null;
    this.lockTime = NaN;
    this.moodLocked = false;
    this.motifCounts = null;
    this.wordRate = 0;
    this.kit = null;
    this.lastMood = null;
    this.polarity = 'dark';
    this.lockMood = null;
    this.from = null;
    this.pendingReselect = false;
    this.neutral = { id: NEUTRAL_SCENE, variation: neutralVariation(seed) };
    this.early = false;
    this.fresh = true;
    if (this.force) {
      this.choice = selectScene(null, seed, { force: this.force });
      this.lockTime = -Infinity;
    }
  }

  /** Lyric concept counts of the song (when the plan arrives); used at lock time. */
  setMotifCounts(counts: Record<string, number> | null): void {
    this.motifCounts = counts;
  }

  /** Lyric concept counts + sung words per second (selectScene.lyricWordRate), used at lock time. */
  setLyricStats(counts: Record<string, number> | null, wordRate: number): void {
    this.motifCounts = counts;
    this.wordRate = wordRate;
  }

  /** Stage 6: the song's style kit (plan.styleKit), used at lock time. */
  setKit(kit: StyleKit | null): void {
    // package 6A: a live kit change (style profile) re-selects like a pool change
    if (this.kit && kit && JSON.stringify(this.kit) !== JSON.stringify(kit)) this.kitDirty = true;
    this.kit = kit;
  }

  private kitDirty = false;

  private lyricOpts() {
    return { motifCounts: this.motifCounts, wordRate: this.wordRate, kit: this.kit, polarity: this.polarity, pool: this.pool };
  }

  /**
   * Package 6A: the style profile's scene pool (null = auto). Before the lock it is simply used
   * at the lock; after it, the scene is re-selected now (polarity re-decided by polarityFor) and
   * crossfades from the current one. Returns true when the polarity changed (the palette follows).
   */
  setProfile(pool: readonly SceneId[] | null, time: number): boolean {
    const next = pool && pool.length ? [...pool] : null;
    const same = JSON.stringify(next) === JSON.stringify(this.pool) && !this.kitDirty;
    this.kitDirty = false;
    this.pool = next;
    if (!this.moodLocked) {
      // the pack's only scene was already showing: the next update takes the new answer
      if (this.early && !same) { this.early = false; this.choice = null; }
      return false;
    }
    const pol = this.polarityFor?.(this.lockMood) ?? this.polarity;
    const polChanged = pol !== this.polarity;
    this.polarity = pol;
    if (same && !polChanged) return false;
    // applied by the next update() (song time: it waits for a running lock fade)
    this.pendingReselect = true;
    void time;
    return polChanged;
  }

  /** current paper polarity (decided at the lock; may change with the profile) */
  get currentPolarity(): Polarity {
    return this.polarity;
  }

  private reselect(time: number): void {
    if (this.force) return;
    const lockFading = !this.from && this.choice && Number.isFinite(this.lockTime) && time >= this.lockTime && time - this.lockTime < SCENE_CROSSFADE_SEC;
    if (this.from || lockFading) { this.pendingReselect = true; return; }
    this.pendingReselect = false;
    const next = selectScene(this.lockMood ?? this.lastMood, this.seed, this.lyricOpts());
    if (this.choice && next.id === this.choice.id) { this.choice = next; return; }
    this.from = this.choice;
    this.choice = next;
    this.liveStart = this.wall;
    void time;
  }

  get current(): SceneChoice | null {
    return this.choice;
  }

  /** `wall`: wall-clock seconds (live re-selection fades); defaults to the song time */
  update(time: number, mood: SongMood | null, jumped = false, wall = time): SceneFrame {
    if (mood) this.lastMood = mood;
    let justLocked = false;
    if (!this.moodLocked && moodSettled(mood)) {
      this.moodLocked = true;
      justLocked = true;
      this.lockMood = mood;
      this.polarity = this.polarityFor?.(mood) ?? 'dark';
      if (this.choice && this.early && !this.force && this.pool?.length !== 1) {
        const next = selectScene(mood, this.seed, { ...this.lyricOpts(), keep: this.choice.id });
        // the same scene keeps its variation (nothing jumps); another one crossfades in wall time
        if (next.id !== this.choice.id && !jumped) { this.from = this.choice; this.liveStart = wall; }
        if (next.id !== this.choice.id) this.choice = next;
      } else if (!this.choice) {
        this.choice = selectScene(mood, this.seed, this.lyricOpts());
        // a lock discovered right after a seek / track jump needs no visible fade
        this.lockTime = jumped ? -Infinity : time;
      }
    }
    // the opening: genre + words already say a lot
    if (!this.choice && this.kit && mood && !this.moodLocked) {
      this.choice = selectScene(mood, this.seed, this.lyricOpts());
      this.early = true;
      this.lockTime = jumped || this.fresh ? -Infinity : time;
    }
    // a pack with ONE scene has nothing to wait for: it shows from the first frame of the song
    if (!this.choice && this.pool?.length === 1) {
      this.choice = selectScene(mood, this.seed, { ...this.lyricOpts(), force: this.pool[0] });
      this.early = true;
      this.lockTime = jumped || this.fresh ? -Infinity : time;
    }
    this.fresh = false;
    if (this.moodLocked) this.early = false;
    this.wall = wall;
    if (this.choice && jumped) { this.lockTime = -Infinity; this.from = null; } // snap: frame N must not depend on N−1
    let raw: number;
    if (this.from) {
      // a live re-selection crossfades in wall-clock time (it also runs while paused)
      raw = Math.min(1, Math.max(0, (wall - this.liveStart) / SCENE_CROSSFADE_SEC));
      if (raw >= 1) this.from = null;
    } else {
      const since = time - this.lockTime;
      raw = !this.choice ? 0 : since < 0 || !Number.isFinite(since) ? 1 : Math.min(1, since / SCENE_CROSSFADE_SEC);
    }
    if (raw >= 1 && this.pendingReselect && !this.force) {
      this.reselect(time);
      if (this.from) raw = 0;
    }
    return {
      neutral: this.neutral,
      from: this.from,
      choice: this.choice,
      fade: raw * raw * (3 - 2 * raw),
      moodLocked: this.moodLocked,
      justLocked,
      polarity: this.polarity,
    };
  }
}
