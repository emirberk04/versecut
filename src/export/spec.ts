// Clip export (package 10): what a clip is — range, format, file name. Pure; the tables that
// shape an export are at the top of this file.
import type { LyricLine } from '../core/types';

export type ClipAspect = 'vertical' | 'horizontal' | 'square';
export type ClipQuality = '1080' | '720';
export type ClipFps = 30 | 60;

export interface ClipOptions {
  aspect: ClipAspect;
  quality: ClipQuality;
  fps: ClipFps;
  /** song title + artist over the first seconds */
  titleTag: boolean;
  /** small "made with" line */
  credit: boolean;
  /** audio fades in / out, the picture fades to black at the end */
  fade: boolean;
  /** folder; '' = ~/Movies/<app name> */
  dir: string;
}

export const DEFAULT_CLIP_OPTIONS: ClipOptions = { aspect: 'vertical', quality: '1080', fps: 60, titleTag: true, credit: true, fade: true, dir: '' };

/** song seconds on the lyric clock */
export interface ClipRange { start: number; end: number }

export const CLIP = {
  /** a clip is at least / at most this long, seconds */
  minSec: 3,
  maxSec: 90,
  /** the range starts this long before the first word of its first line (the entrance leads the voice) … */
  leadSec: 0.6,
  /** … and ends this long after the last word of its last line (the held note, the exit) */
  tailSec: 1.2,
  /** fine nudge of either edge, seconds */
  nudgeSec: 0.25,
  /** the engine runs this long before the first encoded frame (springs, envelopes and palettes settle) */
  preRollSec: 2,
  /** the rehearsal pass (loads fonts, glyphs, emoji, shaders for the range) samples the range this often, seconds */
  rehearseStepSec: 1 / 6,
  /** fades when `fade` is on, seconds: audio in / out, picture out (the picture cuts in: edits start on the beat) */
  audioInSec: 0.06,
  audioOutSec: 0.7,
  videoOutSec: 0.5,
  /** key frame interval, seconds */
  keyEverySec: 2,
  /** title tag: appears / stays / fades, seconds from the clip start */
  tagInSec: 0.25,
  tagHoldSec: 3.2,
  tagFadeSec: 0.5,
} as const;

/** shorter edge of the frame in pixels */
const SHORT_EDGE: Record<ClipQuality, number> = { '1080': 1080, '720': 720 };
/** H.264 bits per second at 60 fps for a 1080-short-edge frame; 30 fps and 720 scale from it (grain and fine type need the headroom; every platform re-encodes anyway) */
const BITRATE_1080P60 = 16_000_000;

export interface OutputSize {
  width: number;
  height: number;
  /**
   * Device pixel ratio the engine renders the frame at. Grain, hairlines and jitter are sized in
   * css px for a window about 1000 px tall; a 1920-tall frame is that window at 2×, a 1080- or
   * 720-tall one at 1×.
   */
  pixelRatio: number;
  aspect: number;
}

export function outputSize(aspect: ClipAspect, quality: ClipQuality): OutputSize {
  const s = SHORT_EDGE[quality];
  const long = Math.round((s * 16) / 9 / 2) * 2;
  const [width, height] = aspect === 'vertical' ? [s, long] : aspect === 'horizontal' ? [long, s] : [s, s];
  return { width, height, pixelRatio: height >= 1600 ? 2 : 1, aspect: width / height };
}

export function clipBitrate(size: OutputSize, fps: ClipFps): number {
  const area = (size.width * size.height) / (1080 * 1920);
  return Math.round((BITRATE_1080P60 * area ** 0.85 * (fps === 60 ? 1 : 0.7)) / 1000) * 1000;
}

/** H.264 High; level 4.2 covers 1080p60, 4.0 the rest */
export function clipCodec(size: OutputSize, fps: ClipFps): string {
  return size.width * size.height > 1280 * 720 && fps === 60 ? 'avc1.64002A' : 'avc1.640028';
}

export function clampRange(r: ClipRange, duration: number): ClipRange {
  const dur = duration > 0 ? duration : Infinity;
  let start = Math.max(0, Math.min(r.start, dur - CLIP.minSec));
  let end = Math.min(dur, Math.max(r.end, start + CLIP.minSec));
  if (end - start > CLIP.maxSec) end = start + CLIP.maxSec;
  start = Math.round(start * 100) / 100;
  end = Math.round(end * 100) / 100;
  return { start, end };
}

/** when a line is sung: first word start … last word end */
export function sungSpan(line: LyricLine): { start: number; end: number } {
  const w = line.words;
  const start = w.length ? w[0].start : line.start;
  const end = w.length ? Math.max(w[w.length - 1].end, start) : line.end;
  return { start, end: Math.min(end, Math.max(line.end, start)) };
}

const sung = (l: LyricLine) => l.text.trim().length > 0;

/**
 * The range that shows lines `from` … `to` whole: from a little before the first word (never
 * into the previous line's last word) to a little after the last one (never into the next line's
 * first word).
 */
