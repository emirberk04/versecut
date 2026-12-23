// PlanBuilder v1 — pure and deterministic: the same lyrics + seed + registry always give
// the same plan (CLAUDE.md §1 "Deterministik", §4 edit rules).
//
// Per line it decides: hero word, layout, entrance (normal words + hero), intensity, flags.
// It knows entrances / layouts only through their ids + MotionMeta, so it never imports
// three.js; pass `listEntrances()` / `listLayouts()` from src/layers/text as the registry.
//
// Rules implemented here:
//   • hero scoring                      → ./hero.ts (on-beat bonus: optional hook here, live in the Director)
//   • repetition penalty                → same entrance in the last 4 lines / layout in the last 3 lines
//   • chorus "familiar but different"   → a repeated chorus line keeps layout, entrances and palette;
//                                         variantSeed (camera / transitions) and intensity differ
//   • last chorus is the most intense
//   • big-move budget (text layer part) → big entrances per section block: verse 0–1, chorus 2–3
//   • entrance length                   → verse 0.5–1 beat, chorus 0.25–0.5 beat
//   • style kit (Stage 6)              → ./styleKit.ts familyAffinity() multiplies every pick's weight
//   • vocal styles (Stage 3b)           → ./vocal.ts, stored per word in PlanLine.vocals
//   • line transitions (Stage 6D)       → chooseTransition(): own hash stream per line (never shifts the
//                                         other draws); context (section change, chorus entry, verse end,
//                                         question, repeated structure, fast lines, "break") × style kit
//                                         × repetition; big ones share the block's big-move budget with
//                                         the hero entrances; never across a breath unless `acrossBreath`
//   • camera mode (Stage 3b)            → ./cameraMode.ts: the mode is chosen FIRST, then the layout
//                                         among those whose meta.cameraModes support it; a journey
//                                         line never gets a big hero entrance. The mode draws use
//                                         their own hashes, so they never shift the other choices.
import { attachTitleConcept, titleConceptOf } from './titleConcept';
import type {
  LyricLine, LyricsResult, MotionChoice, MotionDirection, MotionOption, Plan, PlanLine, SectionKind, TransitionChoice,
} from '../core/types';
import { setLyricLanguage } from '../core/text/language';
import { normalizeWord } from './stopwords';
import {
  DEFAULT_CAMERA_MODES, chooseCameraModes, resolveCameraMode, type CameraMode, type CameraModeLine,
} from './cameraMode';
import { defaultConcepts, lineConcept, type ConceptLookup } from './concepts';
import { lyricSyllableRate } from '../core/timing/wordTiming';
import { lyricMotifs } from './mood';
import { songVocabulary, vocabularyWeight, type VocabularyOption } from './vocabulary';
import { STYLE_FAMILIES, familyAffinity, styleKitFor, type StyleFamily, type StyleKit } from './styleKit';
import { applyTitleDrop, findMatch, planDocks, planIntertitles, planPosterHold, similarLines } from './choreography';
import { applySignature } from './signature';
import { countWords, pickHero, scoreLineWords, type BeatScorer } from './hero';
import { adlibWords } from './adlib';
import { MotionRules, type RuleLine } from './motionRules';
import { rng } from './seed';
import { detectLineVocals } from './vocal';
import {
  AUTO_STYLE, CALM_ENTRANCE_SUBSTITUTE, CALM_EXCLUDED_ENTRANCES, CALM_TRANSITIONS, attachStyle, budgetFor, motionScale, type EngineStyle,
} from './profile';

export interface PlanRegistry {
  entrances: readonly MotionOption[];
  layouts: readonly MotionOption[];
  /** Stage 6D: line-to-line transitions (listTransitions()); none → every line change is a cut */
  transitions?: readonly MotionOption[];
}

export interface PlanBuilderOptions {
  /** same entrance within this many previous lines is penalised. Default 4. */
  entranceMemory?: number;
  /** same layout within this many previous lines is penalised. Default 3. */
  layoutMemory?: number;
  /** weight multiplier for an option used on the previous line (older uses count less). Default 0.25. */
  repeatPenalty?: number;
  /** repeated chorus lines also keep their entrances (not only layout + palette). Default true. */
  lockChorusEntrance?: boolean;
  /** tempo assumed for the static `breathBefore` flag and the static vocal styles, BPM. Default 120. */
  assumedBpm?: number;
  /**
   * Debug / tests: ask for this camera mode on every line instead of the editor policy
   * (still subject to layout support, word counts and the big-entrance rule). 'static' gives
   * the Stage 3 behaviour.
   */
  forceCameraMode?: CameraMode;
  /** Debug `&transition=`: this transition on every line change it is built for (camera mode), budget ignored */
  forceTransition?: string;
  /** Package 1B debug `&hooksig=`: this signature composition for the hook, or 'off' */
  forceSignature?: string;
  /** package 12A, debug: title card variant of the title-drop line, 'off' = no title drop */
  titleDrop?: string;
  /** package 12A, debug: 'on' = a word card at every block change with room, 'off' = none */
  intertitles?: string;
  /** Debug `&plankit=`: the plan's style kit leans fully to this family (every layer follows plan.styleKit) */
  forceKit?: StyleFamily;
  /**
   * Package 6A: the user's style profile + calm mode (src/plan/profile.ts). Absent = AUTO (the
   * plan is exactly what it was before profiles existed). Debug `forceKit` wins over profile.kit.
   */
  style?: EngineStyle;
}

