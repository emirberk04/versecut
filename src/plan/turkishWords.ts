// What Turkish words mean to the edit: concepts, mood, function words (src/data/turkish.json).
// Only asked for words that isTurkish() in the song that plays.
import data from '../data/turkish.json';
import { StemIndex } from '../core/text/turkish';

const list = (s: string) => s.split(/\s+/).filter(Boolean);
const front = list(data.front);
/** stems that only look like one of the dictionary ("adam" is not "ada" + m) */
const others = list(data.other);

const concepts = new StemIndex<string | null>([
  ...others.map((w) => [w, null] as const),
  ...Object.entries(data.concepts).flatMap(([id, words]) => list(words).map((w) => [w, id] as const)),
], front);
const valence = new StemIndex<number | null>([
  ...others.map((w) => [w, null] as const),
  ...Object.entries(data.valence).flatMap(([v, words]) => list(words).map((w) => [w, Number(v)] as const)),
], front);
const stopwords = new Set(list(data.stopwords));
const negations = new Set(list(data.negations));

/** concept id of a normalised Turkish word; null for "umutsuz" (hope) and the like */
export function turkishConcept(word: string): string | null {
  const hit = concepts.find(word);
  return hit && !(hit.negated && /s[ıiuü]z/u.test(word.slice(hit.stem.length))) ? hit.value : null;
}

/** −1..1, its own negation applied ("sevmiyorum"); null = says nothing about the mood */
export function turkishValence(word: string, negationFactor: number): number | null {
  const hit = valence.find(word);
  return hit?.value == null ? null : hit.negated ? hit.value * negationFactor : hit.value;
}

export const isTurkishStopword = (word: string): boolean => stopwords.has(word);
/** "yok", "asla" and the forms of "değil" */
export const isTurkishNegation = (word: string): boolean => negations.has(word) || /^değil/u.test(word);
export const TURKISH_EXCLUDES: Readonly<Record<string, readonly string[]>> = data.exclude as Record<string, string[]>;
