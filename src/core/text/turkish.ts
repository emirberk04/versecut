// Turkish words carry their grammar as suffixes ("yağmur" → "yağmurların", "yan-" →
// "yanmıyorum"), so a dictionary of stems needs this: does a word consist of a known stem plus a
// well-formed chain of suffixes? Pure, no dictionary here. Deliberately strict: a missed word is
// harmless, a wrong one puts the wrong picture on screen.
//
// Stem spelling in src/data/turkish.json:
//   yağmur   a noun: the stem and its suffixed forms (softened stems are listed too: kalp kalb)
//   yan-     a verb stem
//   yan--    a verb stem that is another word when bare ("yan" = side): only clear verb forms
//   =kor     exactly this word

const V = '[ıiuü]';
const A = '[ae]';
/** person / copula endings */
const COP = `(?:y?[dt]${V}(?:r(?:l${A}r)?|m|n|k|n${V}z|l${A}r)?|y?m${V}ş(?:s${V}n|${V}m|${V}z)?|y?s${A}[mnk]?|y?${V}m|s${V}n(?:${V}z)?|y?${V}z)`;
const CASE = `(?:n?[dt]${A}(?:n|ki(?:l${A}r)?)?|[yn]?${V}|[yn]?${A}|n?${V}n(?:ki)?|y?l${A}|c${A}|c${A}s${V}n${A})`;
const DERIV = `(?:s${V}z(?:l${V}[kğ])?|l${V}(?:[kğ])?|c${V})`;
const POSS = `(?:${V}?m(?:${V}z)?|${V}?n(?:${V}z)?|s?${V}|l?${A}r${V})`;
const NOUN = `(?:${DERIV})?(?:l${A}r)?(?:${POSS})?(?:${CASE})?(?:${COP})?`;
const NOUN_RE = new RegExp(`^${NOUN}$`, 'u');

const PERSON = `(?:[mnkz]|${V}[mz]|s${V}n(?:${V}z)?|n${V}z|l${A}r)`;
const FINITE = `(?:${V}?yor?|[ıiuüae]?r|z|[dt]${V}|m${V}ş|y?${A}c${A}[kğ]|y?${V}c${A}|m${A}l${V}|s${A}|y?${A})`;
const PARTICIPLE = `(?:y?${A}n|[dt]${V}[kğ]|m${A}[kğ]?|y?${V}ş)`;
const ADVERB = `(?:y?${V}p|y?${V}nc${A}|y?${A}r${A}k|[ıiuüae]?rk${A}n|m${A}d${A}n|d${V}k[cç]${A})`;
const NEG = `(?:m${A}|m(?=${V}yo))`;
const ABLE = `(?:y?${A}bil|y?${A}(?=m))`;
const VERB_RE = new RegExp(`^(?:${ABLE})?${NEG}?(?:${FINITE}(?:${PERSON})?(?:y?[dt]${V}[mnk]?|y?s${A}[mnk]?)?|${PARTICIPLE}${NOUN}|${ADVERB}|y?${V}n(?:${V}z)?|s${V}n(?:l${A}r)?|m|y${V}[mz])?$`, 'u');
const CLEAR_VERB_RE = new RegExp(`^(?:${V}?yo|${A}r|[dt]${V}|m${V}ş|${A}c${A}|${A}n|m${A}|m${V}yo|s${A}|s${V}n|${V}p|${V}nc|${A}r${A}k|${A}bil)`, 'u');
/** "sevmiyor, sevmez, sevmedin, sevme, sevmeyen, sevemem" — not the nouns "sevmek, sevmesi, sevmeye" */
const NEGATED_RE = new RegExp(`^(?:y?${A})?m(?:${V}yo|${A}(?:$|z|m$|[dt]${V}|m${V}ş|s${V}n(?:l${A}r)?$|y${A}[nc]|y${V}[np]|s${A}|d${A}n))`, 'u');
const NARROW_RE = new RegExp(`^${V}yor?(?:${PERSON})?(?:y?[dt]${V}[mnk]?|y?s${A}[mnk]?)?$`, 'u');
const WITHOUT_RE = new RegExp(`^s${V}z`, 'u');

const lastVowel = (s: string) => s.match(/[aeıioöuü](?=[^aeıioöuü]*$)/u)?.[0] ?? '';
const firstVowel = (s: string) => s.match(/[aeıioöuü]/u)?.[0] ?? '';
const isBack = (v: string) => 'aıou'.includes(v);

/** vowel harmony between stem and suffixes (loan words like "kalp" → "kalbim" take front ones) */
function harmonic(stem: string, rest: string, front: boolean): boolean {
  const f = firstVowel(rest);
  if (!f) return true;
  const l = lastVowel(stem);
  return !l || isBack(f) === (front ? false : isBack(l));
}

export interface StemHit<T> {
  value: T;
  stem: string;
  /** the word negates its stem: "sevmiyorum", "umutsuz" */
  negated: boolean;
}

interface Stem<T> { value: T; kind: 'noun' | 'verb' | 'clear' | 'narrow' | 'exact' }

/** Words of a Turkish dictionary, found through their suffixes; the longest stem wins. */
export class StemIndex<T> {
  private readonly stems = new Map<string, Stem<T>>();
  private readonly cache = new Map<string, StemHit<T> | null>();
  private readonly front: ReadonlySet<string>;

  constructor(entries: Iterable<readonly [string, T]>, front: Iterable<string> = []) {
    this.front = new Set(front);
    for (const [token, value] of entries) {
      const kind = token.startsWith('=') ? 'exact' : token.endsWith('--') ? 'clear' : token.endsWith('-') ? 'verb' : 'noun';
      const stem = token.replace(/^=|-+$/g, '');
      // one stem may be a verb for one entry and a noun for another: "yaz-" / "yaz"
      const key = `${kind === 'exact' ? '=' : kind === 'noun' ? 'n' : 'v'}${stem}`;
      if (stem && !this.stems.has(key)) this.stems.set(key, { value, kind });
      // "ağla-" + yor = "ağlıyor": the last vowel narrows
      if ((kind === 'verb' || kind === 'clear') && /[ae]$/u.test(stem)) {
        const short = `v${stem.slice(0, -1)}`;
        if (!this.stems.has(short)) this.stems.set(short, { value, kind: 'narrow' });
      }
    }
  }

  find(word: string): StemHit<T> | null {
    const w = word.replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
    const known = this.cache.get(w);
    if (known !== undefined) return known;
    const hit = this.search(w);
    this.cache.set(w, hit);
    return hit;
  }

  private search(w: string): StemHit<T> | null {
    const exact = this.stems.get(`=${w}`);
    if (exact) return { value: exact.value, stem: w, negated: false };
    for (let n = w.length; n >= 2; n--) {
      const stem = w.slice(0, n);
      const rest = w.slice(n);
      const noun = this.stems.get(`n${stem}`);
      const verb = this.stems.get(`v${stem}`);
      if (!noun && !verb) continue;
      if (!harmonic(stem, rest, this.front.has(stem))) continue;
      const asVerb = !!verb && (verb.kind === 'narrow' ? NARROW_RE.test(rest) : VERB_RE.test(rest) && (verb.kind === 'verb' || CLEAR_VERB_RE.test(rest)));
      // both a noun and a verb ("düşler" / "düştüm"): the suffix tells
      if (noun && NOUN_RE.test(rest) && !(asVerb && rest && CLEAR_VERB_RE.test(rest))) return { value: noun.value, stem, negated: WITHOUT_RE.test(rest) };
      if (asVerb) {
        return { value: verb!.value, stem, negated: NEGATED_RE.test(rest) };
      }
    }
    return null;
  }
}
