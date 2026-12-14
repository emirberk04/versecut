// Pen textures (package 11B, docs/genisletme-gorsel.md §5.1) — a second dimension of the hand:
// DOODLE_STYLE (doodles.ts) decides how the hand MOVES (roughness, weight, boil rate per edit
// family); the pen decides what the line is MADE of. The same Rough.js → ribbon pipeline draws
// every pen: the stroke shader (meshes.ts) reads the ribbon's across / along coordinates and the
// drawing plane, so a pen is a texture function, not new geometry and not a new asset.
//
//   id         looks like                                            craft reference            families
//   ---------  ----------------------------------------------------  -------------------------  -------------------------
//   plain      the clean pen of Stage 6E (crisp, pressure taper)     —                          neon, cinematic, dreamy
//   marker     flat, a little see-through, felt streaks, ink pools   Sharpie; Joe Perez         raw, kinetic
//              at the ends, square nib (overlaps darken)
//   chalk      dry, grainy, broken edges, gaps where the grain      blackboard; Stanley        editorial, dreamy
//              skips                                                Donwood's sketches
//   crayon     waxy, catches on the paper tooth (grain fixed to     Basquiat's oilstick        raw, kinetic
//              the plane, not the stroke)
//   charcoal   soft edge, smudge blotches, fine grain               William Kentridge          cinematic, editorial, dreamy
//   ballpoint  hair-thin, pressure swells, skips                    notebook margins           editorial
//   spray      soft core + overspray dots outside the line          street writing             raw, kinetic, neon
//
// One pen per song (choosePen): the kit's affinity² × the scene's affinity (SCENE_DECOR) × a
// seeded jitter. Items capture the pen when they are built, so a pen never changes on a mark
// that is already on screen. Boil fps stays the family's (DOODLE_STYLE.fps). Pure, no three.js.
//
// Bands (tape / redaction bar / torn paper / paint drips) are wide ribbons of the same
// pipeline with their own fill texture (BAND_PEN): doodles.ts marks their elements `band`.
import { mixSeed } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../plan/styleKit';
import type { DoodleId } from './doodles';

export const PEN_IDS = ['plain', 'marker', 'chalk', 'crayon', 'charcoal', 'ballpoint', 'spray'] as const;
export type PenId = (typeof PEN_IDS)[number];
export const isPenId = (v: string | null | undefined): v is PenId => !!v && (PEN_IDS as readonly string[]).includes(v);

export type BandKind = 'tape' | 'redact' | 'patch' | 'drip';

/** What the stroke shader needs of a pen (meshes.ts). */
export interface PenRender {
  /** texture function index in the stroke shader */
  kind: number;
  /** × the family's stroke width (the visible core) */
  width: number;
  /** × alpha */
  alpha: number;
  /** ribbon width ÷ core width (spray: room for the overspray) */
  spread: number;
  /** 0..1 pressure taper at both stroke ends (1 = the Stage 6E pen) */
  taper: number;
}

export interface PenMeta extends PenRender {
  label: string;
  families: StyleFamily[];
}

export const PEN_META: Record<PenId, PenMeta> = {
  plain: { label: 'temiz kalem', families: ['neon', 'cinematic', 'dreamy'], kind: 0, width: 1, alpha: 1, spread: 1, taper: 1 },
  marker: { label: 'keçeli kalem', families: ['raw', 'kinetic'], kind: 1, width: 1.25, alpha: 0.9, spread: 1, taper: 0.12 },
  chalk: { label: 'tebeşir', families: ['editorial', 'dreamy'], kind: 2, width: 1.25, alpha: 0.95, spread: 1, taper: 0.5 },
  crayon: { label: 'pastel boya', families: ['raw', 'kinetic'], kind: 3, width: 1.2, alpha: 0.97, spread: 1, taper: 0.45 },
  charcoal: { label: 'kömür', families: ['cinematic', 'editorial', 'dreamy'], kind: 4, width: 1.4, alpha: 0.92, spread: 1, taper: 0.7 },
  ballpoint: { label: 'tükenmez', families: ['editorial'], kind: 5, width: 0.72, alpha: 1, spread: 1, taper: 1 },
  spray: { label: 'sprey', families: ['raw', 'kinetic', 'neon'], kind: 6, width: 1.05, alpha: 0.95, spread: 2.4, taper: 0.3 },
};

/** Fill textures of the wide bands (one per band kind). */
export const BAND_PEN: Record<BandKind, PenRender> = {
  tape: { kind: 7, width: 1, alpha: 1, spread: 1, taper: 0 },
  redact: { kind: 8, width: 1, alpha: 1, spread: 1, taper: 0 },
  patch: { kind: 9, width: 1, alpha: 1, spread: 1, taper: 0 },
  drip: { kind: 10, width: 1, alpha: 1, spread: 1, taper: 0 },
};

/**
 * §5.3 scene ↔ decor affinity: the scene the song stands in leans the pen and the marks, so the
 * whole frame reads as one hand (a cut-paper scene takes torn paper and tape; film grit takes
 * charcoal and film frames; fogged glass takes the finger-drawn chalk line and drips). Unlisted
 * = 1. Scene ids of the research catalogue (docs/genisletme-gorsel.md §2) are listed ahead so the
 * pen follows them the day they land.
 */
