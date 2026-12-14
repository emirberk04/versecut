import { describe, expect, it } from 'vitest';
import { DICTIONARY, createConceptLookup, defaultConcepts, lineConcept } from '../../plan/concepts';
import { BIG_MOVE_BUDGET, buildPlan, type PlanRegistry } from '../../plan/PlanBuilder';
import { songSeed } from '../../plan/seed';
import { SONG, makeLyrics, option } from '../../plan/testHelpers';
import { boxCorners, type FocusBox } from '../shared/focus';
import { decorForce } from './DecorLayer';
import { fitFollower, highlightInk, resolveFollower, stickerClash, stickerInk, stickerPaper } from './items';
import { fillEnclosed } from './stickers';
import { frameDark, frameHeld, isTitleDrop, lightRoom } from './frameRules';
import { STYLE_FAMILIES, type StyleFamily } from '../../plan/styleKit';
import { heldReserveWidth, heldVariantMaxWidth } from '../text/vocal/heldVariants';
import { contrastRatio, srgbToLch } from '../shared/color';
import type { WordFocus } from '../shared/focus';
import { hasIcon } from './icons';
import { NO_EDGE_FADE, placeBesideWord, rectInPlane, rectsOverlap, screenFade, slotRect, type Rect } from './placement';
import { buildRibbon, followerShape, roughIcon } from './rough';
import { EMOJI_GAP_SEC, REDACTION_MIN_LEAD, buildDecorSchedule, emojiTimes, isCensored, kitFor, popEmoji } from './schedule';
import { isEmoji, isHandDrawn, type DecorCue } from './types';
import { DOODLE_IDS, DOODLE_META, DOODLE_STYLE, bandHalf, doodlePad, fitDoodle, isNegation, roughDoodle, strokeWidthFor, type DoodleGeo } from './doodles';
import { PEN_IDS, PEN_META, SCENE_DECOR, choosePen, sceneAffinity } from './pens';
import { markInk, patchInk } from './doodleItem';
import { EMBLEM_LANGUAGES, chooseEmblem, emblemLanguage, emblemLanguageMarks } from './emblem';
import { buildRibbon as ribbonOf } from './rough';

// bundled emoji files (keys only; nothing is loaded)
const NOTO = new Set(Object.keys(import.meta.glob('/public/emoji/noto/*.json')).map((k) => k.split('/').pop()!.replace(/\.json$/, '')));

// ---- dictionary -------------------------------------------------------------------------

