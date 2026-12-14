// Writing systems (pure): which script a song's lyrics are in, whether it runs right to left,
// whether its letters may be taken apart, and how a line without spaces is cut into words.
//
// Latin text (English, Turkish, …) is never touched by anything here.

export type Script = 'latin' | 'cyrl' | 'grek' | 'ja' | 'zh' | 'ko' | 'arab' | 'hebr' | 'thai';

const KANA = /[ぁ-ヿㇰ-ㇿｦ-ﾟ]/gu;
const HAN = /\p{Script=Han}/gu;
const OTHERS: readonly [Script, RegExp][] = [
  ['ko', /\p{Script=Hangul}/gu],
  ['cyrl', /\p{Script=Cyrillic}/gu],
  ['grek', /\p{Script=Greek}/gu],
  ['arab', /\p{Script=Arabic}/gu],
  ['hebr', /\p{Script=Hebrew}/gu],
  ['thai', /\p{Script=Thai}/gu],
];
const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/**
 * The script the song needs its faces for: the most frequent one besides Latin (every bundled
 * face of another script draws Latin too, so a K-pop song with an English hook is 'ko').
 * A stray sign or two in a Latin song does not count.
 */
export function lyricScript(text: string): Script {
  const kana = count(text, KANA);
  const han = count(text, HAN);
  let best: Script = 'latin';
  let n = 0;
  if (kana + han > 0) {
    // Japanese always shows kana; a line or two of it in a Chinese song does not turn it Japanese
    best = kana > 0.1 * han ? 'ja' : 'zh';
    n = kana + han;
  }
  for (const [id, re] of OTHERS) {
    const c = count(text, re);
    if (c > n) { best = id; n = c; }
  }
  const letters = count(text, /\p{L}/gu);
  return n >= 3 || (n > 0 && n >= letters / 2) ? best : 'latin';
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LTR = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;

/** The line reads right to left (decided by its first letter, like the Unicode bidi rule). */
export function isRtlLine(text: string): boolean {
  for (const ch of text) {
    if (RTL.test(ch)) return true;
    if (LTR.test(ch)) return false;
  }
  return false;
}

/** Letters that join, carry marks or run right to left: taking the word apart into single letters would break it. */
const JOINED = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{M}]/u;
export function canSplitLetters(word: string): boolean {
  return !JOINED.test(word);
}

// ---- words of a line written without spaces ----------------------------------------------

const UNSPACED = /[\p{Script=Han}\p{Script=Thai}ぁ-ヿ]/u;
const HIRAGANA_ONLY = /^[ぁ-ゟー]+$/u;
const PUNCT_ONLY = /^[^\p{L}\p{N}]+$/u;
const OPENING = /[「『（(【〈《“‘]$/u;
/** Chinese particles that lean on the word before them */
const ZH_TAIL = /^[的了着著过過吗嗎呢吧啊呀啦嘛地得们們]$/u;

const segmenters = new Map<string, Intl.Segmenter | null>();
function segmenter(locale: string): Intl.Segmenter | null {
  if (!segmenters.has(locale)) {
    segmenters.set(locale, typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(locale, { granularity: 'word' }) : null);
  }
  return segmenters.get(locale)!;
}

/** longest chunk particles are added to, in characters */
const MAX_CHUNK = 6;

/**
 * One whitespace token → the words to show. Only Japanese, Chinese and Thai runs are cut (with
 * the platform's dictionary segmenter); particles and punctuation stay with the word they
 * belong to, so a chunk reads like a phrase, not like single signs. The parts always join back
 * to the token.
 */
export function segmentToken(token: string): string[] {
  if (!UNSPACED.test(token)) return [token];
  const locale = /\p{Script=Thai}/u.test(token) ? 'th' : /[ぁ-ヿ]/u.test(token) ? 'ja' : 'zh';
  const seg = segmenter(locale);
  const raw = seg ? [...seg.segment(token)].map((s) => s.segment) : [...token];
  const out: string[] = [];
  for (const part of raw) {
    const prev = out[out.length - 1];
    if (prev === undefined) { out.push(part); continue; }
    const joins = PUNCT_ONLY.test(part) ? !OPENING.test(part)
      : PUNCT_ONLY.test(prev) ? true
        : OPENING.test(prev) ? true
          : locale === 'ja' ? HIRAGANA_ONLY.test(part) && [...part].length <= 3 && [...prev].length + [...part].length <= MAX_CHUNK
            : locale === 'zh' ? ZH_TAIL.test(part) : false;
    if (joins) out[out.length - 1] = prev + part;
    else out.push(part);
  }
  return out;
}

/**
 * Sung syllables of a word in a script the Latin rules know nothing about; 0 for Latin words.
 * Kana = morae, a Chinese sign or a Hangul block = 1, a kanji ≈ 1.6 morae, else the vowels.
 */
export function foreignSyllables(word: string): number {
  const kana = count(word, KANA) - count(word, /[ゃゅょぁぃぅぇぉャュョァィゥェォ]/gu);
  const han = count(word, HAN);
  if (kana > 0 || han > 0) return Math.max(1, Math.round(kana + han * (kana > 0 ? 1.6 : 1)));
  const hangul = count(word, /[가-힣]/gu);
  if (hangul) return hangul;
  if (/\p{Script=Cyrillic}/u.test(word)) return Math.max(1, count(word, /[аеёиоуыэюяіїє]/giu));
  if (/\p{Script=Greek}/u.test(word)) {
    const w = word.normalize('NFD').replace(/[̀-̇̉-ͯ]/g, '').toLowerCase();
    return Math.max(1, count(w.replace(/ου|αι|ει|οι|αυ|ευ/gu, 'α'), /[αεηιουω]/gu));
  }
  if (/\p{Script=Arabic}/u.test(word)) return Math.max(1, Math.round(count(word, /\p{L}/gu) / 2));
  if (/\p{Script=Hebrew}/u.test(word)) return Math.max(1, Math.round(count(word, /\p{L}/gu) / 2));
  if (/\p{Script=Thai}/u.test(word)) return Math.max(1, count(word, /[ะ-ูเ-ไ็]/gu));
  return 0;
}

// ---- look-alike letters --------------------------------------------------------------------

const LOOKALIKES: Readonly<Record<string, string>> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', һ: 'h',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S',
};

/**
 * Some lyrics sites swap Latin letters for identical Cyrillic ones (copy protection). Such a
 * text locks every Latin face and matches no dictionary: put the Latin letters back, when the
 * text is mostly Latin and every Cyrillic letter in it is such a look-alike.
 */
export function restoreLatin(text: string): string {
  const cyr = text.match(/\p{Script=Cyrillic}/gu);
  if (!cyr || cyr.length > count(text, /\p{Script=Latin}/gu) || cyr.some((c) => !LOOKALIKES[c])) return text;
  return text.replace(/\p{Script=Cyrillic}/gu, (c) => LOOKALIKES[c]);
}
