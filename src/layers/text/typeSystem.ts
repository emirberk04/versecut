// Type systems (Stage 6) — a song is set in a small, curated system of faces, not one random
// font: a `primary` face for most words, optionally an `accent` face for meaningful emphasis
// (hero words, chorus hooks) and a `detail` face for tiny connector words ("the", "of", "&").
//
// Pairings are NOT combined freely: src/data/fonts.json `systems` is a designer's style sheet of
// approved pairings that follow real pairing rules — contrast in structure, kinship in spirit
// (condensed grotesk caps + italic serif, heavy geometric + brush script, mono + serif, one
// family in roman + italic…). Some systems are a single face (raw / kinetic edits often are).
// A song picks one system, weighted by the plan's style kit (src/plan/styleKit.ts), so the type
// belongs to the same edit as the camera, looks and scenes chosen by the other layers.
//
// Mixed faces must look intentional: every word is sized so its *visual* height matches the
// primary's (cap height for caps; for lower / mixed case the x-height, read as ~2/3 of a cap),
// times the face's `optical` correction and the role's `scale` — but its ascenders never rise
// more than ASCENT_LIMIT above the primary's letters (layouts set rows around the primary).
// Words then sit on one baseline and read as equally weighted; the layout sees the normalised
// widths and the primary's metrics; each word anchors on its own ink top.
//
// Everything here is pure (tests); the TextLayer installs the result.
import { houseLean } from '../../plan/house';
import data from '../../data/fonts.json';
import intl from '../../data/fonts.intl.json';
import { lyricScript, type Script } from '../../core/text/script';
import type { SectionKind } from '../../core/types';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../plan/styleKit';
import { isStopword, normalizeWord } from '../../plan/stopwords';
import { FONTS, fontsFor, getFont, getFontCoverage, getFontForSong, isFontAvailable, type FontEntry, type FontRole, type FontTransform } from './fonts';
import type { LayoutFontMetrics } from './layouts/types';

/** When the accent face is used (always for the line's hero word, never for other words). */
export type AccentUse = 'hero' | 'chorus' | 'sparse' | 'none';

export interface TypeRoleSpec {
  /** font id (fonts.json) */
  font: string;
  /** case override for this role (default: the font's own transform) */
  case?: FontTransform;
  /** letter spacing, em (detail small caps are tracked out) */
  tracking?: number;
  /** size relative to the normalised primary (default: detail 0.58, others 1) */
  scale?: number;
}

export interface TypeSystemSpec {
  id: string;
  label: string;
  families: StyleFamily[];
  weight?: number;
  primary: TypeRoleSpec;
  accent?: TypeRoleSpec;
  detail?: TypeRoleSpec;
  accentUse: AccentUse;
  /** fonts.intl.json: only for songs in one of these scripts */
  script?: Script[];
}

export interface TypeRole {
  role: FontRole;
  font: FontEntry;
  transform: FontTransform;
  /** letter spacing, em */
  tracking: number;
  scale: number;
}

export interface TypeSystem {
  id: string;
  label: string;
  primary: TypeRole;
  accent: TypeRole | null;
  detail: TypeRole | null;
  accentUse: AccentUse;
}

export const TYPE_SYSTEMS: readonly TypeSystemSpec[] = (data as unknown as { systems: TypeSystemSpec[] }).systems;

/** Pairings for lyrics in other scripts (Japanese, Korean, Arabic, …). */
export const INTL_SYSTEMS: readonly TypeSystemSpec[] = (intl as unknown as { systems: TypeSystemSpec[] }).systems;

/** systems that were retired with their look-alike faces → the nearest current one (saved custom packs) */
export const RETIRED_SYSTEMS: Readonly<Record<string, string>> = {
  'raw-heavy': 'raw-condensed', chicago: 'woodtype', 'street-blackletter': 'gothic-headline', 'pop-wide': 'signage', 'bebas-solo': 'anton-solo',
  'titan-solo': 'bubble', 'dread-serif': 'witch-book', 'gothic-tight': 'loud-quiet', 'wide-dream': 'lava', 'label-sleeve': 'metal-tube', accordion: 'stadium',
};

/** default size of the detail role (tiny connector words) */
export const DETAIL_SCALE = 0.58;
/** a lower / mixed case word reads "as tall as" caps when its x-height is this share of them */
export const X_TO_CAP = 0.66;