describe('concept dictionary', () => {
  it('keeps every id the scenes and mood rely on', () => {
    const ids = new Set(DICTIONARY.map((e) => e.id));
    for (const id of ['fire', 'rain', 'water', 'night', 'light', 'heart', 'sky', 'fall', 'fly', 'break', 'cold', 'run', 'city', 'spin', 'dream', 'mind', 'words', 'fear', 'home', 'road', 'drive']) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(DICTIONARY.length).toBeGreaterThanOrEqual(50);
  });

  it('has unique ids and no word in two concepts', () => {
    const ids = DICTIONARY.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const owner = new Map<string, string>();
    for (const e of DICTIONARY) {
      for (const w of e.words) {
        const n = w.toLowerCase();
        expect(owner.get(n), `"${w}" in ${owner.get(n)} and ${e.id}`).toBeUndefined();
        owner.set(n, e.id);
      }
    }
  });

  it('points only at bundled assets (Noto Lottie files, Tabler icons)', () => {
    for (const e of DICTIONARY) {
      if (e.emoji) expect(NOTO.has(e.emoji), `${e.id} emoji ${e.emoji}`).toBe(true);
      if (e.drawing) expect(hasIcon(e.drawing), `${e.id} drawing ${e.drawing}`).toBe(true);
    }
  });

  it('maps fine concepts to their scene family (backward compatible lookup)', () => {
    expect(defaultConcepts.lookup('sun')).toBe('light');
    expect(defaultConcepts.concept('sun')).toBe('sun');
    expect(defaultConcepts.lookup('stars')).toBe('sky');
    expect(defaultConcepts.lookup('burning')).toBe('fire');
  });

  it('applies exclude phrases', () => {
    const ids = defaultConcepts.matchLine(['I', 'fall', 'in', 'love']);
    expect(ids[1]).toBeNull();
    expect(defaultConcepts.matchLine(['watch', 'me', 'fall'])[2]).toBe('fall');
  });

  it('resolves one concept per line: priority, hero +2, ties to the later word', () => {
    const c = createConceptLookup([
      { id: 'a', words: ['alpha'], priority: 1 },
      { id: 'b', words: ['beta'], priority: 3 },
      { id: 'c', words: ['gamma'], priority: 1 },
    ]);
    const words = ['alpha', 'beta', 'gamma'].map((text) => ({ text }));
    expect(lineConcept(words, -1, c)).toEqual({ conceptId: 'b', wordIndex: 1 });
    // hero alpha: 1 + 2 = 3 ties with beta (3) → the later word wins
    expect(lineConcept(words, 0, c)).toEqual({ conceptId: 'b', wordIndex: 1 });
    expect(lineConcept(words, 2, c)).toEqual({ conceptId: 'c', wordIndex: 2 });
    expect(lineConcept([{ text: 'nothing' }], 0, c)).toBeNull();
  });

  it('gives a question line the question concept on its last word', () => {
    // (no word of this line is in the dictionary; "remember" has been the 'memory' concept since Stage 6)
    const words = ['will', 'you', 'answer', 'me?'].map((text) => ({ text }));
    const r = lineConcept(words, 2, defaultConcepts, 'will you answer me?');
    expect(r?.conceptId).toBe('question');
    expect(r?.wordIndex).toBe(3);
    // a word concept wins over the punctuation
    const w2 = ['will', 'you', 'remember', 'me?'].map((text) => ({ text }));
    expect(lineConcept(w2, 2, defaultConcepts, 'will you remember me?')).toEqual({ conceptId: 'memory', wordIndex: 2 });
  });

  it('Stage 6: 150+ concepts; new ones are decor-only or carry a Stage 5 family', () => {
    expect(DICTIONARY.length).toBeGreaterThanOrEqual(150);
    const stage5 = new Set(['fire', 'rain', 'water', 'night', 'light', 'sun', 'heart', 'love', 'sky', 'star', 'fall', 'fly', 'break', 'cold', 'run', 'city', 'spin', 'dream', 'mind', 'words', 'fear', 'home', 'road', 'drive', 'tears', 'money', 'diamond', 'time', 'forever', 'dance', 'party', 'music', 'anger', 'smile', 'numbers', 'question', 'alone', 'kiss', 'phone', 'eyes', 'ghost', 'devil', 'angel', 'crown', 'flower', 'drink', 'smoke', 'sleep', 'electric', 'pain', 'world', 'butterfly', 'luck', 'death', 'goodbye', 'secret', 'explode', 'rainbow', 'win', 'camera']);
    for (const id of stage5) expect(DICTIONARY.some((e) => e.id === id), id).toBe(true);
    for (const e of DICTIONARY) {
      if (stage5.has(e.id)) { expect(e.motif, e.id).toBeUndefined(); continue; }
      // the scene / mood tables never see an id they were not tuned with
      if (e.family) expect(stage5.has(e.family), `${e.id} → ${e.family}`).toBe(true);
      else expect(e.motif, e.id).toBe(false);
      // something to show: an emoji, a drawing or a follower
      expect(!!(e.emoji || e.drawing || e.follower), e.id).toBe(true);
      // every exclude phrase contains a word of its concept
      for (const ph of e.exclude ?? []) expect(ph.split(' ').some((t) => defaultConcepts.concept(t.replace(/'/g, '')) === e.id), `${e.id}: "${ph}"`).toBe(true);
    }
    // decor-only words: a concept for the decor layer, no motif for the scenes
    expect(defaultConcepts.concept('tonight')).toBe('tonight');
    expect(defaultConcepts.lookup('tonight')).toBeNull();
    expect(defaultConcepts.lookup('ride')).toBeNull();
    expect(defaultConcepts.lookup('galaxy')).toBe('sky');
    expect(defaultConcepts.lookup('heartbroken')).toBe('break');
    // g-dropped gerunds and idioms
    expect(defaultConcepts.lookup('burnin')).toBe('fire');
    expect(defaultConcepts.matchLine(["I", "can't", 'stop'])[2]).toBeNull();
    expect(defaultConcepts.matchLine(['please', 'stop'])[1]).toBe('stop');
    expect(defaultConcepts.matchLine(['oh', 'my', 'god'])[2]).toBeNull();
    expect(defaultConcepts.matchLine(['lying', 'next', 'to', 'you'])[0]).toBeNull();
    expect(defaultConcepts.matchLine(['you', 'were', 'lying'])[2]).toBe('lie');
    expect(defaultConcepts.matchLine(['hip', 'hop'])[1]).toBeNull();
  });
});

// ---- schedule ---------------------------------------------------------------------------

const registry: PlanRegistry = {
  entrances: ['e1', 'e2', 'e3', 'e4', 'big1'].map((id) => option(id, { isBig: id.startsWith('big') })),
  layouts: ['l1', 'l2', 'l3'].map((id) => option(id)),
};
const isBigEntrance = (id: string) => id.startsWith('big');

const CONCEPT_SONG = [
  'Money raining on the boulevard', 'Butterflies are dancing in my head', 'Tears like diamonds on the floor', 'Every star is out tonight',
  'We are burning through the night', 'Hearts on fire, hold on tight', 'Let the thunder shake the sky', 'We are burning, you and I',
  'Ghosts are waiting by the phone', 'Will you remember me?', 'The rain is cold on the city road', 'I drive into the dream',
  'We are burning through the night', 'Hearts on fire, hold on tight', 'Let the thunder shake the sky', 'We are burning, you and I',
  'Flowers in the smoke and fire', 'Diamonds on my crown tonight', 'Dancing with the devil', 'Angel in the rain',
  'We are burning through the night', 'Hearts on fire, hold on tight', 'Let the thunder shake the sky', 'We are burning, you and I',
];

function planFor(texts: string[], artist: string, title: string, lineSec = 3) {
  return buildPlan({ lyrics: makeLyrics(texts, lineSec), seed: songSeed(artist, title), registry });
}

const SONGS = [
  planFor(CONCEPT_SONG, 'A', 'One'),
  planFor(CONCEPT_SONG, 'B', 'Two', 2),
  planFor(SONG, 'C', 'Three'),
  planFor([...CONCEPT_SONG, ...CONCEPT_SONG], 'D', 'Four', 2.5),
];

describe('decor schedule', () => {
  it('has one slot per plan line and at most two items per line (one concept / character item + one doodle)', () => {
    for (const plan of SONGS) {
      const s = buildDecorSchedule(plan, { isBigEntrance });
      expect(s).toHaveLength(plan.lines.length);
      s.forEach((cues, i) => {
        expect(cues.length).toBeLessThanOrEqual(2);
        for (const c of cues) expect(c.lineIndex).toBe(i);
        expect(cues.filter((c) => c.kind !== 'doodle').length).toBeLessThanOrEqual(1);
        expect(cues.filter((c) => c.kind === 'doodle').length).toBeLessThanOrEqual(1);
        if (cues.length === 2) {
          // never two big things, never two of the same look, never two beside-the-word items
          expect(cues.some((c) => c.big)).toBe(false);
          const [a, b] = cues;
          expect(a.slot).toBe(0);
          expect(b.slot).toBe(1);
          const m = DOODLE_META[b.doodle!];
          expect(m.place).not.toBe('line');
          if (a.kind === 'emoji-pop' || a.kind === 'drawing' || a.kind === 'sticker') expect(m.place).toBe('hug');
          const aWord = a.wordIndex >= 0 ? a.wordIndex : plan.lines[i].heroWordIndex;
          const bWord = b.wordIndex >= 0 ? b.wordIndex : plan.lines[i].heroWordIndex;
          if (aWord === bWord) {
            expect(['emoji-pop', 'drawing', 'emoji-particles', 'sticker']).toContain(a.kind);
            expect(m.place).toBe('hug');
          }
        }
      });
    }
  });

  it('keeps special emoji 5–7 s apart (seeded), more often than before but still moderate', () => {
    let seen = 0;
    for (const plan of SONGS) {
      const t = emojiTimes(buildDecorSchedule(plan, { isBigEntrance }));
      seen += t.length;
      for (let k = 1; k < t.length; k++) expect(t[k] - t[k - 1]).toBeGreaterThanOrEqual(EMOJI_GAP_SEC[0] - 1e-9);
    }
    expect(EMOJI_GAP_SEC).toEqual([5, 7]);
    expect(seen).toBeGreaterThan(0);
    // verse lines rarely carry an emoji
    const plan = SONGS[3];
    const s = buildDecorSchedule(plan, { isBigEntrance });
    const verse = plan.lines.filter((l) => l.section === 'verse').map((l) => l.lineIndex);
    const emojiVerse = verse.filter((i) => s[i].some(isEmoji)).length / Math.max(1, verse.length);
    expect(emojiVerse).toBeLessThan(0.35);
  });

  it('is deterministic and differs between songs', () => {
    const key = (s: DecorCue[][]) => JSON.stringify(s);
    expect(key(buildDecorSchedule(SONGS[0], { isBigEntrance }))).toBe(key(buildDecorSchedule(planFor(CONCEPT_SONG, 'A', 'One'), { isBigEntrance })));
    expect(key(buildDecorSchedule(SONGS[0], { isBigEntrance }))).not.toBe(key(buildDecorSchedule(SONGS[1], { isBigEntrance })));
  });

  it('places big decor within the block budget: ≤ 1 per block, never on a big hero entrance, never in intro / outro', () => {
    let chorusBig = 0;
    for (const plan of SONGS) {
      const s = buildDecorSchedule(plan, { isBigEntrance });
      const perBlock = new Map<number, number>();
      for (const c of s.flat()) {
        if (!c.big) continue;
        const pl = plan.lines[c.lineIndex];
        expect(['intro', 'outro']).not.toContain(pl.section);
        expect(isBigEntrance(pl.heroEntrance.id)).toBe(false);
        const textBig = plan.lines.filter((l) => l.blockIndex === pl.blockIndex && isBigEntrance(l.heroEntrance.id)).length;
        expect(BIG_MOVE_BUDGET[pl.section] - textBig).toBeGreaterThanOrEqual(1);
        perBlock.set(pl.blockIndex, (perBlock.get(pl.blockIndex) ?? 0) + 1);
        if (pl.section === 'chorus') chorusBig++;
      }
      for (const n of perBlock.values()) expect(n).toBeLessThanOrEqual(1);
    }
    // big decor does happen in choruses (not starved by the budget)
    expect(chorusBig).toBeGreaterThan(0);
  });

  it('varies line to line: no concept kind twice in a row, no doodle (or doodle look) twice in a row', () => {
    for (const plan of SONGS) {
      const s = buildDecorSchedule(plan, { isBigEntrance });
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1].find((c) => c.kind !== 'doodle'), b = s[i].find((c) => c.kind !== 'doodle');
        if (a && b) expect(b.kind, `line ${i}`).not.toBe(a.kind);
        const da = s[i - 1].find((c) => c.kind === 'doodle'), db = s[i].find((c) => c.kind === 'doodle');
        if (da && db) {
          expect(db.doodle, `line ${i}`).not.toBe(da.doodle);
          expect(DOODLE_META[db.doodle!].group === DOODLE_META[da.doodle!].group && DOODLE_META[da.doodle!].group !== 'mark', `line ${i} ${da.doodle} → ${db.doodle}`).toBe(false);
        }
      }
    }
  });

  it('hits the hand-drawn density targets per section (chorus ≈ 80–95 %, verse ≈ 50–70 %)', () => {
    const rate = (sec: string, plans: typeof SONGS) => {
      let n = 0, h = 0;
      for (const plan of plans) {
        const s = buildDecorSchedule(plan, { isBigEntrance });
        for (const l of plan.lines) {
          if (l.section !== sec || !plan.lyrics.lines[l.lineIndex].words.length) continue;
          n++;
          if (s[l.lineIndex].some(isHandDrawn)) h++;
        }
      }
      return h / Math.max(1, n);
    };
    const plans = [...SONGS, planFor([...SONG, ...SONG], 'E', 'Five', 2.2), planFor([...CONCEPT_SONG, ...SONG], 'F', 'Six', 2.8)];
    const chorus = rate('chorus', plans), verse = rate('verse', plans);
    expect(chorus).toBeGreaterThanOrEqual(0.78);
    expect(chorus).toBeLessThanOrEqual(0.97);
    expect(verse).toBeGreaterThanOrEqual(0.48);
    expect(verse).toBeLessThanOrEqual(0.72);
    expect(chorus).toBeGreaterThan(verse);
    // lines without a concept get hand-drawn touches too
    let bare = 0, bareHand = 0;
    for (const plan of plans) {
      const s = buildDecorSchedule(plan, { isBigEntrance });
      for (const l of plan.lines) {
        if (l.conceptId || !plan.lyrics.lines[l.lineIndex].words.length) continue;
        bare++;
        if (s[l.lineIndex].some((c) => c.kind === 'doodle')) bareHand++;
      }
    }
    expect(bareHand / Math.max(1, bare)).toBeGreaterThan(0.3);
  });

  it('keeps the same doodle kind on every occurrence of a chorus line', () => {
    const plan = SONGS[3];
    const s = buildDecorSchedule(plan, { isBigEntrance });
    const byGroup = new Map<number, Set<string>>();
    for (const l of plan.lines) {
      if (l.section !== 'chorus') continue;
      const d = s[l.lineIndex].find((c) => c.kind === 'doodle');
      if (!d) continue;
      const g = plan.lyrics.lines[l.lineIndex].groupId;
      byGroup.set(g, (byGroup.get(g) ?? new Set()).add(d.doodle!));
    }
    let consistent = 0;
    for (const ids of byGroup.values()) if (ids.size === 1) consistent++;
    expect(consistent / Math.max(1, byGroup.size)).toBeGreaterThanOrEqual(0.75);
  });

  it('leaves spelled / stutter / shout words alone', () => {
    for (const plan of SONGS) {
      const s = buildDecorSchedule(plan, { isBigEntrance });
      for (const c of s.flat()) {
        const pl = plan.lines[c.lineIndex];
        const w = c.wordIndex >= 0 ? c.wordIndex : pl.heroWordIndex;
        const v = pl.vocals?.[w];
        expect(v && ['spelled', 'stutter', 'shout'].includes(v.style)).toBeFalsy();
      }
    }
  });

  it('maps meaning: negation → strike on the negation word; the kit leans the doodle mix', () => {
    const neg = planFor(['I will never let you go', 'Nobody answers when I call', 'This is not the end of us', 'I can\'t stop thinking of you'], 'G', 'Seven');
    const s = buildDecorSchedule(neg, { isBigEntrance, force: 'doodle', forceDoodle: 'strike' });
    for (const l of neg.lines) {
      const d = s[l.lineIndex][0];
      expect(d.doodle).toBe('strike');
      expect(isNegation(neg.lyrics.lines[l.lineIndex].words[d.wordIndex].text)).toBe(true);
    }
    // automatic: strike only ever lands on a negation word
    for (const plan of [...SONGS, neg]) {
      for (const c of buildDecorSchedule(plan, { isBigEntrance }).flat()) {
        if (c.doodle === 'strike') expect(isNegation(plan.lyrics.lines[c.lineIndex].words[c.wordIndex].text)).toBe(true);
      }
    }
    // family mapping: a raw pen picks raw marks more often than an editorial pen, and vice versa
    const share = (family: 'raw' | 'editorial' | 'dreamy', ids: string[]) => {
      let n = 0, k = 0;
      for (const plan of SONGS) {
        for (const c of buildDecorSchedule(plan, { isBigEntrance, kit: kitFor(family), density: 'dense' }).flat()) {
          if (c.kind !== 'doodle') continue;
          n++;
          expect(c.family).toBe(family);
          if (ids.includes(c.doodle!)) k++;
        }
      }
      return k / Math.max(1, n);
    };
    const rawIds = ['zigzag', 'impact', 'shake', 'exclaim', 'strike'];
    const edIds = ['arrow', 'double-underline', 'brace', 'asterisk', 'quotes'];
    expect(share('raw', rawIds)).toBeGreaterThan(share('editorial', rawIds));
    expect(share('editorial', edIds)).toBeGreaterThan(share('raw', edIds));
    expect(share('dreamy', ['spiral', 'twinkle', 'sound-waves'])).toBeGreaterThan(share('raw', ['spiral', 'twinkle', 'sound-waves']));
  });

  it('honours the debug forces', () => {
    const plan = SONGS[0];
    expect(buildDecorSchedule(plan, { force: 'off' }).every((c) => c.length === 0)).toBe(true);
    const text = (i: number) => plan.lyrics.lines[i].words.length > 0;
    const draw = buildDecorSchedule(plan, { force: 'drawing' });
    expect(draw.every((c, i) => !text(i) || (c[0]?.kind === 'drawing' && !!c[0].drawing))).toBe(true);
    const fol = buildDecorSchedule(plan, decorForce(null, 'orbit'));
    expect(fol.every((c, i) => !text(i) || (c[0]?.kind === 'follower' && c[0].follower === 'orbit'))).toBe(true);
    const rain = buildDecorSchedule(plan, decorForce('emoji-rain'));
    expect(rain.every((c, i) => !text(i) || (c[0]?.kind === 'emoji-particles' && c[0].particles === 'rain' && c[0].big))).toBe(true);
    for (const id of DOODLE_IDS) {
      const d = buildDecorSchedule(plan, decorForce(id));
      expect(d.every((c, i) => !text(i) || (c.length === 1 && c[0].kind === 'doodle' && c[0].doodle === id)), id).toBe(true);
    }
    const auto = buildDecorSchedule(plan, decorForce('doodle'));
    expect(auto.every((c, i) => !text(i) || c[0]?.kind === 'doodle')).toBe(true);
    const dense = buildDecorSchedule(plan, { isBigEntrance, ...decorForce('dense') }).filter((c) => c.some(isHandDrawn)).length;
    const sparse = buildDecorSchedule(plan, { isBigEntrance, ...decorForce('sparse') }).filter((c) => c.some(isHandDrawn)).length;
    expect(dense).toBeGreaterThan(sparse);
  });
});

describe('decorForce', () => {
  it('maps URL / panel values to schedule options', () => {
    expect(decorForce('off')).toEqual({ force: 'off' });
    expect(decorForce('emoji-burst')).toMatchObject({ force: 'emoji-particles', forceParticles: 'burst' });
    expect(decorForce('silhouette')).toMatchObject({ force: 'silhouette' });
    expect(decorForce('circle')).toMatchObject({ force: 'follower', forceFollower: 'circle' });
    expect(decorForce(null, 'bounce')).toMatchObject({ force: null, forceFollower: 'bounce' });
    expect(decorForce('arrow')).toMatchObject({ force: 'doodle', forceDoodle: 'arrow' });
    expect(decorForce('doodle')).toMatchObject({ force: 'doodle' });
    expect(decorForce('dense')).toMatchObject({ force: null, density: 'dense' });
    expect(decorForce('nonsense')).toMatchObject({ force: null });
  });
});

// ---- placement --------------------------------------------------------------------------

function box(x: number, y: number, width: number, height: number, rotZ = 0, rotY = 0): FocusBox {
  return { x, y, z: 0, width, height, rotX: 0, rotY, rotZ };
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 0x100000000);
}

describe('placement', () => {
  it('never puts the item inside any word box (random, rotated layouts)', () => {
    const r = rand(7);
    let placed = 0;
    for (let trial = 0; trial < 400; trial++) {
      const words: FocusBox[] = [];
      const n = 2 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) {
        words.push(box((r() - 0.5) * 900, (r() - 0.5) * 500, 60 + r() * 300, 40 + r() * 120, (r() - 0.5) * 0.6, (r() - 0.5) * 0.3));
      }
      const target = words[Math.floor(r() * n)];
      const size = 40 + r() * 120;
      const p = placeBesideWord(target, words, size, { jitter: r() });
      if (!p) continue;
      placed++;
      const item: Rect = [p.x - p.size / 2, p.y - p.size / 2, p.x + p.size / 2, p.y + p.size / 2];
      for (const w of words) {
        const wr: Rect = w === target ? [-target.width / 2, -target.height / 2, target.width / 2, target.height / 2] : rectInPlane(target, w);
        expect(rectsOverlap(item, wr)).toBe(false);
      }
    }
    expect(placed).toBeGreaterThan(200);
  });

  it('prefers the right of a lone word and returns null when boxed in', () => {
    const t = box(0, 0, 200, 80);
    expect(placeBesideWord(t, [t], 60)?.slot).toBe('right');
    // a wall of words all around
    const wall = [t];
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (dx || dy) wall.push(box(dx * 210, dy * 90, 200, 80));
    expect(placeBesideWord(t, wall, 60)).toBeNull();
  });

  it('keeps the item on screen when a projection is given', () => {
    const t = box(560, 0, 300, 100); // near the right edge of a 16:9 stage (half width ≈ 889)
    const project = (p: [number, number, number]): [number, number] => [p[0] / 1000, p[1] / 1000];
    const p = placeBesideWord(t, [t], 150, { project, aspect: 16 / 9 });
    expect(p).not.toBeNull();
    expect(p!.slot).not.toBe('right');
    expect(t.x + p!.x + p!.size / 2).toBeLessThan((16 / 9 / 2 - 0.03) * 1000);
  });

  it('slot rects are clear of the word by the gap', () => {
    for (const slot of ['right', 'left', 'above', 'above-left', 'above-right', 'below-left', 'below-right'] as const) {
      const r = slotRect(slot, 200, 80, 50, 10);
      expect(rectsOverlap(r, [-100, -40, 100, 40], 9.99)).toBe(false);
    }
  });
});

