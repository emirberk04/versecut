import { afterEach, describe, expect, it } from 'vitest';
import { detectLanguage, isTurkish, setLyricLanguage, songLower, songUpper } from '../core/text/language';
import { restoreLatin } from '../core/text/script';
import trData from '../data/turkish.json';
import { isNegation } from '../layers/decor/doodles';
import { applyCase } from '../layers/text/fonts';
import { defaultConcepts } from './concepts';
import { lyricValence } from './mood';
import { isStopword, normalizeWord } from './stopwords';

// invented lines, no real lyrics
const TR = ['bu şehirde bir gece daha', 'sen yoksun ama ben hep burada', 'ışıklar söndü ve yağmurlar başladı', 'this is my only way to the top', 'on my mic all night baby'];
const concept = (w: string) => defaultConcepts.matchLine([w])[0];

afterEach(() => { setLyricLanguage([]); });

describe('Turkish songs', () => {
  it('are recognised; other languages are not', () => {
    expect(detectLanguage(TR)).toBe('tr');
    expect(detectLanguage(['walking in the rain with you', 'and I never go home'])).toBe('en');
    expect(detectLanguage(['ich möchte für dich da sein', 'und die Nacht ist schön'])).toBe('en');
    expect(detectLanguage(['je suis là ce soir', 'ça va être long'])).toBe('en');
  });

  it('change nothing for an English song', () => {
    setLyricLanguage(['I sing in the night']);
    expect(songUpper('tonight is mine')).toBe('TONIGHT IS MINE');
    expect(normalizeWord('In')).toBe('in');
    expect(isStopword('her')).toBe(true);
    expect(concept('yağmur')).toBeNull();
  });

  it('write capitals with İ, but not in the English words of the song', () => {
    setLyricLanguage(TR);
    expect(applyCase('gidiyor ışık', 'uppercase')).toBe('GİDİYOR IŞIK');
    expect(applyCase('mic night this', 'uppercase')).toBe('MIC NIGHT THIS');
    expect(songLower('IŞIK İSTANBUL')).toBe('ışık istanbul');
    expect(normalizeWord('IŞIKLAR')).toBe('ışıklar');
    expect(isTurkish('gece')).toBe(true);
    expect(isTurkish('night')).toBe(false);
  });

  it('keep function words from being the hero', () => {
    setLyricLanguage(TR);
    for (const w of ['bir', 'için', 'değil', 'seninle', 'kadar']) expect(isStopword(w), w).toBe(true);
    for (const w of ['can', 'yağmur', 'şehir']) expect(isStopword(w), w).toBe(false);
    expect(isStopword('the')).toBe(true);
    expect(isNegation('asla')).toBe(true);
    expect(isNegation('değilim')).toBe(true);
    expect(isNegation('sen')).toBe(false);
  });

  it('read a word through its suffixes', () => {
    setLyricLanguage(TR);
    const cases: Record<string, string> = {
      yağmurların: 'rain', yağmurda: 'rain', gecelerin: 'night', kalbimde: 'heart', gönlümü: 'heart', yüreğimden: 'heart',
      şehrimin: 'city', ağlıyorum: 'tears', ağlama: 'tears', yanıyorum: 'fire', ateşler: 'fire', düştüm: 'fall', düşüyorum: 'fall', düşlerimde: 'dream',
      rüyalarımda: 'dream', özlüyorum: 'miss', gülüyorsun: 'smile', güller: 'flower', yıldızlara: 'star', gözlerinden: 'eyes', yollarda: 'road', öldüm: 'death',
      uçurumdan: 'mountain', rengi: 'rainbow', "İstanbul'da": 'city', çocukluğum: 'young', unutamam: 'memory', şarkılarımız: 'music', parayla: 'money', sevdiğim: 'love',
    };
    for (const [w, id] of Object.entries(cases)) expect(concept(w), w).toBe(id);
  });

  it('are not fooled by look-alikes', () => {
    setLyricLanguage(TR);
    for (const w of ['yanımda', 'yakın', 'adam', 'derece', 'üzerine', 'altında', 'masada', 'sürekli', 'karar', 'karım', 'sırada', 'gel', 'kaç', 'elbet', 'evet', 'kanka', 'anında', 'yıkanır', 'umutsuz', 'son', 'ten']) {
      const c = concept(w);
      expect(c === null || (w === 'kanka' && c === 'friend'), `${w} → ${c}`).toBe(true);
    }
    expect(defaultConcepts.matchLine(['o', 'zaman', 'gel'])[1]).toBeNull();
    expect(defaultConcepts.matchLine(['zaman', 'geçer'])[0]).toBe('time');
  });

  it('feel the mood, negation behind and inside the word included', () => {
    setLyricLanguage(TR);
    const v = (l: string) => lyricValence([l]).valence;
    expect(v('mutluyum bugün')).toBeGreaterThan(0.1);
    expect(v('mutlu değilim')).toBeLessThan(-0.05);
    expect(v('huzurum yok')).toBeLessThan(-0.05);
    expect(v('seviyorum')).toBeGreaterThan(0);
    expect(v('sevmiyorum')).toBeLessThan(0);
    expect(v('sevmek')).toBeGreaterThan(0);
    expect(v('umutsuz')).toBeLessThan(0);
    expect(v('ağlama')).toBeGreaterThan(0);
    expect(v('ölüyorum yalnızlıktan')).toBeLessThan(-0.1);
  });

  it('dictionary: known concepts, every stem in one concept only', () => {
    const seen = new Map<string, string>();
    for (const [id, words] of Object.entries(trData.concepts)) {
      expect(defaultConcepts.entry(id), id).toBeDefined();
      for (const w of words.split(' ')) { expect(seen.get(w), `${w} in ${id}`).toBeUndefined(); seen.set(w, id); }
    }
    for (const id of Object.keys(trData.exclude)) expect(defaultConcepts.entry(id), id).toBeDefined();
  });

  it('look-alike Cyrillic letters in a Latin text are put back; Russian stays', () => {
    expect(restoreLatin('kаfаmdа bir şаrkı')).toBe('kafamda bir şarkı');
    expect(restoreLatin('Ночь и город')).toBe('Ночь и город');
  });
});
