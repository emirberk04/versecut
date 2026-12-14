// Song emblem (package 1, part A) — pure: plan + arc + seed → ONE central drawing per song and
// the moments it appears. No three.js here (see emblemItem.ts for the mesh).
//
// Saul Bass built a title sequence around one image (the arm of The Man with the Golden Arm, the
// cut-up body of Anatomy of a Murder). Our songs get one too: the strongest motif concept of the
// lyrics (≥ 3 hits, or ≥ 2 for a priority ≥ 3 concept, counted per concept family), else the
// hook line's concept, else a symbol of the song's edit family. It is drawn with the doodle pen
// of the song's kit (Rough.js, drawn on, boiling — the same hand as the doodles) and tells a
// story with that one image along the arc (src/plan/arc.ts):
//
//   stage    appearance                                   size (screen h)  alpha
//   -------  -------------------------------------------  ---------------  -----
//   open     once, small, at the first block / intro gap  0.13             0.90
//   build    at every chorus (chorus-less: every 2nd      0.19 + .04·k     0.90   (more strokes, hatching, a second pass)
//            build block), larger and more complete        (≤ 0.29)
//   break    at the bridge: the image changes state        0.21             0.75   (cracks, gutters, dims)
//   peak     last chorus: the largest, a quiet silhouette  0.56 (big)       0.50   (big decor: budget + calm, else 0.32)
//            in the empty side of the frame
//   resolve  outro / the tail after the last line: small,  0.13             0.85   (erased slowly — a callback to the open)
//            erased slowly
//
// Placement / timing rules: appearances only at block starts, preferring the instrumental gap
// or breath before the block (≥ GAP_MIN_SEC of empty screen: the emblem draws itself there and
// lingers into the block's first line), never every line; screen space on the side away from
// the lyric box (never inside it; the layer fades it if the camera pushes words onto it); it
// counts toward the decor cap (2 on screen). Deterministic from the plan seed.
//
// State ops — a small generic set that works on any icon (emblemPolys):
//   outline  the icon redrawn by hand              double   a second, slightly offset pass
//   hatch    hachure fill inside closed shapes     rays     short radial strokes around it
//   crack    split in two along a jagged crack     erase    seeded gaps (a guttering / dimmed image)
//   scatter  chopped into small pieces drifting outwards (embers, debris)
import type { Plan, SectionKind } from '../../core/types';
import rough from 'roughjs';
import type { Options } from 'roughjs/bin/core';
import { songArc, type ArcBlock, type ArcStage, type SongArc } from '../../plan/arc';
import { conceptAgreement, defaultConcepts, type ConceptLookup } from '../../plan/concepts';
import { BIG_MOVE_BUDGET, lineSungEnd, mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { lyricValence } from '../../plan/mood';
import { planTitleConcept } from '../../plan/titleConcept';
import { familyAffinity, type StyleFamily } from '../../plan/styleKit';
import { ICON_BOX, hasIcon, iconPaths, sigilId } from './icons';
import { opsToPolylines, roughIcon, type Polyline, type Pt } from './rough';

export type EmblemOp = 'outline' | 'double' | 'hatch' | 'crack' | 'erase' | 'scatter' | 'rays';
export const EMBLEM_OPS: readonly EmblemOp[] = ['outline', 'double', 'hatch', 'crack', 'erase', 'scatter', 'rays'];

export interface EmblemState {
  /** what the image is now (debug) */
  label: string;
  ops: EmblemOp[];
  /** icon override for this state (fire: a candle before the flame) */
  icon?: string;
  /** × alpha (a dimmed star, a guttering flame) */
  dim?: number;
}

interface StateTable {
  open: EmblemState;
  /** build #k → build[min(k, length − 1)] */
  build: EmblemState[];
  break: EmblemState;
  peak: EmblemState;
  resolve: EmblemState;
}

const S = (label: string, ops: EmblemOp[], extra: Partial<EmblemState> = {}): EmblemState => ({ label, ops, ...extra });

/**
 * Concept (fine id or family) → how its image evolves. Unlisted concepts use GENERIC_STATES.
 * fire: match → flame → gutter → blaze → embers; heart: outline → filled → cracked → redrawn.
 */
export const EMBLEM_STATES: Record<string, StateTable> = {
  fire: {
    open: S('match', ['outline'], { icon: 'candle' }),
    build: [S('flame', ['outline']), S('flame', ['outline', 'double']), S('flame', ['outline', 'hatch'])],
    break: S('gutter', ['erase'], { dim: 0.75 }),
    peak: S('blaze', ['outline', 'double', 'hatch', 'rays']),
    resolve: S('embers', ['scatter']),
  },
  heart: {
    open: S('outline', ['outline']),
    build: [S('outline', ['outline', 'double']), S('filled', ['outline', 'hatch'])],
    break: S('cracked', ['crack']),
    peak: S('redrawn', ['outline', 'double', 'hatch']),
    resolve: S('outline', ['outline']),
  },
  sky: {
    open: S('star', ['outline']),
    build: [S('shining', ['outline', 'rays']), S('shining', ['outline', 'double', 'rays'])],
    break: S('dimmed', ['erase'], { dim: 0.6 }),
    peak: S('bright', ['outline', 'hatch', 'rays']),
    resolve: S('star', ['outline']),
  },
  light: {
    open: S('glow', ['outline']),
    build: [S('glow', ['outline', 'double']), S('glow', ['outline', 'hatch'])],
    break: S('dimmed', ['erase'], { dim: 0.6 }),
    peak: S('blaze', ['outline', 'double', 'hatch']),
    resolve: S('glow', ['outline']),
  },
  break: {
    open: S('outline', ['outline']),
    build: [S('outline', ['outline', 'double']), S('filled', ['outline', 'hatch'])],
    break: S('shattered', ['scatter']),
    peak: S('redrawn', ['outline', 'double', 'hatch']),
    resolve: S('outline', ['outline']),
  },
};

export const GENERIC_STATES: StateTable = {
  open: S('sketch', ['outline']),
  build: [S('sketch', ['outline']), S('second pass', ['outline', 'double']), S('filled', ['outline', 'hatch']), S('full', ['outline', 'double', 'hatch'])],
  break: S('broken', ['crack']),
  peak: S('full', ['outline', 'double', 'hatch']),
  resolve: S('sketch', ['outline']),
};

/** The song's symbol when the lyrics give none: one per edit family (concept id with a drawing). */
export const KIT_EMBLEM: Record<StyleFamily, string> = {
  cinematic: 'eyes', kinetic: 'dance', raw: 'anger', dreamy: 'night', editorial: 'spin', neon: 'star',
};

/** families that may sign with a star sigil instead of KIT_EMBLEM, and how often */
export const SIGIL_FAMILIES: readonly StyleFamily[] = ['raw', 'neon', 'editorial'];
export const SIGIL_CHANCE = 0.7;

/** Size (screen heights) / alpha / pen / erase timing per stage (see the header table). */
export const EMBLEM_LOOK: Record<ArcStage, { size: number; alpha: number; drawSec: number; eraseSec: number }> = {
  open: { size: 0.13, alpha: 0.9, drawSec: 1.6, eraseSec: 0.8 },
  build: { size: 0.19, alpha: 0.9, drawSec: 1.2, eraseSec: 0.7 },
  break: { size: 0.21, alpha: 0.75, drawSec: 1.4, eraseSec: 1 },
  peak: { size: 0.56, alpha: 0.5, drawSec: 2, eraseSec: 1.2 },
  resolve: { size: 0.13, alpha: 0.85, drawSec: 1.4, eraseSec: 2.6 },
};
/** a non-big peak (no budget / not unlocked / soft peak of a chorus-less song) */
export const EMBLEM_PEAK_SMALL = 0.32;
/** build sizes grow per chorus */
export const EMBLEM_BUILD_STEP = 0.04;
export const EMBLEM_BUILD_MAX = 0.29;
/** an empty screen at least this long before a block: the emblem appears there */
export const GAP_MIN_SEC = 2.4;
/** the resolve uses the tail after the last line when it is at least this long */
export const TAIL_MIN_SEC = 2.5;

export interface EmblemChoice {
  /** concept id (or the kit symbol's concept) */
  conceptId: string;
  icon: string;
  /** key into EMBLEM_STATES (concept id or its family), '' = generic */
  table: string;
  source: 'motif' | 'title' | 'hook' | 'kit' | 'forced';
  /** lyric hits of the concept family (0 for kit / forced) */
  hits: number;
  /** package 11B: the emblem's motif language (how the one image is presented); default 'drawing' */
  language?: EmblemLanguage;
}

/**
 * Package 11B — the emblem's "motif language" (docs/genisletme-gorsel.md §0: every era of Ye's
 * covers picks ONE reduced sign and repeats it relentlessly). How the song's one image is shown:
 *   drawing  the drawing alone (Stage 1A)
 *   tape     the drawing taped to the frame with two strips (Yeezus / Abloh–Perez tape)
 *   quotes   the drawing between straight quotation marks (Virgil Abloh's "…" device)
 *   list     the sign repeated in a tight 3 × 3 sheet, one of them gone over again (The Life of Pablo)
 *   light    the drawing alone in one soft pool of light (Donda)
 * Chosen once per song from the kit (+ seed). `list` / `light` came with package 12B.
 */
export const EMBLEM_LANGUAGES = ['drawing', 'tape', 'quotes', 'list', 'light'] as const;
export type EmblemLanguage = (typeof EMBLEM_LANGUAGES)[number];

/** kit families of each language (familyAffinity² × base weight) */
const LANGUAGE_FAMILIES: Record<EmblemLanguage, { base: number; families: StyleFamily[] }> = {
  drawing: { base: 1, families: ['cinematic', 'dreamy', 'neon', 'kinetic', 'raw', 'editorial'] },
  tape: { base: 0.8, families: ['raw', 'editorial'] },
  quotes: { base: 0.7, families: ['editorial', 'cinematic'] },
  list: { base: 0.6, families: ['editorial', 'kinetic'] },
  light: { base: 0.8, families: ['cinematic', 'dreamy', 'neon'] },
};

/** The song's emblem language (pure: kit + seed; `force` = debug `&emblang=`). */
export function emblemLanguage(plan: Pick<Plan, 'seed' | 'styleKit'>, force?: string | null): EmblemLanguage {
  if (force && (EMBLEM_LANGUAGES as readonly string[]).includes(force)) return force as EmblemLanguage;
  const r = rng(mixSeed(plan.seed, 0xe3b9));
  const ws = EMBLEM_LANGUAGES.map((l) => LANGUAGE_FAMILIES[l].base * familyAffinity(plan.styleKit, LANGUAGE_FAMILIES[l].families) ** 2);
  let x = r() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ws.length; i++) {
    x -= ws[i];
    if (x < 0) return EMBLEM_LANGUAGES[i];
  }
  return 'drawing';
}

