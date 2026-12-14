// Paket 11A — usage rules for the expansion entrances and layouts (docs/genisletme-hareket.md
// §1, §4). The family tags (styleKit.ts familyAffinity) only LEAN a choice; these rules say
// where an item belongs at all, so that a language is used as a language and never sprinkled:
// cut-on is the reduction language of raw / editorial songs (and sparse in cinematic), never in a
// kinetic pop song; syllable-step only with real sung syllables; Bass bars open a block; the iris
// opens one; quick cuts only with energy; the Kirlian corona never in a verse.
//
// PlanBuilder multiplies every entrance / layout weight by `entranceBoost` / `layoutBoost`
// (1 = no opinion; 0 = not here) and reports what it used with `note`. Deterministic, no
// randomness of its own. Table at the top.
import type { LyricLine, LyricWord, SectionKind, VocalInfo } from '../core/types';
import type { StyleFamily, StyleKit } from './styleKit';
import { adlibWords } from './adlib';
import { isTurkish } from '../core/text/language';
import { normalizeWord } from './stopwords';
import { isTurkishNegation } from './turkishWords';

/** entrances that only run where their rule allows (not part of the generic "every entrance shows up" checks) */
export const GATED_ENTRANCES: ReadonlySet<string> = new Set([
  'cut-on', 'syllable-step', 'bass-bars', 'quick-cut-in', 'kirlian-burn', 'light-pen', 'searchlight',
  'smear-snap', 'stamp', 'ink-bloom', 'expose', 'iris-in', 'scratch-etch', 'typeset',
]);

export const RULES = {
  /** cut-on: share of a block's lines it may take at most */
  cutOnShare: 0.5,
  /** a family must weigh at least this in the song's kit for its gated items */
  kitMin: 0.5,
  /** syllable-step: a hero sung over ≥ this many real fragments, this long, with this many letters */
  syllables: { fragments: 2, minSec: 0.6, letters: 4 },
} as const;

/** concepts of the night / light / road world (light-pen) */
const NIGHT = new Set(['night', 'city', 'drive', 'road', 'light', 'star', 'neon', 'car', 'sky', 'moon', 'fire']);
/** concepts of memory and home (expose: a photograph developing) */
const MEMORY = new Set(['home', 'memory', 'time', 'past', 'photo', 'dream', 'mother', 'family', 'remember']);
const NEGATION = new Set(['no', 'not', 'never', "don't", "can't", "won't", 'nobody', 'nothing', 'stop', "ain't", 'nah', 'nope']);

export interface RuleLine {
  section: SectionKind;
  intensity: number;
  blockIndex: number;
  /** the first line of its section block */
  blockFirst: boolean;
  /** the first line of a chorus block */
  chorusEntry: boolean;
  line: LyricLine;
  heroWordIndex: number;
  heroVocal: VocalInfo | null;
  wordSynced: boolean;
  conceptId: string | null;
}

const isNo = (t: string) => (isTurkish(t) ? isTurkishNegation(normalizeWord(t)) : NEGATION.has(bare(t)));
const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** the hero is sung over real fragments (LRCLIB word sync), long enough to build in steps */
export function syllableHero(hero: LyricWord | undefined, vocal: VocalInfo | null, wordSynced: boolean): boolean {
  if (!wordSynced || !hero) return false;
  const syl = hero.syllableTimes;
  if (!syl || syl.length < RULES.syllables.fragments) return false;
  if (vocal && (vocal.style === 'melisma' || vocal.style === 'spelled' || vocal.style === 'stutter')) return false;
  const letters = [...hero.text].filter((c) => /\p{L}/u.test(c)).length;
  return letters >= RULES.syllables.letters && hero.end - hero.start >= RULES.syllables.minSec;
}

export class MotionRules {
  private readonly kit: StyleKit;
  private readonly blockLines = new Map<number, number>();
  private readonly blockCuts = new Map<number, number>();

  constructor(kit: StyleKit) {
    this.kit = kit;
  }

  private kitIn(fams: readonly StyleFamily[]): number {
    let best = 0;
    for (const f of fams) best = Math.max(best, this.kit.weights[f] ?? 0);
    return best;
  }