export function resolveRole(spec: TypeRoleSpec | undefined, role: FontRole, fonts: readonly FontEntry[] = FONTS): TypeRole | null {
  if (!spec) return null;
  const font = getFont(spec.font, fonts);
  if (!font) return null;
  return {
    role,
    font,
    transform: spec.case ?? font.transform ?? 'none',
    tracking: spec.tracking ?? 0,
    scale: spec.scale ?? (role === 'detail' ? DETAIL_SCALE : 1),
  };
}

/** Build a system from its spec; null when a referenced font does not exist. */
export function resolveSystem(spec: TypeSystemSpec, fonts: readonly FontEntry[] = FONTS): TypeSystem | null {
  const primary = resolveRole(spec.primary, 'primary', fonts);
  if (!primary) return null;
  const accent = resolveRole(spec.accent, 'accent', fonts);
  const detail = resolveRole(spec.detail, 'detail', fonts);
  if ((spec.accent && !accent) || (spec.detail && !detail)) return null;
  return { id: spec.id, label: spec.label, primary, accent, detail, accentUse: accent ? spec.accentUse : 'none' };
}

/** Every face of the system passes the cmap lock for these lyrics, in the case it is drawn in. */
export function systemAvailable(system: TypeSystem, lyricsText: string): boolean {
  return [system.primary, system.accent, system.detail].every((r) => !r || isFontAvailable(r.font, lyricsText, [r.transform]));
}

export function soloSystem(font: FontEntry): TypeSystem {
  return {
    id: `solo:${font.id}`, label: font.family, accentUse: 'none', accent: null, detail: null,
    primary: { role: 'primary', font, transform: font.transform ?? 'none', tracking: 0, scale: 1 },
  };
}

export function systemFonts(system: TypeSystem): FontEntry[] {
  return [system.primary, system.accent, system.detail].filter((r): r is TypeRole => !!r).map((r) => r.font);
}

export interface ChooseTypeSystemInput {
  lyricsText: string;
  kit: StyleKit | null | undefined;
  random: () => number;
  /** `&font=`: primary face forced */
  forcedPrimary?: string;
  /** `&accent=`: accent face forced */
  forcedAccent?: string;
  fonts?: readonly FontEntry[];
  systems?: readonly TypeSystemSpec[];
  /**
   * Package 6A: the style profile's type systems (fonts.json systems ids; null / empty = all).
   * The seeded, kit-weighted pick runs inside the pool; when every pool system is cmap-locked for
   * the lyrics (or unknown), the pick falls back to all systems (with a warning), never crashes.
   */
  pool?: readonly string[] | null;
  /** Package 12D: artistSeed() — the artist's house systems gain weight (src/plan/house.ts); 0 / absent = none */
  artistSeed?: number;
}

/** Selection weight of a system for a kit: the kit leans hard (fonts are the strongest identity cue). */
export function systemWeight(spec: TypeSystemSpec, kit: StyleKit | null | undefined): number {
  return (spec.weight ?? 1) * familyAffinity(kit, spec.families) ** 2;
}

function weightedPick<T>(items: readonly { item: T; w: number }[], random: () => number): T | null {
  let total = 0;
  for (const it of items) total += it.w;
  if (!(total > 0)) return null;
  let r = random() * total;
  for (const it of items) {
    r -= it.w;
    if (r < 0) return it.item;
  }
  return items[items.length - 1].item;
}

/**
 * The song's type system: a weighted (style kit), seeded pick among the approved systems whose
 * faces all pass the cmap lock. Falls back to a single unlocked face, then to the first font.
 */
