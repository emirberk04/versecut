import { describe, expect, it } from 'vitest';
import { GOVERNOR, LADDER, TIER_LEVEL, applyDelaySec, createGovernor, parseQualityMode, pause, reportCost, settingsAt, step, targetPeriod, type GovernorState } from './quality';

/**
 * feed `sec` seconds of frames: every `lateEvery`-th frame takes `lateMs`, the rest `ms`.
 * A cost probe is answered at once with `cost` (default: the frame really costs its interval).
 */
function run(s: GovernorState, sec: number, ms = 16.7, lateEvery = 0, lateMs = 33.4, cost?: number): number {
  let t = 0, i = 0;
  while (t < sec * 1000) {
    const iv = lateEvery && ++i % lateEvery === 0 ? lateMs : ms;
    step(s, iv);
    if (s.probe) reportCost(s, cost ?? (lateEvery ? lateMs : ms) * 0.9);
    t += iv;
  }
  return s.level;
}

describe('quality ladder', () => {
  it('only ever gets cheaper going down, one or two things per step', () => {
    for (let i = 1; i < LADDER.length; i++) {
      const a = LADDER[i - 1], b = LADDER[i];
      expect(b.msaa).toBeLessThanOrEqual(a.msaa);
      expect(b.bloomScale).toBeLessThanOrEqual(a.bloomScale);
      expect(b.lensTaps).toBeLessThanOrEqual(a.lensTaps);
      expect(b.bgScale).toBeLessThanOrEqual(a.bgScale);
      expect(b.particles).toBeLessThanOrEqual(a.particles);
      expect(b.pixelRatio).toBeLessThanOrEqual(a.pixelRatio);
      expect(Number(b.wordHalo)).toBeLessThanOrEqual(Number(a.wordHalo));
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    }
  });

  it('the first steps leave the resolution alone; the pixel ratio goes last', () => {
    expect(LADDER[1].pixelRatio).toBe(LADDER[0].pixelRatio);
    expect(LADDER[2].pixelRatio).toBe(LADDER[0].pixelRatio);
    expect(LADDER[LADDER.length - 1].pixelRatio).toBeLessThan(LADDER[0].pixelRatio);
  });

  it('settingsAt clamps', () => {
    expect(settingsAt(-3)).toBe(LADDER[0]);
    expect(settingsAt(99)).toBe(LADDER[LADDER.length - 1]);
  });
});