// ---- rough pipeline ---------------------------------------------------------------------

describe('rough drawing pipeline', () => {
  it('turns icons and followers into ribbons with a monotonic arc length', () => {
    const polys = roughIcon('heart', 3);
    expect(polys.length).toBeGreaterThan(0);
    for (const kind of ['circle', 'underline', 'scribble', 'brackets'] as const) {
      const rb = buildRibbon(followerShape(kind, 200, 60, 11));
      expect(rb.length).toBeGreaterThan(0);
      expect(rb.index.length % 3).toBe(0);
    }
    const rb = buildRibbon(polys);
    // vertices come in pairs per point; arc never decreases inside the drawing order
    for (let i = 2; i < rb.arc.length; i += 2) expect(rb.arc[i]).toBeGreaterThanOrEqual(rb.arc[i - 2] - 1e-6);
  });

  it('is deterministic per seed and boils between seeds', () => {
    expect(JSON.stringify(roughIcon('star', 5))).toBe(JSON.stringify(roughIcon('star', 5)));
    expect(JSON.stringify(roughIcon('star', 5))).not.toBe(JSON.stringify(roughIcon('star', 6)));
  });

  it('box corners helper agrees with placement geometry', () => {
    expect(boxCorners(box(0, 0, 2, 2))).toHaveLength(4);
  });
});