export interface EmblemAppearance {
  index: number;
  stage: ArcStage;
  state: EmblemState;
  icon: string;
  /** song seconds: pen starts / drawing complete / erase starts (end) / gone */
  start: number;
  drawEnd: number;
  end: number;
  eraseSec: number;
  /** screen heights */
  size: number;
  alpha: number;
  /** a big decor moment (peak at silhouette scale): yields to camera / text big moves */
  big: boolean;
  blockIndex: number;
  /** drawn in the empty screen before the block (instrumental gap / breath) */
  inGap: boolean;
  /** seeded preferred side (−1 left, +1 right) and vertical offset (screen heights) */
  side: number;
  y: number;
  seed: number;
  /**
   * Package 2A: an instrumental moment (the window key, src/layers/cover/moments.ts): the emblem
   * large in the empty screen, redrawn on the beat. Shown only while that moment is live.
   */
  moment?: number;
}

export interface EmblemSchedule {
  choice: EmblemChoice | null;
  appearances: EmblemAppearance[];
}

export interface EmblemOptions {
  concepts?: ConceptLookup;
  /** debug `&emblem=`: a concept id / icon id, or 'off' */
  force?: string | null;
  /** big text entrances (they use the block's big-move budget) */
  isBigEntrance?: (id: string) => boolean;
  arc?: SongArc;
  /**
   * Package 2A: the song's instrumental moments (any kind). Emblem moments become appearances;
   * an appearance planned for the empty screen before a block that holds a moment of another
   * kind waits for the block's first line instead (one designed thing at a time).
   */
  moments?: readonly EmblemMoment[];
  /** package 11B debug `&emblang=`: drawing | tape | quotes | list | light */
  language?: string | null;
}

