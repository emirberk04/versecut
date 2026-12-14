// Choreography across lines (package 12A, docs/genisletme-hareket.md §5 + T2, T4, T5, T11, T13).
// Decisions that need more than one line, each rare and deliberate, each from its own hash
// stream (the rest of the plan does not move). Pure.
//
//   findMatch       the word two neighbouring lines share (match-cut)
//   similarLines    two lines set alike enough for a split-flap board (flap-swap)
//   planDocks       accumulate-then-clear: ≤ 4 sung lines pile up in a column before a chorus and
//                   are gone in one cut on its first beat; editorial / raw, the first two choruses
//   planPosterHold  the last line of the last chorus stands still for two beats, if there is room
//   planIntertitles a word on a bare card in the breath before a section; editorial / cinematic
//   applyTitleDrop  the line that first sings the song's name is set like the title card
import type { LyricLine, MotionChoice, MotionOption, Plan, PlanLine, TransitionChoice } from '../core/types';
import { lineSungEnd, mixSeed } from './PlanBuilder';
import { titleDropOf } from '../director/moments';
import { pickTitleCard } from '../layers/text/titleCard/card';
import type { ConceptLookup } from './concepts';
import { rng } from './seed';
import { isStopword, normalizeWord } from './stopwords';
import type { StyleFamily, StyleKit } from './styleKit';

export const CHOREO = {
  /** chance by how the kit relates to the families: primary / secondary / neither */
  dock: { families: ['editorial', 'raw'] as StyleFamily[], chance: [0.75, 0.3, 0], min: 3, max: 4, maxWords: 8, perSong: 2 },
  intertitle: { families: ['editorial', 'cinematic'] as StyleFamily[], chance: [0.7, 0.25, 0], perSong: 3, gap: [1.7, 6] as [number, number], maxChars: 18 },
  posterHold: { families: ['editorial', 'cinematic', 'raw', 'neon', 'dreamy'] as StyleFamily[], chance: [0.75, 0.6, 0.3], beats: 2.5, needBeats: 4.5 },
};

function kitChance(kit: StyleKit | null | undefined, c: { families: StyleFamily[]; chance: number[] }): number {
  if (!kit) return 0;
  return c.families.includes(kit.primary) ? c.chance[0] : c.families.includes(kit.secondary) ? c.chance[1] : c.chance[2];
}

/** the in-line's shared word must be sung within this many seconds of the line's start */
const MATCH_WITHIN_SEC = 2.5;

/**
 * The object two lines share: the same content word, else two words of one concept. Null for
 * identical lines (nothing would be cut) and when nothing is shared. `exact`: the same word.
 */
export function findMatch(prev: LyricLine, line: LyricLine, concepts: ConceptLookup): { pair: [number, number]; exact: boolean } | null {
  const norm = (l: LyricLine) => l.words.map((w) => normalizeWord(w.text));
  const a = norm(prev), b = norm(line);
  if (!a.length || !b.length || a.join(' ') === b.join(' ')) return null;
  const t0 = line.words[0].start;
  const ok = (j: number) => line.words[j].start - t0 <= MATCH_WITHIN_SEC;
  const content = (w: string) => w.length >= 3 && !isStopword(w);
  let best: { pair: [number, number]; exact: boolean } | null = null;
  let score = 0;
  const ca = concepts.matchLine(prev.words.map((w) => w.text));
  const cb = concepts.matchLine(line.words.map((w) => w.text));
  for (let i = 0; i < a.length; i++) {
    if (!content(a[i])) continue;
    for (let j = 0; j < b.length; j++) {
      if (!content(b[j]) || !ok(j)) continue;
      const exact = a[i] === b[j];
      const kin = !exact && ca[i] !== null && ca[i] === cb[j];
      if (!exact && !kin) continue;
      // the longest word wins, a late word of the old line (still in the eye) over an early one
      const s = (exact ? 100 : 10) + Math.min(a[i].length, 10) + i / a.length;
      if (s > score) { score = s; best = { pair: [i, j], exact }; }
    }
  }
  return best;
}