describe('quality governor', () => {
  it('stays at the top while every frame is on time', () => {
    const s = createGovernor();
    expect(run(s, 120)).toBe(0);
    expect(s.downs).toBe(0);
  });

  it('a stray late frame now and then does not step down', () => {
    const s = createGovernor();
    // one late frame every 3 s ≈ 0.6 % of the frames
    expect(run(s, 120, 16.7, 180)).toBe(0);
  });

  it('steps down one level after two bad windows, then settles', () => {
    const s = createGovernor();
    // every 6th frame misses a vsync: 17 % late
    run(s, GOVERNOR.windowSec * 2 + 0.5, 16.7, 6);
    expect(s.level).toBe(1);
    // the settle time ignores frames: no second step right away
    run(s, GOVERNOR.settleSec - 0.5, 16.7, 6);
    expect(s.level).toBe(1);
  });

  it('a very bad window steps down at once', () => {
    const s = createGovernor();
    run(s, GOVERNOR.windowSec + 0.3, 33.4); // every frame takes two vsyncs
    expect(s.level).toBe(1);
  });

  it('keeps stepping down while the load stays, and stops at the bottom', () => {
    const s = createGovernor();
    run(s, 600, 33.4);
    expect(s.level).toBe(LADDER.length - 1);
  });

  it('steps back up only after a long clean stretch', () => {
    const s = createGovernor();
    run(s, 12, 33.4);
    const low = s.level;
    expect(low).toBeGreaterThan(0);
    run(s, GOVERNOR.upCleanSec - 6, 16.7, 0, 0, 8);
    expect(s.level).toBe(low);
    run(s, 12, 16.7, 0, 0, 8);
    expect(s.level).toBe(low - 1);
  });

  it('a failed probe doubles the wait before the next one (no oscillation)', () => {
    const s = createGovernor();
    run(s, GOVERNOR.windowSec + 0.3, 33.4);
    expect(s.level).toBe(1);
    let changes = 0;
    let last = s.level;
    // a machine that holds level 1 but not level 0: late only while at level 0
    let t = 0;
    while (t < 20 * 60 * 1000) {
      const iv = s.level === 0 ? 33.4 : 16.7;
      step(s, iv);
      // level 1 looks cheap when probed (9 ms), but level 0 does not hold
      if (s.probe) reportCost(s, s.level === 0 ? 30 : 9);
      t += iv;
      if (s.level !== last) { changes++; last = s.level; }
    }
    // 30 + 60 + 120 + 240 + 480 … s between probes: a handful in 20 minutes, not one every 30 s
    expect(changes).toBeLessThanOrEqual(12);
    expect(s.upWaitSec).toBe(GOVERNOR.upCleanMaxSec);
    expect(s.level).toBeLessThanOrEqual(1);
  });

  it('a probe that holds resets the wait', () => {
    const s = createGovernor();
    run(s, GOVERNOR.windowSec + 0.3, 33.4);
    s.upWaitSec = 240;
    run(s, 245, 16.7, 0, 0, 8);
    expect(s.level).toBe(0);
    run(s, GOVERNOR.probeSec * 3 + 5, 16.7, 0, 0, 8);
    expect(s.upWaitSec).toBe(GOVERNOR.upCleanSec);
  });

  it('ignores stalls and paused stretches', () => {
    const s = createGovernor();
    for (let i = 0; i < 20; i++) step(s, 900); // hidden tab
    expect(s.level).toBe(0);
    pause(s, 5000);
    run(s, 4.5, 33.4); // a song change re-layouts for a while
    expect(s.level).toBe(0);
  });

  it('120 Hz display: 60 fps frames are on time, three vsyncs are late', () => {
    const s = createGovernor();
    run(s, 5, 8.33);
    expect(s.refreshMs).toBeLessThan(9);
    expect(targetPeriod(s)).toBeCloseTo(GOVERNOR.targetMs);
    run(s, 60, 16.7);
    expect(s.level).toBe(0);
    run(s, 6, 25);
    expect(s.level).toBeGreaterThan(0);
  });

  it('1 ms timer resolution (WKWebView) does not read as late frames', () => {
    const s = createGovernor();
    let i = 0;
    for (let t = 0; t < 120_000; t += 16.7) step(s, [16, 17, 17, 18, 16][i++ % 5]);
    expect(s.level).toBe(0);
  });

  it('does not step up without headroom: on time, but the probed cost is near the budget', () => {
    const s = createGovernor();
    run(s, GOVERNOR.windowSec + 0.3, 33.4);
    expect(s.level).toBe(1);
    run(s, 300, 16.7, 0, 0, 13); // 13 ms of 16.7: holds 60 fps, no room for more
    expect(s.level).toBe(1);
    expect(s.ups).toBe(0);
    run(s, 40, 16.7, 0, 0, 7);
    expect(s.level).toBe(0);
  });

  it('late frames that cost little are not answered with lower quality', () => {
    const s = createGovernor();
    // every 5th frame late, but a frame costs 5 ms: another app / the compositor, not the picture
    run(s, 120, 16.7, 5, 33.4, 5);
    expect(s.level).toBe(0);
    expect(s.downs).toBe(0);
  });

  it('Low Power Mode (WebKit caps at 30 fps): the cap becomes the target, quality stays', () => {
    const s = createGovernor();
    run(s, 60, 33.3, 0, 0, 6);
    expect(s.level).toBe(0);
    expect(s.capMs).toBeGreaterThan(30);
    expect(targetPeriod(s)).toBeGreaterThan(30);
    // under the cap a real overload still steps down
    run(s, 30, 33.3, 3, 66.6, 40);
    expect(s.level).toBeGreaterThan(0);
    // the cap is gone: 60 fps is the target again
    const before = s.level;
    run(s, 10, 16.7, 0, 0, 6);
    expect(s.capMs).toBe(0);
    expect(targetPeriod(s)).toBeCloseTo(GOVERNOR.targetMs);
    expect(s.level).toBeLessThanOrEqual(before);
  });

  it('a pause drops a pending probe', () => {
    const s = createGovernor();
    let t = 0;
    while (!s.probe && t < 10_000) { step(s, 33.4); t += 33.4; }
    expect(s.probe).toBe('down');
    pause(s, 1000);
    expect(s.probe).toBeNull();
    expect(reportCost(s, 40)).toBe(0);
  });

  it('fixed tiers never adapt', () => {
    for (const mode of ['high', 'medium', 'low'] as const) {
      const s = createGovernor(mode);
      expect(s.level).toBe(TIER_LEVEL[mode]);
      run(s, 60, 50);
      run(s, 120);
      expect(s.level).toBe(TIER_LEVEL[mode]);
    }
  });

  it('parses the URL flag', () => {
    expect(parseQualityMode('low')).toBe('low');
    expect(parseQualityMode('nonsense')).toBe('auto');
    expect(parseQualityMode(null)).toBe('auto');
  });

  it('stepping down is applied soon, stepping up waits for a quiet moment', () => {
    expect(applyDelaySec(0, 1)).toBeLessThan(3);
    expect(applyDelaySec(2, 1)).toBeGreaterThan(20);
  });
});