export function chooseTypeSystem(input: ChooseTypeSystemInput): { system: TypeSystem; warnings: string[] } {
  // a song in another script also gets that script's faces (Latin songs never see them)
  const script = lyricScript(input.lyricsText);
  const fonts = input.fonts ?? fontsFor(script);
  const own = script === 'latin' ? [] : INTL_SYSTEMS.filter((s) => s.script?.includes(script));
  const specs = input.systems ?? [...TYPE_SYSTEMS, ...own];
  const warnings: string[] = [];
  const text = input.lyricsText;
  let candidates = specs
    .map((spec) => ({ spec, system: resolveSystem(spec, fonts) }))
    .filter((c): c is { spec: TypeSystemSpec; system: TypeSystem } => !!c.system && systemAvailable(c.system, text));
  const has = getFontCoverage().hasChar;
  if (!candidates.length && !input.systems && own.length && has) {
    // a rare sign no face has: the script's faces that miss the fewest, instead of a Latin face that misses all
    const signs = [...new Set(text.replace(/[\s\p{Cf}]/gu, ''))];
    const rated = own.map((spec) => ({ spec, system: resolveSystem(spec, fonts) }))
      .filter((c): c is { spec: TypeSystemSpec; system: TypeSystem } => !!c.system)
      .map((c) => ({ ...c, missing: Math.max(...systemFonts(c.system).map((f) => signs.filter((ch) => !has(f, ch)).length)) }));
    const least = Math.min(...rated.map((c) => c.missing));
    candidates = rated.filter((c) => c.missing <= least + 1);
    if (least > 0) warnings.push(`${least} rare character(s) of these lyrics are in no bundled ${script} face`);
  }

  let system: TypeSystem | null = null;
  // package 6A: narrow to the profile's pool (debug &font= below still wins over it)
  let pooled = candidates;
  if (input.pool && input.pool.length) {
    const allowed = new Set(input.pool.map((id) => RETIRED_SYSTEMS[id] ?? id));
    const inPool = candidates.filter((c) => allowed.has(c.spec.id));
    if (inPool.length) pooled = inPool;
    else {
      // the pack's faces lack a letter of this song: take the nearest kind of type, not any
      const wanted = new Set(specs.filter((s) => allowed.has(s.id)).flatMap((s) => s.families ?? []));
      const akin = candidates.filter((c) => c.spec.families?.some((f) => wanted.has(f)));
      if (akin.length) pooled = akin;
      warnings.push(`no type system of the style profile (${input.pool.join(', ')}) can set these lyrics; using ${akin.length ? 'related' : 'all'} systems`);
    }
  }
  const forced = input.forcedPrimary ? getFont(input.forcedPrimary, fonts) : undefined;
  if (input.forcedPrimary) {
    if (!forced || !isFontAvailable(forced, text)) {
      warnings.push(`font "${input.forcedPrimary}" is unknown or locked for this song`);
    } else {
      const withIt = candidates.filter((c) => c.system.primary.font.id === forced.id);
      system = weightedPick(withIt.map((c) => ({ item: c.system, w: systemWeight(c.spec, input.kit) })), input.random) ?? soloSystem(forced);
    }
  }
  const house = houseLean(input.artistSeed ?? 0, pooled.map((c) => ({ id: c.spec.id, weight: systemWeight(c.spec, input.kit) })));
  system ??= weightedPick(pooled.map((c) => ({ item: c.system, w: systemWeight(c.spec, input.kit) * (house.get(c.spec.id) ?? 1) })), input.random);
  if (!system) {
    const font = getFontForSong(text, input.random, fonts);
    if (!isFontAvailable(font, text)) warnings.push(`every font is locked for these lyrics; using "${font.id}" with substitutions`);
    system = soloSystem(font);
  }

  if (input.forcedAccent) {
    const accent = getFont(input.forcedAccent, fonts);
    const transform: FontTransform = accent?.transform === 'uppercase' ? 'uppercase'
      : system.primary.transform === 'uppercase' ? 'lowercase' : accent?.transform ?? 'none';
    if (!accent || !isFontAvailable(accent, text, [transform])) {
      warnings.push(`accent font "${input.forcedAccent}" is unknown or locked for this song`);
    } else {
      system = {
        ...system,
        id: `${system.id}+${accent.id}`,
        accent: { role: 'accent', font: accent, transform, tracking: 0, scale: 1 },
        accentUse: system.accentUse === 'none' ? 'hero' : system.accentUse,
      };
    }
  }
  return { system, warnings };
}

// ---- which word gets which face --------------------------------------------------------

export interface WordRoleInput {
  isHero: boolean;
  /** the lyric word as written */
  text: string;
  section: SectionKind;
  wordCount: number;
  /** the word carries the line's concept (PlanLine.conceptWordIndex) */
  isConcept: boolean;
  /** the word is a hook of the song (repeated ≥ HOOK_MIN times, see hookWords()) */
  isHook: boolean;
}

export const HOOK_MIN = 3;

/**
 * Connector words a title designer sets small (articles, short prepositions / conjunctions):
 * "the", "of", "&". Pronouns and verbs are never demoted — they carry the line.
 */
export const DETAIL_WORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'by', 'for', 'and', 'or', 'nor', 'but', 'as', 'if', 'so', 'than', 'from', 'with', 'into', 'onto',
]);

/** Normalised form used for hooks / stopwords (the plan's normalizeWord: "Don't," → "dont"). */
export function wordKey(text: string): string {
  return normalizeWord(text);
}

