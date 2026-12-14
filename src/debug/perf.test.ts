import { describe, expect, it } from 'vitest';
import { FrameProfiler, frameStats, percentile } from './perf';

describe('frame statistics', () => {
  it('percentiles by nearest rank', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 0.5)).toBe(50);
    expect(percentile(v, 0.95)).toBe(95);
    expect(percentile(v, 1)).toBe(100);
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([7], 0.95)).toBe(7);
  });

  it('does not reorder the samples it is given', () => {
    const v = [5, 1, 9];
    percentile(v, 0.5);
    expect(v).toEqual([5, 1, 9]);
  });

  it('frameStats: one hitch moves max and p99, not the median', () => {
    const v = Array.from({ length: 199 }, () => 16.7);
    v.push(120);
    const s = frameStats(v);
    expect(s.n).toBe(200);
    expect(s.p50).toBeCloseTo(16.7);
    expect(s.p95).toBeCloseTo(16.7);
    expect(s.max).toBe(120);
    expect(s.mean).toBeGreaterThan(16.7);
  });
});

describe('profiler while off', () => {
  it('every entry point is a no-op (no renderer needed, no rows)', () => {
    const p = new FrameProfiler();
    p.frameBegin();
    p.updateBegin('text');
    p.updateEnd('text');
    p.drawBegin('scene');
    p.drawEnd();
    p.frameEnd();
    expect(p.rows()).toEqual([]);
    expect(p.intervals.length).toBe(0);
  });

  it('collects CPU rows when on, without a GL context', () => {
    const p = new FrameProfiler();
    p.setEnabled(true);
    for (let i = 0; i < 3; i++) {
      p.frameBegin();
      p.updateBegin('text');
      p.updateEnd('text');
      p.drawBegin('scene');
      p.drawEnd();
      p.frameEnd();
    }
    expect(p.rows().map((r) => r.name)).toEqual(['text', 'scene']);
    expect(p.rows()[0].gpu).toBeNull();
    expect(p.intervals.length).toBe(2);
    p.setEnabled(false);
    expect(p.rows()).toEqual([]);
  });
});
