import { describe, expect, it } from 'vitest';
import { NowPlaying, positionAt, snapshotToInfo, trackKey, type RawNowPlayingSnapshot } from './NowPlaying';
import { followsPlayer, isAdLike, playerKind, playerName } from './players';

// The shape of what Spotify's desktop app reports through mediaremote-adapter, as built by
// src-tauri/src/now_playing.rs (recorded on macOS 27, titles replaced): no playbackRate, no
// uniqueIdentifier, no genre; its own process id; artwork present.
let seq = 1000;
function spotify(over: Partial<RawNowPlayingSnapshot> = {}): RawNowPlayingSnapshot {
  return {
    active: true, title: 'Test Track', artist: 'Test Artist', album: 'Test Album', duration: 215.4, elapsedTime: 12.5,
    timestampEpochMs: 2_000_000, playing: true, playbackRate: 1 /* filled in by the Rust side from `playing` */,
    artworkData: 'QUJD', artworkMimeType: 'image/jpeg', bundleId: 'com.spotify.client', parentBundleId: null,
    isAppleMusic: false, uniqueId: null, trackNumber: 3, genre: null, processId: 4242,
    emittedAtEpochMs: 2_000_000, seq: ++seq, ...over,
  };
}

describe('players', () => {
  it('recognises an ad spot reported as a track, and nothing else', () => {
    // the shape seen in the 9 Dec 2026 log: the player as the artist, no album, 15–21 s
    expect(isAdLike({ bundleId: 'com.spotify.client', title: 'Promo title', artist: 'Spotify', album: '', duration: 21.08 })).toBe(true);
    expect(isAdLike({ bundleId: 'com.spotify.client', title: 'Advertisement', artist: '', album: '', duration: 30 })).toBe(true);
    // real songs: short, albumless or by an artist with a similar name
    expect(isAdLike({ bundleId: 'com.spotify.client', title: 'Test Track', artist: 'Test Artist', album: '', duration: 20 })).toBe(false);
    expect(isAdLike({ bundleId: 'com.spotify.client', title: 'Test Track', artist: 'Spotify', album: 'Spotify Singles', duration: 200 })).toBe(false);
    expect(isAdLike({ bundleId: 'com.spotify.client', title: 'Test Track', artist: 'Spotify', album: '', duration: 200 })).toBe(false);
    expect(isAdLike({ bundleId: 'com.apple.Music', title: 'Test Track', artist: 'Test Artist', album: 'Test Album', duration: 215 })).toBe(false);
    const np = new NowPlaying();
    np.ingest(spotify({ title: 'Promo title', artist: 'Spotify', album: '', duration: 15 }), 0, 2_000_000);
    expect(np.info).toBeNull();
    np.ingest(spotify(), 10, 2_000_010);
    expect(np.info?.title).toBe('Test Track');
  });

  it('knows the music players and their helpers', () => {
    expect(playerKind('com.apple.Music')).toBe('music');
    expect(playerKind('com.spotify.client')).toBe('music');
    expect(playerKind('com.spotify.client.helper')).toBe('music');
    expect(playerName('com.spotify.client')).toBe('Spotify');
    expect(playerName('com.spotify.client.helper')).toBe('Spotify');
    expect(playerName('com.apple.Music')).toBe('Apple Music');
    expect(playerName('org.example.player')).toBeNull();
  });

  it('ignores browsers (also through their helper process) and video / spoken-word apps', () => {
    // Safari plays through the WebKit GPU process
    expect(playerKind('com.apple.WebKit.GPU', 'com.apple.Safari')).toBe('browser');
    expect(followsPlayer('com.apple.WebKit.GPU', 'com.apple.Safari')).toBe(false);
    expect(followsPlayer('com.apple.WebKit.GPU', null)).toBe(false);
    expect(followsPlayer('com.google.Chrome')).toBe(false);
    expect(followsPlayer('com.google.Chrome.helper')).toBe(false);
    expect(followsPlayer('org.mozilla.firefox')).toBe(false);
    expect(followsPlayer('company.thebrowser.Browser')).toBe(false);
    expect(followsPlayer('com.apple.TV')).toBe(false);
    expect(followsPlayer('com.apple.podcasts')).toBe(false);
    // not a prefix match on a longer word
    expect(playerKind('com.apple.TVRemote')).toBe('other');
  });

  it('follows music players and unknown apps', () => {
    expect(followsPlayer('com.apple.Music')).toBe(true);
    expect(followsPlayer('com.spotify.client')).toBe(true);
    expect(followsPlayer('com.tidal.desktop')).toBe(true);
    expect(followsPlayer('org.example.smallplayer')).toBe(true);
    expect(followsPlayer(null)).toBe(true);
  });
});

