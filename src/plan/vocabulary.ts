// Song vocabulary — a hand-made edit repeats a handful of moves; it does not show the editor's
// whole toolbox. The variety audit (scripts/calibration/variety.calib.ts) showed every song
// walking through ~19 hero entrances and ~13 layouts, so songs differed in their scene and type
// but MOVED alike. Each song now draws a small core set per category (seeded, leaning to the style
// kit); everything outside it stays possible as a rare accent.
//
//   category      | core | outside weight
//   --------------+------+---------------
//   word entrance |   6  |  .05
//   hero entrance |   8  |  .06
//   layout        |   7  |  .08   (at least two per camera mode)
//   transition    |   6  |  .10
//   doodle        |  10  |  .20   (a doodle the line's concept asks for is never held back)
//
// Half of a core set is drawn from the options made for quiet sections, half from those made for
// choruses, so every section keeps something of its own. Pools not clearly larger than the core
// are left alone (custom style pools, small test registries).
import type { SectionKind } from '../core/types';
import { familyAffinity, type StyleFamily, type StyleKit } from './styleKit';
import { rng } from './seed';

export const VOCABULARY = {
  word: { core: 6, outside: 0.05, salt: 0x51 },
  hero: { core: 8, outside: 0.06, salt: 0x52 },
  layout: { core: 7, outside: 0.08, salt: 0x53 },
  transition: { core: 6, outside: 0.1, salt: 0x54 },
  doodle: { core: 10, outside: 0.2, salt: 0x55 },
} as const;
export type VocabularyKind = keyof typeof VOCABULARY;

export interface VocabularyOption {
  id: string;
  families?: readonly StyleFamily[];
  weight?: number;
  bestFor?: readonly SectionKind[];
  /** selection groups that must keep at least two members in the core (camera modes) */
  groups?: readonly string[];
}

/** The song's core set of one category; null = the pool is too small to narrow. */
export function songVocabulary(kind: VocabularyKind, options: readonly VocabularyOption[], seed: number, kit: StyleKit | null | undefined): Set<string> | null {
  const { core, salt } = VOCABULARY[kind];
  if (options.length < core * 1.6) return null;
  const random = rng((seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0);
  // weighted order without replacement (Efraimidis–Spirakis): key = u^(1/w)
  const order = options
    .map((o) => ({ o, key: random() ** (1 / Math.max(1e-3, (o.weight ?? 1) * familyAffinity(kit, o.families) ** 2)) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.o);
  const out = new Set<string>();
  const loud = (o: VocabularyOption) => !o.bestFor || o.bestFor.includes('chorus');
  const quiet = (o: VocabularyOption) => !o.bestFor || o.bestFor.includes('verse');
  const take = (n: number, ok: (o: VocabularyOption) => boolean) => {
    for (const o of order) {
      if (n <= 0) return;
      if (out.has(o.id) || !ok(o)) continue;
      out.add(o.id);
      n--;
    }
  };
  for (const g of new Set(options.flatMap((o) => o.groups ?? []))) {
    const have = order.filter((o) => out.has(o.id) && o.groups?.includes(g)).length;
    take(2 - have, (o) => !!o.groups?.includes(g));
  }
  const left = core - out.size;
  take(Math.ceil(left / 2), quiet);
  take(core - out.size, loud);
  take(core - out.size, () => true);
  return out;
}

/** Weight multiplier of an option: 1 in the core (or without a vocabulary), small outside it. */
export function vocabularyWeight(kind: VocabularyKind, core: Set<string> | null, id: string): number {
  return !core || core.has(id) ? 1 : VOCABULARY[kind].outside;
}