// ---- followers ----------------------------------------------------------------------------

function wf(i: number, x: number, y: number, width: number, height: number): WordFocus {
  return { ...box(x, y, width, height), lineIndex: 0, wordIndex: i, text: 'WORD', isHero: false, visible: true, letters: [] };
}

describe('follower fitting', () => {
  it('uses the wanted surround follower on a single row with normal word spacing', () => {
    const h = 100;
    const target = wf(1, 0, 0, 400, h);
    const others = [wf(0, -386, 0, 300, h), wf(2, 386, 0, 300, h)]; // 0.36 h gaps (a 0.25 em space)
    for (const k of ['circle', 'orbit', 'brackets', 'sparkles', 'underline', 'scribble', 'bounce', 'highlighter'] as const) {
      expect(resolveFollower(k, target, others).kind, k).toBe(k);
    }
  });

  it('fits a surround around a lone word of any aspect', () => {
    for (const w of [60, 200, 800, 1600]) {
      for (const k of ['circle', 'orbit', 'brackets', 'sparkles'] as const) expect(fitFollower(k, wf(0, 0, 0, w, 100), []), `${k} ${w}`).not.toBeNull();
    }
  });

  it('falls back when the shape would cross a neighbour, never onto the letters', () => {
    const h = 100;
    const target = wf(1, 0, 0, 500, h);
    // stacked rows tight above and below, a word tight on the right
    const others = [wf(0, 0, 112, 500, h), wf(2, 0, -112, 500, h), wf(3, 290, 0, 40, h)];
    const fit = resolveFollower('circle', target, others);
    expect(fit.kind).not.toBe('circle');
    expect(fitFollower('bounce', target, others)).toBeNull();
  });
});