export const SCENE_DECOR: Record<string, { pens?: Partial<Record<PenId, number>>; doodles?: Partial<Record<DoodleId, number>> }> = {
  gradient: { pens: { plain: 1.2, marker: 1.1 } },
  nebula: { pens: { chalk: 1.3, charcoal: 1.2, plain: 1.2, crayon: 0.7 }, doodles: { halo: 1.4, 'sparkle-scrawl': 1.3, twinkle: 1.3 } },
  starfield: { pens: { plain: 1.3, chalk: 1.2, crayon: 0.7 }, doodles: { twinkle: 1.5, 'sparkle-scrawl': 1.4, halo: 1.2 } },
  // a finger on fogged glass: a soft, dry line; drops run
  'rain-glass': { pens: { chalk: 1.6, charcoal: 1.3, spray: 0.5, marker: 0.7 }, doodles: { 'paint-drip': 1.6, 'cloud-scribble': 1.3 } },
  halftone: { pens: { marker: 1.6, ballpoint: 1.2, charcoal: 0.7 }, doodles: { 'crop-marks': 1.6, 'tape-strip': 1.3, 'proof-marks': 1.3 } },
  riso: { pens: { crayon: 1.6, marker: 1.3, plain: 0.7 }, doodles: { 'crop-marks': 1.5, 'tape-strip': 1.4 } },
  'cut-paper': { pens: { marker: 1.4, crayon: 1.3 }, doodles: { 'torn-patch': 1.8, 'tape-strip': 1.6 } },
  'op-art': { pens: { ballpoint: 1.4, plain: 1.3, spray: 0.6 }, doodles: { spiral: 1.4 } },
  'type-wall': { pens: { marker: 1.5, spray: 1.4 }, doodles: { 'quote-label': 1.6, redaction: 1.5, 'basquiat-strike': 1.4 } },
  'film-grit': { pens: { charcoal: 1.6, crayon: 1.3, plain: 0.6 }, doodles: { 'film-strip': 1.8, 'x-mark': 1.3, 'basquiat-strike': 1.3 } },
  dither: { pens: { ballpoint: 1.4, plain: 1.3, charcoal: 0.6, spray: 0.5 }, doodles: { 'crop-marks': 1.3 } },
  'double-exposure': { pens: { charcoal: 1.5, chalk: 1.2 }, doodles: { 'film-strip': 1.4, quotes: 1.3 } },
  'glow-lines': { pens: { plain: 2.2, spray: 1.2, chalk: 0.4, crayon: 0.4, charcoal: 0.4 }, doodles: { lightning: 1.5, rays: 1.3 } },
  metaball: { pens: { marker: 1.5, crayon: 1.2 }, doodles: { 'motion-arcs': 1.5, confetti: 1.3 } },
  // package 11D research scenes (docs/genisletme-gorsel.md §2)
  'tape-minimal': { pens: { marker: 3, plain: 0.6 }, doodles: { 'tape-strip': 2 } },
  'charcoal-palimpsest': { pens: { charcoal: 4, plain: 0.5, spray: 0.4 } },
  'title-list': { pens: { ballpoint: 1.6, marker: 1.3 }, doodles: { 'quote-label': 2, 'crop-marks': 2 } },
  'void-light': { pens: { plain: 1.5, charcoal: 1.3 }, doodles: { halo: 1.6 } },
  'pulsar-ridges': { pens: { ballpoint: 1.4, plain: 1.2 } },
  'ink-water': { pens: { charcoal: 1.3, chalk: 1.2 } },
  'musica-viva': { pens: { marker: 1.3, ballpoint: 1.2 }, doodles: { 'crop-marks': 1.4 } },
  'word-map': { pens: { ballpoint: 1.4 }, doodles: { 'proof-marks': 1.6, arrow: 1.3 } },
  datamatics: { pens: { plain: 1.6 } },
  'cel-sky': { pens: { marker: 1.3, crayon: 1.2 } },
  glacier: { pens: { chalk: 1.4, charcoal: 1.2, spray: 0.6 } },
  'wrapped-shapes': { pens: { marker: 1.5, crayon: 1.2 }, doodles: { 'motion-arcs': 1.3 } },
  'color-code': { pens: { ballpoint: 1.3, marker: 1.3 }, doodles: { 'crop-marks': 1.5, 'quote-label': 1.3 } },
};

/** Affinity of the scene for a pen / a doodle (small multiplier; 1 = neutral, unknown scene = 1). */
export function sceneAffinity(sceneId: string | null | undefined, kind: 'pen', id: PenId): number;
export function sceneAffinity(sceneId: string | null | undefined, kind: 'doodle', id: DoodleId): number;
export function sceneAffinity(sceneId: string | null | undefined, kind: 'pen' | 'doodle', id: string): number {
  if (!sceneId) return 1;
  const row = SCENE_DECOR[sceneId];
  if (!row) return 1;
  const table = (kind === 'pen' ? row.pens : row.doodles) as Record<string, number> | undefined;
  return table?.[id] ?? 1;
}

/**
 * The song's pen: kit affinity² × scene affinity × seeded jitter (0.6…1.4). Deterministic for
 * (kit, scene, seed). `force` (debug `&pen=`) wins.
 */
export function choosePen(kit: StyleKit | null | undefined, sceneId: string | null | undefined, seed: number, force?: string | null): PenId {
  if (isPenId(force)) return force;
  const r = rng(mixSeed(seed, 0x9e9));
  let best: PenId = 'plain';
  let total = 0;
  const weights = PEN_IDS.map((id) => {
    const w = familyAffinity(kit, PEN_META[id].families) ** 2 * sceneAffinity(sceneId, 'pen', id) * (0.6 + 0.8 * r());
    total += w;
    return w;
  });
  // weighted pick (one more draw), so the strongest pen wins most songs but not all of them
  let x = r() * total;
  for (let i = 0; i < PEN_IDS.length; i++) {
    x -= weights[i];
    if (x < 0) { best = PEN_IDS[i]; break; }
  }
  return best;
}

/** Pen render params of a pen id (absent = the plain pen). */
export const penRender = (id: PenId | null | undefined): PenRender => PEN_META[id ?? 'plain'];
