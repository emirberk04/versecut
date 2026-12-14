// Hook signature (package 1B) — the song's hook line is designed ONCE, like a logo lockup, and
// returns with that same signature every time it is sung (official lyric videos, film titles:
// the title is a designed object, not one more line of running text).
//
//   1. findHook(): the hook is the repeat group (LyricLine.groupId) that carries the song title
//      (full title in order > every content word of the title > a title word inside a chorus),
//      else the most repeated chorus line, else a line repeated ≥ 3 times. Only groups that come
//      back (≥ 2 occurrences) qualify: a signature that is seen once is not a signature.
//   2. keyWordsOf(): the words of a hook line that form the "logotype" — the title words as
//      sung (a contiguous run, ≤ KEY_MAX words), else the line's hero.
//   3. pickSignature(): one of a few signature compositions (SIGNATURES), weighted by the
//      song's style kit (familyAffinity²) and seeded — the same song always gets the same one.
//   4. applySignature(): every occurrence of the hook group gets the signature's layout (a
//      `sig-*` layout of src/layers/text/signatures), its fixed entrances and a hero inside the
//      key words; camera mode / transitions / intensity keep varying per occurrence ("familiar
//      but different", CLAUDE.md §4; the last chorus is still the most intense).
//
// Pure, no three.js: the layouts live in src/layers/text/signatures under the same ids
// (a test checks both lists match).
import type { LyricLine, MotionDirection, PlanLine } from '../core/types';
import { familyAffinity, type StyleFamily, type StyleKit } from './styleKit';
import { isStopword, normalizeWord } from './stopwords';

export interface SignatureSpec {
  /** layout id (src/layers/text/signatures), also the debug id (`&hooksig=`) */
  id: string;
  label: string;
  families: StyleFamily[];
  /** fixed entrance of the non-key words / of the hero (ids of src/layers/text/entrances) */
  entrance: string;
  heroEntrance: string;
  direction: MotionDirection;
  heroDirection: MotionDirection;
  /** camera modes the composition is built for (journey lines fall back to the first that fits) */
  cameraModes: ('static' | 'track')[];
}

/**
 * The signature compositions (references: Saul Bass / Pablo Ferro title lockups, Elastic and
 * Imaginary Forces main titles, studio lyric videos that set the hook as a logotype).
 * Entrances are never "big" (the hook keeps its budget for the camera / transitions).
 */
export const SIGNATURES: readonly SignatureSpec[] = [
  // poster lockup: the title words justified into one block, the rest of the line as small
  // justified rows above / below it (Bass "Vertigo" / Ferro "Dr. Strangelove" credits)
  { id: 'sig-lockup', label: 'Logo bloğu', families: ['kinetic', 'raw', 'editorial'], entrance: 'mask-up', heroEntrance: 'zoom-punch', direction: 'up', heroDirection: 'in', cameraModes: ['static', 'track'] },
  // marquee: the title on one wide row, the rest small and tracked out above / below it,
  // centred (film title card; Imaginary Forces' restraint)
  { id: 'sig-marquee', label: 'Marki', families: ['cinematic', 'neon'], entrance: 'tracking-in', heroEntrance: 'from-afar', direction: 'in', heroDirection: 'in', cameraModes: ['static', 'track'] },
  // tucked: the run-in words tucked into the title's top-left corner, the rest hanging from its
  // bottom-right — a diagonal read through one hard block (Kyle Cooper / Elastic)
  { id: 'sig-tucked', label: 'Köşe kilidi', families: ['raw', 'kinetic', 'editorial'], entrance: 'slide-blur', heroEntrance: 'slice-in', direction: 'left', heroDirection: 'right', cameraModes: ['static', 'track'] },
  // cascade: the line steps down in indented rows, the title words large inside it
  // (editorial / dreamy title pages; a quiet, typeset lockup)
  { id: 'sig-cascade', label: 'Basamak', families: ['dreamy', 'editorial', 'cinematic'], entrance: 'blur-in', heroEntrance: 'letter-rise', direction: 'in', heroDirection: 'up', cameraModes: ['static', 'track'] },
];

/** a key run is at most this many words (longer titles keep their content words) */
export const KEY_MAX = 4;
/** the hero of a hook line is pinned to a key word: this much above any live bonus */
export const HOOK_HERO_BONUS = 10;

export type HookReason = 'title' | 'chorus' | 'repeat';

export interface HookInfo {
  groupId: number;
  reason: HookReason;
  /** indices into the lyrics lines of every occurrence */
  lineIndices: number[];
  /** title match strength (3 full title in order, 2 every content word, 1 one title word, 0 none) */
  tier: number;
}