// ---- doodles (Stage 6E) ----------------------------------------------------------------------

describe('doodles', () => {
  const families = ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'] as const;

  it('never draws over the letters of any word (random layouts, every doodle, every hand, every pen)', () => {
    const r = rand(11);
    const fitted = new Map<string, number>();
    for (let trial = 0; trial < 80; trial++) {
      const h = 50 + r() * 110;
      const w = h * (0.6 + r() * 6);
      // neighbours in a row (normal word spacing) and stacked rows above / below, sometimes tight
      const others: Rect[] = [];
      const gap = (0.25 + r() * 0.5) * h;
      const lw = h * (1 + r() * 4), rw = h * (1 + r() * 4);
      if (r() < 0.8) others.push([-w / 2 - gap - lw, -h / 2, -w / 2 - gap, h / 2]);
      if (r() < 0.8) others.push([w / 2 + gap, -h / 2 + (r() - 0.5) * 0.1 * h, w / 2 + gap + rw, h / 2]);
      const lead = (1.05 + r() * 0.6) * h;
      if (r() < 0.6) others.push([-w * r(), h / 2 + lead - h, w * r() + h, h / 2 + lead]);
      if (r() < 0.6) others.push([-w * r() - h, -h / 2 - lead, w * r(), -h / 2 - lead + h]);
      const self: Rect = [-w / 2, -h / 2, w / 2, h / 2];
      for (const id of DOODLE_IDS) {
        const family = families[Math.floor(r() * families.length)];
        const style = DOODLE_STYLE[family];
        const pen = PEN_META[PEN_IDS[Math.floor(r() * PEN_IDS.length)]];
        const geo: DoodleGeo = {
          w, h, others, dir: (['left', 'right', 'up', 'down'] as const)[Math.floor(r() * 4)],
          row: [-w / 2, -h / 2, w / 2],
          span: { first: self, last: self },
        };
        const fit = fitDoodle(id, geo, { style, seed: Math.floor(r() * 1e6), pen });
        if (!fit) continue;
        fitted.set(id, (fitted.get(id) ?? 0) + 1);
        const meta = DOODLE_META[id];
        const si = (meta.selfInset ?? 0) * h;
        const own: Rect = [self[0] + si, self[1] + si, self[2] - si, self[3] - si];
        // the real (sketchy) strokes, every boil variant, with their width (× the pen, + its spray)
        for (let v = 0; v < 2; v++) {
          const { polys, bands } = roughDoodle(fit, style, h, 1000 + v);
          const half = (strokeWidthFor(style, h, id, pen) * pen.spread) / 2;
          const check = (pts: [number, number][], what: string) => {
            for (const [x, y] of pts) {
              const hit = others.find((o) => x > o[0] && x < o[2] && y > o[1] && y < o[3]);
              if (hit) expect.fail(`${id} ${what} (${family}, ${pen.label}) crosses a neighbour at ${x.toFixed(1)},${y.toFixed(1)}`);
              if (!meta.through && x > own[0] && x < own[2] && y > own[1] && y < own[3]) expect.fail(`${id} ${what} (${family}, ${pen.label}) crosses its own word`);
            }
          };
          // the outline only (the two edges and the centre line) — the inside cannot cross alone
          const edges = (p: [number, number][], hw: number): [number, number][] => {
            const out: [number, number][] = [];
            for (let i = 1; i < p.length; i++) {
              const [x0, y0] = p[i - 1], [x1, y1] = p[i];
              const l = Math.hypot(x1 - x0, y1 - y0) || 1;
              const nx = (-(y1 - y0) / l) * hw, ny = ((x1 - x0) / l) * hw;
              const n = Math.max(1, Math.ceil(l / (0.06 * h)));
              for (let k = 0; k <= n; k++) {
                const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
                out.push([x, y], [x + nx, y + ny], [x - nx, y - ny]);
              }
            }
            return out;
          };
          for (const p of polys) check(edges(p, half), 'stroke');
          for (const p of bands) check(edges(p, bandHalf(id, h)), 'band');
        }
      }
    }
    // every doodle finds room in most layouts (the wide surrounds — film strip, cloud, torn paper — in many)
    console.info('[doodles] fitted in 80 random layouts:', Object.fromEntries(fitted));
    const WIDE = new Set(['film-strip', 'torn-patch', 'crop-marks', 'sound-waves']);
    for (const id of DOODLE_IDS) expect(fitted.get(id) ?? 0, id).toBeGreaterThan(WIDE.has(id) ? 16 : 28);
  }, 60000);

  it('builds ribbons deterministically per seed, boiling between seeds', () => {
    const geo: DoodleGeo = { w: 300, h: 100, others: [], dir: 'right', row: [-150, -50, 150], span: { first: [-150, -50, 150, 50], last: [-150, -50, 150, 50] } };
    for (const id of DOODLE_IDS) {
      const fit = fitDoodle(id, geo, { style: DOODLE_STYLE.editorial, seed: 5 })!;
      expect(fit, id).not.toBeNull();
      const a = roughDoodle(fit, DOODLE_STYLE.editorial, 100, 7);
      expect(JSON.stringify(a)).toBe(JSON.stringify(roughDoodle(fit, DOODLE_STYLE.editorial, 100, 7)));
      const all = (x: typeof a) => JSON.stringify([x.polys, x.bands]);
      expect(all(a)).not.toBe(all(roughDoodle(fit, DOODLE_STYLE.editorial, 100, 8)));
      const rb = ribbonOf(a.polys.length ? a.polys : a.bands);
      expect(rb.length, id).toBeGreaterThan(0);
      // band doodles are bands only; every other doodle is pen strokes only
      expect(a.bands.length > 0, id).toBe(!!DOODLE_META[id].band);
      expect(a.ends[a.ends.length - 1]).toBeCloseTo(1, 5);
      expect(doodlePad(DOODLE_STYLE.raw, 100, id)).toBeGreaterThan(doodlePad(DOODLE_STYLE.neon, 100, id));
    }
  });

  it('gives each edit family its own pen', () => {
    expect(DOODLE_STYLE.raw.rough).toBeGreaterThan(DOODLE_STYLE.editorial.rough);
    expect(DOODLE_STYLE.dreamy.width).toBeLessThan(DOODLE_STYLE.kinetic.width);
    expect(DOODLE_STYLE.neon.halo).toBe(true);
    expect(DOODLE_STYLE.dreamy.fps).toBeLessThan(DOODLE_STYLE.raw.fps);
  });

  it('recognises negation words', () => {
    for (const w of ['not', 'Never', "can't", 'can’t', 'Nobody', 'no,', "DON'T"]) expect(isNegation(w), w).toBe(true);
    for (const w of ['know', 'note', 'nothingness', 'now']) expect(isNegation(w), w).toBe(false);
  });
});

