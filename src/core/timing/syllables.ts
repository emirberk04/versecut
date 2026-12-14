import { foreignSyllables, segmentToken } from '../text/script';

// Heuristic English syllable counter (no dictionary download; good enough to share a line's
// duration between its words).

/** Words the rules get wrong and that are common in lyrics. */
const EXCEPTIONS: Record<string, number> = {
  every: 2, everything: 3, everybody: 4, everyone: 3, everywhere: 3, evening: 2,
  different: 2, favorite: 2, favourite: 2, chocolate: 2, camera: 2, interesting: 3,
  maybe: 2, sometimes: 2, something: 2, someone: 2, somewhere: 2, somebody: 3, anyone: 3,
  anything: 3, anywhere: 3, people: 2, eye: 1, eyes: 1, idea: 3, ideas: 3, area: 3,
  beautiful: 3, being: 2, naked: 2, wicked: 2, sacred: 2, blessed: 1, beloved: 3,
  really: 2, real: 1, heaven: 2, fire: 1, fires: 1, desire: 2, hour: 1, hours: 1, our: 1,
  ours: 1, flower: 2, power: 2, tired: 1, wired: 1, world: 1, girl: 1, poem: 2, poet: 2,
  lion: 2, quiet: 2, science: 2, create: 2, created: 3, queue: 1, business: 2, the: 1,
  mm: 1, mmm: 1, hmm: 1, shh: 1, ooh: 1, oooh: 1, ah: 1, uh: 1, oh: 1, yeah: 1, nah: 1,
  la: 1, na: 1, da: 1, hey: 1, ayy: 1, woah: 1, whoa: 1,
};

const NUMBER_SYLLABLES = [2, 1, 1, 1, 1, 1, 1, 2, 1, 1]; // zero..nine

/** Syllables of one word (punctuation ignored). Always ≥ 1 for anything with a letter or digit. */
export function countSyllables(word: string): number {
  const lower = word.toLowerCase().replace(/[’`]/g, "'");
  const digits = lower.replace(/[^0-9]/g, '');
  let w = lower.replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');
  if (!w) {
    if (!digits) return foreignSyllables(word);
    let n = 0;
    for (const d of digits) n += NUMBER_SYLLABLES[Number(d)];
    return n;
  }

  // contractions
  let extra = 0;
  if (/[^aeiouy]n't$/.test(w)) extra += 1; // didn't, couldn't, isn't
  w = w.replace(/n't$/, 'nt').replace(/'(s|d|ll|ve|re|m)$/, (_m, s: string) => (s === 'll' || s === 've' ? 'l' : ''));
  w = w.replace(/in'$/, 'ing').replace(/'/g, '');
  if (!w) return 1;

  const known = EXCEPTIONS[w];
  if (known !== undefined) return known + extra;
  if (w.length <= 2) return 1 + extra;

  // stretched vowels / letters ("sooooo", "yeahhh") collapse to two
  w = w.replace(/(.)\1{2,}/g, '$1$1');
  const again = EXCEPTIONS[w];
  if (again !== undefined) return again + extra;

  let count = (w.match(/[aeiouy]+/g) ?? []).length;

  // silent endings
  if (/[^aeiou]e(ly|less|ful|ness)$/.test(w) && count > 2) count -= 1; // lonely, hopeless
  else if (/[^aeiouy]ed$/.test(w) && !/[td]ed$/.test(w) && count > 1) count -= 1; // loved, not wanted
  else if (/[^aeiouy]es$/.test(w) && !/(s|x|z|ch|sh|c|g)es$/.test(w) && count > 1) count -= 1; // times, not kisses
  else if (/e$/.test(w) && !/[^aeiouy]le$/.test(w) && !/[aeiouy]e$/.test(w) && count > 1) count -= 1; // love, not little/free

  // adjacent vowels that are two syllables
  if (/ying$/.test(w)) count += 1; // crying, playing
  else if (/[aeiou]y[aeiou]/.test(w)) count += 1; // beyond, royal, player
  if (/[ou]ing$/.test(w)) count += 1; // going, doing
  if (/eing$/.test(w)) count += 1; // seeing
  if (/i[ao]/.test(w) && !/(tio|sio|cio|gio|cia|tia)/.test(w)) count += 1; // diamond, violet, riot
  if (/iet|ier$|iest$|uous|[^qg]ua[lt]|uel$|ism$/.test(w)) count += 1; // diet, happier, usual, cruel

  return Math.max(1, count) + extra;
}

/** Whitespace tokens (Japanese, Chinese and Thai runs cut into words) that contain at least one letter or digit. */
export function tokenizeLine(text: string): string[] {
  return text.split(/\s+/).flatMap(segmentToken).filter((t) => /[\p{L}\p{N}]/u.test(t));
}
