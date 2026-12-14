import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NowPlayingInfo } from '../types';
import { NowPlaying, positionAt, snapshotToInfo, trackKey, type RawNowPlayingSnapshot } from './NowPlaying';
import { effectivePlaying } from './position';
import { cacheGet, cachePut } from './cache';

const base: NowPlayingInfo = {
  title: 'Song', artist: 'Artist', album: 'Album', duration: 200, elapsed: 10, timestamp: 1000,
  playing: true, playbackRate: 1, artworkDataUrl: null,
};

let seq = 0;
function snap(over: Partial<RawNowPlayingSnapshot> = {}): RawNowPlayingSnapshot {
  return {
    active: true, title: 'Song', artist: 'Artist', album: 'Album', duration: 200, elapsedTime: 10,
    timestampEpochMs: 1_000_000, playing: true, playbackRate: 1, artworkData: null, artworkMimeType: null,
    bundleId: 'com.apple.Music', parentBundleId: null, isAppleMusic: true, uniqueId: '1', trackNumber: 1,
    genre: null, emittedAtEpochMs: 1_000_000, seq: ++seq, ...over,
  };
}

describe('positionAt', () => {
  it('interpolates while playing', () => {
    expect(positionAt(base, 1000)).toBe(10);
    expect(positionAt(base, 3500)).toBeCloseTo(12.5, 9);
  });
  it('holds while paused', () => {
    expect(positionAt({ ...base, playing: false, playbackRate: 0 }, 60_000)).toBe(10);
  });
  it('respects playbackRate (0 while playing counts as 1)', () => {
    expect(positionAt({ ...base, playbackRate: 1.5 }, 3000)).toBeCloseTo(13, 9);
    expect(positionAt({ ...base, playbackRate: 0 }, 3000)).toBeCloseTo(12, 9);
  });
  it('clamps to [0, duration]', () => {
    expect(positionAt(base, 1000 + 500_000)).toBe(200);
    expect(positionAt({ ...base, elapsed: -3, playing: false }, 0)).toBe(0);
    expect(positionAt({ ...base, duration: 0 }, 1000 + 500_000)).toBeCloseTo(510, 6); // unknown duration
  });
});

describe('snapshotToInfo', () => {
  it('moves the wall-clock timestamp onto the performance timeline', () => {
    // snapshot stamped 400 ms before "now" (wall 1_000_400 ↔ perf 5000)
    const info = snapshotToInfo(snap(), 5000, 1_000_400)!;
    expect(info.timestamp).toBeCloseTo(4600, 6);
    expect(positionAt(info, 5000)).toBeCloseTo(10.4, 6);
    expect(info.bundleId).toBe('com.apple.Music');
  });
  it('builds the artwork data URL and handles empty states', () => {
    const info = snapshotToInfo(snap({ artworkData: 'QUJD', artworkMimeType: 'image/png' }), 0, 1_000_000)!;
    expect(info.artworkDataUrl).toBe('data:image/png;base64,QUJD');
    expect(snapshotToInfo(snap({ active: false, title: null }), 0, 0)).toBeNull();
    const future = snapshotToInfo(snap({ timestampEpochMs: 2_000_000 }), 5000, 1_000_000)!;
    expect(future.timestamp).toBe(5000);
  });

  it('carries the genre (null when the player reports none)', () => {
    expect(snapshotToInfo(snap({ genre: 'Hip-Hop/Rap' }), 0, 1_000_000)!.genre).toBe('Hip-Hop/Rap');
    expect(snapshotToInfo(snap(), 0, 1_000_000)!.genre).toBeNull();
    // the genre is not part of the track identity (it can arrive in a later update)
    expect(trackKey(snapshotToInfo(snap({ genre: 'Pop' }), 0, 1_000_000))).toBe(trackKey(snapshotToInfo(snap(), 0, 1_000_000)));
  });
});

