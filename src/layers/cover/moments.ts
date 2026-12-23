// Instrumental moments (package 2A) — pure: which designed moment plays in each instrumental
// window (./instrumental.ts), chosen per song from seed × style kit × arc stage, built only
// from what the song already owns:
//
//   kind     what                                                     families
//   -------  -------------------------------------------------------  ---------------------------
//   emblem   the package 1A emblem, large, drawn / redrawn on beats    raw, editorial, dreamy
//            (emblem.ts schedules it; the decor layer draws it)
//   cover    the album cover: tight crops hard-cut on the beat, the     cinematic, editorial, neon
//            whole sleeve on the last shot (or a duotone plate)
//   title    the song title returning as a quiet typographic moment     cinematic, editorial, dreamy
//            (the 1B title card in its end-card form, quieter)
//   words    the hook words ghosted large and slow (never with the      kinetic, raw, neon
//            type-wall scene: the wall already is that)
//
// Arc weighting (STAGE_WEIGHT): open restrained (title / a quiet cover), build / peak richer
// (cover crops, emblem, words), break the emblem's state change, resolve a quiet callback
// (title, emblem). The same kind is not played twice in a row unless nothing else is left
// (×REPEAT); the intro never gets the title (the card just showed it). Only the peak (with the
// arc's bigDecor unlock) plays a moment big; elsewhere moments are quiet-sized.
import type { Plan } from '../../core/types';
import { songArc, type ArcStage, type SongArc } from '../../plan/arc';
import { mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { familyAffinity, type StyleFamily } from '../../plan/styleKit';
import type { InstrumentalWindow } from './instrumental';

/**
 * The user did not like the album cover filling instrumental gaps (8 Dec 2026): cover moments
 * are off in automatic choice, only `&instr=cover` still shows them. The cover stays material on
 * lyric lines (in-type, duotone, collage).
 */
export const COVER_MOMENTS_AUTO = false;

/**
 * No words come and go while nobody sings (user, 22 Dec 2026): the title and the hook words are
 * off in automatic choice, `&instr=title|words` still shows them. The song's object plays the
 * window instead (src/layers/sculpture/solo.ts); without one, the drawn emblem.
 */
export const WORD_MOMENTS_AUTO = false;

export const MOMENT_KINDS = ['emblem', 'cover', 'title', 'words'] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

export const MOMENT_FAMILIES: Record<MomentKind, StyleFamily[]> = {
  emblem: ['raw', 'editorial', 'dreamy'],
  cover: ['cinematic', 'editorial', 'neon'],
  title: ['cinematic', 'editorial', 'dreamy'],
  words: ['kinetic', 'raw', 'neon'],
};

/** × weight per arc stage (see the header). */
export const STAGE_WEIGHT: Record<ArcStage, Record<MomentKind, number>> = {
  open: { emblem: 0.8, cover: 0.9, title: 1.4, words: 0.35 },
  build: { emblem: 1, cover: 1.15, title: 0.55, words: 1 },
  peak: { emblem: 1.2, cover: 1.4, title: 0.3, words: 1.1 },
  break: { emblem: 1.35, cover: 1, title: 0.6, words: 0.55 },
  resolve: { emblem: 1, cover: 0.6, title: 1.5, words: 0.35 },
};
export const REPEAT = 0.3;

/** Shot length in beats per kind × stage (hard cuts land on these). */
export const SHOT_BEATS: Record<MomentKind, Record<ArcStage, number>> = {
  cover: { open: 4, build: 2, peak: 1, break: 4, resolve: 4 },
  emblem: { open: 4, build: 4, peak: 2, break: 4, resolve: 8 },
  words: { open: 4, build: 4, peak: 2, break: 4, resolve: 4 },
  title: { open: 1e6, build: 1e6, peak: 1e6, break: 1e6, resolve: 1e6 },
};

export interface Moment {
  /** InstrumentalWindow.key */
  key: number;
  kind: MomentKind;
  stage: ArcStage;
  /** played big (peak with the bigDecor unlock): yields to other layers' big moves at runtime */
  big: boolean;
  shotBeats: number;
  /** cover moments: tight crops cut on the beat, or a duotone plate */
  coverStyle?: 'crops' | 'duotone';
  seed: number;
  /** the plan-time window (fallback tempo): for schedules that need times ahead (emblem) */
  window: InstrumentalWindow;
}

export interface MomentOptions {
  arc?: SongArc;
  /** cover moments possible (the cover is viable for this style), null = no cover */
  coverStyle?: 'crops' | 'duotone' | null;
  /** the song has an emblem */
  emblem?: boolean;
  /** the title card can come back (a title, the card not switched off) */
  title?: boolean;
  /** the hook words exist (and could be ghosted) */
  words?: boolean;
  /** debug `&instr=`: this kind in every window (if available), or 'off' */
  force?: string | null;
}

export function isMomentKind(v: unknown): v is MomentKind {
  return typeof v === 'string' && (MOMENT_KINDS as readonly string[]).includes(v);
}

/** One moment per window (or none). Pure: plan + windows + options + seed. */
export function chooseMoments(plan: Plan | null, windows: readonly InstrumentalWindow[], opts: MomentOptions = {}): Moment[] {
  if (!plan || !windows.length || opts.force === 'off') return [];
  const arc = opts.arc ?? songArc(plan);
  const kit = plan.styleKit;
  const available: Record<MomentKind, boolean> = {
    emblem: !!opts.emblem, cover: COVER_MOMENTS_AUTO ? !!opts.coverStyle : opts.force === 'cover' && !!opts.coverStyle, title: WORD_MOMENTS_AUTO ? !!opts.title : opts.force === 'title' && !!opts.title, words: WORD_MOMENTS_AUTO ? !!opts.words : opts.force === 'words' && !!opts.words,
  };
  const out: Moment[] = [];
  let prev: MomentKind | null = null;
  for (const w of windows) {
    const block = w.intro ? null : arc.atTime(w.start);
    const stage: ArcStage = block ? block.stage : 'open';
    const r = rng(mixSeed(plan.seed, 0x1a5, w.key));
    let kind: MomentKind | null = null;
    if (isMomentKind(opts.force)) {
      kind = available[opts.force] && !(opts.force === 'title' && w.intro) ? opts.force : null;
    } else {
      const ws = MOMENT_KINDS.map((k) => {
        if (!available[k] || (k === 'title' && w.intro)) return 0;
        const aff = familyAffinity(kit, MOMENT_FAMILIES[k]);
        return aff ** 1.5 * STAGE_WEIGHT[stage][k] * (k === prev ? REPEAT : 1) * (0.7 + 0.6 * r());
      });
      const sum = ws.reduce((a, b) => a + b, 0);
      if (sum > 0) {
        let x = r() * sum;
        for (let i = 0; i < ws.length; i++) {
          x -= ws[i];
          if (x <= 0 && ws[i] > 0) { kind = MOMENT_KINDS[i]; break; }
        }
        kind ??= MOMENT_KINDS[ws.findIndex((v) => v > 0)];
      }
    }
    if (!kind) continue;
    const big = stage === 'peak' && !!block?.unlocks.has('bigDecor');
    out.push({
      key: w.key, kind, stage, big, shotBeats: SHOT_BEATS[kind][stage],
      ...(kind === 'cover' ? { coverStyle: opts.coverStyle ?? 'crops' } : {}),
      seed: mixSeed(plan.seed, 0x1a6, w.key), window: w,
    });
    prev = kind;
  }
  return out;
}

/** The moment of a window key. */
export function momentFor(moments: readonly Moment[], key: number): Moment | null {
  for (const m of moments) if (m.key === key) return m;
  return null;
}
