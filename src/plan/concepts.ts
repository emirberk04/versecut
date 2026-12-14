// Concept dictionary (Stage 5, src/data/concepts.en.json). Meaning without an LLM: every
// concept lists its English words with every inflection spelled out (no stemmer, whole-word
// matches only), optional `exclude` phrases in which a word does not mean the concept, a
// priority, and its treatment on the decor layer (emoji / drawing / follower).
//
// Two levels of id:
//   • concept  — the fine-grained id the decor layer uses ('star', 'sun', 'love', 'money' …)
//   • family   — the scene-level motif id the background / mood code sees ('sky', 'light',
//                'heart' …). `lookup()` returns the family, so the Stage 4 scene tables keep
//                seeing exactly the ids they were tuned with ('star' still counts as 'sky').
//                Concepts added in Stage 6 either carry the family of a Stage 5 motif or are
//                `motif: false` (decor only: `lookup()` does not see them at all).
import data from '../data/concepts.en.json';
import { isTurkish } from '../core/text/language';
import { normalizeWord } from './stopwords';
import { TURKISH_EXCLUDES, turkishConcept } from './turkishWords';

export type EmojiUse = 'pop' | 'burst' | 'rain' | 'rise' | 'silhouette';
export type FollowerId = 'circle' | 'underline' | 'scribble' | 'highlighter' | 'brackets' | 'orbit' | 'sparkles' | 'bounce';

export interface ConceptEntry {
  id: string;
  words: string[];
  /** scene-level motif id (default: id) */
  family?: string;
  /**
   * false = decor-only concept: lookup() returns null for its words, so it never counts as a
   * scene / mood motif (Stage 6: common words must not crowd out the motifs the scene tables know).
   */
  motif?: boolean;
  /** phrases in which one of `words` does NOT mean the concept ("fall in love") */
  exclude?: string[];
  /** 1..5, default 2: the highest wins when several concepts hit one line */
  priority?: number;
  /** Noto Animated Emoji codepoint folder, e.g. "1f525" (public/emoji/noto/<emoji>.json) */
  emoji?: string;
  /** how the emoji may appear, first = preferred */
  emojiUse?: EmojiUse[];
  /** icon id in src/data/icons.tabler.json (Rough.js drawing pipeline) */
  drawing?: string;
  /** tracking symbol that suits the concept */
  follower?: FollowerId;
  /** -1..1 mood hint */
  valence?: number;
  /** concept triggered by this line-final punctuation instead of words ('?') */
  punctuation?: string;
}

/**
 * 0.2..1: can this image be meant literally in a song of this valence? A cheerful song that keeps
 * singing "die" or "cry" is not about death (user, 11 Dec 2026: automatic choices took such words
 * at face value). Only a clear disagreement counts: plain images (rain, night) always agree.
 */
export function conceptAgreement(concept: ConceptEntry | undefined, songValence: number): number {
  const cv = concept?.valence ?? 0;
  if (cv * songValence >= 0) return 1;
  const clear = Math.min(1, Math.max(0, (Math.abs(songValence) - 0.1) / 0.25));
  return 1 - 0.8 * clear * Math.min(1, Math.max(0, (Math.abs(cv) - 0.3) / 0.2));
}

export interface ConceptLookup {
  /** scene-level family id for an already normalised word (see normalizeWord), or null */
  lookup(normalizedWord: string): string | null;
  /** fine concept id for an already normalised word, or null (no context: excludes not applied) */
  concept(normalizedWord: string): string | null;
  /**
   * Fine concept id per word of a line (raw word texts, same order), with the `exclude`
   * phrases applied in context. Punctuation concepts are not reported here (see lineConcept).
   */
  matchLine(words: readonly string[]): (string | null)[];
  entry(id: string): ConceptEntry | undefined;
  entries(): readonly ConceptEntry[];
}

export const DEFAULT_PRIORITY = 2;