/** Letters fall on letters: nearly the same number of words, length within ±30 %. */
export function similarLines(a: LyricLine, b: LyricLine): boolean {
  const la = a.words.reduce((s, w) => s + w.text.length, 0);
  const lb = b.words.reduce((s, w) => s + w.text.length, 0);
  return la > 0 && Math.abs(a.words.length - b.words.length) <= 1 && Math.abs(la - lb) <= 0.3 * Math.max(la, lb);
}

const textOf = (lines: readonly LyricLine[]) => lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);

/** layouts that leave the screen or turn it: not next to a column */
const DOCK_LAYOUT = 'diagonal-stair';

const DOCK_FITS: ReadonlySet<string> = new Set([DOCK_LAYOUT]);

/** Accumulate-then-clear. Mutates the lines it takes over (static, plain entrances kept, column rows). */
export function planDocks(
  plan: Plan, layouts: readonly MotionOption[], transitions: readonly MotionOption[], force = false,
): void {
  const D = CHOREO.dock;
  const opt = transitions.find((t) => t.id === 'stack-to-poster');
  if (!opt) return;
  const { lines } = plan.lyrics;
  const text = textOf(lines);
  // one compact composition with even word sizes: small in the column, the others fall apart
  const fits = (id: string) => DOCK_FITS.has(id) && layouts.some((l) => l.id === id);
  const chance = force ? 1 : kitChance(plan.styleKit, D);
  let used = 0;
  let choruses = 0;
  for (let k = 1; k < text.length && used < D.perSong && choruses < 2; k++) {
    const entry = plan.lines[text[k]];
    const before = plan.lines[text[k - 1]];
    if (entry.section !== 'chorus' || before.blockIndex === entry.blockIndex) continue;
    choruses++;
    if (before.section !== 'verse' || rng(mixSeed(plan.seed, 0xd0c, k))() >= chance) continue;
    const group: number[] = [];
    for (let j = k - 1; j >= 0 && group.length < D.max; j--) {
      const pl = plan.lines[text[j]];
      const l = lines[text[j]];
      if (pl.blockIndex !== before.blockIndex || pl.signature || l.words.length > D.maxWords) break;
      // the pile is built in one breath: no long silence inside it
      const nx = lines[text[j + 1]];
      if (j < k - 1 && nx.words[0].start - lineSungEnd(l) > 2) break;
      group.unshift(text[j]);
    }
    if (group.length < D.min) continue;
    used++;
    group.forEach((idx, row) => {
      const pl = plan.lines[idx];
      pl.dock = { row: row < group.length - 1 ? row : null, until: text[k] };
      pl.cameraMode = 'static';
      if (!fits(pl.layoutId)) pl.layoutId = DOCK_LAYOUT;
      if (row > 0) pl.transitionIn = dockChoice(opt);
    });
    // the chorus opens with a cut: the column and everything else is gone on its first word
    entry.transitionIn = undefined;
  }
}

function dockChoice(o: MotionOption): TransitionChoice {
  const m = o.meta;
  return {
    id: o.id, durationBeats: (m as { durationBeats?: number }).durationBeats ?? 1, direction: m.directions?.[0] ?? 'left', big: false,
    ...(m.transition ?? { lead: 0.98 }),
  };
}

/** Poster hold: the last line of the last chorus, when the song leaves it room. */
export function planPosterHold(plan: Plan, assumedBeat: number): void {
  const H = CHOREO.posterHold;
  const { lines } = plan.lyrics;
  const text = textOf(lines);
  let at = -1;
  for (let k = 0; k < text.length; k++) if (plan.lines[text[k]].flags.isLastChorus) at = k;
  if (at < 0 || rng(mixSeed(plan.seed, 0x905))() >= kitChance(plan.styleKit, H)) return;
  const i = text[at];
  const next = at + 1 < text.length ? lines[text[at + 1]] : null;
  const room = (next ? next.words[0].start : Infinity) - lineSungEnd(lines[i]);
  if (room < H.needBeats * assumedBeat) return;
  plan.lines[i].posterHold = H.beats;
}