export interface PlanInput {
  lyrics: LyricsResult;
  /** songSeed(artist, title) */
  seed: number;
  registry: PlanRegistry;
  /** default: the bundled src/data/concepts.en.json */
  concepts?: ConceptLookup;
  /** Apple Music genre string (style kit); null / missing = unknown */
  genre?: string | null;
  /** optional plan-time on-beat bonus; normally left out (the Director adds it live) */
  beatScorer?: BeatScorer;
  /** Package 1B: song title (now playing) — the hook is the line that carries it */
  title?: string | null;
  options?: PlanBuilderOptions;
}

/** Big entrances allowed per section block (the text layer's share of the big-move budget). */
export const BIG_MOVE_BUDGET: Record<SectionKind, number> = {
  intro: 0, verse: 1, chorus: 3, bridge: 1, outro: 0, instrumental: 0,
};

/** [min, max] entrance length in beats. */
export const ENTRANCE_BEATS: Record<SectionKind, [number, number]> = {
  intro: [0.75, 1], verse: [0.5, 1], chorus: [0.25, 0.5], bridge: [0.5, 1], outro: [0.75, 1], instrumental: [0.5, 1],
};

const BASE_INTENSITY: Record<SectionKind, number> = {
  intro: 0.25, verse: 0.4, chorus: 0.75, bridge: 0.5, outro: 0.3, instrumental: 0.2,
};

/** End of the sung part of a line: its last word's end (LRC line ends run to the next line). */
export function lineSungEnd(line: LyricLine): number {
  const last = line.words[line.words.length - 1];
  return last ? Math.min(last.end, Math.max(line.end, last.start)) : line.end;
}

/** FNV-style mix of integers → uint32 (for per-line variant seeds). */
export function mixSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h ^= p >>> 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

interface Weighted { option: MotionOption; weight: number }

function weightedPick(items: readonly Weighted[], random: () => number): MotionOption | null {
  let total = 0;
  for (const it of items) total += it.weight;
  if (!(total > 0)) return null;
  let r = random() * total;
  for (const it of items) {
    r -= it.weight;
    if (r < 0) return it.option;
  }
  return items[items.length - 1].option;
}

/** Selection weight of an option for a line, before the repetition penalty. */
export function baseWeight(option: MotionOption, section: SectionKind, intensity: number): number {
  const m = option.meta;
  let w = m.weight ?? 1;
  if (!m.bestFor.includes(section)) w *= 0.25;
  const [lo, hi] = m.energy;
  const dist = intensity < lo ? lo - intensity : intensity > hi ? intensity - hi : 0;
  w *= Math.max(0.1, 1 - dist * 2.5);
  return w;
}

/**
 * How "fresh in memory" an id is: every use within the last `memory` entries counts, the
 * previous line fully (1), older ones less (down to 1 / memory). The weight is multiplied by
 * repeatPenalty ^ this, so the option used longest ago (or never) is preferred.
 */
export function recentUse(history: readonly string[], id: string, memory: number): number {
  let n = 0;
  for (let age = 1; age <= memory && age <= history.length; age++) {
    if (history[history.length - age] === id) n += (memory - age + 1) / memory;
  }
  return n;
}

const FALLBACK_OPTION: MotionOption = {
  id: 'none', meta: { bestFor: [], energy: [0, 1], isBig: false },
};

/**
 * Package 22 (user, 22 Dec 2026): a plain verse makes the chorus burst. In a song that has a
 * chorus, a verse keeps ONE quiet composition and one entrance for up to PLAIN_VERSE.lines lines,
 * the camera stands still (except for a held / spelled word) and lines change with a plain cut.
 */
export const PLAIN_VERSE = {
  lines: 8,
  layouts: new Set(['stack', 'swiss-grid', 'corner-caption', 'diagonal', 'split', 'trail']) as ReadonlySet<string>,
  transitionRate: 0.35,
} as const;

/** Package 22: size of the n-th return of a repeated line (× the layout; never cropped, layouts/scale.ts) */
export function recallScale(r: { n: number; of: number } | undefined): number {
  return r && r.of > 1 ? 0.86 + (0.26 * r.n) / (r.of - 1) : 1;
}