export function createConceptLookup(entries: readonly ConceptEntry[]): ConceptLookup {
  const map = new Map<string, ConceptEntry>();
  const byId = new Map<string, ConceptEntry>();
  /** word → exclude phrases (normalised token lists) of its concept that contain it */
  const excludes = new Map<string, string[][]>();
  for (const e of entries) {
    byId.set(e.id, e);
    for (const w of e.words) {
      const n = normalizeWord(w);
      if (n && !map.has(n)) map.set(n, e);
    }
    for (const phrase of e.exclude ?? []) {
      const toks = phrase.split(/\s+/).map(normalizeWord).filter(Boolean);
      for (const t of toks) {
        if (map.get(t) !== e) continue;
        const list = excludes.get(t) ?? [];
        list.push(toks);
        excludes.set(t, list);
      }
    }
  }
  const excludesTr = new Map(Object.entries(TURKISH_EXCLUDES).map(([id, ps]) => [id, ps.map((p) => p.split(' '))] as const));
  /** the entry of a word, read in the song's language */
  const find = (n: string): ConceptEntry | undefined => {
    if (!isTurkish(n)) return map.get(n);
    const id = turkishConcept(n);
    return id ? byId.get(id) : undefined;
  };
  const excluded = (norm: readonly string[], i: number): boolean => {
    for (const toks of (isTurkish(norm[i]) ? excludesTr.get(find(norm[i])?.id ?? '') : excludes.get(norm[i])) ?? []) {
      for (let k = 0; k < toks.length; k++) {
        if (toks[k] !== norm[i]) continue;
        const start = i - k;
        if (start < 0 || start + toks.length > norm.length) continue;
        if (toks.every((t, j) => norm[start + j] === t)) return true;
      }
    }
    return false;
  };
  return {
    lookup: (w) => {
      const e = find(w);
      return e && e.motif !== false ? e.family ?? e.id : null;
    },
    concept: (w) => find(w)?.id ?? null,
    matchLine: (words) => {
      const norm = words.map((w) => normalizeWord(w));
      return norm.map((n, i) => {
        const e = n ? find(n) : undefined;
        return e && !excluded(norm, i) ? e.id : null;
      });
    },
    entry: (id) => byId.get(id),
    entries: () => entries,
  };
}

/**
 * The one concept of a line (CLAUDE.md §4: at most one concept effect per line). Among the
 * words that carry a concept the highest priority wins; the hero word's concept gets +2 (it is
 * what the edit is about), ties go to the later word (line ends carry the stress). A line
 * without word concepts that ends in a punctuation concept ('?') gets that one, on its last word.
 */
export function lineConcept(
  words: readonly { text: string }[], heroWordIndex: number, concepts: ConceptLookup, lineText?: string,
): { conceptId: string; wordIndex: number } | null {
  const ids = concepts.matchLine(words.map((w) => w.text));
  let best: { conceptId: string; wordIndex: number; score: number } | null = null;
  ids.forEach((id, i) => {
    if (!id) return;
    const score = (concepts.entry(id)?.priority ?? DEFAULT_PRIORITY) + (i === heroWordIndex ? 2 : 0);
    if (!best || score >= best.score) best = { conceptId: id, wordIndex: i, score };
  });
  if (best) {
    const b = best as { conceptId: string; wordIndex: number };
    return { conceptId: b.conceptId, wordIndex: b.wordIndex };
  }
  const text = (lineText ?? words.map((w) => w.text).join(' ')).trim();
  if (words.length) {
    for (const e of concepts.entries()) {
      if (e.punctuation && text.endsWith(e.punctuation)) return { conceptId: e.id, wordIndex: words.length - 1 };
    }
  }
  return null;
}

export const DICTIONARY: readonly ConceptEntry[] = (data as unknown as { concepts: ConceptEntry[] }).concepts;
export const defaultConcepts: ConceptLookup = createConceptLookup(DICTIONARY);
export const noConcepts: ConceptLookup = {
  lookup: () => null, concept: () => null, matchLine: (w) => w.map(() => null), entry: () => undefined, entries: () => [],
};
