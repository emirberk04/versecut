// Layout registry. To add a layout:
//   1. create ./myLayout.ts exporting a `Layout` and its `LayoutMeta` (copy centerHero.ts);
//   2. register it below with a stable kebab-case id (ids end up in plans — never rename);
//   3. add a case to text.test.ts (every word placed, everything inside the viewport).
// PlanBuilder picks from listLayouts(); nothing else needs to change.
import { createRegistry } from '../../registry';
import { centerHero, centerHeroMeta } from './centerHero';
import { diagonal, diagonalMeta } from './diagonal';
import { scatter3d, scatter3dMeta } from './scatter3d';
import { stack, stackMeta } from './stack';
import { trail, trailMeta } from './trail';
import { circular, circularMeta } from './circular';
import { echoGrid, echoGridMeta } from './echoGrid';
import { edgeVertical, edgeVerticalMeta } from './edgeVertical';
import { giantBack, giantBackMeta } from './giantBack';
import { split, splitMeta } from './split';
import { krugerBar, krugerBarMeta } from './krugerBar';
import { diagonalStair, diagonalStairMeta } from './diagonalStair';
import { cornerCaption, cornerCaptionMeta } from './cornerCaption';
import { swissGrid, swissGridMeta } from './swissGrid';
import { billingBlock, billingBlockMeta } from './billingBlock';
import type { Layout, LayoutMeta } from './types';

export * from './types';

const registry = createRegistry<Layout, LayoutMeta>('layout');

export const registerLayout = registry.register;
export const getLayout = registry.get;
export const getLayoutMeta = registry.meta;
export const listLayouts = registry.list;

/** Used when a plan references an id that is not registered. */
export const DEFAULT_LAYOUT_ID = 'center-hero';

registerLayout('center-hero', centerHero, centerHeroMeta);
registerLayout('stack', stack, stackMeta);
registerLayout('diagonal', diagonal, diagonalMeta);
// Stage 3b: camera-cooperation layouts (meta.cameraModes) — bigger than the screen in their mode
registerLayout('trail', trail, trailMeta);
registerLayout('scatter-3d', scatter3d, scatter3dMeta);
// Stage 6D: the rest of the docs catalogue (every layout tagged with style families)
registerLayout('circular', circular, circularMeta);
registerLayout('split', split, splitMeta);
registerLayout('edge-vertical', edgeVertical, edgeVerticalMeta);
registerLayout('echo-grid', echoGrid, echoGridMeta);
registerLayout('giant-back', giantBack, giantBackMeta);
// Paket 11A (docs/genisletme-hareket.md §4): usage rules in src/plan/motionRules.ts layoutBoost
registerLayout('kruger-bar', krugerBar, krugerBarMeta);
registerLayout('diagonal-stair', diagonalStair, diagonalStairMeta);
registerLayout('corner-caption', cornerCaption, cornerCaptionMeta);
registerLayout('swiss-grid', swissGrid, swissGridMeta);
registerLayout('billing-block', billingBlock, billingBlockMeta);

/** Layout used for a camera mode when the planned one is not built for it. */
export const FALLBACK_LAYOUT_FOR_MODE = { static: 'stack', track: 'trail', journey: 'scatter-3d' } as const;
