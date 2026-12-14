// Shared by the sync calibration: `&syncdump` files (src/debug/syncDump.ts) + the lyric cache.
import { readdirSync, readFileSync } from 'node:fs';
import { recordToLyrics, type LrclibRecord } from '../../src/core/lyrics/LyricsService';
import type { LyricsResult } from '../../src/core/types';
import { VocalActivity, type VocalSample } from '../../src/core/audio/vocal';

export interface DumpFrame { t: number; db: Float32Array }
export interface Dump { name: string; binHz: number; frames: DumpFrame[] }

const SR = 48000;
const FFT = 2048;

export function loadDump(path: string, name: string): Dump {
  const frames: DumpFrame[] = [];
  let binHz = SR / FFT;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line) as { t: string; binHz: number; lo: number; n: number; times: number[]; data: string };
    if (r.t !== 'spec') continue;
    binHz = r.binHz;
    const bytes = Buffer.from(r.data, 'base64');
    for (let i = 0; i < r.times.length; i++) {
      const db = new Float32Array(FFT / 2).fill(-200);
      for (let k = 0; k < r.n; k++) db[r.lo + k] = bytes[i * r.n + k] / 2 - 120;
      frames.push({ t: r.times[i], db });
    }
  }
  // the first frames of the next track can land in this file before the track change is seen
  for (let i = frames.length - 1; i > 0 && i > frames.length - 240; i--) {
    if (frames[i].t < frames[i - 1].t - 5) { frames.length = i; break; }
  }
  return { name, binHz, frames };
}

export function listDumps(dir: string, filter?: RegExp): { path: string; name: string }[] {
  return readdirSync(dir)
    .filter((f) => f.startsWith('syncdump_') && f.endsWith('.jsonl'))
    .map((f) => ({ path: `${dir}/${f}`, name: f.slice('syncdump_'.length, -'.jsonl'.length) }))
    .filter((d) => !filter || filter.test(d.name));
}

const safe = (s: string) => Array.from(s).map((c) => (/[A-Za-z0-9_-]/.test(c) ? c : '-')).join('').slice(0, 96 - 'syncdump_'.length);

/** The cached LRCLIB record of a dump (matched by the sanitised "<artist>-<title>" file name). */
export function lyricsFor(cacheDir: string, dumpName: string): { lyrics: LyricsResult; duration: number; key: string } | null {
  for (const f of readdirSync(cacheDir).filter((n) => n.endsWith('.json'))) {
    const entry = JSON.parse(readFileSync(`${cacheDir}/${f}`, 'utf8')) as { key: string; value: string };
    const m = /^lrc:(.*)\|(.*)\|(.*)\|(\d+)$/.exec(entry.key);
    if (!m) continue;
    const rec = (JSON.parse(entry.value) as { record: LrclibRecord | null }).record;
    if (!rec) continue;
    // the cache key is lower-cased; the dump name keeps the case
    if (safe(`${m[1]}-${m[2]}`) !== safe(dumpName.toLowerCase()) && safe(`${rec.artistName}-${rec.trackName}`.toLowerCase()) !== safe(dumpName.toLowerCase())) continue;
    const duration = Number(m[4]);
    return { lyrics: recordToLyrics(rec, duration, 'cache'), duration, key: entry.key.replace(/^lrc:/, '') };
  }
  return null;
}

/** Vocal-like level of a dump: samples on the song-position clock (seconds). */
export function vocalOf(dump: Dump): (VocalSample & { pos: number })[] {
  const va = new VocalActivity(Math.round(dump.binHz * FFT), FFT);
  const out: (VocalSample & { pos: number })[] = [];
  const tmp: VocalSample[] = [];
  for (const f of dump.frames) {
    tmp.length = 0;
    va.push(f.db, f.t * 1000, tmp);
    for (const s of tmp) out.push({ ...s, pos: s.t / 1000 });
  }
  return out;
}
