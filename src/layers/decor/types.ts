// Decor layer (Stage 5) — shared types. The decor layer is the "meaning" layer: concept effects
// (animated emoji, hand-drawn drawings) and follower symbols attached to the lyric's words.
import type { EmojiUse, FollowerId } from '../../plan/concepts';
import type { MotionDirection } from '../../core/types';
import type { StyleFamily } from '../../plan/styleKit';
import type { DoodleId } from './doodles';

export type { EmojiUse, FollowerId, DoodleId };

/** What a line gets on the decor layer (Stage 6E: up to two items per line — see schedule.ts). */
export type DecorKind =
  | 'emoji-pop'        // animated emoji popping in free space beside the word (40–70 % of hero height)
  | 'emoji-particles'  // a small instanced burst / rain / rise of the emoji
  | 'silhouette'       // big dim palette-tinted emoji silhouette on the free side of the screen
  | 'drawing'          // concept icon redrawn with Rough.js, drawn in stroke by stroke, boiling, erased
  | 'follower'         // tracking symbol on the hero word (circle, underline, highlighter …)
  | 'sticker'          // package 12B: die-cut sticker (Fluent colour / OpenMoji line) pressed on beside the word
  | 'doodle';          // Stage 6E: hand-drawn motion / annotation mark on a word (doodles.ts)

export type ParticleMode = 'burst' | 'rain' | 'rise';

export const DECOR_KINDS: readonly DecorKind[] = ['emoji-pop', 'emoji-particles', 'silhouette', 'drawing', 'follower', 'sticker', 'doodle'];
export const FOLLOWER_IDS: readonly FollowerId[] = ['circle', 'underline', 'scribble', 'highlighter', 'brackets', 'orbit', 'sparkles', 'bounce'];

export interface DecorCue {
  lineIndex: number;
  kind: DecorKind;
  /** concept behind the cue (null: a section-character follower) */
  conceptId: string | null;
  /** word the effect attaches to; −1 = the line's live hero word (followers) */
  wordIndex: number;
  /** Noto codepoint folder (emoji kinds) */
  emoji?: string;
  particles?: ParticleMode;
  /** package 12B: the concept's sticker art ('fluent/<file>' | 'openmoji/<HEX>'); the item picks the one that suits kit + palette */
  sticker?: readonly string[];
  /** icon id (drawing) */
  drawing?: string;
  follower?: FollowerId;
  /** a large decor moment: takes the big-move slot, yields to camera / text big moves */
  big: boolean;
  /** 0..1: verse quiet, chorus richer, last chorus 1 */
  intensity: number;
  seed: number;
  /** song time the cue is anchored to (the attached word's start) */
  time: number;
  /** follower that recurs as the section's "character" (not tied to a concept) */
  character?: boolean;
  /** Stage 6E: doodle id (kind 'doodle') */
  doodle?: DoodleId;
  /** Stage 6E: speed lines — the motion direction of the entrance / transition they trail */
  dir?: MotionDirection;
  /** Stage 6E: edit family whose pen draws the doodle (weight, roughness, boil rate) */
  family?: StyleFamily;
  /** Stage 6E: 0 = the line's concept / character item, 1 = its second item (a doodle) */
  slot?: 0 | 1;
  /** Package 12D: stay on this word even when it is set small (the line's other mark is on another word) */
  pinned?: boolean;
}

/** Hand-drawn kinds (the density targets count these). */
export const isHandDrawn = (c: Pick<DecorCue, 'kind'> | null | undefined): boolean =>
  !!c && (c.kind === 'drawing' || c.kind === 'follower' || c.kind === 'doodle');

/** Emoji kinds (the emoji spacing counts these; a sticker is an emoji on paper). */
export const isEmoji = (c: Pick<DecorCue, 'kind'> | null | undefined): boolean =>
  !!c && (c.kind === 'emoji-pop' || c.kind === 'emoji-particles' || c.kind === 'silhouette' || c.kind === 'sticker');