export function buildPlan(input: PlanInput): Plan {
  const { lyrics, seed, registry } = input;
  setLyricLanguage(lyrics.lines.map((l) => l.text), input.title ?? '');
  const opts = input.options ?? {};
  const style = opts.style ?? AUTO_STYLE;
  if (!lyrics.synced || lyrics.lines.length === 0) {
    const empty: Plan = { seed, lyrics, lines: [] };
    attachStyle(empty, style);
    return empty;
  }
  const motion = motionScale(style);
  const calm = style.calm;
  const budgetOf = (section: SectionKind) => budgetFor(BIG_MOVE_BUDGET[section], motion.budget);
  const entranceMemory = opts.entranceMemory ?? 4;
  const layoutMemory = opts.layoutMemory ?? 3;
  const repeatPenalty = opts.repeatPenalty ?? 0.25;
  const lockChorusEntrance = opts.lockChorusEntrance ?? true;
  const assumedBeat = 60 / (opts.assumedBpm ?? 120);
  const concepts = input.concepts ?? defaultConcepts;
  const random = rng(seed);
  const lines = lyrics.lines;
  const kitFamily = opts.forceKit ?? (style.profile.kit !== 'auto' ? style.profile.kit : undefined);
  const styleKit: StyleKit = kitFamily && (STYLE_FAMILIES as readonly string[]).includes(kitFamily)
    ? forcedKit(kitFamily)
    : styleKitFor({ genre: input.genre, lines, motifs: lyricMotifs(lines, concepts), syllableRate: lyrics.synced ? lyricSyllableRate(lines) : null, seed });

  // ---- blocks + chorus occurrences ----------------------------------------------------
  const blockIndex: number[] = [];
  const chorusOccurrence: number[] = [];
  let block = -1;
  let chorusCount = 0;
  let prevSection: SectionKind | null = null;
  for (const l of lines) {
    if (l.section !== prevSection) {
      block++;
      if (l.section === 'chorus') chorusCount++;
      prevSection = l.section;
    }
    blockIndex.push(block);
    chorusOccurrence.push(l.section === 'chorus' ? chorusCount - 1 : -1);
  }
  const lastChorus = chorusCount - 1;
  const plain = chorusCount > 0 && style.profile.motion !== 'bold';
  const times = new Map<number, number>();
  for (const l of lines) if (l.groupId >= 0 && l.words.length) times.set(l.groupId, (times.get(l.groupId) ?? 0) + 1);
  const seen = new Map<number, number>();
  /** the line is sung more than once (every line has a group, also one that never returns) */
  const returns = (l: LyricLine): boolean => l.groupId >= 0 && (times.get(l.groupId) ?? 0) > 1;

  // ---- vocal styles + desired camera mode (own hashes: independent of `random`) ----------
  const vocals = lines.map((l) => detectLineVocals(l, { beatSec: assumedBeat, wordSynced: lyrics.wordSynced }));
  const modeLines: CameraModeLine[] = lines.map((l, i) => {
    const w = l.words;
    return {
      section: l.section,
      blockIndex: blockIndex[i],
      chorusOccurrence: chorusOccurrence[i],
      isLastChorus: l.section === 'chorus' && chorusOccurrence[i] === lastChorus && chorusCount > 1,
      wordCount: w.length,
      wordGap: w.length >= 2 ? (w[w.length - 1].start - w[0].start) / (w.length - 1) : Infinity,
      favoursTrack: vocals[i].some((v) => !!v && (v.style === 'spelled' || ((v.style === 'held' || v.style === 'melisma') && v.strength >= 0.45))),
    };
  });
  const desiredModes = (opts.forceCameraMode
    ? modeLines.map((): CameraMode => opts.forceCameraMode!)
    : chooseCameraModes(modeLines, seed))
    // package 22: the camera stands still in a verse unless the voice asks for it
    .map((m, i): CameraMode => (plain && !opts.forceCameraMode && lines[i].section === 'verse' && m !== 'static' ? (modeLines[i].favoursTrack ? 'track' : 'static') : m))
    // calm: the camera only glides along a line (no flights from word to word)
    .map((m): CameraMode => (calm && m === 'journey' ? 'track' : m));
  const modesOf = (o: MotionOption): readonly CameraMode[] => (o.meta.cameraModes?.length ? o.meta.cameraModes : DEFAULT_CAMERA_MODES);
  const layoutById = new Map(registry.layouts.map((o) => [o.id, o]));
  const bigEntranceIds = new Set(registry.entrances.filter((e) => e.meta.isBig).map((e) => e.id));

  // ---- hero scoring -------------------------------------------------------------------
  const heroCtx = { wordCounts: countWords(lines), concepts, beatScorer: input.beatScorer };
  // Paket 11A: where the expansion entrances / layouts belong (src/plan/motionRules.ts)
  const rules = new MotionRules(styleKit);

  // ---- per-line choices ---------------------------------------------------------------
  // calm: no fast spikes / glitches / flights through the camera (if that empties a pool, keep it)
  const calmOk = (e: MotionOption) => !calm || !CALM_EXCLUDED_ENTRANCES.has(e.id);
  const entrancePool = registry.entrances.some(calmOk) ? registry.entrances.filter(calmOk) : registry.entrances;
  const wordEntrances = entrancePool.filter((e) => (e.meta.role ?? 'any') !== 'hero');
  const heroEntrances = entrancePool.filter((e) => (e.meta.role ?? 'any') !== 'word');
  // the song's own small set of moves (./vocabulary.ts); the rest of the library is a rare accent
  const vocabOption = (o: MotionOption): VocabularyOption => ({ id: o.id, families: o.meta.families, weight: o.meta.weight, bestFor: o.meta.bestFor });
  const wordVocab = songVocabulary('word', wordEntrances.map(vocabOption), seed, styleKit);
  const heroVocab = songVocabulary('hero', heroEntrances.filter((e) => !e.meta.isBig).map(vocabOption), seed, styleKit);
  // …so a big one is not picked more often just because the others became fewer
  const bigShare = heroVocab ? heroVocab.size / heroEntrances.filter((e) => !e.meta.isBig).length + 0.1 : 1;
  const layoutVocab = songVocabulary('layout', registry.layouts.filter((o) => (o.meta.weight ?? 1) > 0).map((o) => ({ ...vocabOption(o), groups: modesOf(o) })), seed, styleKit);
  const layoutHistory: string[] = [];
  const entranceHistory: string[] = [];
  // a line that comes back keeps its form, in every section
  const chorusMemo = new Map<number, { layoutId: string; entrance: MotionChoice; heroEntrance: MotionChoice }>();
  /** package 22: the one composition / entrance of a verse */
  type VerseForm = { key: string; layouts: Map<CameraMode, MotionOption>; entrance: MotionChoice; hero: MotionChoice };
  let verse = null as VerseForm | null;
  let blockLine = 0;
  const bigUsed = new Map<number, number>();
  const transitions = (registry.transitions ?? []).filter((t) => !calm || CALM_TRANSITIONS.has(t.id));
  const transitionVocab = songVocabulary('transition', transitions.map(vocabOption), seed, styleKit);
  const transitionHistory: string[] = [];
  let lastBigLine = -10;
  let prevTextLine: LyricLine | null = null;
  let prevTextIdx = -1;

  const out: PlanLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const section = line.section;
    const isLastChorus = section === 'chorus' && chorusOccurrence[i] === lastChorus && chorusCount > 1;

    // intensity: section base + slow rise over the song + each chorus a little higher; last chorus peaks
    let intensity = BASE_INTENSITY[section] + 0.15 * (i / Math.max(1, lines.length - 1));
    if (section === 'chorus') intensity += 0.05 * chorusOccurrence[i];
    if (isLastChorus) intensity = 1;
    // package 6A: the motion level scales the line's strength (normal = ×1, unchanged)
    if (motion.intensity !== 1) intensity *= motion.intensity;
    intensity = Math.min(1, Math.max(0, Math.round(intensity * 1000) / 1000));

    const scores = scoreLineWords(line, heroCtx);
    // Paket 11A: ad-libs (parenthesised backing vocals, ./adlib.ts) are never the hero nor the concept word
    const adlibs = adlibWords(line);
    const totals = scores.map((s, w) => (adlibs.has(w) ? -100 : s.total));
    const heroWordIndex = pickHero(totals, line.words);
    const concept = lineConcept(adlibs.size ? line.words.map((w, k) => (adlibs.has(k) ? { ...w, text: '' } : w)) : line.words, heroWordIndex, concepts, line.text);
    const ruleLine: RuleLine = {
      section, intensity, blockIndex: blockIndex[i], blockFirst: i === 0 || blockIndex[i - 1] !== blockIndex[i],
      chorusEntry: section === 'chorus' && (i === 0 || blockIndex[i - 1] !== blockIndex[i]), line, heroWordIndex,
      heroVocal: vocals[i]?.[heroWordIndex] ?? null, wordSynced: lyrics.wordSynced, conceptId: concept?.conceptId ?? null,
    };
    const wordRule = (o: MotionOption) => rules.entranceBoost(o.id, ruleLine, 'word') * vocabularyWeight('word', wordVocab, o.id);
    const heroRule = (o: MotionOption) => rules.entranceBoost(o.id, ruleLine, 'hero') * (o.meta.isBig ? bigShare : vocabularyWeight('hero', heroVocab, o.id));

    const pick = (
      pool: readonly MotionOption[], history: readonly string[], memory: number, allowBig: boolean,
      boost: (o: MotionOption) => number = () => 1,
    ) => {
      const weigh = (big: boolean) => pool
        .filter((o) => big || !o.meta.isBig)
        .map((option) => ({
          option,
          // Stage 6: the song's style kit leans every choice towards its edit family (never to 0)
          weight: baseWeight(option, section, intensity) * repeatPenalty ** recentUse(history, option.id, memory)
            * boost(option) * familyAffinity(styleKit, option.meta.families) * (option.meta.isBig ? motion.bigWeight : 1),
        }));
      return weightedPick(weigh(allowBig), random) ?? weightedPick(weigh(true), random) ?? FALLBACK_OPTION;
    };
    const choice = (option: MotionOption): MotionChoice => {
      const [lo, hi] = ENTRANCE_BEATS[section];
      const dirs: readonly MotionDirection[] = option.meta.directions?.length ? option.meta.directions : ['up'];
      return {
        id: option.id,
        // more intense → shorter; quantised so durations land on musical fractions
        durationBeats: Math.round((hi - (hi - lo) * intensity) * 8) / 8,
        direction: dirs[Math.floor(random() * dirs.length) % dirs.length],
      };
    };

    blockLine = i > 0 && blockIndex[i - 1] === blockIndex[i] ? blockLine + (line.words.length ? 1 : 0) : 0;
    const plainVerse = plain && section === 'verse';
    const verseKey = `${blockIndex[i]}:${Math.floor(blockLine / PLAIN_VERSE.lines)}`;
    const memo = line.groupId >= 0 ? chorusMemo.get(line.groupId) : undefined;
    let layoutId: string;
    let entrance: MotionChoice;
    let heroEntrance: MotionChoice;
    let cameraMode: CameraMode = desiredModes[i];
    if (cameraMode !== 'static' && line.words.length === 0) cameraMode = 'static';
    if (memo) {
      layoutId = memo.layoutId;
      // the chorus keeps its layout; the camera mode may differ per occurrence, within what the layout supports
      const memoLayout = layoutById.get(layoutId);
      cameraMode = resolveCameraMode(cameraMode, memoLayout ? modesOf(memoLayout) : undefined);
      if (cameraMode === 'journey' && bigEntranceIds.has(memo.heroEntrance.id)) {
        cameraMode = resolveCameraMode('track', memoLayout ? modesOf(memoLayout) : undefined);
      }
      if (lockChorusEntrance) {
        entrance = memo.entrance;
        heroEntrance = memo.heroEntrance;
      } else {
        entrance = choice(pick(wordEntrances.length ? wordEntrances : registry.entrances, entranceHistory, entranceMemory, false, wordRule));
        heroEntrance = choice(pick(heroEntrances.length ? heroEntrances : registry.entrances, entranceHistory, entranceMemory, false, heroRule));
      }
    } else {
      // mode first, then a layout built for it (journey → track → static when nothing supports it)
      let pool = registry.layouts.filter((o) => modesOf(o).includes(cameraMode));
      while (pool.length === 0 && cameraMode !== 'static') {
        cameraMode = cameraMode === 'journey' ? 'track' : 'static';
        pool = registry.layouts.filter((o) => modesOf(o).includes(cameraMode));
      }
      if (pool.length === 0) pool = registry.layouts.slice();
      if (plainVerse) {
        // 'trail' puts the line on one long curve: only readable when the camera travels along it
        const calmOnes = pool.filter((o) => PLAIN_VERSE.layouts.has(o.id) && (o.id !== 'trail' || cameraMode === 'track'));
        if (calmOnes.length) pool = calmOnes;
      }
      if (plainVerse && verse?.key !== verseKey) verse = null;
      // the first entry of meta.cameraModes is the layout's home mode: a camera-led line prefers a
      // layout made for its mode (×1.2; at ×2 nearly every followed line was a `trail`), a static line avoids layouts made for the camera (×0.5)
      const dedicated = (o: MotionOption) => {
        const home = modesOf(o)[0];
        if (cameraMode === 'static') return home === 'static' ? 1 : 0.5;
        return home === cameraMode ? 1.2 : 1;
      };
      const kept = plainVerse ? verse?.layouts.get(cameraMode) : undefined;
      const layoutOption = kept ?? pick(pool, layoutHistory, layoutMemory, true, (o) => dedicated(o) * rules.layoutBoost(o.id, ruleLine) * vocabularyWeight('layout', layoutVocab, o.id));
      const wantedMode = cameraMode;
      layoutId = layoutOption.id;
      if (layoutOption !== FALLBACK_OPTION) cameraMode = resolveCameraMode(cameraMode, modesOf(layoutOption));
      entrance = plainVerse && verse ? verse.entrance : choice(pick(wordEntrances.length ? wordEntrances : registry.entrances, entranceHistory, entranceMemory, false, wordRule));
      // a big hero entrance needs budget left in this block and must not follow another big one directly
      const used = bigUsed.get(blockIndex[i]) ?? 0;
      // …and the line's one big thing is the journey when it has one
      const allowBig = used < budgetOf(section) && i - lastBigLine > 1 && cameraMode !== 'journey' && !plainVerse;
      const heroOption = plainVerse && verse ? FALLBACK_OPTION : pick(heroEntrances.length ? heroEntrances : registry.entrances, entranceHistory, entranceMemory, allowBig, heroRule);
      heroEntrance = plainVerse && verse ? verse.hero : choice(heroOption);
      if (plainVerse) {
        verse ??= { key: verseKey, layouts: new Map(), entrance, hero: heroEntrance };
        verse.layouts.set(wantedMode, layoutOption);
      }
      if (heroOption.meta.isBig) {
        bigUsed.set(blockIndex[i], used + 1);
        lastBigLine = i;
        // only big hero entrances registered: the text keeps its big move, the camera steps back
        if (cameraMode === 'journey') cameraMode = resolveCameraMode('track', modesOf(layoutOption));
      }
      if (line.groupId >= 0 && line.words.length) chorusMemo.set(line.groupId, { layoutId, entrance, heroEntrance });
    }
    if (isLastChorus) {
      // most intense version: same motion, shortest allowed entrance
      const lo = ENTRANCE_BEATS.chorus[0];
      entrance = { ...entrance, durationBeats: lo };
      heroEntrance = { ...heroEntrance, durationBeats: lo };
    }

    const hasText = line.words.length > 0;
    // ---- Stage 6D: the transition into this line (own hash stream) -----------------------
    let transitionIn: TransitionChoice | undefined;
    let boardSeed: number | undefined;
    if (hasText && prevTextLine && transitions.length) {
      const prevPl = out[prevTextIdx];
      const used = bigUsed.get(blockIndex[i]) ?? 0;
      const breath = (line.words[0]?.start ?? line.start) - lineSungEnd(prevTextLine) > assumedBeat;
      transitionIn = chooseTransition({
        pool: transitions, prev: prevTextLine, prevPlan: prevPl, line, section, intensity, isLastChorus, breath,
        blockChange: blockIndex[i] !== prevPl.blockIndex, cameraMode, kit: styleKit, concepts,
        allowBig: used < budgetOf(section) && i - lastBigLine > 1 && !bigEntranceIds.has(heroEntrance.id),
        history: transitionHistory, vocabulary: transitionVocab, random: rng(mixSeed(seed, 0x7a, i)), force: opts.forceTransition,
        rateScale: motion.transitionRate * (plainVerse && blockIndex[i] === prevPl.blockIndex ? PLAIN_VERSE.transitionRate : 1), bigWeight: motion.bigWeight,
        layoutId, layoutLocked: !!memo || section === 'chorus' || returns(line), hasLayout: (id) => layoutById.has(id),
      });
      // Package 12A: transitions that are half composition
      if (transitionIn?.id === 'flap-swap' && !memo && section !== 'chorus' && !returns(line)) {
        // the board: the same composition, so a letter turns into a letter
        layoutId = prevPl.layoutId;
        boardSeed = prevPl.layoutSeed;
      }
      if (transitionIn?.id === 'scale-cut') {
        // the shock of scale: the line before is a small caption, this one fills the frame
        prevPl.layoutId = 'corner-caption';
        prevPl.cameraMode = 'static';
        if (bigEntranceIds.has(prevPl.heroEntrance.id)) prevPl.heroEntrance = prevPl.entrance;
        if (prevPl.transitionIn?.id === 'flap-swap') prevPl.transitionIn = undefined;
        if (!memo && !SCALE_BIG.has(layoutId)) {
          layoutId = 'center-hero';
          const m = line.groupId >= 0 ? chorusMemo.get(line.groupId) : undefined;
          if (m) m.layoutId = layoutId;
        }
      }
      if (transitionIn?.id === 'call-response' && (cameraMode !== 'static' || prevPl.cameraMode !== 'static')) {
        // two people in one frame: the camera stands back for the question and the answer
        const still = (id: string) => (layoutById.get(id)?.meta.cameraModes ?? DEFAULT_CAMERA_MODES).includes('static');
        if (still(layoutId) && still(prevPl.layoutId)) { cameraMode = 'static'; prevPl.cameraMode = 'static'; } else transitionIn = undefined;
      }
      if (transitionIn) {
        transitionHistory.push(transitionIn.id);
        if (transitionIn.big) { bigUsed.set(blockIndex[i], used + 1); lastBigLine = i; }
      } else transitionHistory.push('cut');
    }

    if (hasText) {
      layoutHistory.push(layoutId);
      entranceHistory.push(entrance.id);
      rules.note(blockIndex[i], [entrance.id, heroEntrance.id]);
    }

    const breathBefore = hasText && (prevTextLine === null
      ? line.start > assumedBeat
      : (line.words[0]?.start ?? line.start) - lineSungEnd(prevTextLine) > assumedBeat);
    if (hasText) { prevTextLine = line; prevTextIdx = i; }

    const of = hasText && line.groupId >= 0 ? times.get(line.groupId) ?? 1 : 1;
    const nth = seen.get(line.groupId) ?? 0;
    if (of > 1) seen.set(line.groupId, nth + 1);
    out.push({
      ...(of > 1 ? { recall: { n: nth, of } } : {}),
      lineIndex: i,
      section,
      groupId: line.groupId,
      blockIndex: blockIndex[i],
      chorusOccurrence: chorusOccurrence[i],
      heroWordIndex,
      heroScores: totals,
      conceptId: concept?.conceptId ?? null,
      conceptWordIndex: concept?.wordIndex ?? -1,
      layoutId,
      entrance,
      heroEntrance,
      intensity,
      paletteKey: section === 'chorus' ? 'chorus' : section,
      layoutSeed: boardSeed !== undefined ? boardSeed : section === 'chorus' && line.groupId >= 0 || returns(line) ? mixSeed(seed, 0xc0, line.groupId) : mixSeed(seed, 0x10, i),
      variantSeed: mixSeed(seed, i, chorusOccurrence[i] + 1),
      flags: { isLastChorus, breathBefore },
      cameraMode,
      vocals: vocals[i],
      ...(transitionIn ? { transitionIn } : {}),
    });
  }
  // ---- Package 1B: the hook's signature (own hash stream; replaces layout / entrances of its group)
  const sig = applySignature({
    lines, plan: out, title: input.title, kit: styleKit, random: rng(mixSeed(seed, 0x51c)), force: opts.forceSignature,
    hasEntrance: (id) => registry.entrances.some((e) => e.id === id),
    transitionFits: (id, mode) => {
      const o = transitions.find((t) => t.id === id);
      return !!o && (o.meta.cameraModes?.length ? o.meta.cameraModes : DEFAULT_CAMERA_MODES).includes(mode);
    },
  });
  // calm: a signature keeps its composition, its violent entrance becomes a quiet stand-in
  if (calm) {
    const has = (id: string) => registry.entrances.some((e) => e.id === id);
    for (const pl of out) {
      for (const k of ['entrance', 'heroEntrance'] as const) {
        const sub = CALM_ENTRANCE_SUBSTITUTE[pl[k].id];
        if (CALM_EXCLUDED_ENTRANCES.has(pl[k].id) && sub && has(sub)) pl[k] = { ...pl[k], id: sub };
      }
    }
  }
  const hook = sig ? { groupId: sig.hook.groupId, reason: sig.hook.reason, lineIndices: sig.hook.lineIndices, signatureId: sig.signatureId, ...(sig.hook.reason === 'title' && input.title ? { title: input.title } : {}) } : undefined;
  const plan: Plan = { seed, lyrics, lines: out, styleKit, ...(hook ? { hook } : {}) };
  // ---- Package 12A: choreography across lines (./choreography.ts; own hash streams) ----------
  if (!calm) planDocks(plan, registry.layouts, transitions, opts.forceTransition === 'stack-to-poster');
  if (opts.titleDrop !== 'off') applyTitleDrop(plan, entrancePool, opts.titleDrop);
  planPosterHold(plan, assumedBeat);
  // words on a bare card between sections: only on request (user, 22 Dec 2026: no words while nobody sings)
  if (opts.intertitles === 'on') planIntertitles(plan, true);
  attachStyle(plan, style);
  attachTitleConcept(plan, titleConceptOf(input.title, concepts));
  return plan;
}