/** What the emblem schedule needs of an instrumental moment (src/layers/cover/moments.ts Moment). */
export interface EmblemMoment {
  key: number;
  kind: string;
  stage: ArcStage;
  big: boolean;
  window: { start: number; end: number };
}

/** Moment sizes (screen heights): the emblem large in the empty screen; big at the peak. */
export const EMBLEM_MOMENT = { size: 0.36, bigSize: 0.56, alpha: 0.88, bigAlpha: 0.62, drawSec: 1.2, eraseSec: 0.6 };

/** The song's emblem concept (null: forced off) and its motif language. Pure. */
export function chooseEmblem(plan: Plan | null, opts: Pick<EmblemOptions, 'concepts' | 'force' | 'language'> = {}): EmblemChoice | null {
  const c = chooseEmblemConcept(plan, opts);
  return c && plan ? { ...c, language: emblemLanguage(plan, opts.language) } : c;
}

function chooseEmblemConcept(plan: Plan | null, opts: Pick<EmblemOptions, 'concepts' | 'force'> = {}): EmblemChoice | null {
  if (!plan) return null;
  const concepts = opts.concepts ?? defaultConcepts;
  const table = (id: string) => {
    const e = concepts.entry(id);
    return EMBLEM_STATES[id] ? id : e?.family && EMBLEM_STATES[e.family] ? e.family : '';
  };
  if (opts.force === 'off') return null;
  if (opts.force) {
    const e = concepts.entry(opts.force);
    if (e?.drawing && hasIcon(e.drawing)) return { conceptId: e.id, icon: e.drawing, table: table(e.id), source: 'forced', hits: 0 };
    if (hasIcon(opts.force)) return { conceptId: opts.force, icon: opts.force, table: EMBLEM_STATES[opts.force] ? opts.force : '', source: 'forced', hits: 0 };
  }
  // 1. the strongest motif: hits per concept family, then its most frequent drawable concept
  const fam = new Map<string, { n: number; first: number; prio: number; by: Map<string, number> }>();
  let pos = 0;
  for (const pl of plan.lines) {
    const words = plan.lyrics.lines[pl.lineIndex]?.words ?? [];
    if (!words.length) continue;
    concepts.matchLine(words.map((w) => w.text)).forEach((id) => {
      pos++;
      if (!id) return;
      const e = concepts.entry(id);
      if (!e || e.motif === false || e.punctuation) return;
      const f = e.family ?? e.id;
      const c = fam.get(f) ?? { n: 0, first: pos, prio: 0, by: new Map() };
      c.n++;
      c.prio = Math.max(c.prio, e.priority ?? 2);
      if (e.drawing && hasIcon(e.drawing)) c.by.set(id, (c.by.get(id) ?? 0) + 1);
      fam.set(f, c);
    });
  }
  // a cheerful lyric that keeps saying "die" does not get a skull as its emblem
  const lv = lyricValence(plan.lyrics.lines);
  const literal = (f: string) => conceptAgreement(concepts.entry(f), lv.valence * lv.weight) > 0.6;
  const ranked = [...fam.entries()]
    .filter(([f, c]) => literal(f) && c.by.size && (c.n >= 3 || (c.n >= 2 && c.prio >= 3)))
    .sort((a, b) => b[1].n * (1 + 0.15 * b[1].prio) - a[1].n * (1 + 0.15 * a[1].prio) || a[1].first - b[1].first);
  if (ranked.length) {
    const [family, c] = ranked[0];
    const best = [...c.by.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const e = concepts.entry(best)!;
    return { conceptId: best, icon: e.drawing!, table: EMBLEM_STATES[best] ? best : EMBLEM_STATES[family] ? family : '', source: 'motif', hits: c.n };
  }
  // 2. the thing the title names (package 12D)
  const titleImage = planTitleConcept(plan);
  const titled = titleImage && literal(titleImage) ? titleImage : null;
  const te = titled ? concepts.entry(titled) : undefined;
  if (te?.drawing && hasIcon(te.drawing)) return { conceptId: te.id, icon: te.drawing, table: table(te.id), source: 'title', hits: 1 };
  // 3. the hook line's concept (the most repeated line)
  const groups = new Map<number, number[]>();
  for (const pl of plan.lines) {
    if (!plan.lyrics.lines[pl.lineIndex]?.words.length || pl.groupId < 0) continue;
    const g = groups.get(pl.groupId) ?? [];
    g.push(pl.lineIndex);
    groups.set(pl.groupId, g);
  }
  const hooks = [...groups.values()].filter((g) => g.length >= 2).sort((a, b) => b.length - a.length || a[0] - b[0]);
  for (const g of hooks) {
    const id = plan.lines[g[0]].conceptId;
    const e = id ? concepts.entry(id) : undefined;
    if (e?.drawing && hasIcon(e.drawing)) return { conceptId: e.id, icon: e.drawing, table: table(e.id), source: 'hook', hits: g.length };
  }
  // 4. package 12D: a star sigil of the song's own (a drawn {n/k} star, as bands sign their sleeves)
  const sig = rng(mixSeed(plan.seed, 0xe3ba));
  if (SIGIL_FAMILIES.includes(plan.styleKit?.primary ?? 'cinematic') && sig() < SIGIL_CHANCE) {
    return { conceptId: 'sigil', icon: sigilId(sig()), table: '', source: 'kit', hits: 0 };
  }
  // 5. the edit family's symbol
  const kitId = KIT_EMBLEM[plan.styleKit?.primary ?? 'editorial'];
  const e = concepts.entry(kitId);
  if (e?.drawing && hasIcon(e.drawing)) return { conceptId: e.id, icon: e.drawing, table: table(e.id), source: 'kit', hits: 0 };
  return hasIcon('star') ? { conceptId: 'star', icon: 'star', table: 'sky', source: 'kit', hits: 0 } : null;
}

export function emblemStates(choice: Pick<EmblemChoice, 'table'>): StateTable {
  return EMBLEM_STATES[choice.table] ?? GENERIC_STATES;
}

export function emblemState(choice: Pick<EmblemChoice, 'table'>, stage: ArcStage, step = 0): EmblemState {
  const t = emblemStates(choice);
  return stage === 'build' ? t.build[Math.min(Math.max(0, step), t.build.length - 1)] : t[stage];
}

const textLinesOf = (plan: Plan) => plan.lines.filter((pl) => plan.lyrics.lines[pl.lineIndex]?.words.length).map((pl) => pl.lineIndex);

/**
 * The emblem's appearances over the song (ascending, never overlapping). Pure: plan + arc +
 * seed. At most one per block; the peak is the only big one.
 */
export function buildEmblemSchedule(plan: Plan | null, opts: EmblemOptions = {}): EmblemSchedule {
  const choice = chooseEmblem(plan, opts);
  if (!plan || !choice) return { choice, appearances: [] };
  const arc = opts.arc ?? songArc(plan);
  const isBig = opts.isBigEntrance ?? (() => false);
  const lyr = plan.lyrics.lines;
  const text = textLinesOf(plan);
  if (!text.length) return { choice, appearances: [] };
  const textBlocks = arc.blocks.filter((b) => !b.instrumental && b.textLines.length);
  const r0 = rng(mixSeed(plan.seed, 0xe3b1));
  const homeSide = r0() < 0.5 ? -1 : 1;
  const homeY = (r0() - 0.5) * 0.14;

  // which blocks get the image
  const picked: ArcBlock[] = [];
  let firstOpen = true;
  for (const b of textBlocks) {
    if (b.stage === 'open') { if (firstOpen) picked.push(b); firstOpen = false; continue; }
    if (b.stage === 'build') {
      if (b.section === 'chorus' || (!arc.hasChorus && b.step % 2 === 1)) picked.push(b);
      continue;
    }
    if (b.stage === 'break' || b.stage === 'peak') { picked.push(b); continue; }
  }
  const resolveBlocks = textBlocks.filter((b) => b.stage === 'resolve');

  const sungEnd = (i: number) => lineSungEnd(lyr[i]);
  const prevSungEnd = (lineIndex: number) => {
    const k = text.indexOf(lineIndex);
    return k > 0 ? sungEnd(text[k - 1]) : 0;
  };
  const out: EmblemAppearance[] = [];
  const add = (b: ArcBlock, stage: ArcStage, start: number, end: number, inGap: boolean) => {
    const look = EMBLEM_LOOK[stage];
    const state = emblemState(choice, stage, b.step);
    let size = look.size;
    let alpha = look.alpha;
    let big = false;
    if (stage === 'build') size = Math.min(EMBLEM_BUILD_MAX, look.size + EMBLEM_BUILD_STEP * b.step);
    if (stage === 'peak') {
      // a big decor moment: only where unlocked and the block's budget has room after the text's big moves
      const pls = b.textLines.map((i) => plan.lines[i]);
      const textBig = pls.filter((pl) => isBig(pl.heroEntrance.id) || pl.transitionIn?.big).length;
      const first = plan.lines[b.textLines[0]];
      big = b.unlocks.has('emblemBig') && BIG_MOVE_BUDGET[b.section as SectionKind] - textBig >= 1 && first.cameraMode !== 'journey';
      if (!big) { size = EMBLEM_PEAK_SMALL; alpha = 0.8; }
    }
    alpha *= state.dim ?? 1;
    const r = rng(mixSeed(plan.seed, 0xe3b2, b.blockIndex, stage.length));
    // the resolve returns to the open's side and height (callback); the others alternate a little
    const side = stage === 'resolve' || stage === 'open' ? homeSide : r() < 0.7 ? homeSide : -homeSide;
    const y = stage === 'resolve' || stage === 'open' ? homeY : (r() - 0.5) * 0.16;
    const drawSec = Math.min(look.drawSec, Math.max(0.4, 0.5 * (end - start)));
    out.push({
      index: out.length, stage, state, icon: state.icon && hasIcon(state.icon) ? state.icon : choice.icon,
      start, drawEnd: start + drawSec, end, eraseSec: Math.min(look.eraseSec, Math.max(0.3, 0.45 * (end - start))),
      size, alpha, big, blockIndex: b.blockIndex, inGap, side, y, seed: mixSeed(plan.seed, 0xe3b3, b.blockIndex),
    });
  };

  const moments = opts.moments ?? [];
  const inMoment = (a: number, b: number) => moments.some((m) => a < m.window.end && b > m.window.start);
  for (const b of picked) {
    const first = b.textLines[0];
    const line = lyr[first];
    const gapFrom = prevSungEnd(first) + (first === text[0] ? 0.3 : 0.8);
    // the empty screen before the block holds an instrumental moment: the emblem waits for the line
    const gap = inMoment(gapFrom, line.start) ? 0 : line.start - gapFrom;
    const lineDur = Math.max(1, sungEnd(first) - line.start);
    const hold = b.stage === 'peak'
      ? Math.max(lineDur, (b.textLines[1] !== undefined ? sungEnd(b.textLines[1]) : sungEnd(first)) - line.start)
      : Math.min(lineDur * 1.2, 6);
    if (gap >= GAP_MIN_SEC) {
      const start = Math.max(gapFrom, line.start - Math.min(gap, 4));
      add(b, b.stage, start, line.start + Math.min(hold, b.stage === 'peak' ? 12 : 3.5), true);
    } else {
      const start = line.start + 0.2;
      add(b, b.stage, start, start + Math.max(3, Math.min(b.stage === 'peak' ? 12 : 6, hold)), false);
    }
  }

  // the resolve: the tail after the last line (empty screen), else the last resolve block, else the last line
  const lastText = text[text.length - 1];
  const lastPlanEnd = Math.max(...plan.lines.map((pl) => lyr[pl.lineIndex]?.end ?? 0));
  const tailFrom = sungEnd(lastText) + 0.8;
  const lastBlock = arc.at(lastText);
  const resolveHost: ArcBlock = resolveBlocks[resolveBlocks.length - 1]
    ?? { ...lastBlock, stage: 'resolve' as const };
  if (lastPlanEnd - tailFrom >= TAIL_MIN_SEC) {
    add(resolveHost, 'resolve', tailFrom, Math.min(lastPlanEnd - 0.2, tailFrom + 6), true);
  } else if (resolveBlocks.length) {
    const b = resolveBlocks[resolveBlocks.length - 1];
    const l = b.textLines[b.textLines.length - 1];
    const start = lyr[l].start + 0.2;
    add(b, 'resolve', start, Math.max(start + 3, Math.min(lyr[l].end, start + 7)), false);
  }

  // Package 2A: emblem moments in instrumental windows (large, redrawn on the beat)
  for (const m of moments) {
    if (m.kind !== 'emblem') continue;
    const block = arc.atTime(m.window.start);
    const state = emblemState(choice, m.stage, m.stage === 'build' ? block.step + 1 : 0);
    const r = rng(mixSeed(plan.seed, 0xe3b4, m.key));
    const len = m.window.end - m.window.start;
    out.push({
      index: out.length, stage: m.stage, state, icon: state.icon && hasIcon(state.icon) ? state.icon : choice.icon,
      start: m.window.start, drawEnd: m.window.start + Math.min(EMBLEM_MOMENT.drawSec, 0.4 * len), end: m.window.end,
      eraseSec: Math.min(EMBLEM_MOMENT.eraseSec, 0.3 * len),
      size: m.big ? EMBLEM_MOMENT.bigSize : EMBLEM_MOMENT.size, alpha: (m.big ? EMBLEM_MOMENT.bigAlpha : EMBLEM_MOMENT.alpha) * (state.dim ?? 1),
      big: m.big, blockIndex: block.blockIndex, inGap: true, side: r() < 0.5 ? -1 : 1, y: (r() - 0.5) * 0.06,
      seed: mixSeed(plan.seed, 0xe3b5, m.key), moment: m.key,
    });
  }

  // never overlapping, never empty
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i + 1 < out.length; i++) {
    const next = out[i + 1];
    if (out[i].end > next.start - 0.2) {
      out[i].end = Math.max(out[i].start + 0.8, next.start - 0.2);
      out[i].drawEnd = Math.min(out[i].drawEnd, out[i].start + 0.5 * (out[i].end - out[i].start));
      out[i].eraseSec = Math.min(out[i].eraseSec, 0.4 * (out[i].end - out[i].start));
    }
  }
  const appearances = out.filter((a, i) => a.end > a.start && (i === 0 || a.start >= out[i - 1].end));
  appearances.forEach((a, i) => { a.index = i; });
  return { choice, appearances };
}