describe('highlighter ink', () => {
  it('is a saturated marker the text reads on', () => {
    const roles = {
      deep: [0.01, 0.04, 0.1], mid: [0.12, 0.2, 0.27], accent: [0.3, 0.46, 0.61],
      glow: [0.74, 0.83, 0.92], text: [0.92, 0.94, 0.97], hero: [0.66, 0.81, 0.96],
    } as const;
    const ink = highlightInk(roles as never);
    expect(srgbToLch(ink)[1]).toBeGreaterThan(0.1);
    expect(contrastRatio(roles.text as never, ink)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(roles.deep as never, ink)).toBeGreaterThan(1.8); // reads on the background
  });
});

describe('held reserve width', () => {
  it('reserves the multiply width for a word that can multiply, only the tracking for weak holds', () => {
    expect(heldReserveWidth('RAINING', 0.8, 1.6)).toBeCloseTo(heldVariantMaxWidth('multiply', 0.8, 7, 1.6), 5);
    expect(heldReserveWidth('RAINING', 0.3, 1.6)).toBeCloseTo(heldVariantMaxWidth('track', 0.3, 7, 1.6), 5);
  });
});

describe('decor stays visible while the camera moves on', () => {
  it('a pop / drawing half off screen is cropped by the edge, not faded; covering a word still fades it', () => {
    const aspect = 16 / 9;
    const halfOut: Rect = [aspect / 2 - 0.05, 0, aspect / 2 + 0.05, 0.1];
    expect(screenFade(halfOut, [], aspect)).toBeLessThan(0.05); // the old behaviour (followers keep it)
    expect(screenFade(halfOut, [], aspect, 0.01, NO_EDGE_FADE)).toBe(1);
    const onWord: Rect = [0, 0, 0.1, 0.1];
    expect(screenFade(onWord, [[0, 0, 0.1, 0.1]], aspect, 0.01, NO_EDGE_FADE)).toBe(0);
  });
});

// ---- package 11B: pens, scene affinity, new marks ---------------------------------------------

