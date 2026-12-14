// LRCLIB client: /api/get (exact) → /api/search (fallback), disk cache via Rust.

import type { LyricLine, LyricsResult } from '../types';
import { parseLrc } from './lrc';
import { restoreLatin } from '../text/script';
import { parseLyricsFile, wordSyncAgreesWithLrc, type WordSyncedLine } from './lyricsfile';
import { detectSections } from '../../plan/sections';
import { cacheGet, cachePut } from '../nowplaying/cache';
import { splitLineIntoWords, syllableSecForTempo } from '../timing/wordTiming';

const BASE = 'https://lrclib.net/api';
// Generic client id; LRCLIB asks clients to identify themselves.
const CLIENT_HEADER = { 'Lrclib-Client': 'music-vis/0.1 (desktop lyric visualizer)' };
const NEGATIVE_TTL_MS = 24 * 3600 * 1000;

export interface LrclibRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  hasWordSync?: boolean;
  lyricsfile?: string | null;
}

export interface TrackQuery {
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
}

interface CacheEntry {
  savedAt: number;
  record: LrclibRecord | null;
  via: 'lrclib-get' | 'lrclib-search';
  /** a word-synced alternative was looked for (upgradeWordSync), found or not */
  wsChecked?: boolean;
}

/**
 * Line-synced only? Another LRCLIB record of the same recording often carries real word timing
 * (10-song test: Adele "Someone Like You", Kendrick Lamar "HUMBLE." — /api/get returned a
 * line-only record while /api/search had word-synced ones). Take a word-synced record with the
 * same duration (±2 s) whose lyricsfile agrees with the line timing we have.
 */
export function pickWordSyncAlternative(current: LrclibRecord, candidates: LrclibRecord[], duration: number): LrclibRecord | null {
  if (!current.syncedLyrics) return null;
  const lrc = parseLrc(current.syncedLyrics);
  for (const c of candidates) {
    if (!c.hasWordSync || !c.lyricsfile || c.instrumental) continue;
    if (duration > 0 && Math.abs(c.duration - duration) > 2) continue;
    const words = parseLyricsFile(c.lyricsfile);
    if (!words || words.length < 3) continue;
    if (!wordSyncAgreesWithLrc(words, lrc)) continue;
    // its own LRC must agree too (a lyricsfile timed for another cut is rejected later anyway)
    if (c.syncedLyrics && !wordSyncAgreesWithLrc(words, parseLrc(c.syncedLyrics))) continue;
    return c;
  }
  return null;
}

async function upgradeWordSync(entry: CacheEntry, q: TrackQuery, signal?: AbortSignal): Promise<CacheEntry> {
  const r = entry.record;
  if (!r || r.hasWordSync || !r.syncedLyrics || r.instrumental) return { ...entry, wsChecked: true };
  try {
    const s = new URLSearchParams({ track_name: cleanTitle(q.title), artist_name: q.artist });
    const list = (await getJson<LrclibRecord[]>(`${BASE}/search?${s}`, signal)) ?? [];
    const alt = pickWordSyncAlternative(r, list, q.duration || r.duration);
    return alt ? { ...entry, record: alt, wsChecked: true } : { ...entry, wsChecked: true };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return entry; // network trouble: try again next time
  }
}