/** Appearance on screen at song time t (start ≤ t < end), or null. */
export function emblemAt(s: EmblemSchedule, t: number): EmblemAppearance | null {
  for (const a of s.appearances) if (t >= a.start && t < a.end) return a;
  return null;
}

/** Blocks that hold a big emblem moment (the decor schedule skips its own big decor there). */
export function bigEmblemBlocks(s: EmblemSchedule): Set<number> {
  return new Set(s.appearances.filter((a) => a.big && a.moment === undefined).map((a) => a.blockIndex));
}

// ---- geometry: the state ops on any icon (icon units, 24 = box, centred, y up) ---------------

/** small seeded PRNG (mulberry32) */
function prng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gen = rough.generator();

function bounds(polys: readonly Polyline[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const [x, y] of p) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return Number.isFinite(b[0]) ? b : [-10, -10, 10, 10];
}

/** hachure fill inside the icon's (closed) shapes, Rough.js, centred / y up like roughIcon */
export function hatchIcon(icon: string, seed: number, roughness: number, gap = 2.3): Polyline[] {
  const h = ICON_BOX / 2;
  const opts: Options = {
    seed: seed || 1, roughness: 0.8 * roughness, fill: '#000', fillStyle: 'hachure', hachureGap: gap, hachureAngle: -41,
    stroke: 'none', fillWeight: 1, maxRandomnessOffset: 0.25, disableMultiStroke: true,
  };
  const polys: Polyline[] = [];
  for (const d of iconPaths(icon)) {
    const drawable = gen.path(d, opts);
    const sets = drawable.sets.filter((s) => s.type === 'fillSketch').map((s) => ({ ...s, type: 'path' }));
    polys.push(...opsToPolylines(sets as Parameters<typeof opsToPolylines>[0]));
  }
  return polys.map((p) => p.map(([x, y]): Pt => [x - h, h - y]));
}

