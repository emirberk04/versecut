// Effective vocal state of a word for the layers (Stage 3b). Normally this is just the
// Director's DirectorWord.vocal / vocalProgress / unitIndex. Missing pieces are filled in from
// the word timing (so a VocalInfo without units still works), and the debug override
// `&vocal=<style>` forces a treatment on hero words (timed from the word itself), so text and
// camera can be inspected before / without the detector. Pure in (word, time).
import type { DirectorWord, LyricWord, VocalInfo, VocalStyle } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';

export interface VocalUnit { text: string; start: number; end: number }

export interface VocalState {
  style: Exclude<VocalStyle, 'normal'>;
  /** 0..1 */
  strength: number;
  /** 0..1 linear through the sung word (0 before, 1 after) */
  progress: number;
  /** current unit, −1 before the first */
  unitIndex: number;
  /** always ≥ 1 entry (song times) */
  units: VocalUnit[];
  /** [from, to) character range being stretched (held / melisma) */
  stretchRange: [number, number];
  /** song times of the sung word */
  start: number;
  end: number;
  /** progress (0..1) at which the treatment became known; 0 = known before the word */
  knownAtProgress: number;
}

const VOWELS = /[aeiouyAEIOUY]/;

/** First run of vowels in the text ([from, to) indices); the middle letter when there is none. */
export function defaultStretchRange(text: string): [number, number] {
  const chars = [...text];
  let a = chars.findIndex((c) => VOWELS.test(c));
  if (a < 0) a = Math.floor(chars.length / 2);
  let b = a + 1;
  while (b < chars.length && VOWELS.test(chars[b])) b++;
  return [a, Math.max(a + 1, Math.min(chars.length, b))];
}

const isLetter = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** Units when none were given: syllable fragments, else letters (spelled) / 3 repeats (stutter) / 1. */
export function defaultUnits(style: VocalStyle, word: LyricWord): VocalUnit[] {
  const { start, end } = word;
  if (word.syllableTimes && word.syllableTimes.length > 1) return word.syllableTimes.map((s) => ({ ...s }));
  let parts: string[];
  if (style === 'spelled') parts = [...word.text].filter(isLetter);
  else if (style === 'stutter') {
    const split = word.text.split(/[-–.]/).filter(Boolean);
    parts = split.length > 1 ? split : [word.text, word.text, word.text];
  } else parts = [word.text];
  if (parts.length === 0) parts = [word.text];
  const d = Math.max(1e-3, end - start) / parts.length;
  return parts.map((text, i) => ({ text, start: start + i * d, end: start + (i + 1) * d }));
}

export function unitIndexAt(units: readonly VocalUnit[], time: number): number {
  let k = -1;
  for (let i = 0; i < units.length; i++) if (time >= units[i].start) k = i;
  return k;
}

export function makeVocalState(info: VocalInfo, word: LyricWord, time: number, dw?: Pick<DirectorWord, 'vocalProgress' | 'unitIndex'>): VocalState | null {
  if (info.style === 'normal') return null;
  const units = info.units && info.units.length ? info.units : defaultUnits(info.style, word);
  const start = Math.min(word.start, units[0].start);
  const end = Math.max(word.end, units[units.length - 1].end, start + 1e-3);
  const progress = dw?.vocalProgress ?? Math.min(1, Math.max(0, (time - start) / (end - start)));
  const r = info.stretchRange ?? defaultStretchRange(word.text);
  return {
    style: info.style,
    strength: Math.min(1, Math.max(0, info.strength)),
    progress: Math.min(1, Math.max(0, progress)),
    unitIndex: dw?.unitIndex ?? unitIndexAt(units, time),
    units,
    stretchRange: [r[0], Math.max(r[0] + 1, r[1])],
    start,
    end,
    knownAtProgress: info.knownAt === undefined ? 0 : Math.min(1, Math.max(0, (info.knownAt - start) / (end - start))),
  };
}

/** Forced VocalInfo for `&vocal=` (hero words only), else null. */
export function forcedVocal(isHero: boolean): VocalInfo | null {
  const style = getMotionOverrides().vocal;
  return style && isHero ? { style, strength: 0.85 } : null;
}

/** Effective vocal state of a Director word, or null (= normal: nothing changes). */
export function resolveVocal(dw: DirectorWord, word: LyricWord | undefined, time: number): VocalState | null {
  if (!word) return null;
  const forced = forcedVocal(dw.isHero);
  if (forced) return makeVocalState(forced, word, time);
  if (!dw.vocal) return null;
  return makeVocalState(dw.vocal, word, time, dw);
}
