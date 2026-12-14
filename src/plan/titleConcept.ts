// Package 12D — title concept: the song's title names an image more often than the lyrics repeat it
// ("Diamonds", "Umbrella"). When the motif count finds nothing, the emblem draws the title's thing
// before it falls back to the hook line's concept (src/layers/decor/emblem.ts). Kept beside the plan
// (a WeakMap, like src/plan/profile.ts), so the Plan contract stays as it is. Pure.
import type { Plan } from '../core/types';
import type { ConceptLookup } from './concepts';

const CONCEPT_OF = new WeakMap<object, string>();

/** The concept a title names (the last one wins a tie on priority: "Broken Heart" → heart), or null. */
export function titleConceptOf(title: string | null | undefined, concepts: ConceptLookup): string | null {
  const clean = (title ?? '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+-\s+.*$/, '');
  const words = clean.split(/[\s/—–]+/).filter(Boolean);
  if (!words.length) return null;
  let best: { id: string; p: number } | null = null;
  for (const id of concepts.matchLine(words)) {
    const e = id ? concepts.entry(id) : undefined;
    if (!id || !e || e.punctuation) continue;
    const p = e.priority ?? 2;
    if (!best || p >= best.p) best = { id, p };
  }
  return best?.id ?? null;
}

export function attachTitleConcept(plan: Plan, id: string | null): void {
  if (id) CONCEPT_OF.set(plan, id);
}

export function planTitleConcept(plan: object): string | null {
  return CONCEPT_OF.get(plan) ?? null;
}
