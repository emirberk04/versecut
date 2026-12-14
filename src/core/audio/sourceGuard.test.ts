import { describe, expect, it } from 'vitest';
import { GUARD, SourceGuard, fallbackReason, type GuardInput, type GuardTapStatus } from './sourceGuard';

const granted: GuardTapStatus = { supported: true, permission: 'granted', promptUnavailable: false, running: true, peak: 0.3 };
const pending: GuardTapStatus = { supported: true, permission: 'undetermined', promptUnavailable: false, running: false, peak: 0 };

function input(over: Partial<GuardInput>): GuardInput {
  return { now: 0, source: 'tap', playing: true, audible: false, tap: pending, inputAvailable: true, pinned: false, ...over };
}

/** run the guard at 4 Hz from `from` to `to` ms, return the first action that is not 'none' */
function run(g: SourceGuard, from: number, to: number, over: (t: number) => Partial<GuardInput>) {
  for (let t = from; t <= to; t += 250) {
    const a = g.update(input({ now: t, ...over(t) }));
    if (a.type !== 'none') return { at: t, action: a };
  }
  return null;
}

describe('SourceGuard', () => {
  it('names the reason from the tap status', () => {
    expect(fallbackReason(null)).toBe('permission-denied');
    expect(fallbackReason(pending)).toBe('permission-pending');
    expect(fallbackReason({ ...pending, promptUnavailable: true })).toBe('prompt-unavailable');
    expect(fallbackReason({ ...granted, running: false, peak: 0 })).toBe('tap-not-running');
    expect(fallbackReason({ ...granted, peak: 0 })).toBe('tap-silent');
    expect(fallbackReason(granted)).toBe('tap-no-delivery');
  });

  it('leaves a tap that stays silent while the player plays (the 9 Dec evening)', () => {
    const g = new SourceGuard();
    const r = run(g, 0, 10_000, () => ({}));
    expect(r?.action).toMatchObject({ type: 'fallback', reason: 'permission-pending' });
    expect(r!.at).toBeGreaterThanOrEqual(GUARD.SILENT_FALLBACK_MS);
    expect(r!.at).toBeLessThanOrEqual(GUARD.SILENT_FALLBACK_MS + 250);
    expect(g.onFallback).toBe(true);
    expect(g.reason).toBe('permission-pending');
  });

  it('does not wait when the system cannot show the prompt', () => {
    const g = new SourceGuard();
    const a = g.update(input({ now: 100, tap: { ...pending, promptUnavailable: true } }));
    expect(a).toMatchObject({ type: 'fallback', reason: 'prompt-unavailable' });
  });

  it('stays on the tap while paused, while audible, without an input device, or when pinned', () => {
    expect(run(new SourceGuard(), 0, 20_000, () => ({ playing: false }))).toBeNull();
    expect(run(new SourceGuard(), 0, 20_000, () => ({ audible: true, tap: granted }))).toBeNull();
    // no input device: says so once (for the log), never moves
    const lone = new SourceGuard();
    const stuck = run(lone, 0, 20_000, () => ({ inputAvailable: false }))!;
    expect(stuck.action).toMatchObject({ type: 'stuck', reason: 'permission-pending' });
    expect(run(lone, stuck.at + 250, 60_000, () => ({ inputAvailable: false }))).toBeNull();
    expect(run(new SourceGuard(), 0, 20_000, () => ({ pinned: true }))).toBeNull();
    // a quiet passage shorter than the limit, and a pause in the middle, restart the count
    const g = new SourceGuard();
    expect(run(g, 0, 3000, () => ({}))).toBeNull();
    expect(run(g, 3250, 3500, () => ({ audible: true }))).toBeNull();
    expect(run(g, 3750, 6500, () => ({}))).toBeNull();
    expect(run(g, 6750, 7000, () => ({ playing: false }))).toBeNull();
    expect(run(g, 7250, 10_500, () => ({}))).toBeNull();
  });

  it('returns to the tap only once it is allowed, audible for a while, and the hold has passed', () => {
    const g = new SourceGuard();
    const fb = run(g, 0, 10_000, () => ({}))!;
    // on the fallback, tap still pending: never returns
    expect(run(g, fb.at + 250, fb.at + 60_000, () => ({ source: 'blackhole', audible: true }))).toBeNull();
    // permission granted and audible right away: still waits for the hold
    const t0 = fb.at + 60_250;
    const g2 = new SourceGuard();
    const fb2 = run(g2, 0, 10_000, () => ({}))!;
    const back = run(g2, fb2.at + 250, fb2.at + 120_000, () => ({ source: 'blackhole', audible: true, tap: granted }))!;
    expect(back.action.type).toBe('return');
    expect(back.at - fb2.at).toBeGreaterThanOrEqual(GUARD.RETURN_HOLD_MS);
    expect(back.at - fb2.at).toBeLessThan(GUARD.RETURN_HOLD_MS + 500);
    expect(g2.onFallback).toBe(false);
    // the first guard: hold long gone, needs RETURN_AUDIBLE_MS of audible tap
    const back1 = run(g, t0, t0 + 60_000, () => ({ source: 'blackhole', audible: true, tap: granted }))!;
    expect(back1.at - t0).toBeGreaterThanOrEqual(GUARD.RETURN_AUDIBLE_MS);
    expect(back1.at - t0).toBeLessThan(GUARD.RETURN_AUDIBLE_MS + 500);
  });

  it('leaves a silent input device sooner (BlackHole installed but not in the output path)', () => {
    const g = new SourceGuard();
    const fb = run(g, 0, 10_000, () => ({}))!;
    const back = run(g, fb.at + 250, fb.at + 120_000, () => ({ source: 'blackhole', audible: false, tap: granted }))!;
    expect(back.action.type).toBe('return');
    expect(back.at - fb.at).toBeGreaterThanOrEqual(GUARD.RETURN_HOLD_MS * GUARD.SILENT_INPUT_HOLD);
    expect(back.at - fb.at).toBeLessThan(GUARD.RETURN_HOLD_MS * GUARD.SILENT_INPUT_HOLD + 500);
  });

  it('does not flap: a return that dies again doubles the hold; a new track resets it', () => {
    const g = new SourceGuard();
    // the tap has signal on the Rust side but the page hears nothing (transport broken)
    const silentTap = () => ({ tap: granted });
    const onInput = () => ({ source: 'blackhole' as const, audible: true, tap: granted });
    let t = 0;
    const holds: number[] = [];
    for (let round = 0; round < 4; round++) {
      const fb = run(g, t, t + 20_000, silentTap)!;
      expect(fb.action).toMatchObject({ type: 'fallback', reason: 'tap-no-delivery' });
      const back = run(g, fb.at + 250, fb.at + 2_000_000, onInput)!;
      expect(back.action.type).toBe('return');
      holds.push(back.at - fb.at);
      t = back.at + 250;
    }
    expect(holds[0]).toBeLessThan(GUARD.RETURN_HOLD_MS + 500);
    expect(holds[1]).toBeGreaterThanOrEqual(2 * GUARD.RETURN_HOLD_MS);
    expect(holds[2]).toBeGreaterThanOrEqual(4 * GUARD.RETURN_HOLD_MS);
    expect(holds[3]).toBeGreaterThanOrEqual(8 * GUARD.RETURN_HOLD_MS);
    // next song: one quick try again
    const fb = run(g, t, t + 20_000, silentTap)!;
    g.trackChanged();
    const back = run(g, fb.at + 250, fb.at + 2_000_000, onInput)!;
    expect(back.at - fb.at).toBeLessThan(GUARD.RETURN_AUDIBLE_MS + 750);
  });

  it('forgets the fallback when the caller went back to the tap itself', () => {
    const g = new SourceGuard();
    const fb = run(g, 0, 10_000, () => ({}))!;
    expect(g.onFallback).toBe(true);
    g.update(input({ now: fb.at + 1000, source: 'tap', audible: true, tap: granted }));
    expect(g.onFallback).toBe(false);
    expect(g.reason).toBeNull();
  });
});