describe('NowPlaying store', () => {
  afterEach(() => vi.useRealTimers());

  it('stays empty and does not throw outside Tauri', async () => {
    const np = new NowPlaying();
    await np.start();
    expect(np.info).toBeNull();
    expect(np.getPosition(123)).toBe(0);
    np.stop();
  });

  it('tracks play / pause / seek and announces a settled track change once', () => {
    vi.useFakeTimers();
    const np = new NowPlaying({ trackSettleMs: 150 });
    const changes: (NowPlayingInfo | null)[] = [];
    const tracks: (string | null)[] = [];
    const seeks: number[][] = [];
    np.onChange((i) => changes.push(i));
    np.onTrackChange((i) => tracks.push(i ? `${i.artist} - ${i.title}` : null));
    np.onSeek((_i, from, to) => seeks.push([from, to]));

    np.ingest(snap(), 1000, 1_000_000);
    expect(np.getPosition(3000)).toBeCloseTo(12, 6);
    expect(tracks).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(tracks).toEqual(['Artist - Song']);

    // pause at 15 s
    np.ingest(snap({ playing: false, playbackRate: 0, elapsedTime: 15, timestampEpochMs: 1_005_000 }), 6000, 1_005_000);
    expect(np.getPosition(60_000)).toBe(15);
    // resume + seek to 100 s
    np.ingest(snap({ elapsedTime: 100, timestampEpochMs: 1_010_000 }), 11_000, 1_010_000);
    expect(np.getPosition(12_000)).toBeCloseTo(101, 6);
    expect(seeks).toHaveLength(1);
    expect(seeks[0][0]).toBeCloseTo(15, 6);
    expect(seeks[0][1]).toBeCloseTo(100, 6);
    vi.advanceTimersByTime(200);
    expect(tracks).toHaveLength(1); // same track

    // next track arrives in two bursts (title first, then artist/album)
    np.ingest(snap({ title: 'Next', elapsedTime: 0, timestampEpochMs: 1_020_000 }), 21_000, 1_020_000);
    vi.advanceTimersByTime(60);
    np.ingest(snap({ title: 'Next', artist: 'Other', album: 'B', duration: 180, elapsedTime: 0, timestampEpochMs: 1_020_000 }), 21_060, 1_020_060);
    vi.advanceTimersByTime(200);
    expect(tracks).toEqual(['Artist - Song', 'Other - Next']);
    expect(changes.length).toBe(5);
    expect(seeks).toHaveLength(1);

    // stale snapshot (older seq) is ignored
    np.ingest({ ...snap(), seq: 1, title: 'Old' }, 22_000, 1_021_000);
    expect(np.info?.title).toBe('Next');
  });

  it('seekConfirmMs: a position bounce (there and back) is not a seek, a real seek still is', () => {
    vi.useFakeTimers();
    const np = new NowPlaying({ trackSettleMs: 0, seekConfirmMs: 300 });
    const seeks: number[][] = [];
    const jumps: number[][] = [];
    np.onSeek((_i, from, to) => seeks.push([from, to]));
    np.onPositionJump((from, to) => jumps.push([from, to]));
    np.ingest(snap({ elapsedTime: 90, timestampEpochMs: 1_000_000 }), 1000, 1_000_000);
    // the player reports an old position (the last seek target) for a moment, then the right one
    np.ingest(snap({ elapsedTime: 29.7, timestampEpochMs: 1_002_000 }), 3000, 1_002_000);
    vi.advanceTimersByTime(120);
    np.ingest(snap({ elapsedTime: 92.12, timestampEpochMs: 1_002_120 }), 3120, 1_002_120);
    vi.advanceTimersByTime(400);
    np.confirmSeek(3600);
    expect(jumps).toHaveLength(2); // both raw jumps are reported (song log)
    expect(seeks).toHaveLength(0);
    expect(np.getPosition(4120)).toBeCloseTo(93.12, 6);

    // a real seek is confirmed after the debounce, measured from before the jump
    np.ingest(snap({ elapsedTime: 150, timestampEpochMs: 1_010_000 }), 11_000, 1_010_000);
    expect(seeks).toHaveLength(0);
    np.confirmSeek(11_300);
    expect(seeks).toHaveLength(1);
    expect(seeks[0][0]).toBeCloseTo(100.3, 1);
    expect(seeks[0][1]).toBeCloseTo(150.3, 1);
    np.confirmSeek(12_000); // nothing pending
    expect(seeks).toHaveLength(1);
  });

  it('an update that repeats the elapsed time without a timestamp does not move the position', () => {
    vi.useFakeTimers();
    const np = new NowPlaying({ trackSettleMs: 0 });
    const seeks: number[][] = [];
    np.onSeek((_i, from, to) => seeks.push([from, to]));
    np.ingest(snap({ elapsedTime: 29.8, timestampEpochMs: 1_000_000 }), 1000, 1_000_000);
    // 60 s later: a metadata / artwork refresh carrying the same elapsed time and no timestamp
    np.ingest(snap({ elapsedTime: 29.8, timestampEpochMs: null, artworkData: 'QUJD', artworkMimeType: 'image/png' }), 61_000, 1_060_000);
    expect(np.getPosition(61_000)).toBeCloseTo(89.8, 6);
    expect(seeks).toHaveLength(0);
    expect(np.info?.artworkDataUrl).toContain('QUJD');
    // with a timestamp it is a real report and is taken
    np.ingest(snap({ elapsedTime: 29.8, timestampEpochMs: 1_061_000 }), 62_000, 1_061_000);
    expect(np.getPosition(62_000)).toBeCloseTo(29.8, 6);
    expect(seeks).toHaveLength(1);
  });

  it('filters by bundle id but keeps the raw snapshot', () => {
    vi.useFakeTimers();
    const np = new NowPlaying();
    const tracks: (string | null)[] = [];
    np.onTrackChange((i) => tracks.push(i?.title ?? null));
    np.ingest(snap(), 0, 1_000_000);
    vi.advanceTimersByTime(200);
    np.ingest(snap({ bundleId: 'com.apple.Safari', title: 'Video' }), 100, 1_000_100);
    vi.advanceTimersByTime(200);
    expect(np.info).toBeNull();
    expect(np.raw?.bundleId).toBe('com.apple.Safari');
    expect(tracks).toEqual(['Song', null]);

    const all = new NowPlaying({ bundleId: null, trackSettleMs: 0 });
    all.ingest(snap({ bundleId: 'com.spotify.client', title: 'S' }), 0, 1_000_000);
    expect(all.info?.title).toBe('S');
    expect(trackKey(all.info)).toContain('com.spotify.client');
  });
});

