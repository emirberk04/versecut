// Album cover as material (package 2A) — pure: which cover treatments a song uses, where, and
// the instrumental moments. One CoverPlan per (plan, cover stats); the CoverLayer builds it and
// shares it through the cover store (src/layers/shared/coverStore.ts) with the text layer
// (cover-in-type, title return) and the decor layer (emblem moments, big-decor blocks).
//
// References (expert record-sleeve / poster practice, never preset edits): Peter Saville's
// Factory sleeves (the image as a field the type is cut out of), Reid Miles' Blue Note covers
// (a duotone photo as a quiet plate beside big type), Swiss poster collage and Saul Bass'
// cut paper (hard-edged pieces of one image, moved by jumps, not slides), and real studios'
// official lyric videos that cut to details of the sleeve between verses.
//
//   treatment  what                                                   families              when
//   ---------  -----------------------------------------------------  --------------------  ------------------------------
//   in-type    the hero word filled with the cover (outline kept)      editorial, kinetic,   hook signature lines (every
//                                                                     cinematic             build/peak occurrence: a logo),
//                                                                                           else big-hero lines: ≤ 1 per
//                                                                                           block, ≥ 20 s apart, ≤ 4 a song
//   duotone    the cover printed in two inks (deep + accent / paper   cinematic, editorial,  full frame behind the break
//              + ink), a large quiet plate                            dreamy                 (big: budget), else a side
//                                                                                           plate in one chorus / the peak
//   collage    cut / torn squares of the cover's details, slight      raw, editorial,       one or two chorus / peak /
//              shadow, jumping to new places on the bar               kinetic               break blocks (empty side)
//   crops      tight crops of the cover hard-cut on the beat          cinematic, raw, neon  instrumental moments
//
// A song with a viable cover gets one line treatment (sometimes two) chosen by seed × kit
// (familyAffinity²) — rare, deliberate, never every line; a block has at most one cover
// treatment; nothing in open / resolve blocks or in blocks where the emblem is big. A flat cover
// (./coverStats.ts) or no cover → nothing fires (no image is invented).
import type { Plan, SectionKind } from '../../core/types';
import { songArc, type SongArc } from '../../plan/arc';
import { BIG_MOVE_BUDGET, lineSungEnd, mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { isStopword, normalizeWord } from '../../plan/stopwords';
import { familyAffinity, type StyleFamily } from '../../plan/styleKit';
import { VIABLE, type CoverStats } from './coverStats';
import { instrumentalWindows } from './instrumental';
import { chooseMoments, type Moment } from './moments';

export const COVER_TREATMENTS = ['in-type', 'duotone', 'collage', 'crops'] as const;
export type CoverTreatment = (typeof COVER_TREATMENTS)[number];
/** treatments used on lyric lines (crops are for instrumental moments) */
export const LINE_TREATMENTS: readonly CoverTreatment[] = ['in-type', 'duotone', 'collage'];

export interface TreatmentMeta {
  id: CoverTreatment;
  label: string;
  families: StyleFamily[];
  viable(s: CoverStats): boolean;
}

export const TREATMENTS: Record<CoverTreatment, TreatmentMeta> = {
  'in-type': {
    id: 'in-type', label: 'kapak yazıda', families: ['editorial', 'kinetic', 'cinematic'],
    viable: (s) => !s.flat && (s.stdL >= VIABLE.inType.std || s.detail >= VIABLE.inType.detail || s.chroma >= VIABLE.inType.chroma),
  },
  duotone: { id: 'duotone', label: 'duotone baskı', families: ['cinematic', 'editorial', 'dreamy'], viable: (s) => !s.flat && s.stdL >= VIABLE.duotone.std },
  collage: { id: 'collage', label: 'kolaj', families: ['raw', 'editorial', 'kinetic'], viable: (s) => !s.flat && (s.detail >= VIABLE.crops.detail || s.stdL >= VIABLE.crops.std) && s.crops.length >= 3 },
  crops: { id: 'crops', label: 'kapak kesitleri', families: ['cinematic', 'raw', 'neon'], viable: (s) => !s.flat && (s.detail >= VIABLE.crops.detail || s.stdL >= VIABLE.crops.std) && s.crops.length >= 2 },
};

export function isCoverTreatment(v: unknown): v is CoverTreatment {
  return typeof v === 'string' && (COVER_TREATMENTS as readonly string[]).includes(v);
}

/** Tuning. */
export const COVER_PLAN = {
  /** chance of a second line treatment (if its kit affinity ≥ 1) */
  secondChance: 0.4,
  /** cover-in-type on big-hero lines (no signature): per eligible block, min gap, max per song */
  typeChance: 0.7,
  typeGapSec: 20,
  typeMax: 4,
  /** plates per kind per song, and their span inside the block */
  platesMax: 2,
  plateLead: 0.4,
  plateTail: 0.6,
  plateMaxSec: 24,
  /** the hero word must have at least this many letters for a fill to show anything */
  minLetters: 3,
};

export interface CoverPlate {
  kind: 'duotone' | 'collage';
  blockIndex: number;
  /** song seconds */
  start: number;
  end: number;
  /** full frame behind the text (duotone behind a break) rather than a side plate */
  full: boolean;
  /** counts against the block's big-move budget (yields to other big moves at runtime) */
  big: boolean;
  /** seeded preferred side (the layer moves it to the empty side of the lyric) */
  side: number;
  seed: number;
}

export interface CoverPlan {
  /** the song has a usable cover */
  cover: boolean;
  /** line treatments chosen for the song (debug: the forced one) */
  treatments: CoverTreatment[];
  /** the style of the cover moments (null: no cover moment possible) */
  momentStyle: 'crops' | 'duotone' | null;
  /** plan line indices whose hero word is filled with the cover */
  typeLines: Set<number>;
  plates: CoverPlate[];
  moments: Moment[];
  /** blocks holding a cover plate (the decor schedule skips its own big decor there) */
  plateBlocks: Set<number>;
  /** `&cover=` / `&instr=` (debug) */
  forced: string | null;
}

export interface CoverPlanOptions {
  /** cover analysis (null: no cover / not loaded yet) */
  stats: CoverStats | null;
  /** debug `&cover=`: in-type | duotone | collage | crops | off */
  force?: string | null;
  /** debug `&instr=`: emblem | cover | title | words | off */
  instrForce?: string | null;
  arc?: SongArc;
  isBigEntrance?: (id: string) => boolean;
  /** letter-split entrances (a fill per letter would repeat the cover in every glyph) */
  isPerGlyph?: (id: string) => boolean;
  /** the song has an emblem / blocks where it is big */
  emblem?: boolean;
  emblemBigBlocks?: ReadonlySet<number>;
  /** the title card can return (a title exists, the card is not switched off) */
  title?: boolean;
}

export const EMPTY_COVER_PLAN: CoverPlan = {
  cover: false, treatments: [], momentStyle: null, typeLines: new Set(), plates: [], moments: [], plateBlocks: new Set(), forced: null,
};

/** The hook's ghost words (content words of the hook line, ≥ 3 letters, ≤ 4). */
export function hookWords(plan: Plan | null): string[] {
  if (!plan?.hook) return [];
  const line = plan.lyrics.lines[plan.hook.lineIndices[0]];
  if (!line) return [];
  const out: string[] = [];
  for (const w of line.words) {
    const n = normalizeWord(w.text);
    if (n.length < 3 || isStopword(n) || out.some((o) => normalizeWord(o) === n)) continue;
    out.push(w.text.replace(/[^\p{L}\p{N}'’-]/gu, ''));
    if (out.length >= 4) break;
  }
  return out;
}

/** Line treatments + the moment style for a song. Pure. */
export function chooseTreatments(plan: Plan, stats: CoverStats | null, force?: string | null): { treatments: CoverTreatment[]; momentStyle: 'crops' | 'duotone' | null } {
  if (!stats || stats.flat || force === 'off') return { treatments: [], momentStyle: null };
  const kit = plan.styleKit;
  const r = rng(mixSeed(plan.seed, 0xc0e1));
  const aff = (t: CoverTreatment) => familyAffinity(kit, TREATMENTS[t].families);
  // cover moments: crops (the sleeve's details) or a duotone plate
  const cropsOk = TREATMENTS.crops.viable(stats);
  const duoOk = TREATMENTS.duotone.viable(stats);
  let momentStyle: 'crops' | 'duotone' | null = null;
  if (force === 'crops' && cropsOk) momentStyle = 'crops';
  else if (force === 'duotone' && duoOk) momentStyle = 'duotone';
  else if (cropsOk && duoOk) momentStyle = aff('crops') ** 2 * (0.6 + 0.8 * r()) >= aff('duotone') ** 2 * 0.8 * (0.6 + 0.8 * r()) ? 'crops' : 'duotone';
  else momentStyle = cropsOk ? 'crops' : duoOk ? 'duotone' : null;
  if (force && force !== 'crops' && (LINE_TREATMENTS as readonly string[]).includes(force)) {
    const t = force as CoverTreatment;
    return { treatments: TREATMENTS[t].viable(stats) ? [t] : [], momentStyle };
  }
  if (force === 'crops') return { treatments: [], momentStyle };
  const cands = LINE_TREATMENTS.filter((t) => TREATMENTS[t].viable(stats))
    .map((t) => ({ t, s: aff(t) ** 2 * (0.55 + 0.9 * r()) }))
    .sort((a, b) => b.s - a.s);
  const treatments: CoverTreatment[] = [];
  if (cands.length) treatments.push(cands[0].t);
  if (cands.length > 1 && r() < COVER_PLAN.secondChance && aff(cands[1].t) >= 1) treatments.push(cands[1].t);
  return { treatments, momentStyle };
}

/** The song's cover plan. Pure: plan + stats + options (+ seed via the plan). */
export function buildCoverPlan(plan: Plan | null, opts: CoverPlanOptions): CoverPlan {
  if (!plan) return EMPTY_COVER_PLAN;
  const force = opts.force ?? null;
  const arc = opts.arc ?? songArc(plan);
  const lyr = plan.lyrics.lines;
  const isBig = opts.isBigEntrance ?? (() => false);
  const perGlyph = opts.isPerGlyph ?? (() => false);
  const emblemBig = opts.emblemBigBlocks ?? new Set<number>();
  const { treatments, momentStyle } = chooseTreatments(plan, opts.stats, force);
  const cover = !!opts.stats && !opts.stats.flat;
  const forcedLine = force && force !== 'off' && force !== 'crops';

  // ---- cover-in-type
  const typeLines = new Set<number>();
  const heroOk = (i: number) => {
    const pl = plan.lines[i];
    const w = lyr[i]?.words[pl.heroWordIndex];
    if (!w || perGlyph(pl.heroEntrance.id)) return false;
    // a word that will be split into letters by its vocal style (spelled / stutter) neither
    const v = pl.vocals?.[pl.heroWordIndex];
    if (v && (v.style === 'spelled' || v.style === 'stutter')) return false;
    return normalizeWord(w.text).length >= COVER_PLAN.minLetters;
  };
  const textBlocks = arc.blocks.filter((b) => !b.instrumental && b.textLines.length);
  if (treatments.includes('in-type')) {
    if (forcedLine) {
      for (const b of textBlocks) for (const i of b.textLines) if (heroOk(i)) typeLines.add(i);
    } else {
      const rich = (i: number) => { const s = arc.at(i).stage; return s === 'build' && plan.lines[i].section === 'chorus' || s === 'peak'; };
      const sig = plan.lines.filter((pl) => pl.signature && rich(pl.lineIndex) && heroOk(pl.lineIndex)).map((pl) => pl.lineIndex);
      if (sig.length) {
        // the hook as a logo: filled every time it comes back in a chorus / the peak
        for (const i of sig) typeLines.add(i);
      } else {
        const r = rng(mixSeed(plan.seed, 0xc0e2));
        let last = -Infinity;
        for (const b of textBlocks) {
          if (typeLines.size >= COVER_PLAN.typeMax) break;
          if (!(b.stage === 'peak' || (b.stage === 'build' && b.section === 'chorus'))) continue;
          const roll = r();
          const i = b.textLines.find((k) => isBig(plan.lines[k].heroEntrance.id) && heroOk(k) && lyr[k].start - last >= COVER_PLAN.typeGapSec);
          if (i === undefined || roll > COVER_PLAN.typeChance) continue;
          typeLines.add(i);
          last = lyr[i].start;
        }
      }
    }
  }
  const typeBlocks = new Set([...typeLines].map((i) => plan.lines[i].blockIndex));

  // ---- plates (duotone / collage)
  const plates: CoverPlate[] = [];
  const used = new Set<number>(forcedLine ? [] : typeBlocks);
  const span = (b: (typeof textBlocks)[number]) => {
    const first = lyr[b.textLines[0]];
    const last = lyr[b.textLines[b.textLines.length - 1]];
    const start = (first.words[0]?.start ?? first.start) - COVER_PLAN.plateLead;
    return { start, end: Math.min(start + COVER_PLAN.plateMaxSec, lineSungEnd(last) + COVER_PLAN.plateTail) };
  };
  const textBig = (b: (typeof textBlocks)[number]) => b.textLines.filter((i) => isBig(plan.lines[i].heroEntrance.id) || plan.lines[i].transitionIn?.big).length;
  const addPlate = (kind: CoverPlate['kind'], b: (typeof textBlocks)[number], full: boolean, big: boolean) => {
    const r = rng(mixSeed(plan.seed, 0xc0e3, b.blockIndex));
    plates.push({ kind, blockIndex: b.blockIndex, ...span(b), full, big, side: r() < 0.5 ? -1 : 1, seed: mixSeed(plan.seed, 0xc0e4, b.blockIndex) });
    used.add(b.blockIndex);
  };
  const allowed = (b: (typeof textBlocks)[number]) => !used.has(b.blockIndex) && !emblemBig.has(b.blockIndex) && b.stage !== 'open' && b.stage !== 'resolve';
  for (const kind of ['duotone', 'collage'] as const) {
    if (!treatments.includes(kind)) continue;
    if (forcedLine) {
      for (const b of textBlocks) if (!emblemBig.has(b.blockIndex)) addPlate(kind, b, kind === 'duotone' && b.stage === 'break', false);
      continue;
    }
    let n = 0;
    if (kind === 'duotone') {
      // full frame behind the break when its budget has room after the text's own big moves
      const brk = textBlocks.find((b) => b.stage === 'break' && allowed(b) && BIG_MOVE_BUDGET[b.section as SectionKind] - textBig(b) >= 1);
      if (brk) { addPlate('duotone', brk, true, true); n++; }
    }
    const rich = textBlocks.filter((b) => allowed(b) && (b.stage === 'peak' || (b.stage === 'build' && b.section === 'chorus' && b.step >= (kind === 'duotone' ? 0 : 1)) || (kind === 'collage' && b.stage === 'break')));
    // the peak first, then the latest builds (the arc's richer end)
    rich.sort((a, b) => Number(b.stage === 'peak') - Number(a.stage === 'peak') || b.blockIndex - a.blockIndex);
    for (const b of rich) {
      if (n >= COVER_PLAN.platesMax) break;
      if (!allowed(b)) continue;
      addPlate(kind, b, false, false);
      n++;
    }
  }
  plates.sort((a, b) => a.start - b.start);
  // adjacent blocks: a plate leaves when the next one comes (never two at once)
  for (let i = 0; i + 1 < plates.length; i++) plates[i].end = Math.min(plates[i].end, plates[i + 1].start);

  // ---- instrumental moments
  const windows = instrumentalWindows(plan);
  const moments = chooseMoments(plan, windows, {
    arc, coverStyle: cover ? momentStyle : null, emblem: !!opts.emblem, title: !!opts.title, words: hookWords(plan).length > 0,
    force: opts.instrForce ?? (force === 'crops' ? 'cover' : null),
  });

  return {
    cover, treatments, momentStyle, typeLines, plates, moments,
    plateBlocks: new Set(plates.map((p) => p.blockIndex)),
    forced: [force ? `&cover=${force}` : '', opts.instrForce ? `&instr=${opts.instrForce}` : ''].filter(Boolean).join(' ') || null,
  };
}

/** The plate on screen at song time t (null: none). */
export function plateAt(p: CoverPlan, t: number): CoverPlate | null {
  for (const x of p.plates) if (t >= x.start && t < x.end) return x;
  return null;
}

/** "kapak yazıda + kolaj · an: kesitler" */
export function describeCoverPlan(p: CoverPlan): string {
  if (!p.cover) return 'kapak yok / düz';
  const t = p.treatments.map((x) => TREATMENTS[x].label).join(' + ') || 'satır işlemi yok';
  return `${t} (${p.typeLines.size} yazı, ${p.plates.length} plaka) · an: ${p.momentStyle ? TREATMENTS[p.momentStyle === 'crops' ? 'crops' : 'duotone'].label : '–'}`;
}