  /** weight multiplier of entrance `id` for this line (`role`: the normal words or the hero) */
  entranceBoost(id: string, l: RuleLine, role: 'word' | 'hero'): number {
    const min = RULES.kitMin;
    const hero = l.line.words[l.heroWordIndex];
    switch (id) {
      case 'cut-on': {
        const reduce = this.kitIn(['raw', 'editorial']);
        let k = reduce >= 0.6 ? 2.4 : this.kitIn(['cinematic']) >= 0.6 ? 0.5 : 0;
        if (k === 0) return 0;
        // at most half the lines of a block (it is a choice, not a default everywhere)
        const seen = this.blockLines.get(l.blockIndex) ?? 0;
        const cuts = this.blockCuts.get(l.blockIndex) ?? 0;
        if (cuts + 1 > Math.ceil(RULES.cutOnShare * (seen + 1) - 1e-9)) return 0;
        if (l.section === 'chorus') k *= 0.4;
        if (l.section === 'bridge') k *= 1.5;
        return k;
      }
      case 'syllable-step':
        return role === 'hero' && syllableHero(hero, l.heroVocal, l.wordSynced) ? 2.2 : 0;
      case 'bass-bars':
        if (this.kitIn(['cinematic', 'editorial']) < min) return 0;
        return l.chorusEntry ? 2.2 : l.blockFirst ? 1.4 : 0.5;
      case 'quick-cut-in':
        if (this.kitIn(['kinetic', 'raw']) < min || l.intensity < 0.5) return 0;
        return l.chorusEntry ? 2 : 1;
      case 'kirlian-burn':
        if (this.kitIn(['neon', 'raw']) < min) return 0;
        return l.section === 'verse' || l.section === 'intro' || l.section === 'outro' ? 0 : 1;
      case 'light-pen': {
        if (this.kitIn(['neon', 'dreamy']) < min - 0.05) return 0;
        let k = l.conceptId && NIGHT.has(l.conceptId) ? 2 : 1;
        if (l.heroVocal?.style === 'held') k *= 1.5;
        return k;
      }
      case 'searchlight':
        if (this.kitIn(['cinematic', 'raw']) < min - 0.05) return 0;
        return l.section === 'chorus' ? 0.3 : l.section === 'verse' ? 0.8 : 1.6;
      case 'smear-snap':
        if (this.kitIn(['kinetic']) < min - 0.05) return 0;
        return l.heroVocal?.style === 'shout' ? 2 : 1;
      case 'stamp': {
        if (this.kitIn(['editorial', 'raw']) < min - 0.05) return 0;
        return isNo(hero?.text ?? '') || /!$/.test(hero?.text ?? '') ? 2 : 1;
      }
      case 'ink-bloom':
        return this.kitIn(['dreamy', 'editorial']) < min - 0.05 ? 0 : 1;
      case 'expose':
        if (this.kitIn(['cinematic', 'dreamy']) < min - 0.1) return 0;
        return l.conceptId && MEMORY.has(l.conceptId) ? 1.8 : l.section === 'outro' ? 1.4 : 1;
      case 'iris-in':
        if (this.kitIn(['cinematic']) < min) return 0;
        return l.blockFirst ? 2 : 0.35;
      case 'scratch-etch':
        return this.kitIn(['raw', 'cinematic']) < min ? 0 : 1;
      case 'typeset':
        return this.kitIn(['editorial']) < min ? 0 : 1;
      default:
        return 1;
    }
  }

  /** weight multiplier of layout `id` for this line */
  layoutBoost(id: string, l: RuleLine): number {
    const lead = l.line.words.length - adlibWords(l.line).size;
    switch (id) {
      case 'corner-caption':
        // small is a decision: quiet lines, never a chorus
        if (l.section === 'chorus' || l.intensity > 0.55 || lead > 10) return 0;
        return l.section === 'verse' ? 0.6 : 1.4;
      case 'billing-block':
        return lead >= 2 && lead <= 4 ? 1.2 : 0;
      case 'kruger-bar':
        if (lead > 9) return 0;
        return this.kitIn(['editorial', 'raw']) >= 0.45 ? 1 : 0.3;
      case 'diagonal-stair':
        return lead >= 3 ? 1 : 0;
      case 'swiss-grid':
        return lead >= 2 ? 1 : 0;
      default:
        return 1;
    }
  }

  /** a text line was planned with these entrances */
  note(blockIndex: number, ids: readonly string[]): void {
    this.blockLines.set(blockIndex, (this.blockLines.get(blockIndex) ?? 0) + 1);
    if (ids.includes('cut-on')) this.blockCuts.set(blockIndex, (this.blockCuts.get(blockIndex) ?? 0) + 1);
  }
}
