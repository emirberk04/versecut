import { isTurkish } from '../core/text/language';
import { isTurkishStopword } from './turkishWords';

// English stopwords for hero scoring (CLAUDE.md §4: "stopword değilse +1").
// Words are compared after normalizeWord(): lowercase, apostrophes removed ("don't" → "dont").

const LIST = `
a an the this that these those there here
i me my mine myself you your yours yourself u ya yall he him his she her hers it its we us our ours they them their theirs
who whom whose what which when where why how
am is are was were be been being isnt arent wasnt werent aint
im ive id ill youre youve youd youll hes shes its were weve wed well theyre theyve theyd theyll thats theres whats lets
do does did doing done dont doesnt didnt
have has had having havent hasnt hadnt
will would shall should can could may might must wont wouldnt shouldnt cant couldnt gonna wanna gotta gon finna tryna
and or but nor so yet if then than because cause cuz as while though although until unless
of in on at to from by for with without about into onto over under up out off through between against around after before
not no nah yes yeah yea ya oh ooh ooo ah aah uh uhh huh hey ha la na da mm mmm hmm woah whoa ay ayy
just like got get gets getting let go goes going went come comes coming came say says said know knows knew want wants
too very more most much many some any all every each both either neither such only own same other another
now still again ever never always even also back away
one two
`;

// the commonest function words of the other scripts (no Latin entries: English and Turkish are untouched)
const OTHER = `
я ты он она оно мы вы они мне меня тебя тебе его её ее нас вас их мой моя твой твоя и а но в во на не ни что как с со к ко у о об от до из за по для то это так же бы ли да нет если
το τα ο η οι του της των τον την και να θα δε δεν μη μην με σε για από στο στη στον στην που πως μου σου μας σας τους είναι κι αν ένα μια
我 你 他 她 它 我们 我們 你们 你們 是 在 不 就 都 也 和 有 这 這 那 一个 一個 没有 沒有
나 너 난 넌 내 네 내가 네가 나는 너는 나의 너의 나를 너를 그 이 저 더 또 다 안 못 수 것
في من على الى إلى عن ما لا لم لن يا أنا انا انت أنت هو هي و أو ان أن إن كل هذا هذه
אני אתה את הוא היא אנחנו של על עם לא כן גם זה זאת כי אם מה או כל
`;

export const STOPWORDS: ReadonlySet<string> = new Set(`${LIST} ${OTHER}`.split(/\s+/).filter(Boolean));

/** Lowercase, strip apostrophes and everything that is not a letter or digit. */
export function normalizeWord(text: string): string {
  const lower = isTurkish(text) ? text.toLocaleLowerCase('tr') : text.toLowerCase();
  return lower
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function isStopword(normalized: string): boolean {
  if (isTurkish(normalized)) return isTurkishStopword(normalized);
  return STOPWORDS.has(normalized) || /^[\u3041-\u309f]{1,3}$/u.test(normalized); // short kana-only words: particles, pronouns
}