/** Debug kit: `family` first, the others far behind (`&plankit=`). */
function forcedKit(family: StyleFamily): StyleKit {
  const weights = {} as Record<StyleFamily, number>;
  for (const f of STYLE_FAMILIES) weights[f] = f === family ? 1 : 0.2;
  const secondary = STYLE_FAMILIES.find((f) => f !== family)!;
  return { weights, primary: family, secondary };
}

// ---------------------------------------------------------------------------------------
// Stage 6D: transitions

/** base chance that a line change is a designed transition (else a plain cut) */
export const TRANSITION_RATE = { block: 0.7, chorusEntry: 0.85, within: { intro: 0.12, verse: 0.18, chorus: 0.3, bridge: 0.28, outro: 0.12, instrumental: 0 } as Record<SectionKind, number>, lastChorusBonus: 0.2 };
/** words per second from which a line counts as fast (ticker / push) */
const FAST_WPS = 2.8;
const COUNTER_RE = /[O0QDoqpdbaegBPRA69]/;

function wordsPerSecond(l: LyricLine): number {
  const w = l.words;
  if (w.length < 2) return 0;
  const span = w[w.length - 1].end - w[0].start;
  return span > 0 ? w.length / span : 0;
}

export interface TransitionContext {
  pool: readonly MotionOption[];
  prev: LyricLine;
  prevPlan: PlanLine;
  line: LyricLine;
  section: SectionKind;
  intensity: number;
  isLastChorus: boolean;
  /** static estimate (assumed tempo): the screen breathes between the lines */
  breath: boolean;
  blockChange: boolean;
  /** the in-line's camera mode */
  cameraMode: CameraMode;
  kit: ReturnType<typeof styleKitFor> | null;
  concepts: ConceptLookup;
  allowBig: boolean;
  history: readonly string[];
  random: () => number;
  force?: string;
  /** package 6A: × the transition rate (motion level / calm); default 1 */
  rateScale?: number;
  /** package 6A: × the weight of big transitions; default 1 */
  bigWeight?: number;
  /** the song's core transitions (./vocabulary.ts); null / absent = all equal */
  vocabulary?: Set<string> | null;
  /** package 12A: the in-line's layout, whether it must stay (a chorus keeps its look), which layouts exist */
  layoutId?: string;
  layoutLocked?: boolean;
  hasLayout?: (id: string) => boolean;
}