/**
 * Replays an adapter stream the way Rust does: diffed updates are merged into one state and a
 * full snapshot is emitted per update. Times are seconds on the capture's clock; `age` is how
 * old the update's timestamp was when it arrived (ms). Numbers below are from a recording of
 * Apple Music driven by play / pause / seek (10 Dec 2026).
 */
class Stream {
  readonly np: NowPlaying;
  readonly jumps: number[][] = [];
  readonly seeks: number[][] = [];
  private state: Partial<RawNowPlayingSnapshot> = {};
  /** `rateKey: false` = a player whose payload has no playbackRate (Rust fills in 1 / 0) */
  private readonly rateKey: boolean;
  constructor(rateKey = true, bundleId = 'com.apple.Music') {
    this.rateKey = rateKey;
    this.np = new NowPlaying({ trackSettleMs: 0, seekConfirmMs: 300 });
    this.np.onPositionJump((from, to) => this.jumps.push([from, to]));
    this.np.onSeek((_i, from, to) => this.seeks.push([from, to]));
    this.state = { bundleId, isAppleMusic: bundleId === 'com.apple.Music', playing: false, playbackRate: 0 };
  }
  perf(t: number): number { return 5000 + t * 1000; }
  at(t: number, diff: { playing?: boolean; rate?: number; el?: number; age?: number | null } & Partial<RawNowPlayingSnapshot>): this {
    const { playing, rate, el, age, ...rest } = diff;
    const wall = 1_000_000 + t * 1000;
    Object.assign(this.state, rest);
    if (playing !== undefined) this.state.playing = playing;
    if (rate !== undefined) this.state.playbackRate = rate;
    if (el !== undefined) this.state.elapsedTime = el;
    if (age === null) this.state.timestampEpochMs = null;
    else if (age !== undefined) this.state.timestampEpochMs = wall - age;
    if (!this.rateKey) this.state.playbackRate = this.state.playing ? 1 : 0;
    this.np.ingest(snap({ ...this.state, emittedAtEpochMs: wall }), this.perf(t), wall);
    // the store's own 300 ms confirmation, run on the replay clock
    this.pendingConfirm = t + 0.3;
    return this;
  }
  private pendingConfirm: number | null = null;
  /** position at `t` (fires a due seek confirmation first, like the timer would) */
  pos(t: number): number {
    if (this.pendingConfirm !== null && t >= this.pendingConfirm) {
      this.np.confirmSeek(this.perf(this.pendingConfirm));
      this.pendingConfirm = null;
    }
    return this.np.getPosition(this.perf(t));
  }
}

describe('effectivePlaying', () => {
  const s = (playing: boolean, playbackRate: number) => ({ playing, playbackRate });
  it('follows the flag and the rate when they agree, and counts a lone flag as playing', () => {
    expect(effectivePlaying(s(false, 1), null, true)).toBe(false);
    expect(effectivePlaying(s(true, 1), s(false, 0), false)).toBe(true);
    expect(effectivePlaying(s(true, 0), null, false)).toBe(true); // no history: as before
  });
  it('decides playing + zero rate by what changed', () => {
    expect(effectivePlaying(s(true, 0), s(false, 0), false)).toBe(true); // flag went up: resumed
    expect(effectivePlaying(s(true, 0), s(true, 1), true)).toBe(false); // rate dropped: paused
    expect(effectivePlaying(s(true, 0), s(true, 0), true)).toBe(true); // nothing new: as before
    expect(effectivePlaying(s(true, 0), s(true, 0), false)).toBe(false);
  });
});

