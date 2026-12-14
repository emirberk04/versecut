// Vocal treatment registry (Stage 3b), keyed by VocalStyle. To add one: create ./myStyle.ts
// exporting a VocalTreatment + VocalMeta, register it below; vocal.test.ts checks the generic
// contract (rest when progress ≥ 1, echoes invisible at rest).
import type { VocalStyle } from '../../../core/types';
import { held, heldMeta } from './held';
import { melisma, melismaMeta } from './melisma';
import { shout, shoutMeta } from './shout';
import { spelled, spelledMeta } from './spelled';
import { stutter, stutterMeta } from './stutter';
import type { VocalMeta, VocalTreatment } from './types';

export * from './types';

const registry = new Map<string, { impl: VocalTreatment; meta: VocalMeta }>();

export function registerVocalTreatment(style: Exclude<VocalStyle, 'normal'>, impl: VocalTreatment, meta: VocalMeta): void {
  if (registry.has(style)) throw new Error(`vocal treatment "${style}" is already registered`);
  registry.set(style, { impl, meta });
}
export const getVocalTreatment = (style: string) => registry.get(style)?.impl;
export const getVocalMeta = (style: string | null | undefined) => (style ? registry.get(style)?.meta : undefined);
export const listVocalTreatments = () => [...registry].map(([id, v]) => ({ id, meta: v.meta }));

registerVocalTreatment('held', held, heldMeta);
registerVocalTreatment('melisma', melisma, melismaMeta);
registerVocalTreatment('spelled', spelled, spelledMeta);
registerVocalTreatment('stutter', stutter, stutterMeta);
registerVocalTreatment('shout', shout, shoutMeta);
