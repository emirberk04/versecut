// "Audio must never silently die": decides when the capture leaves the process tap for an input
// device (BlackHole / the last used input) and when it comes back. Pure; unit-tested.
//
// Seen on 9 Dec 2026: the app ran for a whole evening on a tap that could never deliver (the
// permission prompt could not be shown for that launch) — every frame silent, no fallback.
// The rule now: while the player reports playing, a tap that gives the analyser nothing but
// digital silence for SILENT_FALLBACK_MS is abandoned for a known input device. The tap stays
// requested on the Rust side as a probe; once it is allowed, running and audible for
// RETURN_AUDIBLE_MS the capture returns to it. A return that fails again doubles the wait, so the
// two sources never flap.

import type { AudioSourceKind } from './AudioEngine';

/** the part of the Rust tap status the guard looks at */
export interface GuardTapStatus {
  supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined' | 'unsupported';
  /** the system refused to show the prompt in this launch (audio_tap.rs) */
  promptUnavailable: boolean;
  running: boolean;
  /** peak |sample| of the tap's last second on the Rust side (0 = digital silence / no callbacks) */
  peak: number;
}

export interface GuardInput {
  /** monotonic ms */
  now: number;
  /** what the engine analyses now (null = nothing started) */
  source: AudioSourceKind | null;
  /** the player reports "playing" */
  playing: boolean;
  /** the analysed signal of this tick is not digital silence */
  audible: boolean;
  tap: GuardTapStatus | null;
  /** a BlackHole device or a remembered input device exists (falling back will not surprise) */
  inputAvailable: boolean;
  /** a source was forced (`&audiosrc=`, the user picked a device): the guard only watches */
  pinned: boolean;
}

export type FallbackReason =
  /** the permission was never answered (the dialog may be open) */
  | 'permission-pending'
  /** the system cannot show the dialog for this launch */
  | 'prompt-unavailable'
  | 'permission-denied'
  /** allowed, but the tap is not running (failed to start, restarting) */
  | 'tap-not-running'
  /** running, but Core Audio delivers no callbacks / only zeros while the player plays */
  | 'tap-silent'
  /** the tap has signal on the Rust side, the page receives none (transport) */
  | 'tap-no-delivery';

export type GuardAction =
  | { type: 'none' }
  | { type: 'fallback'; reason: FallbackReason; silentMs: number }
  /** the tap is dead but there is no input device to go to (reported once per silent stretch, for the log) */
  | { type: 'stuck'; reason: FallbackReason; silentMs: number }
  | { type: 'return'; afterMs: number };

export const GUARD = {
  /** playing + digital silence on the tap for this long → input fallback */
  SILENT_FALLBACK_MS: 3500,
  /** on the fallback: the tap must be audible this long before the capture returns to it */
  RETURN_AUDIBLE_MS: 2000,
  /** no return sooner than this after a fallback; doubles each time a return did not last */
  RETURN_HOLD_MS: 20_000,
  RETURN_HOLD_MAX_MS: 600_000,
  /** share of the hold that applies while the input device itself is silent */
  SILENT_INPUT_HOLD: 0.25,
  /** a return that falls back again within this long "did not last" */
  RETURN_PROBATION_MS: 30_000,
} as const;

export function fallbackReason(tap: GuardTapStatus | null): FallbackReason {
  if (!tap || tap.permission === 'denied') return 'permission-denied';
  if (tap.permission === 'undetermined') return tap.promptUnavailable ? 'prompt-unavailable' : 'permission-pending';
  if (!tap.running) return 'tap-not-running';
  return tap.peak > 0 ? 'tap-no-delivery' : 'tap-silent';
}

export class SourceGuard {
  /** since when the tap has been silent while playing (NaN = not silent) */
  private silentSince = NaN;
  /** when the guard left the tap (NaN = it did not, or it returned) */
  private fellBackAt = NaN;
  private fallbackWhy: FallbackReason | null = null;
  private hold: number = GUARD.RETURN_HOLD_MS;
  private returnedAt = NaN;
  private tapAudibleSince = NaN;
  private stuckReported = false;

