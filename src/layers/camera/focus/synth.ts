// Local focus-cue synthesis (Stage 3b). When a line is in 'track' / 'journey' camera mode but
// the Director sent no focus cue for it (scheduler not landed yet, or `&cammode=` forcing a
// mode for inspection), the CameraLayer derives the cues itself from the word timings — pure
// in (line, time, beat length), so it is seek-safe like the Director's own cues:
//
//   track   'track' on the sung word (spring follow) · held / melisma word → 'hold-push'
//           (long strong hold → 'hold-orbit') · spelled word → 'letter-snap' per letter ·
//           'reveal' of the whole line over the end of the last word
//   journey 'fly-to' into every word, arriving as it is sung (≤ 1 beat of travel, long tail),
//           holding on it in between (spring) · vocal words / reveal as in track
//   fast-sung words (src/plan/phrases.ts) are framed by phrase chunk, not word by word; a fast
//   line never flies (journey → track)
import type { CameraCueState, DirectorLine } from '../../../core/types';
import { isFastLine, phraseChunks } from '../../../plan/phrases';
import { TRACK_ANTICIPATE_GAP_SHARE, trackSettleSec } from './moves';
import type { VocalState } from '../../shared/vocalState';
import type { CameraMode } from '../../shared/cameraMode';

export interface SynthInput {
  line: DirectorLine;
  mode: CameraMode;
  time: number;
  beatSec: number;
  /** effective vocal state of word i (null = normal) */
  vocal(i: number): VocalState | null;
}

const isLetter = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** character index of the u-th letter of `text` (units of a spelled word) */
export function letterCharIndex(text: string, unit: number, unitCount: number): number {
  const chars = [...text];
  const letters: number[] = [];
  chars.forEach((c, i) => { if (isLetter(c)) letters.push(i); });
  if (letters.length === 0) return 0;
  const ord = unitCount === letters.length ? unit : Math.floor(((unit + 0.5) * letters.length) / Math.max(1, unitCount));
  return letters[Math.max(0, Math.min(letters.length - 1, ord))];
}

/**
 * When the line-end reveal runs: over the end of the last word, finishing ~½ beat after it
 * (the line holds that long before leaving). A last word with a vocal treatment (held note,
 * spelled…) keeps the camera until its last ~40 % of the reveal length.
 */
export function revealWindow(line: DirectorLine, beatSec: number, lastVocal: VocalState | null = null): { start: number; duration: number } | null {
  const words = line.line.words;
  const last = words[words.length - 1];
  if (!last) return null;
  const duration = Math.min(1.6, Math.max(0.7, 2 * beatSec));
  const sungEnd = Math.max(last.end, lastVocal?.end ?? -Infinity);
  const end = sungEnd + 0.5 * beatSec;
  let start = Math.max(last.start + Math.min(0.5, 0.4 * (last.end - last.start)), end - duration);
  if (lastVocal) start = Math.max(start, sungEnd - 0.4 * duration);
  return { start, duration: Math.max(0.3, end - start) };
}