/** layouts in which the hero fills the frame (scale-cut lands on one of these) */
const SCALE_BIG: ReadonlySet<string> = new Set(['center-hero', 'giant-back', 'kruger-bar', 'billing-block', 'stack']);
/** graphic transitions are remembered: at most this many per song */
const PER_SONG: Readonly<Record<string, number>> = { 'bars-carry': 2, 'iris-cut': 1, 'wipe-ink': 2, 'scale-cut': 2, 'flap-swap': 4, 'call-response': 3 };

/** Package 12A: transitions with a precondition in the lyrics or the composition. */
function transitionAllowed(id: string, c: TransitionContext, question: boolean, match: ReturnType<typeof findMatch>): boolean {
  if (!c.force && PER_SONG[id] !== undefined && c.history.filter((h) => h === id).length >= PER_SONG[id]) return false;
  switch (id) {
    // (kruger-bar: the plate behind a word is part of its place, it cannot travel with the word)
    case 'match-cut': return !!match && c.layoutId !== 'kruger-bar' && c.prevPlan.layoutId !== 'kruger-bar';
    case 'flap-swap':
      return similarLines(c.prev, c.line) && (c.prevPlan.cameraMode ?? 'static') === c.cameraMode
        && (c.layoutLocked ? c.layoutId === c.prevPlan.layoutId : true);
    case 'call-response': return question && c.line.words.length <= 8;
    case 'scale-cut':
      return c.prevPlan.section !== 'chorus' && !c.prevPlan.recall && c.prev.words.length <= 9 && c.line.words.length <= 7 && c.prevPlan.transitionIn?.id !== 'scale-cut'
        && (c.hasLayout?.('corner-caption') ?? false) && (c.hasLayout?.('center-hero') ?? false)
        && (!c.layoutLocked || SCALE_BIG.has(c.layoutId ?? ''));
    case 'iris-cut':
      return !!c.force || c.section === 'bridge' || c.section === 'outro' || c.prevPlan.section === 'bridge';
    case 'stack-to-poster': return false; // only the choreography sets it (choreography.ts planDocks)
    default: return true;
  }
}

