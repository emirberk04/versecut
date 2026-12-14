import { describe, expect, it } from 'vitest';
import { TaskMeter } from './tasks';

describe('TaskMeter', () => {
  it('books durations per label and reports the longest task inside a gap', () => {
    let now = 0;
    const m = new TaskMeter(() => now);
    m.time('plan', () => { now += 3.5; });
    m.time('autosync', () => { now += 0.4; });
    now = 100;
    m.time('autosync', () => { now += 6; });
    m.add('frame', 9, 110);
    expect(m.longestSince(90)).toEqual({ label: 'frame', at: 110, ms: 9 });
    expect(m.longestSince(90, 'frame')).toEqual({ label: 'autosync', at: 100, ms: 6 });
    expect(m.longestSince(0, 'frame')!.label).toBe('autosync');
    expect(m.longestSince(200)).toBeNull();
    const s = m.takeStats();
    expect(Object.keys(s)).toEqual(['frame', 'autosync', 'plan']); // longest first
    expect(s.autosync).toEqual([2, 3.2, 6]);
    expect(m.takeStats()).toEqual({});
  });

  it('a throwing task is still booked', () => {
    let now = 0;
    const m = new TaskMeter(() => now);
    expect(() => m.time('bad', () => { now += 5; throw new Error('x'); })).toThrow('x');
    expect(m.takeStats().bad).toEqual([1, 5, 5]);
  });

  it('tells a busy main thread from one that was merely not asked to draw', () => {
    let now = 0;
    const m = new TaskMeter(() => now);
    expect(m.takeBusy()).toBeNull(); // no heartbeat yet
    // free thread: a beat is delivered every 20 ms, frames or not
    for (now = 0; now <= 600; now += 20) m.beat();
    now = 600;
    expect(m.takeBusy()).toBe(20);
    // busy for 480 ms: the beats queue up and arrive in a burst afterwards
    now = 1100;
    for (let i = 0; i < 24; i++) m.beat();
    expect(m.takeBusy()).toBe(500);
    // … or have not arrived yet when the frame asks
    now = 1400;
    expect(m.takeBusy()).toBe(300);
  });
});