/** "Do I Wanna Know? (Remastered) - Live" → ['do', 'i', 'wanna', 'know'] */
export function titleTokens(title: string | null | undefined): string[] {
  if (!title) return [];
  const t = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .split(/\s[-–—]\s/)[0]
    .replace(/\b(feat|ft|featuring)\.?\s.*$/i, ' ');
  return t.split(/\s+/).map(normalizeWord).filter(Boolean);
}

/** title words that carry meaning (not stopwords, ≥ 2 letters) */
export function titleContent(tokens: readonly string[]): string[] {
  return tokens.filter((t) => t.length >= 2 && !isStopword(t));
}

function indexOfRun(hay: readonly string[], needle: readonly string[]): number {
  if (!needle.length || needle.length > hay.length) return -1;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    return i;
  }
  return -1;
}

/** How strongly a line carries the title (see HookInfo.tier). */
export function titleTier(words: readonly string[], tokens: readonly string[]): number {
  if (!tokens.length) return 0;
  if (indexOfRun(words, tokens) >= 0) return 3;
  const content = titleContent(tokens);
  if (!content.length) return 0;
  if (content.every((c) => words.includes(c))) return 2;
  if (content.some((c) => c.length >= 3 && words.includes(c))) return 1;
  return 0;
}

/** The song's hook group, or null (no line comes back). Deterministic. */
export function findHook(lines: readonly LyricLine[], title?: string | null): HookInfo | null {
  const tokens = titleTokens(title);
  const groups = new Map<number, { idx: number[]; chorus: number; words: string[] }>();
  lines.forEach((l, i) => {
    if (l.groupId < 0 || l.words.length === 0) return;
    let g = groups.get(l.groupId);
    if (!g) { g = { idx: [], chorus: 0, words: l.words.map((w) => normalizeWord(w.text)).filter(Boolean) }; groups.set(l.groupId, g); }
    g.idx.push(i);
    if (l.section === 'chorus') g.chorus++;
  });
  const better = (a: { n: number; chorus: number; first: number }, b: { n: number; chorus: number; first: number }) =>
    a.n !== b.n ? a.n > b.n : (a.chorus > 0) !== (b.chorus > 0) ? a.chorus > 0 : a.first < b.first;

  // 1. the title
  let best: { id: number; tier: number; n: number; chorus: number; first: number } | null = null;
  for (const [id, g] of groups) {
    if (g.idx.length < 2) continue;
    let tier = titleTier(g.words, tokens);
    // one title word on its own is only the hook when the line is part of the chorus
    if (tier === 1 && g.chorus === 0) tier = 0;
    if (tier === 0) continue;
    const c = { id, tier, n: g.idx.length, chorus: g.chorus, first: g.idx[0] };
    if (!best || c.tier > best.tier || (c.tier === best.tier && better(c, best))) best = c;
  }
  if (best) return { groupId: best.id, reason: 'title', lineIndices: groups.get(best.id)!.idx, tier: best.tier };

  // 2. the most repeated chorus line (ties: the earliest, usually the chorus opener)
  let chorus: { id: number; n: number; chorus: number; first: number } | null = null;
  for (const [id, g] of groups) {
    if (g.idx.length < 2 || g.chorus === 0) continue;
    const c = { id, n: g.idx.length, chorus: g.chorus, first: g.idx[0] };
    if (!chorus || better(c, chorus)) chorus = c;
  }
  if (chorus) return { groupId: chorus.id, reason: 'chorus', lineIndices: groups.get(chorus.id)!.idx, tier: 0 };

  // 3. a line that keeps coming back outside any chorus
  let rep: { id: number; n: number; chorus: number; first: number } | null = null;
  for (const [id, g] of groups) {
    if (g.idx.length < 3) continue;
    const c = { id, n: g.idx.length, chorus: 0, first: g.idx[0] };
    if (!rep || better(c, rep)) rep = c;
  }
  return rep ? { groupId: rep.id, reason: 'repeat', lineIndices: groups.get(rep.id)!.idx, tier: 0 } : null;
}

/**
 * The key words of a hook line (ascending, contiguous): the title as sung when the line carries
 * it, else [hero]. A long title keeps the span of its content words (≤ KEY_MAX), else its
 * longest content word.
 */