  /** the capture is on an input device because the guard moved it there */
  get onFallback(): boolean {
    return !Number.isNaN(this.fellBackAt);
  }

  /** why the guard left the tap (null while on the tap) */
  get reason(): FallbackReason | null {
    return this.onFallback ? this.fallbackWhy : null;
  }

  /** A new song: an earlier failed return no longer delays the next try. */
  trackChanged(): void {
    this.hold = GUARD.RETURN_HOLD_MS;
    if (this.onFallback) this.fellBackAt = -Infinity;
  }

  /** The user (or a debug switch) chose the source: forget everything. */
  reset(): void {
    this.silentSince = NaN;
    this.fellBackAt = NaN;
    this.fallbackWhy = null;
    this.hold = GUARD.RETURN_HOLD_MS;
    this.returnedAt = NaN;
    this.tapAudibleSince = NaN;
    this.stuckReported = false;
  }

  /** Call a few times a second. The caller performs the action and keeps calling. */
  update(i: GuardInput): GuardAction {
    const none: GuardAction = { type: 'none' };
    if (i.pinned) {
      this.silentSince = NaN;
      return none;
    }
    if (i.source === 'tap') {
      this.tapAudibleSince = NaN;
      if (this.onFallback) this.fellBackAt = NaN; // the caller went back on its own (permission event)
      if (!i.playing || i.audible) {
        this.silentSince = NaN;
        this.stuckReported = false;
        return none;
      }
      if (Number.isNaN(this.silentSince)) this.silentSince = i.now;
      const silentMs = i.now - this.silentSince;
      // nothing can come of waiting when the system cannot even ask
      const hopeless = !!i.tap && i.tap.permission === 'undetermined' && i.tap.promptUnavailable;
      if ((silentMs >= GUARD.SILENT_FALLBACK_MS || hopeless) && i.inputAvailable) {
        if (!Number.isNaN(this.returnedAt) && i.now - this.returnedAt < GUARD.RETURN_PROBATION_MS) {
          this.hold = Math.min(GUARD.RETURN_HOLD_MAX_MS, this.hold * 2);
        }
        this.silentSince = NaN;
        this.fellBackAt = i.now;
        this.fallbackWhy = fallbackReason(i.tap);
        return { type: 'fallback', reason: this.fallbackWhy, silentMs };
      }
      if (silentMs >= GUARD.SILENT_FALLBACK_MS && !i.inputAvailable && !this.stuckReported) {
        this.stuckReported = true;
        return { type: 'stuck', reason: fallbackReason(i.tap), silentMs };
      }
      return none;
    }
    this.silentSince = NaN;
    if (!this.onFallback) return none;
    // on the input fallback: is the tap worth going back to?
    const t = i.tap;
    const tapAlive = !!t && t.permission === 'granted' && t.running && t.peak > 0;
    if (!tapAlive) {
      this.tapAudibleSince = NaN;
      return none;
    }
    if (Number.isNaN(this.tapAudibleSince)) this.tapAudibleSince = i.now;
    const afterMs = i.now - this.fellBackAt;
    // the hold protects a working input from flapping; an input that is itself silent (BlackHole
    // installed but not in the output path) has little to protect — the audible tap wins sooner
    const hold = i.audible ? this.hold : this.hold * GUARD.SILENT_INPUT_HOLD;
    if (i.now - this.tapAudibleSince >= GUARD.RETURN_AUDIBLE_MS && afterMs >= hold) {
      this.fellBackAt = NaN;
      this.fallbackWhy = null;
      this.tapAudibleSince = NaN;
      this.returnedAt = i.now;
      return { type: 'return', afterMs: Number.isFinite(afterMs) ? afterMs : 0 };
    }
    return none;
  }
}
