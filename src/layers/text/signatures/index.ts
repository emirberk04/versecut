// Hook signature compositions (package 1B) — layouts that are never picked by the plan's normal
// layout choice: src/plan/signature.ts gives them to every occurrence of the song's hook line
// (PlanLine.signature). Same Layout contract as ./layouts (pure, everything inside the viewport,
// nothing cropped); LayoutInput.keyWords says which words form the logotype.
// Ids must match SIGNATURES in src/plan/signature.ts (signature.test.ts checks).
import { createRegistry } from '../../registry';
import type { Layout, LayoutMeta } from '../layouts/types';
import { sigCascade, sigCascadeMeta } from './cascade';
import { sigLockup, sigLockupMeta } from './lockup';
import { sigMarquee, sigMarqueeMeta } from './marquee';
import { sigTucked, sigTuckedMeta } from './tucked';

const registry = createRegistry<Layout, LayoutMeta>('signature');

export const getSignatureLayout = registry.get;
export const getSignatureLayoutMeta = registry.meta;
export const listSignatureLayouts = registry.list;

registry.register('sig-lockup', sigLockup, sigLockupMeta);
registry.register('sig-marquee', sigMarquee, sigMarqueeMeta);
registry.register('sig-tucked', sigTucked, sigTuckedMeta);
registry.register('sig-cascade', sigCascade, sigCascadeMeta);