/** Words repeated at least HOOK_MIN times in the lyrics (not stopwords). */
export function hookWords(lines: readonly { words: readonly { text: string }[] }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const l of lines) for (const w of l.words) {
    const k = wordKey(w.text);
    if (k.length < (/[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}]/u.test(k) ? 2 : 3) || isStopword(k)) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n >= HOOK_MIN).map(([k]) => k));
}

/**
 * The face of one word. Accent is meaningful and sparse: only ever the line's hero word, and
 * per the system's accentUse (every hero / chorus heroes / chorus+bridge heroes that are a hook
 * or carry a concept). Detail: short connector words of longer lines, never the hero.
 * Deterministic in its inputs, so a repeated chorus line gets the same treatment every time.
 */
export function wordRole(system: TypeSystem, w: WordRoleInput): FontRole {
  if (w.isHero) {
    if (!system.accent) return 'primary';
    switch (system.accentUse) {
      case 'hero': return 'accent';
      case 'chorus': return w.section === 'chorus' ? 'accent' : 'primary';
      case 'sparse': return (w.section === 'chorus' || w.section === 'bridge') && (w.isHook || w.isConcept) ? 'accent' : 'primary';
      default: return 'primary';
    }
  }
  if (system.detail && w.wordCount >= 3 && DETAIL_WORDS.has(wordKey(w.text))) return 'detail';
  return 'primary';
}

export function roleOf(system: TypeSystem, role: FontRole): TypeRole {
  return (role === 'accent' ? system.accent : role === 'detail' ? system.detail : null) ?? system.primary;
}

// ---- optical normalisation -------------------------------------------------------------

/**
 * A lower-case word may rise this much above the primary's own top (caps, or its ascenders):
 * keeps tall script / italic ascenders from running into the rows the layout set around it.
 */
export const ASCENT_LIMIT = 1.1;

/** Ink top of a word in this face + case, at font size 1 (caps only → cap height). */
export function inkTop(m: LayoutFontMetrics, transform: FontTransform): number {
  return transform === 'uppercase' ? m.capHeight : Math.max(m.capHeight, m.ascent ?? m.capHeight);
}

/**
 * Height the word anchors on (layout anchor y = 1): caps → cap height; lower / mixed case →
 * its ink top, so a centred word is centred on its real letters (ascenders included).
 */
export function anchorHeight(m: LayoutFontMetrics, transform: FontTransform): number {
  return inkTop(m, transform);
}

/** How tall a word in this face + case reads, at font size 1. */
export function visualHeight(m: LayoutFontMetrics, transform: FontTransform): number {
  if (transform === 'uppercase') return m.capHeight;
  return Math.min(m.capHeight, Math.max(0.72 * m.capHeight, m.xHeight / X_TO_CAP));
}

/**
 * Size of a word in `role` relative to the primary at the same layout font size, so that
 * mixed faces read equally tall (× optical correction × role scale). Primary → its scale (1).
 */
export function roleSizeFactor(primary: TypeRole, primaryMetrics: LayoutFontMetrics, role: TypeRole, metrics: LayoutFontMetrics): number {
  if (role.role === 'primary' || role.font === primary.font && role.transform === primary.transform) return role.scale;
  const k = visualHeight(primaryMetrics, primary.transform) / Math.max(1e-3, visualHeight(metrics, role.transform)) * (role.font.optical ?? 1);
  // never taller than the primary's own letters by more than ASCENT_LIMIT; a light script whose
  // thin ascenders hit the limit long before its body reads as tall may ask for more (optical > 1)
  const limit = (ASCENT_LIMIT * Math.max(1, role.font.optical ?? 1) * inkTop(primaryMetrics, primary.transform)) / Math.max(1e-3, inkTop(metrics, role.transform));
  return Math.min(k, Math.max(limit, 1e-3)) * role.scale;
}

/** Layout metrics of the system: the primary's, with the anchor height = its anchor height. */
export function layoutMetrics(primary: TypeRole, m: LayoutFontMetrics): LayoutFontMetrics {
  return { ...m, capHeight: anchorHeight(m, primary.transform) };
}

/** Short description for the debug panel / song log. */
export function describeSystem(s: TypeSystem): string {
  const r = (x: TypeRole | null) => (x ? `${x.font.id}${x.transform !== x.font.transform ? `(${x.transform})` : ''}` : '');
  return `type ${s.id}: ${[r(s.primary), s.accent ? `+ ${r(s.accent)} [${s.accentUse}]` : '', s.detail ? `· detail ${r(s.detail)}` : ''].filter(Boolean).join(' ')}`;
}