/** The transition into a line, or undefined for a plain cut. Pure (random is the line's own stream). */
export function chooseTransition(c: TransitionContext): TransitionChoice | undefined {
  const modesOf = (o: MotionOption): readonly CameraMode[] => (o.meta.cameraModes?.length ? o.meta.cameraModes : DEFAULT_CAMERA_MODES);
  const make = (o: MotionOption): TransitionChoice => {
    const m = o.meta;
    const t = m.transition ?? { lead: 0.5 };
    const dirs: readonly MotionDirection[] = m.directions?.length ? m.directions : ['up'];
    const direction = dirs[Math.floor(c.random() * dirs.length) % dirs.length];
    const base = (m as { durationBeats?: number }).durationBeats ?? 1;
    const choice: TransitionChoice = {
      id: o.id, durationBeats: Math.round(base * (c.section === 'chorus' ? 0.75 : 1) * 8) / 8, direction, big: m.isBig, ...t,
    };
    if (o.id === 'match-cut' && match) choice.match = match.pair;
    if (t.turnDeg) choice.turnDeg = direction === 'right' ? -Math.abs(t.turnDeg) : Math.abs(t.turnDeg);
    return choice;
  };
  const question = /\?["'’”)\]]*\s*$/.test(c.prev.text);
  const match = c.pool.some((o) => o.id === 'match-cut') ? findMatch(c.prev, c.line, c.concepts) : null;
  if (c.force) {
    const o = c.pool.find((x) => x.id === c.force);
    return o && modesOf(o).includes(c.cameraMode) && transitionAllowed(o.id, c, question, match) ? make(o) : undefined;
  }
  // a journey line always flies in from the previous one (the camera mode's own move)
  const r0 = c.random();
  let rate = c.blockChange ? (c.section === 'chorus' ? TRANSITION_RATE.chorusEntry : TRANSITION_RATE.block) : TRANSITION_RATE.within[c.section];
  if (c.isLastChorus) rate += TRANSITION_RATE.lastChorusBonus;
  if (c.cameraMode === 'journey') rate = Math.max(rate, 0.7);
  // a shared word asks for the match cut, an open question for its answer: designed more often
  else if (!c.blockChange && (match?.exact || question)) rate = Math.max(rate, 0.45);
  if (c.breath) rate = c.blockChange ? 0.45 : 0;
  if (c.rateScale !== undefined && c.rateScale !== 1) rate = Math.min(0.95, rate * c.rateScale);
  if (r0 >= rate) return undefined;

  const words = (l: LyricLine) => l.words.map((w) => normalizeWord(w.text)).filter(Boolean);
  const pw = words(c.prev);
  const lw = words(c.line);
  const ctx = {
    question,
    repeat: pw.length > 0 && lw.length > 0 && (pw[0] === lw[0] || (pw.length === lw.length && pw.length >= 2)),
    fast: wordsPerSecond(c.prev) >= FAST_WPS && wordsPerSecond(c.line) >= FAST_WPS,
    chorusEntry: c.blockChange && c.section === 'chorus',
    verseEnd: c.blockChange && c.prevPlan.section === 'verse',
    breakConcept: [...pw, ...lw].some((w) => c.concepts.lookup(w) === 'break'),
    drop: c.intensity >= 0.75,
  };
  const items: { option: MotionOption; weight: number }[] = [];
  for (const o of c.pool) {
    const m = o.meta;
    if (!modesOf(o).includes(c.cameraMode)) continue;
    if (m.isBig && !c.allowBig) continue;
    const use = m.transitionUse;
    if (use) {
      if (use.at === 'block' && !c.blockChange) continue;
      if (use.at === 'within' && c.blockChange) continue;
    }
    if (c.breath && !m.transition?.acrossBreath) continue;
    if (!transitionAllowed(o.id, c, question, match)) continue;
    if (o.id === 'fly-through' && !COUNTER_RE.test(c.prev.text)) continue;
    let k = 1;
    let any = false;
    if (use) {
      for (const key of ['question', 'repeat', 'fast', 'chorusEntry', 'verseEnd', 'breakConcept', 'drop'] as const) {
        const f = use[key];
        if (f === undefined || !ctx[key]) continue;
        k *= f;
        any = true;
      }
      if (!any) k *= use.otherwise ?? 1;
    }
    if (o.id === 'match-cut') k *= match!.exact ? 3 : 0.8;
    if (o.id === 'stack-collapse' && c.prevPlan.layoutId === 'stack') k *= 1.5;
    if (c.isLastChorus && m.isBig) k *= 1.5;
    const w = vocabularyWeight('transition', c.vocabulary ?? null, o.id) * baseWeight(o, c.section, c.intensity) * k * familyAffinity(c.kit, m.families) * 0.25 ** recentUse(c.history, o.id, 4)
      * (m.isBig ? c.bigWeight ?? 1 : 1);
    if (w > 0) items.push({ option: o, weight: w });
  }
  const o = weightedPick(items, c.random);
  return o ? make(o) : undefined;
}