export function cacheKey(q: TrackQuery): string {
  return `lrc:${q.artist.toLowerCase()}|${q.title.toLowerCase()}|${q.album.toLowerCase()}|${Math.round(q.duration)}`;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(url, { headers: CLIENT_HEADER, signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status} for ${url}`);
  return (await res.json()) as T;
}

/** Strip "(feat. X)", "- Remastered 2011" etc. for search fallback. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, '')
    .trim();
}

function pickBest(results: LrclibRecord[], q: TrackQuery): LrclibRecord | null {
  const scored = results
    .map((r) => {
      let s = 0;
      if (r.syncedLyrics) s += 10;
      else if (r.instrumental) s += 4;
      else if (r.plainLyrics) s += 2;
      const dd = Math.abs(r.duration - q.duration);
      if (q.duration > 0) s += dd <= 2 ? 6 : dd <= 5 ? 3 : dd <= 10 ? 0 : -8;
      if (r.artistName.toLowerCase().includes(q.artist.toLowerCase().split(/[,&]/)[0].trim())) s += 3;
      if (cleanTitle(r.trackName).toLowerCase() === cleanTitle(q.title).toLowerCase()) s += 3;
      return { r, s };
    })
    .sort((a, b) => b.s - a.s);
  return scored.length && scored[0].s > 0 ? scored[0].r : null;
}

async function fetchRecord(q: TrackQuery, signal?: AbortSignal): Promise<CacheEntry> {
  const p = new URLSearchParams({
    track_name: q.title,
    artist_name: q.artist,
    album_name: q.album,
    duration: String(Math.round(q.duration)),
  });
  const exact = await getJson<LrclibRecord>(`${BASE}/get?${p}`, signal);
  if (exact && (exact.syncedLyrics || exact.instrumental)) {
    return { savedAt: Date.now(), record: exact, via: 'lrclib-get' };
  }
  const s = new URLSearchParams({ track_name: cleanTitle(q.title), artist_name: q.artist });
  const list = (await getJson<LrclibRecord[]>(`${BASE}/search?${s}`, signal)) ?? [];
  let best = pickBest(list, q);
  if (!best) {
    const s2 = new URLSearchParams({ q: `${q.artist} ${cleanTitle(q.title)}` });
    best = pickBest((await getJson<LrclibRecord[]>(`${BASE}/search?${s2}`, signal)) ?? [], q);
  }
  return { savedAt: Date.now(), record: best ?? exact, via: 'lrclib-search' };
}

export function buildLines(synced: string | WordSyncedLine[], songDuration: number): LyricLine[] {
  const raw = typeof synced === 'string'
    ? parseLrc(synced).map((l) => ({ ...l, words: [] as LyricLine['words'] }))
    : synced.map((l) => ({ time: l.start, text: l.text, words: l.words }));
  const lines: LyricLine[] = [];
  for (let i = 0; i < raw.length; i++) {
    const next = raw[i + 1];
    const end = next ? next.time : Math.max(raw[i].time + 4, songDuration || raw[i].time + 4);
    lines.push({
      index: i,
      text: raw[i].text,
      start: raw[i].time,
      end,
      words: raw[i].words,
      groupId: -1,
      section: 'verse',
    });
  }
  const { groupIds, sections } = detectSections(lines);
  lines.forEach((l, i) => {
    l.groupId = groupIds[i];
    l.section = sections[i];
  });
  return lines;
}

export async function fetchLyrics(q: TrackQuery, signal?: AbortSignal): Promise<LyricsResult> {
  const key = cacheKey(q);
  let entry: CacheEntry | null = null;
  let fromCache = false;
  try {
    const cached = await cacheGet(key);
    if (cached) {
      const e = JSON.parse(cached) as CacheEntry;
      if (e.record || Date.now() - e.savedAt < NEGATIVE_TTL_MS) {
        entry = e;
        fromCache = true;
      }
    }
  } catch {
    /* ignore broken cache */
  }
  if (!entry) {
    entry = await upgradeWordSync(await fetchRecord(q, signal), q, signal);
    cachePut(key, JSON.stringify(entry)).catch(() => {});
  } else if (!entry.wsChecked && entry.record && !entry.record.hasWordSync) {
    // cached before the upgrade existed: look once
    entry = await upgradeWordSync(entry, q, signal);
    if (entry.wsChecked) cachePut(key, JSON.stringify(entry)).catch(() => {});
  }

  return recordToLyrics(entry.record, q.duration, fromCache ? 'cache' : entry.record ? entry.via : 'none');
}

/**
 * A word-synced line the record gives no words for (seen: one line of Michael Jackson
 * "Billie Jean"; 1 of 126 word-synced records in the cache on 9 Dec 2026) would never be shown:
 * the plan has nothing to set. It gets the line-synced treatment instead — its text split by
 * syllables over the time to the next line.
 */
export function fillWordlessLines(lines: LyricLine[]): number {
  let filled = 0;
  for (const l of lines) {
    if (l.words.length || !l.text.trim()) continue;
    l.words = splitLineIntoWords(l, { maxSyllableSec: syllableSecForTempo(null) });
    if (l.words.length) filled++;
  }
  return filled;
}

/** One LRCLIB record → what the app shows (pure: no cache, no network). */
export function recordToLyrics(record: LrclibRecord | null, duration: number, source: LyricsResult['source']): LyricsResult {
  const fix = (t: string | null | undefined) => (t ? restoreLatin(t) : t ?? null);
  const r = record && { ...record, syncedLyrics: fix(record.syncedLyrics), plainLyrics: fix(record.plainLyrics), lyricsfile: fix(record.lyricsfile) };
  const none: LyricsResult = { source, synced: false, wordSynced: false, instrumental: false, lines: [] };
  if (!r) return none;
  if (r.instrumental) return { ...none, instrumental: true };
  let wordLines = r.hasWordSync && r.lyricsfile ? parseLyricsFile(r.lyricsfile) : null;
  // a lyricsfile timed against another cut of the song is worse than line timing: drop it
  if (wordLines && r.syncedLyrics && !wordSyncAgreesWithLrc(wordLines, parseLrc(r.syncedLyrics))) {
    console.warn('[lyrics] word-synced lyricsfile disagrees with the LRC timing; using line sync');
    wordLines = null;
  }
  if (!r.syncedLyrics && !wordLines) return { ...none, plainText: r.plainLyrics ?? undefined };
  const lines = buildLines(wordLines ?? r.syncedLyrics!, duration);
  if (wordLines) fillWordlessLines(lines);
  return {
    source,
    synced: true,
    wordSynced: !!wordLines,
    instrumental: false,
    lines,
    plainText: r.plainLyrics ?? undefined,
  };
}
