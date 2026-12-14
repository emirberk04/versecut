// Which now-playing apps the visualizer follows. Pure; unit-tested.
//
// macOS has ONE now-playing app at a time (whatever played last), and it is not always a music
// player: a video in a browser tab or a podcast takes it over. Songs come from music players;
// a browser tab's "title" is a page or video name that would only produce wrong lyric lookups,
// so browsers and video / spoken-word apps are ignored. Anything else that reports a title is
// treated as a music player (there are many small ones), LRCLIB simply finds nothing for the rest.

export type PlayerKind = 'music' | 'browser' | 'video' | 'other';

export const APPLE_MUSIC_BUNDLE_ID = 'com.apple.Music';
export const SPOTIFY_BUNDLE_ID = 'com.spotify.client';

/** music players we know by name (the UI can say "Spotify" instead of a bundle id) */
export const MUSIC_PLAYERS: Readonly<Record<string, string>> = {
  [APPLE_MUSIC_BUNDLE_ID]: 'Apple Music',
  [SPOTIFY_BUNDLE_ID]: 'Spotify',
  'com.tidal.desktop': 'TIDAL',
  'com.deezer.deezer-desktop': 'Deezer',
  'com.amazon.music': 'Amazon Music',
  'com.qobuz.desktop': 'Qobuz',
  'com.swinsian.Swinsian': 'Swinsian',
  'com.coppertino.Vox': 'VOX',
  'co.bbbb.Doppler': 'Doppler',
};

/** bundle id prefixes of browsers (their helpers share the prefix) */
const BROWSER_PREFIXES = [
  'com.apple.Safari', 'com.apple.WebKit', 'com.google.Chrome', 'org.chromium.Chromium', 'org.mozilla.firefox',
  'org.mozilla.nightly', 'company.thebrowser.Browser', 'company.thebrowser.dia', 'com.microsoft.edgemac', 'com.brave.Browser',
  'com.operasoftware.Opera', 'com.vivaldi.Vivaldi', 'com.kagi.kagimacOS', 'com.duckduckgo.macos.browser', 'app.zen-browser.zen',
];

/** video / spoken-word apps: never a song with lyrics */
const VIDEO_PREFIXES = ['com.apple.TV', 'com.apple.podcasts', 'com.apple.QuickTimePlayerX', 'com.apple.iBooksX', 'com.apple.VoiceMemos'];

function hasPrefix(id: string, prefixes: readonly string[]): boolean {
  return prefixes.some((p) => id === p || id.startsWith(`${p}.`));
}

function kindOf(id: string): PlayerKind {
  if (id in MUSIC_PLAYERS) return 'music';
  if (hasPrefix(id, BROWSER_PREFIXES)) return 'browser';
  if (hasPrefix(id, VIDEO_PREFIXES)) return 'video';
  return 'other';
}

/**
 * Kind of the now-playing app. The parent app decides when there is one (Safari plays through
 * "com.apple.WebKit.GPU" with parent "com.apple.Safari"; a web app wrapper is its own parent).
 */
export function playerKind(bundleId: string | null | undefined, parentBundleId?: string | null): PlayerKind {
  if (parentBundleId) {
    const parent = kindOf(parentBundleId);
    if (parent !== 'other') return parent;
  }
  if (!bundleId) return 'other';
  const own = kindOf(bundleId);
  // a helper of a known music player ("com.spotify.client.helper")
  if (own === 'other' && Object.keys(MUSIC_PLAYERS).some((p) => bundleId.startsWith(`${p}.`))) return 'music';
  return own;
}

/** Does the visualizer follow this app? Music players and unknown apps yes; browsers and video apps no. */
export function followsPlayer(bundleId: string | null | undefined, parentBundleId?: string | null): boolean {
  const kind = playerKind(bundleId, parentBundleId);
  return kind === 'music' || kind === 'other';
}

/**
 * An advertisement / promo spot reported as a "track" (Spotify's free tier: seen on 9 Dec 2026 as
 * artist "Spotify", no album, 15–21 s). Not a song: no lyrics lookup, no plan, no log file.
 * Deliberately narrow — a real song is never dropped for being short or albumless alone.
 */
export function isAdLike(t: { bundleId?: string | null; title?: string | null; artist?: string | null; album?: string | null; duration?: number | null }): boolean {
  const artist = (t.artist ?? '').trim().toLowerCase();
  const title = (t.title ?? '').trim().toLowerCase();
  const album = (t.album ?? '').trim();
  const short = t.duration != null && t.duration > 0 && t.duration <= 61;
  if (title === 'advertisement' || artist === 'advertisement') return true;
  if (/^spotify(:ad:|\s*—\s*advert)/.test(title)) return true;
  // the player advertising itself: its own name as the artist, no album, spot length
  const self = artist !== '' && [playerName(t.bundleId)?.toLowerCase(), 'spotify'].includes(artist);
  return self && album === '' && short;
}

/** Display name of a known music player, else null. */
export function playerName(bundleId: string | null | undefined, parentBundleId?: string | null): string | null {
  for (const id of [parentBundleId, bundleId]) {
    if (!id) continue;
    if (id in MUSIC_PLAYERS) return MUSIC_PLAYERS[id];
    const base = Object.keys(MUSIC_PLAYERS).find((p) => id.startsWith(`${p}.`));
    if (base) return MUSIC_PLAYERS[base];
  }
  return null;
}