export function keyWordsOf(line: LyricLine, tokens: readonly string[], heroIndex: number): number[] {
  const words = line.words.map((w) => normalizeWord(w.text));
  const fallback = heroIndex >= 0 ? [heroIndex] : line.words.length ? [0] : [];
  const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
  const run = indexOfRun(words, tokens);
  if (run >= 0 && tokens.length <= KEY_MAX) return span(run, run + tokens.length - 1);
  const content = titleContent(tokens);
  const hits: number[] = [];
  const lo = run >= 0 ? run : 0;
  const hi = run >= 0 ? run + tokens.length - 1 : words.length - 1;
  for (const c of content) {
    const i = words.indexOf(c, lo);
    if (i >= 0 && i <= hi && !hits.includes(i)) hits.push(i);
  }
  if (!hits.length) return fallback;
  hits.sort((a, b) => a - b);
  const a = hits[0], b = hits[hits.length - 1];
  if (b - a + 1 <= KEY_MAX) return span(a, b);
  const longest = hits.reduce((m, i) => (words[i].length > words[m].length ? i : m), hits[0]);
  return [longest];
}

/** Selection weight of a composition for a kit (the kit leans hard: this is the song's logo). */
export function signatureWeight(spec: SignatureSpec, kit: StyleKit | null | undefined): number {
  return familyAffinity(kit, spec.families) ** 2;
}

/** Seeded pick (`random` is the song's own stream); `force` = an id (debug `&hooksig=`). */
export function pickSignature(kit: StyleKit | null | undefined, random: () => number, force?: string): SignatureSpec | null {
  if (force) return SIGNATURES.find((s) => s.id === force || s.id === `sig-${force}`) ?? null;
  let total = 0;
  for (const s of SIGNATURES) total += signatureWeight(s, kit);
  let r = random() * total;
  for (const s of SIGNATURES) {
    r -= signatureWeight(s, kit);
    if (r < 0) return s;
  }
  return SIGNATURES[SIGNATURES.length - 1];
}

export interface PlanSignature {
  hook: HookInfo;
  /** null: hook found, signature switched off (`&hooksig=off`) */
  signatureId: string | null;
}

export interface ApplySignatureInput {
  lines: readonly LyricLine[];
  /** plan lines (same indices), changed in place */
  plan: PlanLine[];
  title?: string | null;
  kit: StyleKit | null | undefined;
  random: () => number;
  /** debug: a signature id, or 'off' */
  force?: string;
  /** the plan's entrance registry: a composition whose entrances are missing is not used */
  hasEntrance?: (id: string) => boolean;
  /** can this transition run into a line in this camera mode (its meta.cameraModes)? A planned one that no longer fits becomes a cut */
  transitionFits?: (id: string, mode: 'static' | 'track' | 'journey') => boolean;
}

/**
 * Find the hook and give every occurrence its signature (in place). Returns what was decided,
 * or null when the song has no hook.
 */
export function applySignature(input: ApplySignatureInput): PlanSignature | null {
  const hook = findHook(input.lines, input.title);
  if (!hook) return null;
  if (input.force === 'off') return { hook, signatureId: null };
  const spec = pickSignature(input.kit, input.random, input.force);
  if (!spec) return { hook, signatureId: null };
  if (input.hasEntrance && !(input.hasEntrance(spec.entrance) && input.hasEntrance(spec.heroEntrance))) return { hook, signatureId: null };
  const tokens = hook.reason === 'title' ? titleTokens(input.title) : [];
  hook.lineIndices.forEach((i, occurrence) => {
    const pl = input.plan[i];
    const line = input.lines[i];
    if (!pl || !line) return;
    const key = keyWordsOf(line, tokens, pl.heroWordIndex);
    if (!key.length) return;
    // the hero is the strongest key word, pinned against the Director's on-beat bonus
    const hero = key.reduce((m, k) => {
      const d = (pl.heroScores[k] ?? 0) - (pl.heroScores[m] ?? 0);
      return d > 0 || (d === 0 && line.words[k].text.length > line.words[m].text.length) ? k : m;
    }, key[0]);
    pl.heroScores = pl.heroScores.map((s, k) => (k === hero ? s + HOOK_HERO_BONUS : s));
    pl.heroWordIndex = hero;
    pl.layoutId = spec.id;
    pl.entrance = { ...pl.entrance, id: spec.entrance, direction: spec.direction };
    pl.heroEntrance = { ...pl.heroEntrance, id: spec.heroEntrance, direction: spec.heroDirection };
    // the first time, the logo is shown whole (static); later occurrences may let the camera play
    if (occurrence === 0) pl.cameraMode = 'static';
    else if (pl.cameraMode === 'journey' || (pl.cameraMode && !spec.cameraModes.includes(pl.cameraMode as 'static' | 'track'))) {
      pl.cameraMode = spec.cameraModes.includes('track') ? 'track' : 'static';
    }
    if (pl.transitionIn && input.transitionFits && !input.transitionFits(pl.transitionIn.id, pl.cameraMode ?? 'static')) delete pl.transitionIn;
    pl.signature = { id: spec.id, keyWords: key };
  });
  return { hook, signatureId: spec.id };
}