describe('pen textures (package 11B)', () => {
  it('chooses one pen per song, deterministic, leaning on the kit and the scene', () => {
    const count = (kit: ReturnType<typeof kitFor> | null, scene: string | null) => {
      const n = new Map<string, number>();
      for (let s = 1; s <= 400; s++) {
        const p = choosePen(kit, scene, s * 7919);
        expect(choosePen(kit, scene, s * 7919)).toBe(p);
        n.set(p, (n.get(p) ?? 0) + 1);
      }
      return n;
    };
    const neutral = count(null, null);
    // every pen is someone's hand, none takes over
    for (const id of PEN_IDS) expect(neutral.get(id) ?? 0, id).toBeGreaterThan(15);
    for (const id of PEN_IDS) expect(neutral.get(id) ?? 0, id).toBeLessThan(160);
    const raw = count(kitFor('raw'), null), editorial = count(kitFor('editorial'), null), neon = count(kitFor('neon'), null);
    const share = (m: Map<string, number>, ids: string[]) => ids.reduce((a, id) => a + (m.get(id) ?? 0), 0) / 400;
    expect(share(raw, ['marker', 'crayon', 'spray'])).toBeGreaterThan(0.6);
    expect(share(editorial, ['ballpoint', 'chalk', 'charcoal'])).toBeGreaterThan(0.55);
    expect(share(neon, ['plain', 'spray'])).toBeGreaterThan(0.5);
    // the scene leans the hand: charcoal palimpsest → charcoal, glow lines → the clean neon pen
    expect(share(count(null, 'charcoal-palimpsest'), ['charcoal'])).toBeGreaterThan(share(neutral, ['charcoal']) + 0.15);
    expect(share(count(null, 'glow-lines'), ['plain'])).toBeGreaterThan(share(neutral, ['plain']) + 0.1);
    expect(choosePen(kitFor('raw'), null, 1, 'chalk')).toBe('chalk');
    expect(choosePen(kitFor('raw'), null, 1, 'nope')).not.toBe('nope');
  });

  it('scene affinity is a small multiplier, neutral for unknown scenes', () => {
    expect(sceneAffinity(null, 'doodle', 'arrow')).toBe(1);
    expect(sceneAffinity('no-such-scene', 'pen', 'marker')).toBe(1);
    expect(sceneAffinity('cut-paper', 'doodle', 'torn-patch')).toBeGreaterThan(1);
    expect(sceneAffinity('glow-lines', 'pen', 'chalk')).toBeLessThan(1);
    for (const row of Object.values(SCENE_DECOR)) {
      for (const v of [...Object.values(row.pens ?? {}), ...Object.values(row.doodles ?? {})]) {
        expect(v).toBeGreaterThan(0.3);
        expect(v).toBeLessThanOrEqual(4);
      }
    }
    // the doodle table only names doodles that exist
    for (const row of Object.values(SCENE_DECOR)) for (const id of Object.keys(row.doodles ?? {})) expect(DOODLE_IDS).toContain(id);
  });

  it('the scene leans the doodle mix of the schedule', () => {
    const uses = (scene: string | null) => {
      let n = 0;
      for (const plan of SONGS) for (const c of buildDecorSchedule(plan, { isBigEntrance, density: 'dense', kit: kitFor('raw'), scene }).flat()) {
        if (c.doodle === 'torn-patch' || c.doodle === 'tape-strip') n++;
      }
      return n;
    };
    expect(uses('cut-paper')).toBeGreaterThan(uses(null));
  });
});