/** Word cards before sections (the hook's words: the film names what it is about). */
export function planIntertitles(plan: Plan, force = false): void {
  const I = CHOREO.intertitle;
  const hook = plan.hook;
  if (!hook) return;
  const { lines } = plan.lyrics;
  const src = hook.lineIndices[0];
  const keys = plan.lines[src]?.signature?.keyWords ?? [plan.lines[src]?.heroWordIndex ?? 0];
  const word = keys.map((i) => (lines[src].words[i]?.text ?? '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean).join(' ');
  if (!word || word.length > I.maxChars) return;
  const text = textOf(lines);
  const dropAt = titleDropOf(plan)?.lineIndex ?? -1;
  const chance = force ? 1 : kitChance(plan.styleKit, I);
  const out: NonNullable<Plan['intertitles']> = [];
  for (let k = 1; k < text.length && out.length < I.perSong; k++) {
    const pl = plan.lines[text[k]];
    const prev = plan.lines[text[k - 1]];
    if (pl.blockIndex === prev.blockIndex) continue;
    // never right before the name is sung for the first time: the card would spoil the drop
    if (!force && (pl.lineIndex === dropAt || (pl.section !== 'chorus' && pl.section !== 'bridge'))) continue;
    if (pl.transitionIn?.acrossBreath || prev.dock) continue;
    const gap = lines[text[k]].words[0].start - lineSungEnd(lines[text[k - 1]]);
    if (gap < I.gap[0] || (gap > I.gap[1] && !force)) continue;
    if (rng(mixSeed(plan.seed, 0x1c7, k))() >= chance) continue;
    out.push({ lineIndex: text[k], text: word });
  }
  if (out.length) plan.intertitles = out;
}

/** how the title words come in, by card variant (docs: the card's own behaviour, as an entrance) */
const DROP_ENTRANCE: Record<string, [word: string, title: string]> = {
  restraint: ['expose', 'expose'],
  'stack-snap': ['cut-on', 'cut-on'],
  'hard-cut': ['cut-on', 'cut-on'],
  'soft-focus': ['blur-in', 'blur-in'],
  ruled: ['mask-up', 'mask-up'],
  'wide-mono': ['expose', 'expose'],
};

/** Set the title-drop line like the title card. `forced`: `&titlecard=` variant ('off': no card, no drop). */
export function applyTitleDrop(plan: Plan, entrances: readonly MotionOption[], forced?: string): void {
  const drop = titleDropOf(plan);
  if (!drop || forced === 'off') return;
  const pl: PlanLine | undefined = plan.lines[drop.lineIndex];
  if (!pl) return;
  const picked = pickTitleCard(plan.styleKit, rng(mixSeed(plan.seed, 0x7c1)));
  const variant = forced && DROP_ENTRANCE[forced] ? forced : picked.id;
  const keyWords: number[] = [];
  for (let i = drop.wordIndex; i <= drop.toWordIndex; i++) keyWords.push(i);
  pl.titleDrop = { variant, keyWords };
  pl.layoutId = `title-${variant}`;
  pl.cameraMode = 'static';
  const [w, t] = DROP_ENTRANCE[variant];
  const set = (c: MotionChoice, id: string): MotionChoice => (entrances.some((e) => e.id === id) ? { ...c, id, direction: 'up' } : c);
  pl.entrance = set(pl.entrance, w);
  pl.heroEntrance = set(pl.heroEntrance, t);
  // the name comes out of a clean cut (or a blackout beat, src/director/moments.ts)
  pl.transitionIn = undefined;
}
