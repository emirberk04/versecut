// Paket 11A — backing vocals / ad-libs (docs/genisletme-hareket.md L4 + C3; Apple Music Sing:
// backing vocals in a smaller size, animated independently of the lead). In LRC lyrics they are
// the parenthesised part of a line: "I'm going home (going home)", "(Oh) here we go".
//
// Conservative ("a false alarm is worse than a miss"): only ONE parenthesised run of whole words
// at the very END or the very START of the line counts, the rest of the line must be lead words,
// and the run is at most MAX_WORDS long. Parentheses in the middle, nested / unbalanced ones and
// fully parenthesised lines are left alone (the line is sung as written).
//
// The result is cached per LyricLine object (pure: the same line always gives the same answer).
// Consumers: PlanBuilder (ad-libs are never the hero nor the line's concept word), TextLayer (an
// own small group, own soft entrance, outside the line's layout).
import type { LyricLine, LyricWord } from '../core/types';

/** a parenthesised run longer than this is not an ad-lib */
export const ADLIB_MAX_WORDS = 6;

const cache = new WeakMap<LyricLine, ReadonlySet<number>>();
const EMPTY: ReadonlySet<number> = new Set();

const opens = (t: string) => /^["'“‘¿¡]*\(/.test(t);
const closes = (t: string) => /\)[.,!?;:"'”’…]*$/.test(t);
const count = (t: string, ch: string) => t.split(ch).length - 1;

function detect(words: readonly Pick<LyricWord, 'text'>[]): ReadonlySet<number> {
  const n = words.length;
  if (n < 2) return EMPTY;
  const texts = words.map((w) => w.text.trim());
  const opensTotal = texts.reduce((s, t) => s + count(t, '('), 0);
  const closesTotal = texts.reduce((s, t) => s + count(t, ')'), 0);
  if (opensTotal !== 1 || closesTotal !== 1) return EMPTY;
  const a = texts.findIndex((t) => t.includes('('));
  const b = texts.findIndex((t) => t.includes(')'));
  if (a < 0 || b < a || !opens(texts[a]) || !closes(texts[b])) return EMPTY;
  const len = b - a + 1;
  if (len > ADLIB_MAX_WORDS || len >= n) return EMPTY;
  // only at the end or the start of the line
  if (b !== n - 1 && a !== 0) return EMPTY;
  // the run must hold a real word (not "( )")
  if (!texts.slice(a, b + 1).some((t) => /[\p{L}\p{N}]/u.test(t))) return EMPTY;
  const out = new Set<number>();
  for (let i = a; i <= b; i++) out.add(i);
  return out;
}

/** indices into line.words of the line's ad-lib (backing vocal) words; empty when none */
export function adlibWords(line: LyricLine): ReadonlySet<number> {
  let r = cache.get(line);
  if (!r) {
    r = detect(line.words);
    cache.set(line, r);
  }
  return r;
}

/** the same detection on bare word texts (tests, tools) */
export function adlibIndices(texts: readonly string[]): number[] {
  return [...detect(texts.map((text) => ({ text })))];
}

/** the word as shown in the ad-lib group: its outer parenthesis dropped (the size says it is backing) */
export function adlibText(text: string): string {
  return text.replace(/^(["'“‘¿¡]*)\(/, '$1').replace(/\)([.,!?;:"'”’…]*)$/, '$1');
}