describe('pause / resume (recorded adapter sequences)', () => {
  afterEach(() => vi.useRealTimers());

  it('resume after a 10 s pause: no forward jump while the timestamp is still the paused one', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(0.5, { playing: true, rate: 1, el: 60, age: 96 });
    // `playing: false` alone still carries the pair of the seek (60 s): the position holds
    st.at(3.579, { playing: false });
    expect(st.pos(3.7)).toBeCloseTo(63.175, 3); // was 60
    st.at(3.803, { rate: 0, el: 63.16, age: 187 });
    expect(st.pos(13.8)).toBeCloseTo(63.16, 6);
    expect(st.np.info?.playing).toBe(false);
    // `playing` alone: rate still 0, timestamp 10.3 s old
    st.at(13.896, { playing: true });
    expect(st.np.info?.playing).toBe(true);
    expect(st.np.info?.playbackRate).toBe(1);
    expect(st.pos(13.896)).toBeCloseTo(63.16, 6); // was 73.44
    expect(st.pos(14.0)).toBeCloseTo(63.264, 3);
    st.at(14.101, { rate: 1, age: 97.6 });
    // the player itself reported 63.519 between 14.23 and 14.38
    expect(Math.abs(st.pos(14.3) - 63.519)).toBeLessThan(0.12);
    expect(st.pos(18.4)).toBeCloseTo(63.16 + 18.4 - 14.0034, 3);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('holds the resume time base when the fresh timestamp comes seconds later (or never)', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(0, { playing: true, rate: 1, el: 0, age: 100 });
    st.at(0.1, { playing: false });
    st.at(0.3, { rate: 0, el: 0.23, age: 190 });
    st.at(223.2, { playing: true }); // 223 s later
    expect(st.pos(223.5)).toBeCloseTo(0.53, 3);
    // an artwork refresh in between repeats the stale pair
    st.at(225, { artworkData: 'QUJD', artworkMimeType: 'image/png' });
    expect(st.pos(226)).toBeCloseTo(3.03, 3);
    expect(st.np.info?.artworkDataUrl).toContain('QUJD');
    st.at(232.2, { rate: 1, age: 9000 + 60 }); // timestamp of the real start, delivered 9 s late
    expect(st.pos(233)).toBeCloseTo(0.23 + 233 - 223.14, 3);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('pausing a song that runs from its start pair does not fall back to 0', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(245.2, { playing: true, rate: 1, el: 0, age: 245_224, duration: 280 });
    expect(st.pos(246)).toBeCloseTo(246.024, 3);
    st.at(250, { playing: false });
    st.at(250.1, { artworkData: 'QUJD', artworkMimeType: 'image/png' });
    expect(st.pos(255)).toBeCloseTo(250.024, 3); // was 0
    // the paused pair never arrives; the resume continues from the held position
    st.at(260, { playing: true });
    expect(st.pos(261)).toBeCloseTo(251.024, 3);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('a pause that never sends `playing: false` stops the position, its resume does not seek', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(14.101, { playing: true, rate: 1, el: 63.16, age: 97.6 });
    st.at(18.895, { rate: 0, el: 67.832, age: 186 }); // playing stays true
    expect(st.np.info?.playing).toBe(false);
    expect(st.np.info?.playbackRate).toBe(0);
    expect(st.pos(30.9)).toBeCloseTo(67.832, 6); // was 79.84
    st.at(24, { artworkData: 'QUJD', artworkMimeType: 'image/png' });
    expect(st.np.info?.playing).toBe(false);
    st.at(31.073, { rate: 1, age: 99.9 });
    expect(st.np.info?.playing).toBe(true);
    expect(Math.abs(st.pos(35.97) - 72.893)).toBeLessThan(0.12);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('a pause shorter than a second', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(31.073, { playing: true, rate: 1, el: 67.832, age: 99.9 });
    st.at(36.172, { playing: false });
    st.at(36.386, { rate: 0, el: 73.029, age: 187 });
    st.at(36.847, { playing: true });
    expect(st.pos(36.9)).toBeCloseTo(73.082, 3);
    st.at(36.968, { rate: 1, el: 73.03, age: 94.6 });
    expect(Math.abs(st.pos(40.96) - 77.173)).toBeLessThan(0.12);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('a seek while paused is one seek; the resume after it starts from the new position', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(36.968, { playing: true, rate: 1, el: 73.03, age: 94.6 });
    st.at(41.157, { playing: false });
    st.at(41.381, { rate: 0, el: 77.302, age: 189 });
    st.at(44.539, { el: 100, age: 165 });
    expect(st.pos(47.5)).toBe(100);
    expect(st.jumps).toHaveLength(1);
    expect(st.seeks).toHaveLength(1);
    expect(st.seeks[0][0]).toBeCloseTo(77.302, 3);
    expect(st.seeks[0][1]).toBe(100);
    st.at(47.638, { playing: true }); // pair of the paused seek, 3.3 s old
    expect(st.pos(47.7)).toBeCloseTo(100.062, 3);
    st.at(47.849, { rate: 1, age: 99.5 });
    expect(Math.abs(st.pos(52.75) - 105.055)).toBeLessThan(0.12);
    expect(st.jumps).toHaveLength(1);
    expect(st.seeks).toHaveLength(1);
  });

  it('a player without playbackRate: the resume carries only the flag', () => {
    vi.useFakeTimers();
    const st = new Stream(false, 'com.spotify.client');
    st.at(0, { playing: true, el: 30, age: 50 });
    expect(st.np.info?.playbackRate).toBe(1);
    expect(st.pos(5)).toBeCloseTo(35.05, 3);
    st.at(5.1, { playing: false, el: 35.1, age: 40 });
    st.at(65, { playing: true }); // no new timestamp
    expect(st.pos(66)).toBeCloseTo(36.1, 3);
    // a resume that does bring a fresh pair is taken as it is
    st.at(70, { playing: false, el: 40.1, age: 20 });
    st.at(80, { playing: true, el: 40.1, age: 150 });
    expect(st.pos(81)).toBeCloseTo(41.25, 3);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });

  it('real seeks while playing and around a resume still count', () => {
    vi.useFakeTimers();
    const st = new Stream();
    st.at(0, { playing: true, rate: 1, el: 246.7, age: 100 });
    st.at(0.5, { el: 60, age: 96 }); // scrub back while playing
    expect(st.pos(1)).toBeCloseTo(60.596, 3);
    expect(st.seeks).toHaveLength(1);
    expect(st.seeks[0][1]).toBeCloseTo(60.3 + 0.096, 2);
    // pause, then resume at another position with a fresh pair
    st.at(3.6, { playing: false });
    st.at(3.8, { rate: 0, el: 63.16, age: 187 });
    st.at(13.9, { playing: true });
    st.at(14.1, { rate: 1, el: 120, age: 98 });
    expect(st.pos(15)).toBeCloseTo(120.998, 3);
    expect(st.seeks).toHaveLength(2);
    expect(st.jumps).toHaveLength(2);
  });

  it('a song change during or right after a pause starts the new song from its own time base', () => {
    vi.useFakeTimers();
    const st = new Stream();
    const tracks: (string | null)[] = [];
    st.np.onTrackChange((i) => tracks.push(i?.title ?? null));
    st.at(0, { playing: true, rate: 1, el: 100, age: 100 });
    st.at(2, { playing: false });
    st.at(2.2, { rate: 0, el: 102, age: 190 });
    // next track chosen while paused, then played: elapsed 0 stamped at the start
    st.at(20, { title: 'Next', duration: 180, el: 0, age: 60 });
    expect(st.pos(25)).toBe(0);
    st.at(30, { playing: true });
    expect(st.pos(31)).toBeCloseTo(1, 3);
    st.at(30.2, { rate: 1, age: 100 });
    // a track that advances on its own: playing, elapsed 0, timestamp = when it started
    st.at(200, { title: 'Third', duration: 150, el: 0, age: 400 });
    expect(st.pos(245)).toBeCloseTo(45.4, 3);
    st.at(245, { artworkData: 'QUJD', artworkMimeType: 'image/png' });
    expect(st.pos(246.8)).toBeCloseTo(47.2, 3);
    expect(tracks).toEqual(['Song', 'Next', 'Third']);
    expect(st.jumps).toHaveLength(0);
    expect(st.seeks).toHaveLength(0);
  });
});

describe('cache (outside Tauri)', () => {
  it('round-trips through the fallback store', async () => {
    expect(await cacheGet('missing-key')).toBeNull();
    await cachePut('k1', '{"a":1}');
    expect(await cacheGet('k1')).toBe('{"a":1}');
  });
});
