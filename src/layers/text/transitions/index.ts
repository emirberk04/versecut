// Transition registry (Stage 6D). To add a transition:
//   1. create ./myTransition.ts exporting a `Transition` and its `TransitionMeta` (copy push.ts);
//   2. register it below with a stable kebab-case id (ids end up in plans — never rename);
//   3. tag meta.families, meta.cameraModes (modes of the IN-line it works with) and
//      meta.transitionUse (where in the song it belongs); transitions.test.ts covers the contract.
// PlanBuilder picks from listTransitions(); the Director times the window; the TextLayer applies it.
import { createRegistry } from '../../registry';
import { cardFlip, cardFlipMeta } from './cardFlip';
import { flyThrough, flyThroughMeta } from './flyThrough';
import { journey, journeyMeta } from './journey';
import { morph, morphMeta } from './morph';
import { push, pushMeta } from './push';
import { shapeMatch, shapeMatchMeta } from './shapeMatch';
import { shatter, shatterMeta } from './shatter';
import { stackCollapse, stackCollapseMeta } from './stackCollapse';
import { ticker, tickerMeta } from './ticker';
import { callResponse, callResponseMeta } from './callResponse';
import { barsCarry, barsCarryMeta } from './barsCarry';
import { flapSwap, flapSwapMeta } from './flapSwap';
import { irisCut, irisCutMeta } from './irisCut';
import { lapDissolveLuma, lapDissolveLumaMeta } from './lapDissolveLuma';
import { matchCut, matchCutMeta } from './matchCut';
import { scaleCut, scaleCutMeta } from './scaleCut';
import { stackToPoster, stackToPosterMeta } from './stackToPoster';
import { wipeInk, wipeInkMeta } from './wipeInk';
import type { Transition, TransitionMeta } from './types';
import { worldTurn, worldTurnMeta } from './worldTurn';

export * from './types';

const registry = createRegistry<Transition, TransitionMeta>('transition');

export const registerTransition = registry.register;
export const getTransition = registry.get;
export const getTransitionMeta = registry.meta;
export const listTransitions = registry.list;

registerTransition('push', push, pushMeta);
registerTransition('morph', morph, morphMeta);
registerTransition('journey', journey, journeyMeta);
registerTransition('world-turn', worldTurn, worldTurnMeta);
registerTransition('fly-through', flyThrough, flyThroughMeta);
registerTransition('stack-collapse', stackCollapse, stackCollapseMeta);
registerTransition('card-flip', cardFlip, cardFlipMeta);
registerTransition('shatter', shatter, shatterMeta);
registerTransition('ticker', ticker, tickerMeta);
registerTransition('shape-match', shapeMatch, shapeMatchMeta);
// Package 12A
registerTransition('call-response', callResponse, callResponseMeta);
registerTransition('bars-carry', barsCarry, barsCarryMeta);
registerTransition('flap-swap', flapSwap, flapSwapMeta);
registerTransition('iris-cut', irisCut, irisCutMeta);
registerTransition('lap-dissolve-luma', lapDissolveLuma, lapDissolveLumaMeta);
registerTransition('match-cut', matchCut, matchCutMeta);
registerTransition('scale-cut', scaleCut, scaleCutMeta);
registerTransition('stack-to-poster', stackToPoster, stackToPosterMeta);
registerTransition('wipe-ink', wipeInk, wipeInkMeta);