/** Cut polylines where they cross x = cx (inserting the crossing point on both sides). */
function cutAtX(polys: readonly Polyline[], cx: number): { left: Polyline[]; right: Polyline[] } {
  const left: Polyline[] = [];
  const right: Polyline[] = [];
  for (const p of polys) {
    let cur: Polyline = [p[0]];
    let side = p[0][0] < cx ? -1 : 1;
    for (let i = 1; i < p.length; i++) {
      const s = p[i][0] < cx ? -1 : 1;
      if (s !== side) {
        const [x0, y0] = p[i - 1], [x1, y1] = p[i];
        const t = (cx - x0) / (x1 - x0 || 1e-9);
        const m: Pt = [cx, y0 + (y1 - y0) * t];
        cur.push(m);
        (side < 0 ? left : right).push(cur);
        cur = [m];
        side = s;
      }
      cur.push(p[i]);
    }
    (side < 0 ? left : right).push(cur);
  }
  const ok = (q: Polyline) => q.length >= 2;
  return { left: left.filter(ok), right: right.filter(ok) };
}

const xform = (p: Polyline, dx: number, dy: number, rot: number, cx = 0, cy = 0): Polyline => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return p.map(([x, y]): Pt => [cx + (x - cx) * c - (y - cy) * s + dx, cy + (x - cx) * s + (y - cy) * c + dy]);
};