describe('package 11B marks', () => {
  it('maps the new marks to concepts that exist, every concept doodle id is a real doodle', () => {
    for (const e of DICTIONARY as readonly { id: string; doodles?: readonly string[] }[]) for (const d of e.doodles ?? []) expect(DOODLE_IDS, `${e.id} → ${d}`).toContain(d);
    const used = new Set((DICTIONARY as readonly { doodles?: readonly string[] }[]).flatMap((e) => e.doodles ?? []));
    // concept-only marks have a concept to fire on
    for (const id of DOODLE_IDS) if (DOODLE_META[id].weight === 0 && !['speed-lines', 'strike', 'hearts', 'confetti'].includes(id)) expect(used.has(id), id).toBe(true);
  });

  it('a redaction bar goes on a censored word (or a secret / lie), never on a word sung right at the line start', () => {
    expect(isCensored('f**k')).toBe(true);
    expect(isCensored('****,')).toBe(true);
    expect(isCensored('star')).toBe(false);
    expect(isCensored('*')).toBe(false);
    const plan = planFor(['You never told me what the f**k you meant', 'All your secrets in the dark', 'Lies are all I hear tonight', 'Keep it secret, keep it close'], 'R', 'Redact');
    const forced = buildDecorSchedule(plan, { isBigEntrance, force: 'doodle', forceDoodle: 'redaction' });
    const auto = [...forced.filter((_, i) => i > 0), ...buildDecorSchedule(plan, { isBigEntrance, density: 'dense', kit: kitFor('raw') })];
    let n = 0;
    for (const cues of auto) for (const c of cues) {
      if (c.doodle !== 'redaction') continue;
      n++;
      const line = plan.lyrics.lines[c.lineIndex];
      expect(c.wordIndex).toBeGreaterThanOrEqual(0);
      expect(line.words[c.wordIndex].start - line.start).toBeGreaterThanOrEqual(REDACTION_MIN_LEAD);
    }
    const first = forced[plan.lines[0].lineIndex].find((c) => c.kind === 'doodle');
    expect(first?.doodle).toBe('redaction');
    expect(plan.lyrics.lines[0].words[first!.wordIndex].text).toContain('*');
    expect(n).toBeGreaterThan(0);
  });

  it('a torn patch keeps the text readable on its paper (dark and light polarity)', () => {
    const dark = {
      deep: [0.01, 0.04, 0.1], mid: [0.12, 0.2, 0.27], accent: [0.8, 0.3, 0.2],
      glow: [0.74, 0.83, 0.92], text: [0.92, 0.94, 0.97], hero: [0.96, 0.8, 0.5],
    } as const;
    const light = { ...dark, deep: [0.95, 0.93, 0.88], text: [0.08, 0.07, 0.07], hero: [0.3, 0.1, 0.05] } as const;
    for (const roles of [dark, light]) {
      const p = patchInk(roles as never);
      expect(contrastRatio(roles.text as never, p)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(roles.hero as never, p)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the emblem picks a motif language per song (kit + seed), the marks stay outside the image', () => {
    const p = SONGS[0];
    const langs = new Map<string, number>();
    for (let s = 1; s <= 300; s++) {
      const l = emblemLanguage({ seed: s * 104729, styleKit: kitFor('editorial') });
      langs.set(l, (langs.get(l) ?? 0) + 1);
    }
    for (const l of ['drawing', 'tape', 'quotes', 'list']) expect(langs.get(l) ?? 0, l).toBeGreaterThan(30);
    const cine = Array.from({ length: 300 }, (_, i) => emblemLanguage({ seed: (i + 1) * 104729, styleKit: kitFor('cinematic') }));
    expect(cine.filter((l) => l === 'light').length).toBeGreaterThan(40);
    expect(EMBLEM_LANGUAGES.every((l) => emblemLanguage(p, l) === l)).toBe(true);
    const rawK = new Map<string, number>();
    for (let s = 1; s <= 300; s++) { const l = emblemLanguage({ seed: s * 104729, styleKit: kitFor('neon') }); rawK.set(l, (rawK.get(l) ?? 0) + 1); }
    expect(rawK.get('drawing') ?? 0).toBeGreaterThan(langs.get('drawing') ?? 0);
    expect(emblemLanguage(p, 'tape')).toBe('tape');
    expect(chooseEmblem(p, { language: 'quotes' })?.language).toBe('quotes');
    const icon = roughIcon('star', 3);
    const q = emblemLanguageMarks('quotes', icon, 9);
    const xs = icon.flat().map(([x]) => x);
    const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
    for (const [x] of q.strokes.flat()) expect(x < lo || x > hi).toBe(true);
    expect(emblemLanguageMarks('tape', icon, 9).tape.length).toBe(2);
    expect(emblemLanguageMarks('drawing', icon, 9).strokes.length).toBe(0);
    // list: nine signs, one of them gone over twice more
    expect(emblemLanguageMarks('list', icon, 9).strokes.length).toBe(icon.length * 11);
  });
});

// ---- package 12B -----------------------------------------------------------------------------

describe('package 12B: emoji, stickers, frame rules', () => {
  const ART = new Set(Object.keys(import.meta.glob('/public/emoji/{fluent,openmoji}/*.svg')).map((k) => k.replace('/public/emoji/', '').replace('.svg', '')));
  const entries = DICTIONARY as readonly { id: string; emoji?: string; emojiAlt?: string[]; sticker?: string[] }[];

  it('maps every bundled Noto file, and only bundled art', () => {
    const used = new Set<string>();
    for (const e of entries) {
      for (const c of [e.emoji, ...(e.emojiAlt ?? [])]) if (c) { expect(NOTO.has(c), `${e.id} ${c}`).toBe(true); used.add(c); }
      for (const s of e.sticker ?? []) expect(ART.has(s), `${e.id} ${s}`).toBe(true);
    }
    expect([...NOTO].filter((c) => !used.has(c))).toEqual([]);
  });

  it('pops an alternate now and then, deterministic per seed', () => {
    const e = defaultConcepts.entry('tears')!;
    const got = Array.from({ length: 200 }, (_, i) => popEmoji(e, i * 7919));
    expect(new Set(got).size).toBe(2);
    expect(got.filter((x) => x === e.emoji).length).toBeGreaterThan(90);
    expect(popEmoji(e, 5)).toBe(popEmoji(e, 5));
  });

  it('stickers go to the paper-and-glue kits, count as emoji and are never beside another item', () => {
    const count = (f: StyleFamily) => {
      let n = 0;
      for (let k = 0; k < 12; k++) {
        const plan = planFor(CONCEPT_SONG, `S${k}`, 'Sticker', 3);
        const cues = buildDecorSchedule(plan, { isBigEntrance, kit: kitFor(f), arc: null });
        const times = emojiTimes(cues);
        for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(EMOJI_GAP_SEC[0] - 1e-6);
        for (const line of cues) {
          if (!line.some((c) => c.kind === 'sticker')) continue;
          n++;
          expect(line.every((c) => c.kind !== 'doodle' || DOODLE_META[c.doodle!].place === 'hug')).toBe(true);
        }
      }
      return n;
    };
    expect(count('raw')).toBeGreaterThan(5);
    expect(count('editorial')).toBeGreaterThan(5);
    const only = (f: StyleFamily) => {
      const weights = Object.fromEntries(STYLE_FAMILIES.map((x) => [x, x === f ? 1 : 0])) as Record<StyleFamily, number>;
      return { weights, primary: f, secondary: f === 'dreamy' ? 'cinematic' : 'dreamy' } as const;
    };
    const plan = planFor(CONCEPT_SONG, 'N', 'None', 3);
    expect(buildDecorSchedule(plan, { isBigEntrance, kit: only('dreamy'), arc: null }).flat().some((c) => c.kind === 'sticker')).toBe(false);
    expect(decorForce('sticker').force).toBe('sticker');
  });

  it('fills what the die-cut border encloses, leaves the outside alone', () => {
    const n = 9;
    const a = new Uint8ClampedArray(n * n);
    for (let i = 2; i <= 6; i++) for (const j of [2 * n + i, 6 * n + i, i * n + 2, i * n + 6]) a[j] = 255;
    fillEnclosed(a, n);
    expect(a[4 * n + 4]).toBe(255);
    expect(a[0]).toBe(0);
    expect(a[4 * n + 8]).toBe(0);
  });

  it('prints a line sticker in an ink that reads on its paper', () => {
    const roles = { deep: [0.01, 0.04, 0.1], mid: [0.12, 0.2, 0.27], accent: [0.95, 0.85, 0.3], glow: [0.74, 0.83, 0.92], text: [0.92, 0.94, 0.97], hero: [0.96, 0.8, 0.5] } as never;
    const paper = stickerPaper(roles);
    expect(contrastRatio(stickerInk(roles, paper), paper)).toBeGreaterThanOrEqual(5);
    expect(stickerClash(null, roles)).toBe(0);
    expect(stickerClash(-1.8, roles)).toBeGreaterThan(stickerClash(1, roles));
  });

  it('a thin mark reads on the background (≥ 4.5:1)', () => {
    const roles = { deep: [0.04, 0.08, 0.14], mid: [0.09, 0.19, 0.29], accent: [0.2, 0.35, 0.6], glow: [0.3, 0.45, 0.6], text: [0.93, 0.95, 0.98], hero: [0.7, 0.85, 1] } as never;
    for (const hugs of [true, false]) expect(contrastRatio(markInk(roles, hugs), (roles as { mid: never }).mid)).toBeGreaterThanOrEqual(4.5);
  });

  it('reads the 11C frame fields: blackout, freeze, single light, title drop', () => {
    expect(frameDark({})).toBe(false);
    expect(frameDark({ blackout: 0.5 })).toBe(true);
    expect(frameHeld({ frozen: 0.49 })).toBe(false);
    expect(lightRoom({})).toBe(1);
    expect(lightRoom({ light: { amount: 0.5, ambient: 0.05, target: null } as never })).toBe(0);
    expect(isTitleDrop({ titleDrop: { lineIndex: 4 } as never }, 4)).toBe(true);
    expect(isTitleDrop({ titleDrop: null }, 4)).toBe(false);
  });
});
