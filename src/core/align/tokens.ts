// Lyric text → the letters the lyrics model knows (src/core/align/vocab.json, its 921 tokens).
import vocab from './vocab.json';

export const VOCAB = vocab as string[];
const ID = new Map(VOCAB.map((c, i) => [c, i]));
export const BLANK = 0;
export const SEPARATOR = ID.get('|')!;
/** the model's output has this many columns */
export const VOCAB_SIZE = VOCAB.length;

const isLetter = /[\p{L}\p{N}\p{M}']/u;

/** Letters of a word as the model spells them: lowercase, NFKC, no punctuation, Hangul as jamo. */
export function wordTokens(word: string): number[] {
  const flat = word.normalize('NFKC').replace(/İ/g, 'i').replace(/[’‘`´]/g, "'").toLowerCase();
  const out: number[] = [];
  for (const ch of flat) {
    if (!isLetter.test(ch)) continue;
    const id = ID.get(ch);
    if (id !== undefined) { out.push(id); continue; }
    for (const part of ch.normalize('NFD')) {
      const p = ID.get(part);
      if (p !== undefined && isLetter.test(part)) out.push(p);
    }
  }
  return out;
}

/** Columns needed for these words: blank and separator first, then the letters, ascending. */
export function columnsFor(words: Iterable<string>): number[] {
  const set = new Set<number>();
  for (const w of words) for (const t of wordTokens(w)) set.add(t);
  set.delete(BLANK);
  set.delete(SEPARATOR);
  return [BLANK, SEPARATOR, ...[...set].sort((a, b) => a - b)];
}