export function rangeForLines(lines: LyricLine[], from: number, to: number, duration: number): ClipRange | null {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const first = lines[a];
  const last = lines[b];
  if (!first || !last) return null;
  let start = sungSpan(first).start - CLIP.leadSec;
  for (let i = a - 1; i >= 0; i--) {
    if (!sung(lines[i])) continue;
    start = Math.max(start, Math.min(sungSpan(first).start - 0.05, sungSpan(lines[i]).end));
    break;
  }
  let end = sungSpan(last).end + CLIP.tailSec;
  for (let i = b + 1; i < lines.length; i++) {
    if (!sung(lines[i])) continue;
    end = Math.min(end, Math.max(sungSpan(last).end + 0.05, sungSpan(lines[i]).start - 0.05));
    break;
  }
  return clampRange({ start, end }, duration);
}

/** indices of the first and last sung line a range shows at least half of (−1, −1: none) */
export function linesInRange(lines: LyricLine[], r: ClipRange): [number, number] {
  let a = -1;
  let b = -1;
  lines.forEach((l, i) => {
    if (!sung(l)) return;
    const s = sungSpan(l);
    const mid = (s.start + s.end) / 2;
    if (mid >= r.start && mid <= r.end) { if (a < 0) a = i; b = i; }
  });
  return [a, b];
}

export type PresetId = 'hook' | 'chorus' | 'last30' | 's15' | 's30' | 's60';
export interface ClipPreset { id: PresetId; range: ClipRange }

/** consecutive sung lines of one section kind around `index` */
function blockAround(lines: LyricLine[], index: number): [number, number] {
  const kind = lines[index].section;
  let a = index;
  let b = index;
  while (a > 0 && lines[a - 1].section === kind && sung(lines[a - 1])) a--;
  while (b < lines.length - 1 && lines[b + 1].section === kind && sung(lines[b + 1])) b++;
  return [a, b];
}

/**
 * Quick ranges. `hook`: the chorus block around the hook line nearest to the playhead (the
 * plan's hook, src/plan/signature.ts). `chorus`: the chorus block nearest to the playhead.
 * `last30`: the 30 s just heard. `s15 / s30 / s60`: that long from the line at the playhead,
 * snapped to whole lines; without synced lyrics, that long up to the playhead.
 */
export function clipPresets(lines: LyricLine[], hookLines: number[] | null, position: number, duration: number): ClipPreset[] {
  const out: ClipPreset[] = [];
  const nearest = (idx: number[]) => idx.reduce((best, i) => (Math.abs(lines[i].start - position) < Math.abs(lines[best].start - position) ? i : best), idx[0]);
  const block = (i: number) => { const [a, b] = blockAround(lines, i); return rangeForLines(lines, a, b, duration); };
  const hooks = (hookLines ?? []).filter((i) => lines[i] && sung(lines[i]));
  if (hooks.length) {
    const r = block(nearest(hooks));
    if (r) out.push({ id: 'hook', range: r });
  }
  const chorus = lines.map((l, i) => (l.section === 'chorus' && sung(l) ? i : -1)).filter((i) => i >= 0);
  if (chorus.length) {
    const r = block(nearest(chorus));
    if (r && !out.some((p) => p.range.start === r.start && p.range.end === r.end)) out.push({ id: 'chorus', range: r });
  }
  if (position >= 8) out.push({ id: 'last30', range: clampRange({ start: Math.max(0, position - 30), end: position }, duration) });
  const here = lines.findIndex((l) => sung(l) && sungSpan(l).end >= position);
  if (here >= 0) {
    for (const [id, sec] of [['s15', 15], ['s30', 30], ['s60', 60]] as const) {
      const from = sungSpan(lines[here]).start;
      let to = here;
      while (to < lines.length - 1 && (!sung(lines[to + 1]) || sungSpan(lines[to + 1]).end - from <= sec)) to++;
      while (to > here && !sung(lines[to])) to--;
      const r = rangeForLines(lines, here, to, duration);
      if (r) out.push({ id, range: r });
    }
  }
  // no synced lyrics: the same lengths, ending at the playhead (what was just heard)
  if (!lines.some(sung) && position >= CLIP.minSec) {
    for (const [id, sec] of [['s15', 15], ['s30', 30], ['s60', 60]] as const) {
      if (id === 's30' && out.some((p) => p.id === 'last30')) continue;
      out.push({ id, range: clampRange({ start: Math.max(0, position - sec), end: position }, duration) });
    }
  }
  return out;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Artist - Title (1.02-1.32)" — the range as m.ss, safe in a file name */
export function clipFileName(artist: string, title: string, r: ClipRange): string {
  const stamp = (sec: number) => formatClock(sec).replace(':', '.');
  const who = [artist.trim(), title.trim()].filter(Boolean).join(' - ') || 'Clip';
  return `${who} (${stamp(r.start)}-${stamp(r.end)})`;
}

/** number of output frames of a range */
export function frameCount(r: ClipRange, fps: ClipFps): number {
  return Math.max(1, Math.round((r.end - r.start) * fps));
}

/**
 * The largest box of `aspect` inside an area (css px), centred, with a margin — where the stage
 * shows the export frame while the export sheet is open.
 */
export function fitBox(area: { left: number; top: number; width: number; height: number }, aspect: number, margin = 24): { left: number; top: number; width: number; height: number } {
  const w = Math.max(40, area.width - margin * 2);
  const h = Math.max(40, area.height - margin * 2);
  const width = Math.round(Math.min(w, h * aspect));
  const height = Math.round(width / aspect);
  return { left: Math.round(area.left + (area.width - width) / 2), top: Math.round(area.top + (area.height - height) / 2), width, height };
}