/** chop polylines into pieces of about `len` icon units */
function chop(polys: readonly Polyline[], len: number): Polyline[] {
  const out: Polyline[] = [];
  for (const p of polys) {
    let cur: Polyline = [p[0]];
    let acc = 0;
    for (let i = 1; i < p.length; i++) {
      acc += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      cur.push(p[i]);
      if (acc >= len) { out.push(cur); cur = [p[i]]; acc = 0; }
    }
    if (cur.length >= 2) out.push(cur);
  }
  return out;
}

/**
 * Strokes of an emblem state, in drawing order (the first variant's boil seed = `variant` 0).
 * Geometry choices (gaps, pieces, crack) come from `seed`, only the hand wobble from `variant`,
 * so the boil variants of one state are the same drawing redrawn.
 */
export function emblemPolys(icon: string, ops: readonly EmblemOp[], seed: number, roughness = 1, variant = 0): Polyline[] {
  const vs = mixSeed(seed, 0x51, variant);
  const outline = roughIcon(icon, vs, roughness);
  const [bx0, by0, bx1, by1] = bounds(outline);
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  const rad = Math.max(bx1 - bx0, by1 - by0) / 2;
  const out: Polyline[] = [];
  const has = (o: EmblemOp) => ops.includes(o);
  const geo = prng(mixSeed(seed, 0x52));
  // scatter / erase pick pieces of ONE drawing (the base variant), so the boil only wobbles them
  const wob = prng(vs);
  const jitter = (p: Polyline): Polyline => (variant === 0 ? p : p.map(([x, y]): Pt => [x + (wob() - 0.5) * 0.03 * rad, y + (wob() - 0.5) * 0.03 * rad]));
  const base = () => (variant === 0 ? outline : roughIcon(icon, mixSeed(seed, 0x51, 0), roughness));
  if (has('crack')) {
    // the image split in two along a jagged crack: halves pushed apart and tilted, the crack drawn
    const { left, right } = cutAtX(outline, cx);
    const gap = 0.07 * rad;
    out.push(...left.map((p) => xform(p, -gap, -0.02 * rad, 0.05, cx, by0)));
    out.push(...right.map((p) => xform(p, gap, 0.02 * rad, -0.05, cx, by0)));
    const pts: Pt[] = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([cx + (i % 2 === 0 ? -1 : 1) * 0.09 * rad * (0.6 + 0.8 * geo()), by1 - 0.05 * rad - t * (by1 - by0 - 0.1 * rad)]);
    }
    out.push(...opsToPolylines(gen.linearPath(pts, { seed: vs || 1, roughness: 0.6 * roughness, disableMultiStroke: true, maxRandomnessOffset: 0.2 }).sets as Parameters<typeof opsToPolylines>[0]));
  } else if (has('scatter')) {
    // chopped into pieces drifting outwards from the centre (embers, debris); a third are gone
    for (const piece of chop(base(), 0.32 * rad)) {
      const keep = geo();
      const dir = geo() * Math.PI * 2;
      const push = 0.22 + 0.45 * geo();
      const rot = (geo() - 0.5) * 0.9;
      if (keep < 0.33) continue;
      const [px, py] = piece[Math.floor(piece.length / 2)];
      const ax = px - cx, ay = py - cy;
      const al = Math.hypot(ax, ay) || 1;
      const ox = (ax / al) * push * rad + Math.cos(dir) * 0.05 * rad;
      const oy = (ay / al) * push * rad + Math.sin(dir) * 0.05 * rad + 0.25 * rad * push; // embers rise a little
      out.push(jitter(xform(piece, ox, oy, rot, px, py)));
    }
  } else if (has('erase')) {
    // seeded gaps along the strokes: the image gutters / dims (about 45 % gone)
    for (const piece of chop(base(), 0.22 * rad)) if (geo() > 0.45) out.push(jitter(piece));
  } else if (has('outline')) {
    out.push(...outline);
  }
  if (has('double')) {
    // a second pass, a little bigger and turned, like a hand going over the drawing again
    const second = roughIcon(icon, mixSeed(vs, 0x53), roughness * 1.1);
    out.push(...second.map((p) => xform(p, 0.03 * rad, -0.02 * rad, 0.04, cx, cy).map(([x, y]): Pt => [cx + (x - cx) * 1.045, cy + (y - cy) * 1.045])));
  }
  if (has('hatch')) out.push(...hatchIcon(icon, mixSeed(vs, 0x54), roughness));
  if (has('rays')) {
    const n = 8 + Math.floor(geo() * 4);
    const a0 = geo() * Math.PI;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const r1 = rad * (1.22 + 0.08 * geo()), r2 = rad * (1.42 + 0.14 * geo());
      const p: Pt[] = [[cx + Math.cos(a) * r1, cy + Math.sin(a) * r1], [cx + Math.cos(a) * r2, cy + Math.sin(a) * r2]];
      out.push(...opsToPolylines(gen.line(p[0][0], p[0][1], p[1][0], p[1][1], { seed: (vs + i) || 1, roughness: 0.6 * roughness, disableMultiStroke: true, maxRandomnessOffset: 0.15 }).sets as Parameters<typeof opsToPolylines>[0]));
    }
  }
  return out.filter((p) => p.length >= 2);
}

