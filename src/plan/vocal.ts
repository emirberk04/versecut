// Vocal style detection (Stage 3b) — pure: how is each word of a line SUNG?
//
// A lyric editor treats a stretched "looove", a spelled "L-O-V-E", a chopped "I-I-I" or a
// shouted "HEY!" differently from normal words, in the text and with the camera. This file
// finds those words from the lyric text and the word timings alone (no audio); the Director
// refines the result live (sustained RMS confirms a hold, an onset + RMS peak makes a shout).
//
// Rules, first match wins (b = beats at the given tempo, "natural" = countSyllables(text)).
// Be conservative: a false positive looks worse than a miss.
//
//   spelled  one token of ≥ 3 single letters joined by "-" / "." ("L-O-V-E", "R.E.S.P.E.C.T"),
//            or ≥ 3 consecutive single-letter tokens ("l o v e"); never when all letters are
//            the same (that is a stutter) or when the tokens are only the words I / a / o.
//            units = the letters; times from the word's fragments when there is exactly one
//            per letter, else the word's duration split evenly.               strength 0.8–1
//   stutter  one token "x-x-…-x(yz)": ≥ 3 hyphen parts, all equal, the last may continue into
//            the word ("I-I-I", "go-go-go", "b-b-baby"; part ≤ 4 letters), or the same short
//            word (≤ 5 letters) ≥ 3 times in a row ("go go go"; with real word timings the
//            repeats must start ≤ 1.25 b apart). units = the repeats.          strength 0.6–1
//   melisma  real fragments only: ≥ 3 fragments, ≥ natural + 2, lasting ≥ 1.5 b and ≥ 0.7 s.
//            units = the fragments, stretchRange as for held.                  strength 0.4–1
//   held     any of: a letter written ≥ 3 times ("sooo", "yeahhh", "looove");
//            a trailing "-" / "~" with ≥ 0.75 b and ≥ 0.4 s;
//            duration: natural ≤ 2 → ≥ 1.5 b and ≥ 0.6 s, else ≥ 0.9 b per syllable;
//            the word's `held` flag (last word that took the rest of the line).
//            stretchRange = the written letter run, else the word's last sounding vowel group
//            ("love" → o, "tonight" → i, "away" → ay).
//            strength: 0.35 at 1.5 b → 1 at 4 b; written run 0.55 (+0.1 per extra letter,
//            ≤ 0.9); tail 0.45; text + duration +0.1.
//            With estimated timings (line-synced lyrics) a long last word mostly means "the
//            line had time left", not "the singer held it": duration alone then gives only
//            0.2–0.3 — below what the camera reacts to (0.4) — until live audio confirms it.
//            Implied ends (lyricsfile with start times only, LyricWord.endImplied): the span
//            runs to the next word, rest included → duration needs ≥ 2.5 b and ≥ 1 s (≥ 1.5 b
//            per syllable); the line's last word, a word ending a clause (",", "?"…) or a
//            `held` flag alone get the estimated strength (0.2–0.3), others × 0.8.
//   shout    short word (≤ 1.5 b) ending in "!" (natural ≤ 2), or written in capitals (plain
//            word of ≥ 3 letters, natural ≤ 3, no known acronym) in a line of ≥ 3 words that is
//            not mostly capitals.            strength 0.6, "!!" 0.75, capitals + "!" 0.9
import { isTurkish } from '../core/text/language';
import { countSyllables } from '../core/timing/syllables';
import type { LyricLine, LyricWord, LyricsResult, VocalInfo } from '../core/types';

export interface VocalOptions {
  /** seconds per beat the durations are judged against. Default 0.5 (120 BPM). */
  beatSec?: number;
  /**
   * true when the word timings are real (LRCLIB lyricsfile). Default: the line has fragments.
   * Estimated timings (line-synced lyrics) weaken duration-based holds.
   */
  wordSynced?: boolean;
}

type Unit = NonNullable<VocalInfo['units']>[number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const LETTER = /\p{L}/u;
/** a word that closes a clause: a rest after it is likely */
const CLAUSE_END = /[,.;:?!)\]"”’]$/;

/** The word without surrounding punctuation, and where it starts in the raw text. */
function coreOf(text: string): { core: string; offset: number } {
  const m = /^[^\p{L}\p{N}]*/u.exec(text)!;
  const offset = m[0].length;
  const core = text.slice(offset).replace(/[^\p{L}\p{N}]+$/u, '');
  return { core, offset };
}