export function synthFocusCues(inp: SynthInput): CameraCueState[] {
  const { line, mode, time, beatSec } = inp;
  if (mode === 'static') return [];
  const words = line.line.words;
  if (words.length === 0) return [];
  const li = line.lineIndex;
  const seed = line.plan.variantSeed >>> 0;
  const intensity = Math.max(0.35, line.plan.intensity);
  const base = { intensity, seed, big: false, reason: 'synth' } as const;
  const cue = (id: string, start: number, duration: number, focus: CameraCueState['focus'], sign = 1): CameraCueState => ({
    ...base, id, start, duration, progress: Math.min(1, Math.max(0, (time - start) / Math.max(1e-3, duration))), sign, focus,
  });

  // line end: reveal
  const rw = revealWindow(line, beatSec, inp.vocal(words.length - 1));
  if (rw && time >= rw.start && time < rw.start + rw.duration) {
    return [cue('reveal', rw.start, rw.duration, { mode: 'line', lineIndex: li, wordIndex: line.heroWordIndex }, seed % 2 ? 1 : -1)];
  }
  if (rw && time >= rw.start + rw.duration) return []; // revealed: the idle rig keeps the line framed

  // the word being sung (or about to be)
  const chunks = phraseChunks(words, beatSec);
  const flies = mode === 'journey' && !isFastLine(chunks, words.length);
  // track anticipation: the spring is aimed at a phrase its settle time before it is sung
  // (≤ TRACK_ANTICIPATE_GAP_SHARE of the gap since the previous word), so it is framed on time
  const settle = Math.max(0.05, trackSettleSec(intensity));
  const ahead = (i: number) => (i === 0 ? settle : Math.max(0.05, Math.min(settle, TRACK_ANTICIPATE_GAP_SHARE * (words[i].start - words[i - 1].start))));
  const lead = flies ? flightTime(words, 0, beatSec) : settle;
  // k: the word being sung (vocal treatments, flights); kt: the phrase the camera aims at
  let k = 0;
  for (let i = 0; i < words.length; i++) if (time >= words[i].start - (i === 0 ? lead : 0.05)) k = i;
  let kt = 0;
  for (const c of chunks) if (time >= words[c.from].start - (flies ? (c.from === 0 ? lead : 0.05) : ahead(c.from))) kt = c.from;
  kt = Math.max(kt, chunks.find((c) => c.from <= k && k <= c.to)?.from ?? 0);

  // journey: fly into word k until it is sung
  if (flies) {
    const fly = flightTime(words, k, beatSec);
    const arrive = words[k].start;
    if (time < arrive && time >= arrive - fly) {
      return [cue('fly-to', arrive - fly, fly, { mode: 'word', lineIndex: li, wordIndex: k, prevWordIndex: k - 1, since: arrive - fly }, k % 2 ? 1 : -1)];
    }
    // already flying to the next word?
    const n = k + 1;
    if (n < words.length) {
      const fn = flightTime(words, n, beatSec);
      if (time >= words[n].start - fn) {
        return [cue('fly-to', words[n].start - fn, fn, { mode: 'word', lineIndex: li, wordIndex: n, prevWordIndex: k, since: words[n].start - fn }, n % 2 ? 1 : -1)];
      }
    }
  }

  const w = words[k];
  const v = inp.vocal(k);
  // a held word hands the frame over in time for the next word (anticipation); spelled letters keep theirs
  const holds = v?.style === 'held' || v?.style === 'melisma';
  const handOver = holds && k + 1 < words.length && !flies ? words[k + 1].start - ahead(k + 1) : Infinity;
  if (v && time >= v.start && time < Math.min(v.end, Math.max(v.start + 0.05, handOver))) {
    if (v.style === 'spelled') {
      const u = Math.max(0, v.unitIndex);
      const unit = v.units[Math.min(u, v.units.length - 1)];
      return [cue('letter-snap', unit.start, Math.max(0.05, unit.end - unit.start), {
        mode: 'letter', lineIndex: li, wordIndex: k, letterIndex: letterCharIndex(w.text, u, v.units.length), since: unit.start,
      })];
    }
    if (v.style === 'held' || v.style === 'melisma') {
      const dur = v.end - v.start;
      const orbit = v.style === 'held' && v.strength > 0.6 && dur > 3 * beatSec && (seed >> 3) % 2 === 0;
      return [cue(orbit ? 'hold-orbit' : 'hold-push', v.start, dur, { mode: 'word', lineIndex: li, wordIndex: k, since: v.start }, seed % 2 ? 1 : -1)];
    }
  }
  const ch = chunks.find((c) => c.from <= kt && kt <= c.to) ?? { from: kt, to: kt };
  const f0 = words[ch.from];
  const since = ch.from === 0 ? f0.start - lead : f0.start - (flies ? 0.05 : ahead(ch.from));
  return [{
    ...base, id: 'track', start: line.words[0]?.appearTime ?? words[0].start, duration: Math.max(1e-3, line.line.end - words[0].start),
    progress: 0.5, sign: 1,
    focus: { mode: 'word', lineIndex: li, wordIndex: ch.from, ...(ch.to > ch.from ? { toWordIndex: ch.to } : {}), prevWordIndex: ch.from - 1, since },
  }];
}

/** travel time into word i: ≤ 1 beat, ≤ 70 % of the gap since the previous word started, ≥ 0.18 s */
export function flightTime(words: readonly { start: number }[], i: number, beatSec: number): number {
  const gap = i > 0 ? words[i].start - words[i - 1].start : Infinity;
  return Math.max(0.18, Math.min(beatSec, 0.7 * gap, 0.6));
}