/** Bounds (icon units) of a state's strokes — for placement (rays / double reach past the icon). */
export function emblemExtent(polys: readonly Polyline[]): number {
  const [x0, y0, x1, y1] = bounds(polys);
  return Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)) * 2;
}

/**
 * Package 11B: the motif language's additions around a state's strokes (icon units, centred, y up):
 * `quotes` → straight quotation marks either side (drawn with the same pen, after the image);
 * `tape` → two strips across the top corners (wide bands, tape texture — emblemItem draws them).
 */
export function emblemLanguageMarks(language: EmblemLanguage | undefined, polys: readonly Polyline[], seed: number, variant = 0, full: readonly Polyline[] = polys): { strokes: Polyline[]; tape: Polyline[]; tapeWidth: number } {
  const [x0, y0, x1, y1] = bounds(polys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const rad = Math.max(x1 - x0, y1 - y0) / 2;
  const geo = prng(mixSeed(seed, 0x5a));
  const wob = prng(mixSeed(seed, 0x5b, variant));
  const j = () => (wob() - 0.5) * 0.025 * rad;
  if (language === 'quotes') {
    const tick = 0.42 * rad, sp = 0.16 * rad, top = cy + 0.95 * rad;
    const ticks = (xs: number): Polyline[] => [0, 1].map((k) => [[xs + k * sp + 0.05 * rad + j(), top + j()], [xs + k * sp + j(), top - tick + j()]]);
    return { strokes: [...ticks(cx - 1.32 * rad - sp), ...ticks(cx + 1.32 * rad)], tape: [], tapeWidth: 0 };
  }
  if (language === 'list') {
    // the whole sheet replaces the image (emblemItem): every sign the same plain outline with its own small
    // wobble (hatching turns to mush this small); only the marked one carries the state's own look
    const sp = 2.42 * rad;
    const again = Math.floor(geo() * 9);
    const strokes: Polyline[] = [];
    for (let i = 0; i < 9; i++) {
      const ox = ((i % 3) - 1) * sp + (geo() - 0.5) * 0.12 * rad, oy = (1 - Math.floor(i / 3)) * sp + (geo() - 0.5) * 0.12 * rad;
      const rot = (geo() - 0.5) * 0.12;
      const put = (dx: number, src = polys) => strokes.push(...src.map((p) => xform(p, ox + dx + j() * 2, oy + j() * 2, rot, cx, cy)));
      put(0, i === again ? full : polys);
      if (i === again) { put(0.05 * rad); put(-0.05 * rad); }
    }
    return { strokes, tape: [], tapeWidth: 0 };
  }
  if (language === 'tape') {
    const L = 0.95 * rad;
    const strip = (sx: number): Polyline => {
      // the strip holds the paper where the image really is: its furthest point towards that corner
      let px = cx + sx * 0.78 * rad, py = cy + 0.8 * rad, best = -Infinity;
      for (const [x, y] of polys.flat()) if (sx * (x - cx) > 0.28 * rad) { const d = sx * (x - cx) * 0.8 + (y - cy); if (d > best) { best = d; px = x; py = y; } }
      px += sx * 0.06 * rad; py += 0.04 * rad;
      const a = Math.atan2(-sx, 1) + (geo() - 0.5) * 0.35;
      const dx = (Math.cos(a) * L) / 2, dy = (Math.sin(a) * L) / 2;
      return [[px - dx + j(), py - dy + j()], [px + dx + j(), py + dy + j()]];
    };
    return { strokes: [], tape: [strip(-1), strip(1)], tapeWidth: 0.3 * rad };
  }
  return { strokes: [], tape: [], tapeWidth: 0 };
}