function evenUnits(texts: string[], charIndex: number[], start: number, end: number, weights?: number[]): Unit[] {
  const w = weights ?? texts.map(() => 1);
  const total = w.reduce((a, b) => a + b, 0) || 1;
  const span = Math.max(0, end - start);
  let t = start;
  return texts.map((text, i) => {
    const e = i === texts.length - 1 ? end : t + (span * w[i]) / total;
    const u: Unit = { text, start: t, end: e, charIndex: charIndex[i] };
    t = e;
    return u;
  });
}

/** "L-O-V-E" / "R.E.S.P.E.C.T": letters and their character positions, or null. */
function spelledToken(text: string): { letters: string[]; at: number[] } | null {
  const { core, offset } = coreOf(text);
  if (!/^\p{L}(?:[-.·]\p{L}){2,}$/u.test(core)) return null;
  const letters: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < core.length; i += 2) { letters.push(core[i]); at.push(offset + i); }
  if (letters.every((l) => l.toLowerCase() === letters[0].toLowerCase())) return null;
  return { letters, at };
}

/** "I-I-I" / "go-go-go" / "b-b-baby": the repeats and their character positions, or null. */
function stutterToken(text: string): { parts: string[]; at: number[] } | null {
  const { core, offset } = coreOf(text);
  const parts = core.split('-');
  if (parts.length < 3 || parts.some((p) => !/^[\p{L}']+$/u.test(p))) return null;
  const first = parts[0].toLowerCase();
  if (first.length > 4) return null;
  for (let i = 1; i < parts.length - 1; i++) if (parts[i].toLowerCase() !== first) return null;
  if (!parts[parts.length - 1].toLowerCase().startsWith(first)) return null;
  const at: number[] = [];
  let pos = offset;
  for (const p of parts) { at.push(pos); pos += p.length + 1; }
  return { parts, at };
}

/** Longest run of one letter written ≥ 3 times; vowels win ties. [start, end) in `text`. */
function writtenRun(text: string): [number, number] | null {
  let best: [number, number] | null = null;
  let bestScore = 0;
  const re = /(\p{L})\1{2,}/giu;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const score = m[0].length + (/[aeiouy]/i.test(m[1]) ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; best = [m.index, m.index + m[0].length]; }
  }
  return best;
}

/** The vowel group a singer stretches: the last one that sounds ("love" → o, not the silent e). */
export function stretchVowel(text: string): [number, number] | undefined {
  const { core, offset } = coreOf(text);
  const groups: [number, number][] = [];
  const re = /[aeiouyıöüâîûàáäåãæèéêëìíïòóôõøœùúİ]+/gi;
  const turkish = isTurkish(core);
  for (let m = re.exec(core); m; m = re.exec(core)) {
    // a y in front of a vowel is a consonant ("you", "yeah", "beyond")
    // (in Turkish always: "ayı" → a, ı)
    if (turkish) {
      for (let i = 0; i < m[0].length; i++) if (!/y/i.test(m[0][i])) groups.push([m.index + i, m.index + i + 1]);
      continue;
    }
    const lead = /^y./i.test(m[0]) ? 1 : 0;
    groups.push([m.index + lead, m.index + m[0].length]);
  }
  if (groups.length === 0) return undefined;
  let g = groups[groups.length - 1];
  const silentE = !turkish && g[1] === core.length && g[1] - g[0] === 1 && /e/i.test(core[g[0]]) && groups.length > 1
    && !/[^aeiouy]le$/i.test(core);
  if (silentE) g = groups[groups.length - 2];
  // "-ed" endings: loved → o
  else if (!turkish && /[^aeiouytd]ed$/i.test(core) && groups.length > 1 && g[0] === core.length - 2) g = groups[groups.length - 2];
  return [offset + g[0], offset + g[1]];
}

/** Written in capitals (≥ 2 letters). */
function isCapsWord(core: string): boolean {
  const letters = core.replace(/[^\p{L}]/gu, '');
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** Capitals that are just how the word is written, not how it is sung. */
const ACRONYMS = new Set([
  'USA', 'NYC', 'VIP', 'MVP', 'CEO', 'DNA', 'BMW', 'LSD', 'UFO', 'FBI', 'CIA', 'ATM', 'ASAP', 'SOS', 'RIP', 'AKA', 'MTV', 'BBC',
  'CNN', 'GPS', 'SUV', 'DIY', 'PHD', 'LED', 'NBA', 'NFL', 'UCLA', 'LAX', 'JFK', 'XXL', 'XOXO', 'YOLO', 'OMG', 'LOL', 'WTF', 'IDK',
]);

/** Capitals as a shout: a plain word of ≥ 3 letters (no dots / digits) that is not an acronym. */
function isShoutCaps(core: string): boolean {
  return /^[\p{Lu}']{3,}$/u.test(core) && isCapsWord(core) && !ACRONYMS.has(core.replace(/'/g, ''));
}

/** Vocal style of every word of a line (same indices as line.words); null = normal. */
export function detectLineVocals(line: Pick<LyricLine, 'words'>, options: VocalOptions = {}): (VocalInfo | null)[] {
  const words = line.words;
  const n = words.length;
  const out: (VocalInfo | null)[] = new Array(n).fill(null);
  if (n === 0) return out;
  const beatSec = options.beatSec && options.beatSec > 0 ? options.beatSec : 0.5;
  const wordSynced = options.wordSynced ?? words.some((w) => !!w.syllableTimes?.length);
  const cores = words.map((w) => coreOf(w.text).core);

  // ---- figures over several words ------------------------------------------------------
  // spelled: ≥ 3 single-letter tokens in a row
  for (let i = 0; i < n;) {
    let j = i;
    while (j < n && cores[j].length === 1 && LETTER.test(cores[j])) j++;
    const len = j - i;
    if (len >= 3) {
      const run = cores.slice(i, j).map((c) => c.toLowerCase());
      const allSame = run.every((c) => c === run[0]);
      const onlyWords = run.every((c) => c === 'i' || c === 'a' || c === 'o');
      if (!allSame && !onlyWords) {
        const units: Unit[] = [];
        for (let k = i; k < j; k++) units.push({ text: cores[k], start: words[k].start, end: words[k].end, wordIndex: k });
        const strength = round3(clamp01(0.8 + 0.05 * (len - 3)));
        for (let k = i; k < j; k++) out[k] = { style: 'spelled', strength, units };
      }
    }
    i = Math.max(j, i + 1);
  }
  // stutter: the same short word ≥ 3 times in a row
  for (let i = 0; i < n;) {
    const key = cores[i].toLowerCase();
    let j = i + 1;
    if (out[i] === null && key.length >= 1 && key.length <= 5 && /^[\p{L}']+$/u.test(key)) {
      while (j < n && out[j] === null && cores[j].toLowerCase() === key
        && (!wordSynced || words[j].start - words[j - 1].start <= 1.25 * beatSec + 1e-9)) j++;
      const len = j - i;
      if (len >= 3) {
        const units: Unit[] = [];
        for (let k = i; k < j; k++) units.push({ text: cores[k], start: words[k].start, end: words[k].end, wordIndex: k });
        const strength = round3(clamp01(0.6 + 0.1 * (len - 3)));
        for (let k = i; k < j; k++) out[k] = { style: 'stutter', strength, units };
      }
    }
    i = j;
  }

  // ---- single words --------------------------------------------------------------------
  const capsWords = cores.filter((c) => c.replace(/[^\p{L}]/gu, '').length >= 2);
  const mostlyCaps = capsWords.length > 0 && capsWords.filter(isCapsWord).length / capsWords.length >= 0.5;
  // a line of one or two capital words: cannot tell a shout from all-caps lyrics
  const capsContext = capsWords.length >= 3;

  for (let i = 0; i < n; i++) {
    if (out[i]) continue;
    const w = words[i];
    const dur = Math.max(0, w.end - w.start);
    const durBeats = dur / beatSec;
    const natural = Math.max(1, countSyllables(cores[i]));
    const frags = w.syllableTimes ?? [];

    const sp = spelledToken(w.text);
    if (sp) {
      const units = frags.length === sp.letters.length
        ? frags.map((f, k): Unit => ({ text: sp.letters[k], start: f.start, end: f.end, charIndex: sp.at[k] }))
        : evenUnits(sp.letters, sp.at, w.start, w.end);
      out[i] = { style: 'spelled', strength: round3(clamp01(0.8 + 0.05 * (sp.letters.length - 3))), units };
      continue;
    }
    const st = stutterToken(w.text);
    if (st) {
      const units = frags.length === st.parts.length
        ? frags.map((f, k): Unit => ({ text: st.parts[k], start: f.start, end: f.end, charIndex: st.at[k] }))
        : evenUnits(st.parts, st.at, w.start, w.end, st.parts.map((p) => Math.max(1, countSyllables(p))));
      out[i] = { style: 'stutter', strength: round3(clamp01(0.6 + 0.1 * (st.parts.length - 3))), units };
      continue;
    }

    if (frags.length >= 3 && frags.length >= natural + 2 && durBeats >= 1.5 && dur >= 0.7) {
      const strength = clamp01(0.4 + 0.15 * (frags.length - natural - 2) + 0.2 * ((durBeats - 1.5) / 2));
      out[i] = {
        style: 'melisma', strength: round3(strength),
        units: frags.map((f) => ({ text: f.text, start: f.start, end: f.end })),
        stretchRange: stretchVowel(w.text),
      };
      continue;
    }

    const run = writtenRun(w.text);
    const tail = /[-~–—]["'’”)\]!?.,]*$/.test(w.text) && durBeats >= 0.75 && dur >= 0.4;
    // implied end (start-only lyricsfile): the span runs to the next word and may hold a rest
    const implied = wordSynced && !!w.endImplied;
    // line-synced lyrics: word spans are a syllable-share estimate of the line, so a long span
    // says nothing about the voice — only the split's own `held` (the line's last word) counts
    const byDur = !wordSynced ? false : implied
      ? (natural <= 2 ? durBeats >= 2.5 && dur >= 1.0 : durBeats >= 1.5 * natural)
      : (natural <= 2 ? durBeats >= 1.5 && dur >= 0.6 : durBeats >= 0.9 * natural);
    if (run || tail || byDur || w.held) {
      let sDur = 0;
      if (byDur || w.held) {
        sDur = byDur ? clamp01(0.35 + 0.65 * ((durBeats - 1.5) / 2.5)) : 0.35;
        sDur = Math.max(0.35, sDur);
        // estimated or rest-prone spans: below camera strength until live audio confirms
        const restProne = implied && (i === n - 1 || CLAUSE_END.test(w.text) || !byDur);
        if (!wordSynced || restProne) sDur = 0.2 + 0.1 * sDur;
        else if (implied) sDur *= 0.8;
      }
      const sText = run ? Math.min(0.9, 0.55 + 0.1 * (run[1] - run[0] - 3)) : 0;
      const sTail = tail ? 0.45 : 0;
      let strength = Math.max(sDur, sText, sTail);
      if (sDur > 0 && (run || tail)) strength += 0.1;
      out[i] = { style: 'held', strength: round3(clamp01(strength)), stretchRange: run ?? stretchVowel(w.text) };
      continue;
    }

    const bangs = (/(!+)["'’”)\]?]*$/.exec(w.text)?.[1] ?? '').length;
    const caps = capsContext && !mostlyCaps && isShoutCaps(cores[i]);
    if (durBeats <= 1.5 && ((bangs > 0 && natural <= 2) || (caps && natural <= 3))) {
      const strength = bangs > 0 && caps ? 0.9 : bangs > 1 ? 0.75 : 0.6;
      out[i] = { style: 'shout', strength };
    }
  }
  return out;
}

/** detectLineVocals for every line of the lyrics (same indices as lyrics.lines). */
export function detectVocals(lyrics: LyricsResult, beatSec = 0.5): (VocalInfo | null)[][] {
  return lyrics.lines.map((l) => detectLineVocals(l, { beatSec, wordSynced: lyrics.wordSynced }));
}

/** Song-time span of a word's vocal figure: its units when it has them, else the word. */
export function vocalSpan(vocal: VocalInfo, word: Pick<LyricWord, 'start' | 'end'>): [number, number] {
  const u = vocal.units;
  return u && u.length ? [u[0].start, u[u.length - 1].end] : [word.start, word.end];
}

/**
 * Where a vocal figure is at song time `t`: linear 0..1 progress through its span and the
 * unit being sung (−1 before the first; undefined when the figure has no units). Pure.
 */
export function vocalClock(vocal: VocalInfo, word: Pick<LyricWord, 'start' | 'end'>, t: number): { progress: number; unitIndex: number | undefined } {
  const [s, e] = vocalSpan(vocal, word);
  const progress = e > s ? clamp01((t - s) / (e - s)) : t >= s ? 1 : 0;
  let unitIndex: number | undefined;
  if (vocal.units) {
    unitIndex = -1;
    for (let i = 0; i < vocal.units.length; i++) if (vocal.units[i].start <= t) unitIndex = i; else break;
  }
  return { progress, unitIndex };
}

/** true when the style is one the camera holds on (hold-push / hold-orbit). */
export function isHoldStyle(v: VocalInfo | null | undefined): boolean {
  return !!v && (v.style === 'held' || v.style === 'melisma');
}
