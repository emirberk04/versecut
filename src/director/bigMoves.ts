// Big-move budget bookkeeping (CLAUDE.md §4): full spins, world turns, crash zooms, shatters
// are limited per section block (verse 0–1, chorus 2–3, drop 3–4), have a cooldown, and only
// one layer may do a big thing at a time.
//
// STUB for Stage 2: the text layer's big hero entrances are already budgeted statically by
// PlanBuilder and reported here by the Director (derived from song time). Camera / decor
// layers (Stage 3+) call Director.requestBigMove() at runtime; those claims are stored with
// their song time so a backwards seek forgets the ones that have not happened yet.
import type { BigMoveState, SectionKind } from '../core/types';
import { BIG_MOVE_BUDGET } from '../plan/PlanBuilder';
import { budgetFor } from '../plan/profile';

export interface BigMoveClaim {
  owner: string;
  blockIndex: number;
  /** song seconds */
  start: number;
  end: number;
}

export const BIG_MOVE_COOLDOWN_BEATS = 4;

export class BigMoveBudget {
  private claims: BigMoveClaim[] = [];
  /** package 6A: motion level of the plan (× the section budget, src/plan/profile.ts budgetFor) */
  scale = 1;

  reset(): void {
    this.claims = [];
  }

  /** Drop runtime claims that lie in the future of `time` (after a backwards seek). */
  rewindTo(time: number): void {
    this.claims = this.claims.filter((c) => c.start <= time);
  }

  /**
   * State at `time`. `planned` are the plan's big text moves of the current block that have
   * already started (the Director derives them from the plan and the song time).
   */
  state(time: number, section: SectionKind | null, blockIndex: number, planned: readonly BigMoveClaim[], cooldownSec: number): BigMoveState {
    const all = planned.concat(this.claims.filter((c) => c.blockIndex === blockIndex && c.start <= time));
    const budget = section ? budgetFor(BIG_MOVE_BUDGET[section], this.scale) : 0;
    let owner: string | null = null;
    let cooldownUntil = -Infinity;
    for (const c of all) {
      if (time < c.end) owner = c.owner;
      cooldownUntil = Math.max(cooldownUntil, c.end + cooldownSec);
    }
    return { remaining: Math.max(0, budget - all.length), owner, cooldownUntil };
  }

  /** Try to claim a big move starting now. Returns false when the budget, the cooldown or another layer says no. */
  request(owner: string, time: number, durationSec: number, blockIndex: number, current: BigMoveState): boolean {
    if (current.remaining <= 0 || current.owner !== null || time < current.cooldownUntil) return false;
    this.claims.push({ owner, blockIndex, start: time, end: time + durationSec });
    return true;
  }
}
