// Entrance registry. To add an entrance:
//   1. create ./myEntrance.ts exporting an `Entrance` and its `EntranceMeta` (copy maskUp.ts);
//   2. register it below with a stable kebab-case id (ids end up in plans — never rename);
//   3. tag meta.families (src/plan/styleKit.ts) — the song's style kit leans the choice;
//   4. text.test.ts / entrances.test.ts cover the generic contract (rest at 1, hidden at 0, no clip at rest).
// PlanBuilder picks from listEntrances(); nothing else needs to change.
import { createRegistry } from '../../registry';
import { blurIn, blurInMeta } from './blurIn';
import { dropBounce, dropBounceMeta } from './dropBounce';
import { fromBehindCamera, fromBehindCameraMeta } from './fromBehindCamera';
import { letterRise, letterRiseMeta } from './letterRise';
import { maskUp, maskUpMeta } from './maskUp';
import { zoomPunch, zoomPunchMeta } from './zoomPunch';
import { trackingIn, trackingInMeta } from './trackingIn';
import { randomLetters, randomLettersMeta } from './randomLetters';
import { typewriter, typewriterMeta } from './typewriter';
import { scramble, scrambleMeta } from './scramble';
import { flip3d, flip3dMeta } from './flip3d';
import { splitCenter, splitCenterMeta } from './splitCenter';
import { elasticPop, elasticPopMeta } from './elasticPop';
import { outlineFill, outlineFillMeta } from './outlineFill';
import { sweepReveal, sweepRevealMeta } from './sweepReveal';
import { glitchIn, glitchInMeta } from './glitchIn';
import { spinIn, spinInMeta } from './spinIn';
import { echoTrail, echoTrailMeta } from './echoTrail';
import { sliceIn, sliceInMeta } from './sliceIn';
import { liquid, liquidMeta } from './liquid';
import { fromAfar, fromAfarMeta } from './fromAfar';
import { slideBlur, slideBlurMeta } from './slideBlur';
import { riseTilt, riseTiltMeta } from './riseTilt';
import { turnY, turnYMeta } from './turnY';
import { cutOn, cutOnMeta } from './cutOn';
import { syllableStep, syllableStepMeta } from './syllableStep';
import { bassBars, bassBarsMeta } from './bassBars';
import { quickCutIn, quickCutInMeta } from './quickCutIn';
import { kirlianBurn, kirlianBurnMeta } from './kirlianBurn';
import { lightPen, lightPenMeta } from './lightPen';
import { searchlight, searchlightMeta } from './searchlight';
import { smearSnap, smearSnapMeta } from './smearSnap';
import { stamp, stampMeta } from './stamp';
import { inkBloom, inkBloomMeta } from './inkBloom';
import { expose, exposeMeta } from './expose';
import { irisIn, irisInMeta } from './irisIn';
import { scratchEtch, scratchEtchMeta } from './scratchEtch';
import { typeset, typesetMeta } from './typeset';
import type { Entrance, EntranceMeta } from './types';

export * from './types';

const registry = createRegistry<Entrance, EntranceMeta>('entrance');

export const registerEntrance = registry.register;
export const getEntrance = registry.get;
export const getEntranceMeta = registry.meta;
export const listEntrances = registry.list;

/** Used when a plan references an id that is not registered. */
export const DEFAULT_ENTRANCE_ID = 'mask-up';

registerEntrance('mask-up', maskUp, maskUpMeta);
registerEntrance('letter-rise', letterRise, letterRiseMeta);
registerEntrance('zoom-punch', zoomPunch, zoomPunchMeta);
registerEntrance('from-behind-camera', fromBehindCamera, fromBehindCameraMeta);
registerEntrance('blur-in', blurIn, blurInMeta);
registerEntrance('drop-bounce', dropBounce, dropBounceMeta);

// Stage 6 (expansion): 18 more from the docs catalogue — every one tagged with style families
registerEntrance('tracking-in', trackingIn, trackingInMeta);
registerEntrance('random-letters', randomLetters, randomLettersMeta);
registerEntrance('typewriter', typewriter, typewriterMeta);
registerEntrance('scramble', scramble, scrambleMeta);
registerEntrance('flip-3d', flip3d, flip3dMeta);
registerEntrance('split-center', splitCenter, splitCenterMeta);
registerEntrance('elastic-pop', elasticPop, elasticPopMeta);
registerEntrance('outline-fill', outlineFill, outlineFillMeta);
registerEntrance('sweep-reveal', sweepReveal, sweepRevealMeta);
registerEntrance('glitch-in', glitchIn, glitchInMeta);
registerEntrance('spin-in', spinIn, spinInMeta);
registerEntrance('echo-trail', echoTrail, echoTrailMeta);
registerEntrance('slice-in', sliceIn, sliceInMeta);
registerEntrance('liquid', liquid, liquidMeta);
registerEntrance('from-afar', fromAfar, fromAfarMeta);
registerEntrance('slide-blur', slideBlur, slideBlurMeta);
registerEntrance('rise-tilt', riseTilt, riseTiltMeta);
registerEntrance('turn-y', turnY, turnYMeta);

// Paket 11A (docs/genisletme-hareket.md §1): the expansion wave — usage rules in src/plan/motionRules.ts
registerEntrance('cut-on', cutOn, cutOnMeta);
registerEntrance('syllable-step', syllableStep, syllableStepMeta);
registerEntrance('bass-bars', bassBars, bassBarsMeta);
registerEntrance('quick-cut-in', quickCutIn, quickCutInMeta);
registerEntrance('kirlian-burn', kirlianBurn, kirlianBurnMeta);
registerEntrance('light-pen', lightPen, lightPenMeta);
registerEntrance('searchlight', searchlight, searchlightMeta);
registerEntrance('smear-snap', smearSnap, smearSnapMeta);
registerEntrance('stamp', stamp, stampMeta);
registerEntrance('ink-bloom', inkBloom, inkBloomMeta);
registerEntrance('expose', expose, exposeMeta);
registerEntrance('iris-in', irisIn, irisInMeta);
registerEntrance('scratch-etch', scratchEtch, scratchEtchMeta);
registerEntrance('typeset', typeset, typesetMeta);
