// Decor schedule (Stage 5, density + doodles Stage 6E) — pure and deterministic: plan (+ song
// seed) → up to TWO decor cues per line. Computed once per plan, so a seek replays exactly the
// same decor.
//
// Editor rules (CLAUDE.md §4, docs "Kavram sözlüğü" / "Takip eden semboller"):
//   • at most one concept effect per line; a special emoji at most every 5–7 s (seeded gap) —
//     emoji stay moderate, sparser in verses;
//   • hand-drawn touches (drawings, followers, doodles) are frequent: most chorus lines carry one
//     (≈ 85 %), verses about 20 % (package 22: plain verse, full chorus), bridges in between (HAND_TARGET, reached per block);
//   • a line may carry one concept / character item AND one doodle when they do not compete:
//     the doodle hugs a word (underline, frame, ticks …) while the item sits beside another word,
//     or a "beside" doodle sits next to a word other than the one a follower hugs; never two big
//     things, never two items of the same look (two underlines), never more than two items;
//   • variety: the same doodle never on consecutive lines, its look group (under / surround /
//     spark …) not on consecutive lines either; the same chorus line keeps its doodle kind
//     (group-stable choice; seed / variation differ per occurrence — "tanıdık ama farklı");
//   • followers are the section's "character": one follower id per section block (the same
//     chorus → the same follower), on alternating lines of a chorus that have no concept effect;
//     a verse block gets it at most once, on its strongest hero;
//   • big decor moments (silhouette, emoji rain / rise) only in chorus / bridge blocks, at most
//     one per block, only when the block's big-move budget has room for the text's big
//     entrances AND one camera move, never on a journey line or a line with a big hero entrance;
//   • a word with a vocal treatment (spelled / stutter / shout) is already the line's big thing:
//     the decor leaves that word alone; a clearly held word only gets marks that sit outside its
//     growing width (vibration ticks, sound waves).
//   • doodles follow the song's edit family (plan.styleKit): raw → strikes, zigzags, impact;
//     kinetic → speed lines, bursts, confetti; editorial → arrows, double underlines, braces,
//     asterisks, quotes; dreamy → spirals, twinkles; neon → rays, frames, sound waves (glowing);
//     cinematic → restrained frames and underlines. Meaning first: a negation word gets the
//     strike-through, a sliding entrance its speed lines, a hit entrance its impact burst, a held
//     note its vibration ticks, a concept its own marks (concepts.en.json "doodles").
//   • the song's arc (src/plan/arc.ts) scales it all: the open is sparse and close (hand marks
//     only, × 0.62), each chorus richer than the last, the bridge breaks back to empty space,
//     the last chorus uses everything. Emoji, second items and big decor are "unlocked" per
//     block (arc unlocks), and a block whose big moment is the song emblem gets no other big decor.
import type { MotionDirection, Plan, PlanLine, SectionKind } from '../../core/types';
import conceptData from '../../data/concepts.en.json';
import { defaultConcepts, type ConceptEntry, type ConceptLookup } from '../../plan/concepts';
import { songArc, type ArcUnlock, type SongArc } from '../../plan/arc';
import { BIG_MOVE_BUDGET, mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { songVocabulary, vocabularyWeight } from '../../plan/vocabulary';
import { STYLE_FAMILIES, familyAffinity, type StyleFamily, type StyleKit } from '../../plan/styleKit';
import {
  DOODLE_IDS, DOODLE_META, HIT_ENTRANCES, SLIDING_ENTRANCES, SLIDING_TRANSITIONS, isNegation, type DoodleId, type DoodleMeta,
} from './doodles';
import { sceneAffinity } from './pens';
import { hasIcon } from './icons';
import { isEmoji, isHandDrawn, type DecorCue, type DecorKind, type EmojiUse, type FollowerId, type ParticleMode } from './types';

/** seeded gap between two special emojis, seconds */
export const EMOJI_GAP_SEC: [number, number] = [5, 7];
/** minimum gap between two concept drawings, seconds */
export const DRAWING_GAP_SEC = 3;

/** chance that a concept line gets its effect at all */
export const CONCEPT_CHANCE: Record<SectionKind, number> = {
  intro: 0.45, verse: 0.3, chorus: 0.9, bridge: 0.75, outro: 0.45, instrumental: 0,
};

/** Stage 6E: share of a block's lines that carry a hand-drawn touch (drawing / follower / doodle) */
export const HAND_TARGET: Record<SectionKind, number> = {
  intro: 0.4, verse: 0.2, chorus: 0.85, bridge: 0.72, outro: 0.45, instrumental: 0,
};
/** package 22: verses are plain so the chorus can burst; a song WITHOUT a chorus keeps the fuller verse */
export const OPEN_VERSE = { concept: 0.55, hand: 0.58 } as const;

/** Stage 6E: chance that a line with an item also gets a (non-competing) doodle */
export const PAIR_CHANCE: Record<SectionKind, number> = {
  intro: 0.05, verse: 0.04, chorus: 0.35, bridge: 0.25, outro: 0.05, instrumental: 0,
};

/** follower pools per section kind (weights): verses keep to the quiet, hand-written ones */
const FOLLOWER_POOL: Record<'chorus' | 'other', [FollowerId, number][]> = {
  chorus: [['circle', 1.2], ['highlighter', 1], ['brackets', 1], ['sparkles', 0.9], ['orbit', 0.8], ['bounce', 0.8], ['underline', 0.7], ['scribble', 0.6]],
  other: [['underline', 1.2], ['circle', 1], ['brackets', 0.8], ['bounce', 0.6], ['scribble', 0.5]],
};

/** look group of a follower (doodles of the same group never share a line or follow it) */
const FOLLOWER_GROUP: Record<FollowerId, DoodleMeta['group']> = {
  circle: 'surround', orbit: 'surround', brackets: 'surround', underline: 'under', scribble: 'under', highlighter: 'under',
  sparkles: 'spark', bounce: 'motion',
};

/** concept id → its doodles (concepts.en.json "doodles") */
const CONCEPT_DOODLES = new Map<string, DoodleId[]>(
  (conceptData as { concepts: { id: string; doodles?: string[] }[] }).concepts
    .filter((e) => e.doodles?.length)
    .map((e) => [e.id, e.doodles!.filter((d): d is DoodleId => (DOODLE_IDS as readonly string[]).includes(d))]),
);
export const conceptDoodles = (id: string | null | undefined): DoodleId[] => (id ? CONCEPT_DOODLES.get(id) ?? [] : []);

/** concept id → further emoji for the pop (concepts.en.json "emojiAlt") / sticker art ("sticker") — package 12B */
const CONCEPT_ART = new Map<string, { alt: string[]; sticker: string[] }>(
  (conceptData as { concepts: { id: string; emojiAlt?: string[]; sticker?: string[] }[] }).concepts
    .filter((e) => e.emojiAlt?.length || e.sticker?.length)
    .map((e) => [e.id, { alt: e.emojiAlt ?? [], sticker: e.sticker ?? [] }]),
);
export const conceptStickers = (id: string | null | undefined): readonly string[] => (id ? CONCEPT_ART.get(id)?.sticker ?? [] : []);
/** The pop's emoji: the concept's main one 55 % of the time, else one of its alternates (seeded). */
export function popEmoji(e: Pick<ConceptEntry, 'id' | 'emoji'>, seed: number): string | undefined {
  const alt = CONCEPT_ART.get(e.id)?.alt ?? [];
  const x = rng(mixSeed(seed, 0xa17))();
  return !alt.length || x < 0.55 ? e.emoji : alt[Math.min(alt.length - 1, Math.floor(((x - 0.55) / 0.45) * alt.length))];
}
/** a sticker belongs to the paper-and-glue hands */
const STICKER_FAMILIES: readonly StyleFamily[] = ['raw', 'editorial', 'kinetic'];

/** vocal styles that transform the word itself: no concept effect on it at all */
const VOCAL_OWNS = (v: NonNullable<PlanLine['vocals']>[number]) =>
  !!v && (v.style === 'spelled' || v.style === 'stutter' || v.style === 'shout');
/** a clearly held word changes width while it is sung: nothing hugs it (followers), but an emoji
 * or drawing beside it may stay (they fade if the opening letters reach them, items.ts) */
const VOCAL_RESHAPES = (v: NonNullable<PlanLine['vocals']>[number]) => VOCAL_OWNS(v) || (!!v && v.strength >= 0.45);

export interface DecorScheduleOptions {
  concepts?: ConceptLookup;
  /** entrance id → is it a big entrance (text layer's share of the big-move budget) */
  isBigEntrance?: (id: string) => boolean;
  /** debug `&decor=`: 'off' = nothing; a kind = that kind on every line */
  force?: DecorKind | 'off' | null;
  /** debug `&decor=emoji-rain|emoji-burst|emoji-rise`: particle mode for forced particles */
  forceParticles?: ParticleMode | null;
  /** debug `&follower=`: this follower whenever a follower is drawn (implies force 'follower' without &decor) */
  forceFollower?: FollowerId | null;
  /** Stage 6E debug `&decor=<doodle id>`: this doodle on every line (with force 'doodle') */
  forceDoodle?: DoodleId | null;
  /** Stage 6E debug `&decor=dense|sparse`: hand-drawn density override (automatic mode) */
  density?: 'dense' | 'sparse' | null;
  /** Stage 6E: style kit override (debug `&kit=`); default plan.styleKit */
  kit?: StyleKit | null;
  /** song arc (density × unlocks per block); default songArc(plan). null = no arc (flat) */
  arc?: SongArc | null;
  /** blocks whose big decor moment is the song emblem (emblem.ts bigEmblemBlocks) */
  emblemBig?: ReadonlySet<number>;
  /** package 11B: the song's background scene (sceneAffinity leans the doodle mix); null = unknown yet */
  scene?: string | null;
}

/** package 11B: a redaction bar needs its word at least this long after the line starts (s) */
export const REDACTION_MIN_LEAD = 0.55;

/** A censored word: letters with asterisks ("f**k") or only asterisks / symbols ("****", "#$%&"). */
export function isCensored(text: string): boolean {
  const t = text.replace(/^[^\w*#$%&@!]+|[^\w*#$%&@!]+$/g, '');
  return /\*/.test(t) && /^[\w*#$%&@!']+$/.test(t) && t.length >= 2;
}

interface Option { kind: DecorKind; use?: EmojiUse; weight: number; big: boolean }

const isBigUse = (u: EmojiUse | undefined) => u === 'silhouette' || u === 'rain' || u === 'rise';
const particleOf = (u: EmojiUse): ParticleMode | undefined => (u === 'burst' || u === 'rain' || u === 'rise' ? u : undefined);

function pickWeighted<T>(items: readonly [T, number][], r: number): T | null {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (!(total > 0)) return null;
  let x = r * total;
  for (const [it, w] of items) {
    x -= Math.max(0, w);
    if (x < 0) return it;
  }
  return items[items.length - 1][0];
}

/** Treatments a concept offers, weighted for the section / valence / big-move room. */
function conceptOptions(e: ConceptEntry, section: SectionKind, lastChorus: boolean, bigOk: boolean, kit: StyleKit | null): Option[] {
  const out: Option[] = [];
  const chorusy = section === 'chorus' || section === 'bridge';
  const neg = (e.valence ?? 0) < -0.3;
  const quiet = section === 'verse' || section === 'intro' || section === 'outro';
  // package 12B: where the kit has the hand for it, the sticker takes over part of the pops
  const stick = conceptStickers(e.id).length && kit && (STICKER_FAMILIES.includes(kit.primary) || STICKER_FAMILIES.includes(kit.secondary))
    ? familyAffinity(kit, STICKER_FAMILIES as StyleFamily[]) ** 2 : 0;
  if (stick > 0) out.push({ kind: 'sticker', weight: 1.1 * stick * (neg ? 0.8 : 1) * (quiet ? 0.6 : 1), big: false });
  const uses = e.emoji ? e.emojiUse ?? ['pop'] : [];
  uses.forEach((u, i) => {
    let w = i === 0 ? 1.5 : 1;
    if (u === 'pop') w *= (neg ? 0.6 : 1) * (stick > 0 ? 0.6 : 1);
    else if (u === 'burst') w *= (chorusy ? 1.4 : 0.6) * (neg ? 0.3 : 1);
    else if (u === 'rain' || u === 'rise') w *= chorusy ? 1.6 : 1;
    else if (u === 'silhouette') w *= (chorusy ? 1.3 : 0.5) * (neg ? 1.4 : 1);
    // a silhouette is always a big move; rain / rise are the full-screen (big) version where the
    // block's budget has room, else a sparse version (a few small emoji at the screen edges)
    if (u === 'silhouette' && !bigOk) w = 0;
    const big = u === 'silhouette' || (isBigUse(u) && bigOk);
    if (big) w *= 1.5; // a block with room for its one big decor normally uses it
    if (lastChorus && u !== 'pop') w *= 1.3;
    // Stage 6E: emoji stay moderate — sparser in verses (hand-drawn marks carry the verse)
    if (quiet) w *= 0.6;
    const kind: DecorKind = u === 'pop' ? 'emoji-pop' : u === 'silhouette' ? 'silhouette' : 'emoji-particles';
    if (w > 0) out.push({ kind, use: u, weight: w, big });
  });
  if (e.drawing && hasIcon(e.drawing)) out.push({ kind: 'drawing', weight: (section === 'verse' ? 1.3 : 1) * (neg ? 1.2 : 1), big: false });
  if (e.follower) out.push({ kind: 'follower', weight: 0.6, big: false });
  return out;
}

/** Kit used for the doodles: the override, the plan's, or a neutral editorial pen. */
export function decorKit(plan: Plan | null, override?: StyleKit | null): StyleKit | null {
  return override ?? plan?.styleKit ?? null;
}

/** Debug `&kit=<family>`: a kit leaning hard on one family. */
export function kitFor(family: StyleFamily): StyleKit {
  const weights = {} as Record<StyleFamily, number>;
  for (const f of STYLE_FAMILIES) weights[f] = f === family ? 1 : 0.2;
  const secondary = STYLE_FAMILIES.find((f) => f !== family)!;
  return { weights, primary: family, secondary };
}

/** Index of the line's best word other than `avoid` (static hero score), −1 when none is worth it. */
function otherWord(pl: PlanLine, avoid: number, ok: (w: number) => boolean): number {
  let best = -1, bestS = 1.5;
  pl.heroScores.forEach((s, i) => {
    if (i !== avoid && ok(i) && s > bestS) { best = i; bestS = s; }
  });
  return best;
}

interface DoodleContext {
  pl: PlanLine;
  words: readonly { text: string; start?: number }[];
  /** package 11B: line start (song s) — a redaction bar needs time on screen before its word */
  lineStart?: number;
  /** package 11B: the active background scene (sceneAffinity), null before the mood lock */
  scene?: string | null;
  lineText: string;
  kit: StyleKit | null;
  section: SectionKind;
  lastChorus: boolean;
  hook: boolean;
  entry: ConceptEntry | undefined;
  /** pairing: the item already on the line (null: the doodle is the line's only item) */
  item: DecorCue | null;
  /** look groups of the previous line's items, the one before */
  prevIds: Set<DoodleId>;
  prev2Ids: Set<DoodleId>;
  prevGroups: Set<DoodleMeta['group']>;
  /** doodles used so far in the song (count) */
  used: Map<DoodleId, number>;
  /** the song's own marks (plan/vocabulary.ts); null / absent = all equal */
  vocabulary?: Set<string> | null;
}

interface DoodlePick { id: DoodleId; word: number; dir?: MotionDirection; weight: number }

/** Candidate doodles of a line with their weights and target words. */
export function doodleCandidates(c: DoodleContext): DoodlePick[] {
  const { pl, words } = c;
  const hero = pl.heroWordIndex;
  if (hero < 0) return [];
  const vocal = (w: number) => pl.vocals?.[w] ?? null;
  const owned = (w: number) => w >= 0 && VOCAL_OWNS(vocal(w));
  const reshaped = (w: number) => w >= 0 && VOCAL_RESHAPES(vocal(w));
  const item = c.item;
  const itemGroup: DoodleMeta['group'] | null = !item ? null
    : item.kind === 'follower' ? FOLLOWER_GROUP[item.follower ?? 'underline']
      : item.kind === 'doodle' ? DOODLE_META[item.doodle!].group : 'mark';
  const itemWord = item ? (item.wordIndex >= 0 ? item.wordIndex : hero) : -1;
  const itemBeside = !!item && (item.kind === 'emoji-pop' || item.kind === 'drawing' || item.kind === 'emoji-particles' || item.kind === 'sticker');
  if (item && (item.big || item.kind === 'silhouette')) return []; // never next to a big moment
  const neg = (c.entry?.valence ?? 0) < -0.3;
  const negWord = words.findIndex((w, i) => isNegation(w.text) && !owned(i));
  const question = /\?\s*$/.test(c.lineText);
  const conceptMarks = conceptDoodles(c.entry?.id);
  // package 11B: a censored word ("f**k", "****") is what a redaction bar is for
  const censored = words.findIndex((w, i) => isCensored(w.text) && !owned(i));
  const conceptWord = pl.conceptWordIndex !== undefined && pl.conceptWordIndex >= 0 ? pl.conceptWordIndex : hero;
  const heroVocal = vocal(hero);
  const held = !!heroVocal && (heroVocal.style === 'held' || heroVocal.style === 'melisma') && heroVocal.strength >= 0.6;
  const out: DoodlePick[] = [];
  const sameLook: DoodlePick[] = [];
  // a spelled / stuttered / shouted word is the line's big thing: no doodle anywhere on that line
  if (words.some((_, i) => owned(i))) return out;
  for (const id of DOODLE_IDS) {
    const m = DOODLE_META[id];
    let w = m.weight;
    let word = hero;
    let dir: MotionDirection | undefined;
    const ci = conceptMarks.indexOf(id);
    if (ci >= 0) w += ci === 0 ? 2.2 : 1.5;
    switch (id) {
      case 'strike':
        if (negWord < 0) continue;
        word = negWord;
        w = 3.5;
        break;
      case 'speed-lines': {
        const tr = pl.transitionIn && SLIDING_TRANSITIONS.has(pl.transitionIn.id) ? pl.transitionIn.direction : null;
        const en = SLIDING_ENTRANCES.has(pl.heroEntrance.id) ? pl.heroEntrance.direction : null;
        dir = tr ?? en ?? undefined;
        if (dir) w += 3;
        if (!dir || dir === 'in' || dir === 'out') { if (ci < 0) continue; dir = 'right'; }
        break;
      }
      case 'impact':
        if (HIT_ENTRANCES.has(pl.heroEntrance.id)) w += 2.5;
        else if (c.section !== 'chorus' || pl.intensity < 0.6) w *= 0.3;
        if (c.section === 'chorus') w *= 1.4;
        break;
      case 'shake':
        if (held) w += 1.6;
        break;
      case 'sound-waves':
        if (held) w += 1;
        break;
      case 'arrow':
        if (question) w *= 2;
        if ((pl.heroScores[hero] ?? 0) >= 4) w *= 1.3;
        break;
      case 'double-underline':
      case 'frame':
        if (c.hook) w *= 1.6;
        break;
      case 'brace':
        if (words.length < 2) continue;
        break;
      case 'quotes':
        if ((pl.cameraMode ?? 'static') !== 'static' || words.length < 3) continue;
        break;
      case 'confetti':
        if (c.lastChorus) w += 1.2;
        else if (c.section !== 'chorus') w *= 0.3;
        break;
      // ---- package 11B ----
      case 'redaction': {
        // the bar sits on its word until it is sung: only where the word has time on screen first
        if (censored >= 0) { word = censored; w = 4; } else if (ci >= 0) word = conceptWord; else continue;
        const st = words[word]?.start;
        if (c.lineStart !== undefined && st !== undefined && st - c.lineStart < REDACTION_MIN_LEAD) continue;
        break;
      }
      case 'basquiat-strike':
        if (word === negWord) continue; // a negation word takes the real strike
        if (c.hook) w *= 1.3;
        break;
      case 'tape-strip':
        if (c.hook) w *= 1.4;
        break;
      case 'quote-label':
      case 'crop-marks':
        if (c.hook) w *= 1.6;
        break;
      case 'pointer-hand':
        if (question) w *= 2;
        if ((pl.heroScores[hero] ?? 0) >= 4) w *= 1.2;
        break;
      case 'proof-marks':
        if (question || c.hook) w *= 1.5;
        break;
      case 'torn-patch':
        if (c.hook) w *= 1.3;
        break;
      case 'tally':
        if (words.length < 2) w *= 0.5;
        break;
      default:
        break;
    }
    if (!(w > 0)) continue;
    // the song's pen: lean hard on the kit; the scene the song stands in leans a little (§5.3)
    w *= familyAffinity(c.kit, m.families) ** 1.5;
    w *= sceneAffinity(c.scene, 'doodle', id);
    if (m.bright && (neg || negWord >= 0)) w *= 0.3;
    // vocal treatments: spelled / stutter / shout words are left alone; a held word only takes
    // marks outside its growing width
    if (id === 'redaction' && (owned(word) || reshaped(word))) continue;
    if (id !== 'strike' && id !== 'redaction') {
      if (owned(word)) continue;
      if (reshaped(word) && id !== 'shake' && id !== 'sound-waves') {
        const alt = otherWord(pl, word, (i) => !reshaped(i));
        if (alt < 0) continue;
        word = alt;
      }
    }
    // pairing with the line's item: never the same look, never two "beside" things, a hug on the
    // item's word only when the item sits beside it (emoji / drawing) and the doodle stays under
    if (item) {
      if (m.group === itemGroup) continue;
      if (m.place === 'line') continue;
      if (m.place === 'beside' && itemBeside) continue;
      if (word === itemWord) {
        // a mark hugging the item's word is fine when the item sits beside it (the layer places
        // the hugging mark first and the emoji / drawing keeps off it); never two hugs on one word
        if (!(itemBeside && m.place === 'hug')) {
          if (id === 'strike' || id === 'redaction') continue;
          const alt = otherWord(pl, itemWord, (i) => !owned(i) && !(reshaped(i) && id !== 'shake' && id !== 'sound-waves'));
          if (alt < 0) continue;
          word = alt;
        }
      }
    }
    // variety line to line
    if (c.prevIds.has(id)) continue;
    if (c.prev2Ids.has(id)) w *= 0.4;
    // over the song: a doodle already used often steps back (variety, not one favourite mark)
    w /= 1 + 0.45 * (c.used.get(id) ?? 0);
    // the song's own small set of marks; what the words themselves ask for is never held back
    if (m.group !== 'motion' && id !== 'strike' && id !== 'redaction' && !conceptMarks.includes(id)) w *= vocabularyWeight('doodle', c.vocabulary ?? null, id);
    // the previous line's look: only when nothing else fits (a held hero leaves few marks)
    if (c.prevGroups.has(m.group) && m.group !== 'mark') { sameLook.push({ id, word, dir, weight: w * 0.3 }); continue; }
    out.push({ id, word, dir, weight: w });
  }
  return out.length ? out : sameLook;
}

/**
 * Up to two cues per plan line (same indices as plan.lines): [concept / character item, doodle].
 */
export function buildDecorSchedule(plan: Plan | null, opts: DecorScheduleOptions = {}): DecorCue[][] {
  if (!plan) return [];
  const concepts = opts.concepts ?? defaultConcepts;
  const isBig = opts.isBigEntrance ?? (() => false);
  const lines = plan.lyrics.lines;
  const out: DecorCue[][] = plan.lines.map(() => []);
  if (opts.force === 'off') return out;
  const force = opts.force ?? (opts.forceFollower ? 'follower' : null);
  const kit = decorKit(plan, opts.kit);
  const family: StyleFamily = kit?.primary ?? 'editorial';
  const density = opts.density ?? null;
  const arc = opts.arc === undefined ? songArc(plan) : opts.arc;
  const open = !plan.lines.some((l) => l.section === 'chorus');

  // ---- per block: position of each text line, text big entrances, follower character ----
  const textIdx = plan.lines.filter((pl) => lines[pl.lineIndex]?.words.length).map((pl) => pl.lineIndex);
  const posInBlock = new Map<number, number>();
  const textBig = new Map<number, number>();
  const blockLines = new Map<number, number[]>();
  const groupCount = new Map<number, number>();
  for (const i of textIdx) {
    const pl = plan.lines[i];
    const list = blockLines.get(pl.blockIndex) ?? [];
    posInBlock.set(i, list.length);
    list.push(i);
    blockLines.set(pl.blockIndex, list);
    if (isBig(pl.heroEntrance.id)) textBig.set(pl.blockIndex, (textBig.get(pl.blockIndex) ?? 0) + 1);
    groupCount.set(lines[i].groupId, (groupCount.get(lines[i].groupId) ?? 0) + 1);
  }
  const characterOf = (pl: PlanLine): FollowerId => {
    if (opts.forceFollower) return opts.forceFollower;
    const first = blockLines.get(pl.blockIndex)?.[0] ?? pl.lineIndex;
    // the same chorus (its first line's repeat group) keeps its follower over the whole song
    const sig = pl.section === 'chorus' ? mixSeed(plan.seed, 0xc4a7, lines[first].groupId + 1) : mixSeed(plan.seed, 0xb10c, pl.blockIndex);
    const pool = FOLLOWER_POOL[pl.section === 'chorus' ? 'chorus' : 'other'];
    return pickWeighted(pool, rng(sig)()) ?? 'underline';
  };
  // verse blocks: the one line (strongest hero) that may carry the follower, or none (seeded)
  const verseFollowerLine = new Map<number, number>();
  for (const [block, idx] of blockLines) {
    const pl0 = plan.lines[idx[0]];
    if (pl0.section === 'chorus') continue;
    if (rng(mixSeed(plan.seed, 0x7e75, block))() > 0.6) continue;
    let best = -1, bestScore = 3.5;
    for (const i of idx) {
      const pl = plan.lines[i];
      const s = pl.heroScores[pl.heroWordIndex] ?? 0;
      if (s > bestScore && !VOCAL_RESHAPES(pl.vocals?.[pl.heroWordIndex] ?? null)) { best = i; bestScore = s; }
    }
    if (best >= 0) verseFollowerLine.set(block, best);
  }

  // ---- walk the lines in order --------------------------------------------------------
  let lastEmojiTime = -Infinity;
  let nextEmojiGap = EMOJI_GAP_SEC[0];
  let lastDrawingTime = -Infinity;
  const bigUsed = new Map<number, number>();
  let prevKind: DecorKind | null = null;
  let prev2Kind: DecorKind | null = null;
  let prevIds = new Set<DoodleId>();
  let prev2Ids = new Set<DoodleId>();
  let prevGroups = new Set<DoodleMeta['group']>();
  const hand = new Map<number, { n: number; h: number }>();
  // the same chorus line keeps its doodle kind (first occurrence decides)
  const chorusDoodle = new Map<string, DoodleId>();
  const used = new Map<DoodleId, number>();
  const marks = songVocabulary('doodle', DOODLE_IDS.filter((id) => DOODLE_META[id].weight > 0).map((id) => ({ id, families: DOODLE_META[id].families, weight: DOODLE_META[id].weight * sceneAffinity(opts.scene, 'doodle', id) })), plan.seed, kit);

  for (const i of textIdx) {
    const pl = plan.lines[i];
    const line = lines[i];
    const r = rng(mixSeed(plan.seed, 0xdec0, i, pl.chorusOccurrence + 1));
    const roll = { chance: r(), pick: r(), gap: r(), seed: Math.floor(r() * 0x7fffffff), pair: r(), dseed: Math.floor(r() * 0x7fffffff) };
    // chorus lines decide their doodle from the repeat group: the same line keeps its mark
    const g = rng(pl.section === 'chorus' ? mixSeed(plan.seed, 0xd00d, line.groupId + 1) : mixSeed(plan.seed, 0xd00d, i, 0x51));
    const groll = { want: g(), pick: g(), pair: g() };
    const section = pl.section;
    const lastChorus = pl.flags.isLastChorus;
    const intensity = Math.min(1, Math.max(0.25, pl.intensity));
    const budget = BIG_MOVE_BUDGET[section];
    const ab = arc?.at(i) ?? null;
    const unlocked = (u: ArcUnlock) => !ab || ab.unlocks.has(u);
    const arcDecor = ab?.decor ?? 1;
    // one big decor per block where the block's big-move budget still has room after the
    // text's big entrances (verse budget 1: only when the text took none)
    const bigOk = section !== 'intro' && section !== 'outro'
      && unlocked('bigDecor') && !opts.emblemBig?.has(pl.blockIndex)
      && (bigUsed.get(pl.blockIndex) ?? 0) < 1
      && budget - (textBig.get(pl.blockIndex) ?? 0) >= 1
      && pl.cameraMode !== 'journey'
      && !isBig(pl.heroEntrance.id);

    const conceptWord = pl.conceptWordIndex ?? (pl.conceptId ? pl.heroWordIndex : -1);
    const entry = pl.conceptId ? concepts.entry(pl.conceptId) : undefined;
    const vocalOwns = (w: number) => w >= 0 && VOCAL_OWNS(pl.vocals?.[w] ?? null);
    const vocalReshapes = (w: number) => w >= 0 && VOCAL_RESHAPES(pl.vocals?.[w] ?? null);
    const time = line.words[Math.max(0, conceptWord)]?.start ?? line.start;
    const cues: DecorCue[] = [];
    const dctx = (item: DecorCue | null): DoodleContext => ({
      pl, words: line.words, lineText: line.text, kit, section, lastChorus, entry, item, lineStart: line.start, scene: opts.scene ?? null,
      hook: (groupCount.get(line.groupId) ?? 0) >= 2, prevIds, prev2Ids, prevGroups, used, vocabulary: marks,
    });
    const doodleCue = (p: DoodlePick, slot: 0 | 1): DecorCue => ({
      // on the hero: −1 = the line's live hero (the word the text layer makes big), like the followers
      lineIndex: i, kind: 'doodle', conceptId: entry?.id ?? null, wordIndex: p.word === pl.heroWordIndex && p.id !== 'strike' && p.id !== 'redaction' ? -1 : p.word, doodle: p.id, big: false,
      intensity, seed: roll.dseed, time: line.words[p.word]?.start ?? line.start, family, slot,
      ...(p.dir ? { dir: p.dir } : {}),
    });

    if (force) {
      if (force === 'doodle') {
        const cands = doodleCandidates({ ...dctx(null), prevIds: new Set(), prev2Ids: new Set(), prevGroups: new Set(), used: new Map() });
        const forced = opts.forceDoodle;
        let p: DoodlePick | null = forced
          ? cands.find((c) => c.id === forced) ?? (vocalOwns(pl.heroWordIndex) ? null : { id: forced, word: Math.max(0, pl.heroWordIndex), weight: 1 })
          : pickWeighted(cands.map((c): [DoodlePick, number] => [c, c.weight]), groll.pick);
        if (p && p.id === 'speed-lines' && !p.dir) p = { ...p, dir: pl.heroEntrance.direction === 'in' || pl.heroEntrance.direction === 'out' ? 'right' : pl.heroEntrance.direction };
        if (p) cues.push(doodleCue(p, 0));
      } else {
        const c = forcedCue(force, opts, pl, entry, concepts, plan, characterOf(pl), roll.seed, intensity, time);
        if (c) cues.push(c);
      }
    } else {
      let cue: DecorCue | null = null;
      if (entry && conceptWord >= 0 && !vocalOwns(conceptWord) && roll.chance < (lastChorus ? 1 : ((open && section === 'verse' ? OPEN_VERSE.concept : CONCEPT_CHANCE[section]) + 0.1 * ((entry.priority ?? 2) - 2)) * Math.min(1, arcDecor))) {
        const emojiOk = time - lastEmojiTime >= nextEmojiGap && unlocked('emoji');
        const drawingOk = time - lastDrawingTime >= DRAWING_GAP_SEC;
        const options = conceptOptions(entry, section, lastChorus, bigOk, kit).filter((o) => {
          if (o.kind === 'drawing') return drawingOk;
          if (o.kind === 'follower') return !vocalReshapes(conceptWord);
          return emojiOk;
        }).map((o): [Option, number] => [o, o.weight * (o.kind === prevKind ? 0 : o.kind === prev2Kind ? 0.5 : 1)]);
        const o = pickWeighted(options, roll.pick);
        if (o) {
          cue = {
            lineIndex: i, kind: o.kind, conceptId: entry.id, wordIndex: conceptWord, big: o.big,
            intensity, seed: roll.seed, time, slot: 0,
            ...(o.kind === 'emoji-pop' ? { emoji: popEmoji(entry, roll.seed) } : o.kind === 'silhouette' || o.kind === 'emoji-particles' ? { emoji: entry.emoji } : {}),
            ...(o.kind === 'sticker' ? { sticker: conceptStickers(entry.id), family } : {}),
            ...(o.use && particleOf(o.use) ? { particles: particleOf(o.use) } : {}),
            ...(o.kind === 'drawing' ? { drawing: entry.drawing } : {}),
            ...(o.kind === 'follower' ? { follower: entry.follower, wordIndex: conceptWord } : {}),
          };
        }
      }

      // the section's character follower on lines without a concept effect
      if (!cue && prevKind !== 'follower') {
        const pos = posInBlock.get(i) ?? 0;
        const chorusChar = section === 'chorus' && pos % 2 === 0;
        const verseChar = section !== 'chorus' && verseFollowerLine.get(pl.blockIndex) === i;
        if ((chorusChar || verseChar) && !vocalReshapes(pl.heroWordIndex)) {
          cue = {
            lineIndex: i, kind: 'follower', conceptId: null, wordIndex: -1, follower: characterOf(pl), big: false,
            intensity, seed: roll.seed, time: line.words[Math.max(0, pl.heroWordIndex)]?.start ?? line.start, character: true, slot: 0,
          };
        }
      }
      if (cue) cues.push(cue);

      // Stage 6E: the hand-drawn layer — a doodle where the block is behind its target, or as a
      // second, non-competing mark beside the line's item
      const st = hand.get(pl.blockIndex) ?? { n: 0, h: 0 };
      const target = density === 'dense' ? 1 : Math.min(0.97, (lastChorus ? 0.95 : open && section === 'verse' ? OPEN_VERSE.hand : HAND_TARGET[section]) * arcDecor) * (density === 'sparse' ? 0.5 : 1);
      const behind = st.h + 1 <= target * (st.n + 1) + 0.35;
      const pairChance = density === 'sparse' || (!unlocked('pairs') && density !== 'dense') ? 0
        : Math.min(0.9, (lastChorus ? 0.5 : PAIR_CHANCE[section]) * (density === 'dense' ? 2.5 : 1));
      const withDoodle = !isHandDrawn(cue)
        ? (!cue || unlocked('pairs') || density === 'dense') && groll.want < (behind ? 0.97 : 0.3) * (target > 0 ? 1 : 0)
        : groll.pair < pairChance && roll.pair < 0.85;
      // never a second mark on a big decor moment or when the item is beside nothing to share
      if (withDoodle && !(cue?.big)) {
        const cands = doodleCandidates(dctx(cue));
        const memoKey = section === 'chorus' ? String(line.groupId) : '';
        const memo = memoKey ? chorusDoodle.get(memoKey) : undefined;
        const p = (memo && cands.find((c) => c.id === memo)) || pickWeighted(cands.map((c): [DoodlePick, number] => [c, c.weight]), groll.pick);
        if (p) {
          cues.push(doodleCue(p, cue ? 1 : 0));
          used.set(p.id, (used.get(p.id) ?? 0) + 1);
          if (memoKey && !memo) chorusDoodle.set(memoKey, p.id);
        }
      }
      st.n++;
      if (cues.some(isHandDrawn)) st.h++;
      hand.set(pl.blockIndex, st);
    }

    // package 12D: two marks on two words stay apart (neither moves to the bigger word)
    if (cues.length > 1) {
      const at = (c: DecorCue) => (c.wordIndex < 0 ? pl.heroWordIndex : c.wordIndex);
      if (at(cues[0]) !== at(cues[1])) for (const c of cues) c.pinned = true;
    }
    for (const cue of cues) {
      if (isEmoji(cue)) {
        lastEmojiTime = cue.time;
        nextEmojiGap = EMOJI_GAP_SEC[0] + (EMOJI_GAP_SEC[1] - EMOJI_GAP_SEC[0]) * roll.gap;
      }
      if (cue.kind === 'drawing') lastDrawingTime = cue.time;
      if (cue.big) bigUsed.set(pl.blockIndex, (bigUsed.get(pl.blockIndex) ?? 0) + 1);
    }
    out[i] = cues;
    prev2Kind = prevKind;
    prevKind = cues.find((c) => c.slot !== 1 && c.kind !== 'doodle')?.kind ?? null;
    prev2Ids = prevIds;
    prevIds = new Set(cues.filter((c) => c.kind === 'doodle').map((c) => c.doodle!));
    prevGroups = new Set(cues.map((c) => (c.kind === 'doodle' ? DOODLE_META[c.doodle!].group : c.kind === 'follower' ? FOLLOWER_GROUP[c.follower ?? 'underline'] : null)).filter((x): x is DoodleMeta['group'] => !!x && x !== 'mark'));
  }
  return out;
}

/** Debug: the same kind on every text line (concept emoji when there is one, else a fallback). */
function forcedCue(
  force: DecorKind, opts: DecorScheduleOptions, pl: PlanLine, entry: ConceptEntry | undefined, concepts: ConceptLookup,
  plan: Plan, character: FollowerId, seed: number, intensity: number, time: number,
): DecorCue | null {
  const line = plan.lyrics.lines[pl.lineIndex];
  const hero = Math.max(0, pl.heroWordIndex);
  const word = pl.conceptWordIndex !== undefined && pl.conceptWordIndex >= 0 ? pl.conceptWordIndex : hero;
  const base = { lineIndex: pl.lineIndex, conceptId: entry?.id ?? null, wordIndex: word, intensity, seed, time, big: false, slot: 0 as const };
  const withEmoji = (e: ConceptEntry | undefined) => (e?.emoji ? e : concepts.entry('star'));
  switch (force) {
    case 'emoji-pop': {
      const e = withEmoji(entry);
      return e?.emoji ? { ...base, kind: force, emoji: popEmoji(e, seed), conceptId: e.id } : null;
    }
    case 'sticker': {
      const id = entry && conceptStickers(entry.id).length ? entry.id : 'star';
      return { ...base, kind: force, sticker: conceptStickers(id), conceptId: id, family: (decorKit(plan, opts.kit)?.primary ?? 'editorial') };
    }
    case 'emoji-particles': {
      const e = withEmoji(entry);
      const mode = opts.forceParticles ?? particleOf((e?.emojiUse ?? []).find((u) => particleOf(u)) ?? 'burst') ?? 'burst';
      return e?.emoji ? { ...base, kind: force, emoji: e.emoji, conceptId: e.id, particles: mode, big: mode !== 'burst' } : null;
    }
    case 'silhouette': {
      const e = withEmoji(entry);
      return e?.emoji ? { ...base, kind: force, emoji: e.emoji, conceptId: e.id, big: true } : null;
    }
    case 'drawing': {
      const e = entry?.drawing && hasIcon(entry.drawing) ? entry : concepts.entry('star');
      return e?.drawing ? { ...base, kind: force, drawing: e.drawing, conceptId: e.id } : null;
    }
    case 'follower':
      return { ...base, kind: force, wordIndex: -1, follower: opts.forceFollower ?? (entry?.follower ?? character), time: line.words[hero]?.start ?? line.start };
    case 'doodle':
      return null;
  }
  return null;
}

/** Song-time order of the special emoji cues (tests / debug). */
export function emojiTimes(cues: readonly (readonly DecorCue[])[]): number[] {
  return cues.flat().filter(isEmoji).map((c) => c.time);
}
