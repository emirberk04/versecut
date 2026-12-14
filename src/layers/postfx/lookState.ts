// Look lifecycle for one song (CLAUDE.md §4: the look is fixed for the song):
//   1. until the mood is settled → 'neutral' look;
//   2. the first frame the mood is settled (moodSettled, src/plan/mood.ts — the same rule and
//      therefore the same moment as the scene and the camera style) → selectLook() once and
//      crossfade ~1 s to it;
//   3. after that the look never changes until the track changes.
// A `?look=` override locks immediately (no fade).
// Package 6A: the style profile narrows the looks (setProfile). After the lock a profile change
// re-selects at once from the mood the look locked on and crossfades ~1 s (wall clock, also while
// paused) from the look on screen to the new one.
// (Until 8 Dec 2026 the look had its own threshold, 0.6, and a "song time ≥ 30 s" fallback; the
// no-audio fallback now lives in MoodEstimator, counted in playback seconds, not song position.)
import type { SongMood } from '../../core/types';
import { LOCK_CONFIDENCE, moodSettled } from '../../plan/mood';
import type { StyleKit } from '../../plan/styleKit';
import { LOOKS, cloneParams, lerpParams, type LookId, type LookParams } from './looks';
import { selectLook, type LookChoice } from './selectLook';

/** mood confidence at which the look locks (= the mood lock) */
export const LOCK_THRESHOLD = LOCK_CONFIDENCE;
export const CROSSFADE_SEC = 1;

export interface LookFrame {
  /** look shown (target once locked) */
  id: LookId;
  locked: boolean;
  /** 0..1 neutral → target */
  fade: number;
  params: LookParams;
  /** song time the look locked (NaN before) */
  lockTime: number;
}

export class LookTimeline {
  private seed = 0;
  private choice: LookChoice | null = null;
  private lockTime = NaN;
  private readonly neutral = cloneParams(LOOKS.neutral.base);
  private readonly out = cloneParams(LOOKS.neutral.base);
  private override: string | undefined;
  private kit: StyleKit | null = null;
  /** package 6A */
  private pool: string[] | null = null;
  private lockMood: SongMood | null = null;
  private readonly fromParams = cloneParams(LOOKS.neutral.base);
  private fromId: LookId | null = null;
  private liveStart = -Infinity;
  private wall = 0;
  /** the choice came from a one-look profile, before the mood lock */
  private early = false;
  private fresh = true;

  constructor(override?: string) {
    this.override = override && override in LOOKS ? override : undefined;
  }

  /** New track (seed = songSeed). Forgets the locked look. */
  reset(seed: number): void {
    this.seed = seed;
    this.choice = null;
    this.lockTime = NaN;
    this.kit = null;
    this.lockMood = null;
    this.fromId = null;
    this.early = false;
    this.fresh = true;
    if (this.override) {
      this.choice = selectLook(null, seed, this.override);
      this.lockTime = -Infinity;
    }
  }

  /** Stage 6D: the song's paper polarity (read when the look locks) */
  private polarity: 'light' | 'dark' = 'dark';
  setPolarity(p: 'light' | 'dark'): void {
    this.polarity = p;
  }

  /** Stage 6: the song's style kit (from the plan); used when the look locks. */
  setKit(kit: StyleKit | null): void {
    // package 6A: a live kit change (style profile) re-selects like a pool change
    if (this.kit && kit && JSON.stringify(this.kit) !== JSON.stringify(kit)) this.kitDirty = true;
    this.kit = kit;
  }

  private kitDirty = false;

  get current(): LookChoice | null {
    return this.choice;
  }

  /**
   * Package 6A: the style profile's look pool (null = all) and the song's current paper polarity.
   * After the lock the look is re-selected now and crossfades from the one on screen.
   */
  setProfile(pool: readonly string[] | null, polarity: 'light' | 'dark'): void {
    const next = pool && pool.length ? [...pool] : null;
    const changed = JSON.stringify(next) !== JSON.stringify(this.pool) || polarity !== this.polarity || this.kitDirty;
    this.kitDirty = false;
    this.pool = next;
    this.polarity = polarity;
    if (this.early && !this.lockMood && changed && !this.override) { this.early = false; this.choice = null; }
    if (!changed || !this.choice || this.override || !this.lockMood) return;
    const choice = selectLook(this.lockMood, this.seed, undefined, this.kit, this.polarity, this.pool);
    if (choice.id === this.choice.id) return;
    // fade from what is on screen now (a look mid-crossfade included)
    cloneInto(this.fromParams, this.out);
    this.fromId = this.choice.id;
    this.liveStart = this.wall;
    this.choice = choice;
    // the live fade starts from the picture on screen: the lock fade (song time) is over
    this.lockTime = -Infinity;
  }

  /** `wall`: wall-clock seconds (live crossfades); defaults to the song time */
  update(time: number, mood: SongMood | null, jumped = false, wall = time): LookFrame {
    this.wall = wall;
    if (this.fromId) {
      const f = Math.min(1, Math.max(0, (wall - this.liveStart) / CROSSFADE_SEC));
      if (f >= 1 || jumped) this.fromId = null;
      else {
        const k = f * f * (3 - 2 * f);
        lerpParams(this.out, this.fromParams, this.choice!.params, k);
        return { id: this.choice!.id, locked: true, fade: f, params: this.out, lockTime: this.lockTime };
      }
    }
    // a pack with ONE look shows it from the first frame; the mood is kept for later changes
    if (!this.choice && this.pool?.length === 1 && this.pool[0] in LOOKS) {
      this.choice = selectLook(mood, this.seed, this.pool[0], this.kit, this.polarity, this.pool);
      this.early = true;
      this.lockTime = jumped || this.fresh ? -Infinity : time;
    }
    this.fresh = false;
    if (this.early && !this.lockMood && mood && moodSettled(mood)) this.lockMood = mood;
    if (!this.choice && mood) {
      if (moodSettled(mood)) {
        this.lockMood = mood;
        this.choice = selectLook(mood, this.seed, undefined, this.kit, this.polarity, this.pool);
        // a lock discovered right after a seek/track jump does not need a visible fade
        this.lockTime = jumped ? -Infinity : time;
      }
    }
    if (!this.choice) {
      return { id: 'neutral', locked: false, fade: 0, params: this.neutral, lockTime: NaN };
    }
    if (jumped) this.lockTime = -Infinity; // snap: frame N must not depend on frame N−1
    const since = time - this.lockTime;
    // seeking back before the lock keeps the locked look (never switch back mid-song)
    const fade = since < 0 || !Number.isFinite(since) ? 1 : Math.min(1, since / CROSSFADE_SEC);
    const k = fade * fade * (3 - 2 * fade);
    lerpParams(this.out, this.neutral, this.choice.params, k);
    return { id: this.choice.id, locked: true, fade, params: this.out, lockTime: this.lockTime };
  }
}

function cloneInto(dst: LookParams, src: LookParams): void {
  lerpParams(dst, src, src, 0);
}
