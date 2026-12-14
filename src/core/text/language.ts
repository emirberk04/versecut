// The language of the song that plays: English (default) or Turkish. Set once per song from its
// lyrics (setLyricLanguage, called by main.ts and buildPlan); everything that looks at words —
// capitals, stopwords, concepts, mood — asks here. With English songs nothing in here does
// anything. Turkish songs often carry English lines, so the choice is made per word.

export type LyricLanguage = 'en' | 'tr';

const TR_WORDS = new Set((
  'bir bi ve bu şu ben sen biz siz için gibi değil değilim var yok ne beni seni bana sana benim senin bizim sizin onu ona onun her çok ama fakat kadar hiç daha şimdi artık hep bile sonra önce '
  + 'olur oldu olsun ol diye nasıl neden niye çünkü böyle öyle şöyle yine gene mi mı mu mü ki de da ya hadi haydi evet hayır bak gel git kim kimse biraz bazen sanki belki seninle benimle sensiz bensiz'
).split(' '));
const EN_WORDS = new Set((
  'the and you your my me we they it is are was were be been have has had do does did dont not no this that these those with for from of to in on at by if when what who how why '
  + 'all just like know got get gonna wanna cant wont its im ive youre she he his him them out up down now never love baby yeah oh let go come back one way want need feel make take'
).split(' '));

/** also everyday words of French, German, Spanish, Swedish …: no proof of Turkish */
const SHARED = new Set('de da ne sen ben var ya ki on yok bu hep biz gene bi ol sana mi mu en'.split(' '));

const tokens = (text: string) => text.split(/[^\p{L}\p{M}'’]+/u).map((w) => w.replace(/['’]/g, '')).filter(Boolean);
const trLower = (w: string) => w.toLocaleLowerCase('tr').normalize('NFC');
const enLower = (w: string) => w.toLowerCase().replace(/i̇/g, 'i');

/** signs of each language in a line */
function evidence(line: string): { tr: number; en: number; n: number } {
  let tr = 0;
  let en = 0;
  const ws = tokens(line);
  for (const w of ws) {
    const t = trLower(w);
    if (TR_WORDS.has(t)) tr += 1;
    else if (/[ığş]/.test(w) || /[ĞŞİ]/.test(w)) tr += 1.5;
    else if (/[çöü]/i.test(w)) tr += 0.5;
    else if (/[wxq]/i.test(w) || EN_WORDS.has(enLower(w))) en += 1;
  }
  return { tr, en, n: ws.length };
}

export function detectLanguage(lines: readonly string[]): LyricLanguage {
  let tr = 0;
  let en = 0;
  let n = 0;
  let own = 0;
  for (const l of lines) {
    const e = evidence(l);
    tr += e.tr; en += e.en; n += e.n;
    own += tokens(l).filter((w) => TR_WORDS.has(trLower(w)) && !SHARED.has(trLower(w))).length;
  }
  // function words, not just letters: German has ö / ü, Azerbaijani and Kurdish ş / ç
  return n > 0 && tr > en * 0.6 && (own / n >= 0.03 || (n < 12 && /[ığşĞŞİ]/.test(lines.join('')))) && !/[əƏ]/.test(lines.join('')) ? 'tr' : 'en';
}

let language: LyricLanguage = 'en';
/** words of a Turkish song that are English there (plain lowercase) */
let english: ReadonlySet<string> = new Set();

/** Decide the song's language from its lyrics (its title when there are none). */
export function setLyricLanguage(lines: readonly string[], title = ''): LyricLanguage {
  language = detectLanguage(lines.length ? lines : [title]);
  const en = new Set<string>();
  if (language === 'tr') {
    const tr = new Set<string>();
    for (const l of lines) {
      const e = evidence(l);
      for (const w of tokens(l)) (e.en > e.tr ? en : tr).add(enLower(w));
    }
    for (const w of tr) en.delete(w);
  }
  english = en;
  return language;
}

export function lyricLanguage(): LyricLanguage {
  return language;
}

/** The word is read as Turkish in this song. */
export function isTurkish(word: string): boolean {
  return language === 'tr' && !/[wxq]/i.test(word) && !english.has(enLower(word.replace(/['’]/g, '')));
}

const eachWord = (text: string, f: (w: string) => string) => text.replace(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu, f);

/** Capitals as the song's language writes them: "gidiyor" → "GİDİYOR", an English word in the same song → "MIC". */
export function songUpper(text: string): string {
  return language === 'tr' ? eachWord(text, (w) => (isTurkish(w) ? w.toLocaleUpperCase('tr') : w.toUpperCase())) : text.toUpperCase();
}

export function songLower(text: string): string {
  const lower = language === 'tr' ? eachWord(text, (w) => (isTurkish(w) ? trLower(w) : w.toLowerCase())) : text.toLowerCase();
  return lower.replace(/i̇/g, 'i');
}