describe('NowPlaying with Spotify', () => {
  it('accepts Spotify by default and builds the same info as for Apple Music', () => {
    const np = new NowPlaying({ trackSettleMs: 0 });
    np.ingest(spotify(), 1000, 2_000_400);
    const info = np.info!;
    expect(info.title).toBe('Test Track');
    expect(info.bundleId).toBe('com.spotify.client');
    expect(info.genre ?? null).toBeNull();
    expect(info.duration).toBeCloseTo(215.4, 6);
    expect(info.artworkDataUrl).toBe('data:image/jpeg;base64,QUJD');
    // stamped 400 ms before it arrived
    expect(np.getPosition(1000)).toBeCloseTo(12.9, 6);
    expect(np.getPosition(3000)).toBeCloseTo(14.9, 6);
  });

  it('pause holds the position, resume and seek follow the new stamp', () => {
    const np = new NowPlaying({ trackSettleMs: 0, seekConfirmMs: 0 });
    np.ingest(spotify(), 1000, 2_000_000);
    np.ingest(spotify({ playing: false, playbackRate: 0, elapsedTime: 20, timestampEpochMs: 2_007_500 }), 8500, 2_007_500);
    expect(np.info!.playing).toBe(false);
    expect(np.getPosition(60_000)).toBe(20);
    np.ingest(spotify({ elapsedTime: 20, timestampEpochMs: 2_060_000 }), 61_000, 2_060_000);
    expect(np.getPosition(62_000)).toBeCloseTo(21, 6);
    np.ingest(spotify({ elapsedTime: 150, timestampEpochMs: 2_063_000 }), 64_000, 2_063_000);
    expect(np.getPosition(64_500)).toBeCloseTo(150.5, 6);
  });

  it('a playing payload without a rate counts as rate 1', () => {
    const info = snapshotToInfo(spotify({ playbackRate: 0 }), 0, 2_000_000)!;
    expect(info.playbackRate).toBe(1);
    expect(positionAt(info, 2000)).toBeCloseTo(14.5, 6);
  });

  it('track identity does not need a unique id; the same song in another player is another track', () => {
    const a = snapshotToInfo(spotify(), 0, 2_000_000);
    const b = snapshotToInfo(spotify({ elapsedTime: 90 }), 0, 2_000_000);
    const next = snapshotToInfo(spotify({ title: 'Other Track' }), 0, 2_000_000);
    const music = snapshotToInfo(spotify({ bundleId: 'com.apple.Music', isAppleMusic: true }), 0, 2_000_000);
    expect(trackKey(a)).toBe(trackKey(b));
    expect(trackKey(a)).not.toBe(trackKey(next));
    expect(trackKey(a)).not.toBe(trackKey(music));
  });

  it('a browser tab taking over now-playing does not replace the song', () => {
    const np = new NowPlaying({ trackSettleMs: 0 });
    np.ingest(spotify(), 1000, 2_000_000);
    np.ingest(spotify({ bundleId: 'com.apple.WebKit.GPU', parentBundleId: 'com.apple.Safari', title: 'Some video', artist: '', album: '' }), 2000, 2_001_000);
    expect(np.info?.title ?? null).not.toBe('Some video');
  });

  it('an explicit bundle id keeps the old strict filter; null follows everything', () => {
    const strict = new NowPlaying({ trackSettleMs: 0, bundleId: 'com.apple.Music' });
    strict.ingest(spotify(), 1000, 2_000_000);
    expect(strict.info).toBeNull();
    const all = new NowPlaying({ trackSettleMs: 0, bundleId: null });
    all.ingest(spotify({ bundleId: 'com.google.Chrome', title: 'Tab' }), 1000, 2_000_000);
    expect(all.info!.title).toBe('Tab');
  });
});
