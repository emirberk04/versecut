// Camera-cue scheduler: which camera moves run at a song time (DirectorFrame.camera).
//
// The camera is the second rhythm layer (docs "Kamera hareketleri"): text follows the word,
// the camera follows the beat and the section. WHICH moves a song gets — its camera
// language — comes from its SongMood (CLAUDE.md "Yön ilkesi"), through one of five styles:
//
//   style   picked when (first match wins)
//   ------  ------------------------------------------------------------------------------
//   ballad  energy < 0.42
//   heavy   metal | punk with energy ≥ 0.50, rock with energy ≥ 0.58, alternative with energy ≥ 0.72
//   hype    hiphop with energy ≥ 0.55, electronic | dance with energy ≥ 0.65, or energy ≥ 0.82
//           whatever the genre
//   bounce  energy ≥ 0.45, valence ≥ 0.15 and (pop | dance | kpop | latin | funk | reggae | kids,
//           or major key)
//   groove  everything else (also: no mood known yet)
//
//   Thresholds (STYLE_ENERGY) follow the energy scale of src/plan/mood.ts as recalibrated after
//   the 10-song test of 8 Dec 2026 (solo piano / pads 0.1–0.35, bands with a drum kit 0.45–0.8,
//   dance / hard hip-hop 0.75–0.9). Before, energy sat at 0.36–0.63 for every song, so 8 of 10
//   songs were "groove" and Adele's piano ballad got crash zooms. Rock tags get lower heavy
//   thresholds because guitar walls mask the percussive hits the energy estimate counts
//   (0.47–0.57 on rock loop mixes); "alternative" alone is too wide (Bon Iver … Imagine Dragons)
//   and needs real energy. A ballad never gets a crash zoom, whip pan or beat punch outside the
//   last chorus. To be re-checked with the next 10-song run (the log has every input).
//
//   move        | ballad              | groove            | bounce              | hype                 | heavy
//   ------------+---------------------+-------------------+---------------------+----------------------+---------------------
//   handheld    | 0.12                | 0.22              | 0.25                | 0.40                 | 0.45
//               |   (always on; × (0.75 + 0.5·energy))
//   zoom-punch  | chorus: off         | chorus: every 2nd | chorus: every beat  | chorus: every beat   | chorus: every beat
//   (on beats)  |  (last chorus:      |  beat ·0.5        |  ·0.6, alternating  |  ·0.9                |  ·0.8
//               |  every 4th ·0.25)   | verse: off        |  in/out ("bounce")  | verse: every 2nd     | verse: every 4th
//               | verse: off          |                   | verse: 2nd ·0.3     |  ·0.4                |  ·0.35
//               |   (≥ 150 BPM: every interval doubles; strength × (0.55 + 0.45·line intensity))
//   push-in     | every line, also    | every verse line  | 50 % of verse lines | 30 % of verse lines  | 40 % of verse lines
//   (over line) |  in choruses ·0.9   |  ·0.6             |  ·0.4               |  ·0.3                |  ·0.5
//   pull-back   | breaths ·0.8 +      | breaths ·0.6 +    | breaths ·0.5        | breaths ·0.4         | breaths ·0.5
//               |  50 % of line ends  |  25 % of line ends|                     |                      |
//   roll  (big) | 8 % of chorus line  | 25 %              | 35 %                | 25 %                 | 45 %
//               |  changes            |                   |                     |                      |
//   whip-pan    | never               | 15 % of line      | 25 %                | 50 %                 | 25 %
//         (big) |                     |  changes          |                     |                      |
//   crash-zoom  | never               | 60 % of chorus    | 70 % of chorus      | every chorus start + | every chorus start +
//         (big) |                     |  starts ·0.7      |  starts ·0.7        |  60 % of last-chorus |  50 % of last-chorus
//               |                     |                   |                     |  hero hits ·1.0      |  hero hits ·1.0
//
// Stage 6 — the camera language grows 6 → 13 moves (arc, drift, boom, dolly-zoom, step-zoom,
// dutch-in, rack-focus; src/layers/camera/moves/). Each style has a mix of them (`extras`), and
// every choice — old and new — is additionally leaned by the song's style kit
// (plan.styleKit): weight × lean, lean = (familyAffinity(kit, move.families) / mean)^1.5, so a
// "neon" kinetic song and a "raw" one of the same energy move differently while a neutral kit
// leaves the table as is. New decisions use their own seeded stream (0x6b) and only fill slots:
//
//   slot            | when                                     | options (weight)                        | ballad  groove  bounce  hype  heavy
//   ----------------+------------------------------------------+-----------------------------------------+-----------------------------------
//   over the line   | a static line that got a push-in         | push-in 1 · arc · drift                 | arc .30/.25/.15/.15/.10 · drift .35/.30/.10/.05/.05
//                   | a static chorus line without one         | arc × 0.5 (else nothing)                |
//   section start   | first line of a non-chorus block         | boom (crane onto the new section)       | .45  .35  .25  .30  .35
//   line change     | not first of block, no whip / roll       | rack-focus (any) · dutch-in (chorus)    | rack .35/.20/.05/0/0 · dutch 0/.20/.10/.30/.50
//   block build     | last line before a new block whose first | dolly-zoom (big, budget + cooldown) ·    | dolly .35/.30/.15/.30/.45 · step 0/.25/.50/.70/.50
//                   | line has no crash zoom                   | step-zoom (≥ 2 beats, beat-stepped)      |   (step also before a crash: it ends where the anticipation starts)
//
//   No arc / drift / dutch on a line with a crash zoom; a dutch never meets a roll or whip of the
//   same line; rack focus spans the change (old line leaving → new line landing), so no text is
//   read while it is soft; step-zoom and dolly-zoom silence the beat punches (quiet spans).
//
// Package 11C — two more camera LANGUAGES and eight more moves (docs/genisletme-hareket.md §3):
//
//   still  "locked-off": the camera does not move at all — no handheld, no punches, no line
//          moves, no tracking (every line static), trauma × 0.2, no camera answer to drops /
//          payoffs. The rhythm is in the cuts of the text; long breaths fall to black
//          (moments.ts C8). Picked for raw / editorial kits at low (< 0.42) or very high (≥ 0.80)
//          energy: 45 % of the songs whose kit primary is raw / editorial, 18 % when it is the
//          secondary (LANGUAGE table).
//   oner   one long take: an always-on slow path (move `oner`, pure in the song time) under a
//          loose track of EVERY line with ≥ 3 words (the camera bends to the next line instead of
//          cutting), rack focus on line changes, no punches / whips / rolls / crash zooms.
//          Picked for cinematic / dreamy kits when the mood's own language is ballad or groove:
//          40 % (primary) / 15 % (secondary).
//   A style-profile camera pool that does not allow the language falls back to the mood's own.
//
//   slot (own seeded stream 0x11c) | when                                              | ballad groove bounce hype heavy oner | big
//   -------------------------------+---------------------------------------------------+--------------------------------------+-----
//   snap-zoom   on the hero word   | static chorus line without a crash zoom; cranked  |  0    .06    .12   .30   .25    0    | no
//                                  | in as the hero appears, held ≤ 2 beats            |                                      |
//   fisheye-push on the hero word  | static chorus line; never a ballad                |  0    .09    .40   .36   .22    0    | yes
//   wide-reveal at the block end   | last line of a block that ends in a breath        | .22   .66    .26   .14   .26   .90   | yes
//   carousel    over one line      | the peak's (last chorus') longest static line,    | .72   .81    .36   .27   .27   .95   | yes
//                                  | ≥ max(3 s, 6 beats) on screen; once per song      |                                      | (turn)
//   overhead    over one line      | first line of the break block (no single light)   | .30   .60    .70   .40   .30   .80   | yes
//   split-diopter over the line    | the line answering a question line, or a          | .50   .40    .15   .15   .15   .50   | no
//                                  | giant-back layout                                 |                                      |
//   ascension   after the last line| the song's last line when the song ends on its    | .95   .56    .16   .16   .16   .95   | no
//                                  | vocals (no end card): the line is held            |                                      |
//                                  | ASCENSION_HOLD and the camera rises away from it  |                                      |
//   All × the kit lean; big ones go through the same budget / cooldown / arc gates as the
//   classic big moves (carousel needs 'cameraTurns', the others 'bigCamera'; the break allows
//   the overhead). A line with one of the over-the-line moves gets no push-in / arc / drift /
//   dutch / rack / step, and the wide reveal replaces the breath pull-back.
//   Director moments (moments.ts): a blackout beat is a big move fixed by the plan like a big
//   text entrance (budget + cooldown around it); the single-light block and the title-drop line
//   are locked off (static, no cues).
//
// Stage 3b — camera and text work together. Every line has a camera mode (PlanLine.cameraMode,
// src/plan/cameraMode.ts); the cues below carry a `focus` (what to frame), which the camera
// layer resolves to world space through the text layer's word / letter bounds.
//
//   follow      | ballad              | groove            | bounce              | hype                 | heavy
//   ------------+---------------------+-------------------+---------------------+----------------------+---------------------
//   journeys    | last chorus only    | choruses only     | choruses only       | all planned          | all planned
//   kept        |   (every other planned journey is downgraded to track; so is one that gets no big-move budget)
//   track       | 0.40, leaves 0.30 b | 0.60, 0.20 b      | 0.65, 0.15 b        | 0.85, 0.10 b         | 1.00, 0.05 b
//   tightness   |   (cue intensity: 0 = loose slow spring + wide framing … 1 = stiff snap + tight framing; × (0.8 + 0.2·line
//               |    intensity). "leaves n b" = the focus switches to the next word n beats before it appears.)
//   fly-to      | 1.0 b ·0.4          | 0.75 b ·0.6       | 0.6 b ·0.7          | 0.5 b ·0.9           | 0.4 b ·1.0
//               |   (flight length · intensity = how hard the speed ramp / bank is; clamped to 0.18–0.7 s and to 85 % of the
//               |    time since the previous word)
//   reveal      | 2 b, never rolls    | 1.5 b, 12 %       | 1.5 b, 20 %         | 1 b, 30 %            | 1 b, 30 %
//               |   (% = chance that a chorus reveal rolls 90° / 180° — ×1.5 in the last chorus; needs big budget)
//   hold        | ·0.9, orbit ≥ 2.5 b | ·0.7, orbit ≥ 4 b | ·0.6, orbit ≥ 4 b   | ·0.6, orbit ≥ 4 b    | ·0.7, orbit ≥ 4 b
//   snap        | ·0.4                | ·0.6              | ·0.7                | ·0.9                 | ·1.0
//
//   static line   Stage 3 behaviour (push-in over the line, pull-back at its end …), unchanged.
//   track line    one continuous `track` cue from just before the line appears to the reveal; its
//                 focus is the word being sung and changes per word (focus.since = when,
//                 focus.prevWordIndex = from where); the camera layer springs between targets.
//                 Then a `reveal` (focus mode 'line', wordIndex = hero): it starts one reveal
//                 length before the line begins to leave — but never before the camera has spent
//                 min(half the last word, 1 beat) on the last word — and lasts until the line is
//                 gone. Moves should front-load the motion (fast move, long slow tail). So that
//                 the revealed line can be read, a camera-led line stays 1.5 beats (not 0.5)
//                 after its last word before it leaves into a breath (timeline.ts).
//                 No push-in / line-end pull-back on these lines: the reveal is the pull-back.
//                 The next track line's first word wins over this reveal: the camera switches
//                 to it min(settle time, 70 % of the gap since this line's last word) before it
//                 is sung; the reveal then ends there if it still has REVEAL_MIN_SEC and
//                 REVEAL_KEEP of its length, else it is dropped and the camera springs straight
//                 from the last word to the new line's first word (one move, no out-and-in).
//   journey line  `fly-to` cues from word to word, each ENDING (progress 1) at the word's appear
//                 time, so the camera arrives as the word pops in; focus.prevWordIndex is where
//                 the flight starts (−1: from wherever the camera is). Underneath runs a `track`
//                 cue (reason 'journey') whose focus is the word the camera has arrived on —
//                 what to hold between flights. Then the `reveal`. A journey is ONE big move: it
//                 claims the block's budget for the whole line (its fly-tos are `big`), never runs
//                 on a line with a big hero entrance, and replaces the crash zoom / whip / roll
//                 of its line. Beat punches keep running during a journey.
//   reveal + roll a granted big `reveal` carries rollDeg (90 / 180, direction = sign).
//
// Vocal styles (src/plan/vocal.ts) get their own cues on every line, whatever its mode:
//   held/melisma  camera-led lines only (static lines: the text treatment alone — a push into
//                 one word and back from a wide frame reads as a snap).
//                 `hold-push` over the hold (word start → word end; the last word of a camera-led
//                 line releases into the reveal), focus on the word, intensity = style · (0.5 +
//                 0.5·strength); `hold-orbit` instead when the hold is at least the style's orbit
//                 length. Needs strength ≥ 0.4 and ≥ 1 beat / 0.6 s.
//   spelled       one `letter-snap` per letter, from the letter's appear time to the next one;
//                 focus mode 'letter' + letterIndex ("L-O-V-E"), or mode 'word' when every letter
//                 is its own word ("l o v e").
//   stutter       one `zoom-punch` with focus per repeat (reason 'stutter'), growing in intensity
//                 — a punchy re-frame on each repeat.
//   shout         a `zoom-punch` with focus on the word (reason 'shout') + a small trauma kick.
//   Beat punches pause during spelled / stutter figures and shouts.
//
// Rules (CLAUDE.md §4):
//   • big moves (crash-zoom, whip-pan, roll) share the section block's big-move budget with
//     the text layer (verse 1, chorus 3 …), keep BIG_MOVE_COOLDOWN_BEATS between each other,
//     and never run on, or within the cooldown of, a line whose hero entrance is a big text
//     move ("aynı anda tek büyük şey");
//   • anticipation: every crash-zoom is preceded by a short, small pull-back;
//   • a crash-zoom lands a trauma kick (shake / flash / colour split feed on trauma²);
//   • no punches while a big cue or its anticipation runs, and none during breaths.
//
// Song arc (src/plan/arc.ts) — the camera follows the song's dramaturgy, on top of the rules above:
//   • a block's big camera moves are capped by its arc stage (open 0 · build verse 1 · first
//     chorus 1 · later choruses / peak: the section budget · break 1 · resolve 0);
//   • rolls and rolling reveals ("camera turns") only once the arc unlocks them (2nd chorus on);
//     crash zooms / whips / dolly zooms / journeys only where 'bigCamera' is unlocked;
//   • the break (bridge) gets its own camera language: no beat punches, no whips / rolls /
//     dutch / rack focus — every line a slow slider drift or arc, so the build into the last
//     chorus (a dolly zoom where granted) lands harder.
//
// Everything is a pure function of (plan, beat length, beat phase, style, resolved heroes)
// and the song time: the percentages above are decided by a hash of the line's variantSeed,
// so the same song always gets the same cues, a seek rebuilds exactly the same picture, and
// each chorus repetition differs (variantSeed changes per occurrence). Beat cues need the
// locked beat grid; without it punches fall back to line starts / hero hits.
import { WORD_LEAD_MS } from '../core/timing/wordTiming';
import type { CameraCueState, CameraMoveId, Plan, PlanLine, SectionKind, SongMood, VocalInfo } from '../core/types';
import { songArc, type SongArc } from '../plan/arc';
import { BIG_MOVE_BUDGET, mixSeed } from '../plan/PlanBuilder';
import { budgetFor, motionScale, narrowPool, planStyle } from '../plan/profile';
import type { Pool } from '../style/profile';
import { JOURNEY_MIN_WORDS, TRACK_MIN_WORDS, type CameraMode } from '../plan/cameraMode';
import { rng } from '../plan/seed';
import { isFastLine, phraseChunks, type PhraseChunk } from '../plan/phrases';
import { detectLineVocals, isHoldStyle } from '../plan/vocal';
import { STYLE_FAMILIES, familyAffinity, type StyleKit } from '../plan/styleKit';
import { getCameraMoveMeta } from '../layers/camera/moves';
import { TRACK_ANTICIPATE_GAP_SHARE, trackSettleSec } from '../layers/camera/focus/moves';
import { transitionReadableAt } from '../layers/text/transitions/readable';
import { endWindow } from '../layers/text/titleCard/card';
import { NO_MOMENTS, lightBlockOf, planMoments, titleDropOf, type MomentPlan } from './moments';
import { BIG_MOVE_COOLDOWN_BEATS, type BigMoveClaim } from './bigMoves';
import { entranceSeconds, lineHoldBeats, lineTimeline, transitionSpan, wordAppearTime, type LineTimeline } from './timeline';

export type CameraStyleId = 'ballad' | 'groove' | 'bounce' | 'hype' | 'heavy' | 'still' | 'oner';

export interface PunchRule {
  /** punch on every n-th beat; 0 = off */
  every: number;
  /** 0..1 */
  strength: number;
}

/** Stage 3b: how the camera follows the text in this style (table "follow" at the top). */
export interface FollowStyle {
  /** which planned journeys are kept; the others become track lines */
  journeys: 'last-chorus' | 'chorus' | 'all';
  /** track cue intensity: 0 = loose slow spring, wide framing … 1 = stiff snap, tight framing */
  tightness: number;
  /** track: the focus switches to the next word this many beats before it appears */
  leadBeats: number;
  /** fly-to length in beats / its intensity (speed ramp, bank) */
  flyBeats: number;
  flyIntensity: number;
  /** length of the reveal move, beats */
  revealBeats: number;
  /** chance that a chorus reveal rolls 90° / 180° (big) */
  revealRollChance: number;
  /** hold-push / hold-orbit intensity */
  hold: number;
  /** holds of at least this many beats orbit instead of pushing */
  orbitFromBeats: number;
  /** letter-snap / stutter / shout intensity */
  snap: number;
  /** package 11C (oner): every line with enough words is camera-led, also the ones planned static */
  trackAll?: boolean;
}

export interface CameraStyle {
  id: CameraStyleId;
  follow: FollowStyle;
  /** always-on handheld intensity, 0..1 */
  handheld: number;
  punchChorus: PunchRule;
  punchVerse: PunchRule;
  /** overrides punchChorus in the last chorus when set */
  punchLastChorus?: PunchRule;
  /** punches alternate in / out (sign +1 / −1) */
  bounce: boolean;
  pushIn: { chance: number; strength: number; chorus: boolean };
  pullBack: { strength: number; lineEndChance: number };
  /** chance per chorus line change */
  rollChance: number;
  /** chance per line change */
  whipChance: number;
  crash: { chorusStart: number; lastChorusOnly: boolean; lastChorusHeroes: number; strength: number };
  /** Stage 6 moves (table "Stage 6" at the top) */
  extras: MoveMix;
  /** package 11C moves (table "Package 11C" at the top) */
  more: MoveMix11;
  /** package 11C `still`: the camera never moves (every line static, no cues) */
  locked?: boolean;
  /** × the frame's trauma (still: 0.2); default 1 */
  traumaScale?: number;
  /** package 11C `oner`: intensity of the always-on long-take path (move 'oner'), 0 = none */
  path?: number;
}

/** Package 11C: chances of the new moves in a style (see the slot table at the top). */
export interface MoveMix11 {
  snap: number;
  fisheye: number;
  wide: number;
  carousel: number;
  overhead: number;
  diopter: number;
  ascension: number;
}

/** Stage 6: weights / chances of the new moves in a style (see the slot table at the top). */
export interface MoveMix {
  /** over-the-line alternatives to the push-in (push-in = 1) */
  arc: number;
  drift: number;
  /** crane onto the first line of a non-chorus block */
  boom: number;
  /** line change without a whip / roll: rack focus (any section) / dutch angle (chorus) */
  rack: number;
  dutch: number;
  /** last line before a new block: dolly zoom (big) / step zoom */
  dolly: number;
  step: number;
  /** intensities */
  strength: number;
}

const STYLES: Record<CameraStyleId, CameraStyle> = {
  ballad: {
    more: { snap: 0, fisheye: 0, wide: 0.22, carousel: 0.72, overhead: 0.3, diopter: 0.5, ascension: 0.95 },
    id: 'ballad', handheld: 0.12, bounce: false,
    extras: { arc: 0.3, drift: 0.35, boom: 0.45, rack: 0.35, dutch: 0, dolly: 0.35, step: 0, strength: 0.55 },
    follow: { journeys: 'last-chorus', tightness: 0.4, leadBeats: 0.3, flyBeats: 1, flyIntensity: 0.4, revealBeats: 2, revealRollChance: 0, hold: 0.9, orbitFromBeats: 2.5, snap: 0.4 },
    punchChorus: { every: 0, strength: 0 }, punchVerse: { every: 0, strength: 0 }, punchLastChorus: { every: 4, strength: 0.25 },
    pushIn: { chance: 1, strength: 0.9, chorus: true },
    pullBack: { strength: 0.8, lineEndChance: 0.5 },
    rollChance: 0.08, whipChance: 0,
    crash: { chorusStart: 0, lastChorusOnly: true, lastChorusHeroes: 0, strength: 0.5 },
  },
  groove: {
    more: { snap: 0.06, fisheye: 0.09, wide: 0.66, carousel: 0.81, overhead: 0.6, diopter: 0.4, ascension: 0.56 },
    id: 'groove', handheld: 0.22, bounce: false,
    extras: { arc: 0.25, drift: 0.3, boom: 0.35, rack: 0.2, dutch: 0.2, dolly: 0.3, step: 0.25, strength: 0.65 },
    follow: { journeys: 'chorus', tightness: 0.6, leadBeats: 0.2, flyBeats: 0.75, flyIntensity: 0.6, revealBeats: 1.5, revealRollChance: 0.12, hold: 0.7, orbitFromBeats: 4, snap: 0.6 },
    punchChorus: { every: 2, strength: 0.5 }, punchVerse: { every: 0, strength: 0 },
    pushIn: { chance: 1, strength: 0.6, chorus: false },
    pullBack: { strength: 0.6, lineEndChance: 0.25 },
    rollChance: 0.25, whipChance: 0.15,
    crash: { chorusStart: 0.6, lastChorusOnly: false, lastChorusHeroes: 0, strength: 0.7 },
  },
  bounce: {
    more: { snap: 0.12, fisheye: 0.4, wide: 0.26, carousel: 0.36, overhead: 0.7, diopter: 0.15, ascension: 0.16 },
    id: 'bounce', handheld: 0.25, bounce: true,
    extras: { arc: 0.15, drift: 0.1, boom: 0.25, rack: 0.05, dutch: 0.1, dolly: 0.15, step: 0.5, strength: 0.7 },
    follow: { journeys: 'chorus', tightness: 0.65, leadBeats: 0.15, flyBeats: 0.6, flyIntensity: 0.7, revealBeats: 1.5, revealRollChance: 0.2, hold: 0.6, orbitFromBeats: 4, snap: 0.7 },
    punchChorus: { every: 2, strength: 0.65 }, punchVerse: { every: 2, strength: 0.3 },
    pushIn: { chance: 0.5, strength: 0.4, chorus: false },
    pullBack: { strength: 0.5, lineEndChance: 0 },
    rollChance: 0.35, whipChance: 0.25,
    crash: { chorusStart: 0.7, lastChorusOnly: false, lastChorusHeroes: 0, strength: 0.7 },
  },
  hype: {
    more: { snap: 0.3, fisheye: 0.36, wide: 0.14, carousel: 0.27, overhead: 0.4, diopter: 0.15, ascension: 0.16 },
    id: 'hype', handheld: 0.4, bounce: false,
    extras: { arc: 0.15, drift: 0.05, boom: 0.3, rack: 0, dutch: 0.3, dolly: 0.3, step: 0.7, strength: 0.9 },
    follow: { journeys: 'all', tightness: 0.85, leadBeats: 0.1, flyBeats: 0.5, flyIntensity: 0.9, revealBeats: 1, revealRollChance: 0.3, hold: 0.6, orbitFromBeats: 4, snap: 0.9 },
    punchChorus: { every: 2, strength: 0.95 }, punchVerse: { every: 2, strength: 0.4 },
    pushIn: { chance: 0.3, strength: 0.3, chorus: false },
    pullBack: { strength: 0.4, lineEndChance: 0 },
    rollChance: 0.25, whipChance: 0.5,
    crash: { chorusStart: 1, lastChorusOnly: false, lastChorusHeroes: 0.6, strength: 1 },
  },
  heavy: {
    more: { snap: 0.25, fisheye: 0.22, wide: 0.26, carousel: 0.27, overhead: 0.3, diopter: 0.15, ascension: 0.16 },
    id: 'heavy', handheld: 0.45, bounce: false,
    extras: { arc: 0.1, drift: 0.05, boom: 0.35, rack: 0, dutch: 0.5, dolly: 0.45, step: 0.5, strength: 1 },
    follow: { journeys: 'all', tightness: 1, leadBeats: 0.05, flyBeats: 0.4, flyIntensity: 1, revealBeats: 1, revealRollChance: 0.3, hold: 0.7, orbitFromBeats: 4, snap: 1 },
    punchChorus: { every: 2, strength: 0.9 }, punchVerse: { every: 4, strength: 0.35 },
    pushIn: { chance: 0.4, strength: 0.5, chorus: false },
    pullBack: { strength: 0.5, lineEndChance: 0 },
    rollChance: 0.45, whipChance: 0.25,
    crash: { chorusStart: 1, lastChorusOnly: false, lastChorusHeroes: 0.5, strength: 1 },
  },
  // package 11C — K1 locked-off: nothing moves (Ye / Yeezus / Donda minimalism; Ozu, Roy Andersson)
  still: {
    id: 'still', handheld: 0, bounce: false, locked: true, traumaScale: 0.2,
    more: { snap: 0, fisheye: 0, wide: 0, carousel: 0, overhead: 0, diopter: 0, ascension: 0 },
    extras: { arc: 0, drift: 0, boom: 0, rack: 0, dutch: 0, dolly: 0, step: 0, strength: 0 },
    follow: { journeys: 'last-chorus', tightness: 0.4, leadBeats: 0.3, flyBeats: 1, flyIntensity: 0, revealBeats: 2, revealRollChance: 0, hold: 0, orbitFromBeats: 99, snap: 0 },
    punchChorus: { every: 0, strength: 0 }, punchVerse: { every: 0, strength: 0 },
    pushIn: { chance: 0, strength: 0, chorus: false },
    pullBack: { strength: 0, lineEndChance: 0 },
    rollChance: 0, whipChance: 0,
    crash: { chorusStart: 0, lastChorusOnly: true, lastChorusHeroes: 0, strength: 0 },
  },
  // package 11C — K2 oner: one long take (Murai / Seiple "This Is America", Lubezki)
  oner: {
    id: 'oner', handheld: 0.1, bounce: false, path: 0.85,
    more: { snap: 0, fisheye: 0, wide: 0.9, carousel: 0.95, overhead: 0.8, diopter: 0.5, ascension: 0.95 },
    extras: { arc: 0.5, drift: 0.5, boom: 0.5, rack: 0.45, dutch: 0, dolly: 0.3, step: 0, strength: 0.55 },
    follow: { journeys: 'last-chorus', tightness: 0.3, leadBeats: 0.35, flyBeats: 1, flyIntensity: 0.35, revealBeats: 2, revealRollChance: 0, hold: 0.8, orbitFromBeats: 3, snap: 0.3, trackAll: true },
    punchChorus: { every: 0, strength: 0 }, punchVerse: { every: 0, strength: 0 },
    pushIn: { chance: 1, strength: 0.7, chorus: true },
    pullBack: { strength: 0.7, lineEndChance: 0.3 },
    rollChance: 0, whipChance: 0,
    crash: { chorusStart: 0, lastChorusOnly: true, lastChorusHeroes: 0, strength: 0 },
  },
};

const has = (mood: SongMood, ...tags: string[]) => tags.some((t) => mood.genres.includes(t));

/** Energy thresholds of the style table at the top (first match wins). */
export const STYLE_ENERGY = {
  /** below: ballad */
  ballad: 0.42,
  heavyMetalPunk: 0.5,
  heavyRock: 0.58,
  heavyAlternative: 0.72,
  hypeHiphop: 0.55,
  hypeDance: 0.65,
  /** hype whatever the genre */
  hypeAny: 0.82,
  bounce: 0.45,
} as const;
/** valence from which a pop / major song bounces */
export const BOUNCE_VALENCE = 0.15;

export const CAMERA_STYLE_IDS: readonly CameraStyleId[] = ['ballad', 'groove', 'bounce', 'hype', 'heavy', 'still', 'oner'];
/** package 6A: how "big" a camera language is — a narrowed pool falls back to the nearest one */
const STYLE_RANK: Record<CameraStyleId, number> = { still: -0.6, ballad: 0, oner: 0.5, groove: 1, bounce: 2, hype: 3, heavy: 3.2 };

/** Package 11C: when the song's kit turns the mood's language into `still` / `oner` (header). */
export const LANGUAGE = {
  still: { families: ['raw', 'editorial'] as readonly string[], primary: 0.45, secondary: 0.18, energyBelow: 0.42, energyFrom: 0.8 },
  oner: { families: ['cinematic', 'dreamy'] as readonly string[], primary: 0.4, secondary: 0.15, from: ['ballad', 'groove'] as readonly CameraStyleId[] },
} as const;

/** The kit's language for a mood style, or null (keep the mood's). One seeded draw per song. */
export function kitLanguage(own: CameraStyleId, mood: SongMood | null, kit: StyleKit | null | undefined, seed: number): CameraStyleId | null {
  if (!mood || !kit) return null;
  const draw = (mixSeed(seed, 0x11c0) % 10000) / 10000;
  const share = (l: { families: readonly string[]; primary: number; secondary: number }) =>
    l.families.includes(kit.primary) ? l.primary : l.families.includes(kit.secondary) ? l.secondary : 0;
  const S = LANGUAGE.still;
  if ((mood.energy < S.energyBelow || mood.energy >= S.energyFrom) && draw < share(S)) return 'still';
  const O = LANGUAGE.oner;
  if (O.from.includes(own) && draw < share(O)) return 'oner';
  return null;
}

/**
 * Which camera language a mood gets (see the table at the top). Package 6A: with a narrowed
 * pool (style profile) the mood's own style is kept when the pool allows it, else the pool's
 * style nearest to it in energy (ties: the seed). An empty / unknown pool = auto.
 */
export function cameraStyleIdFor(mood: SongMood | null, pool?: Pool | null, seed = 0, kit?: StyleKit | null): CameraStyleId {
  const base = moodStyleId(mood);
  // package 11C: the kit may turn the mood's language into `still` / `oner`
  const own = kitLanguage(base, mood, kit, seed) ?? base;
  const allowed = narrowPool(pool, CAMERA_STYLE_IDS);
  if (!allowed || allowed.length === 0 || allowed.includes(own)) return own;
  if (allowed.includes(base)) return base;
  let best = allowed[0];
  let bestD = Infinity;
  allowed.forEach((id, i) => {
    // a hair of seeded jitter breaks exact ties the same way for the same song
    const d = Math.abs(STYLE_RANK[id] - STYLE_RANK[own]) + ((mixSeed(seed, 0xca, i) % 1000) / 1e6);
    if (d < bestD) { bestD = d; best = id; }
  });
  return best;
}

function moodStyleId(mood: SongMood | null): CameraStyleId {
  if (!mood) return 'groove';
  const { energy, valence } = mood;
  const E = STYLE_ENERGY;
  if (energy < E.ballad) return 'ballad';
  if (has(mood, 'metal', 'punk') && energy >= E.heavyMetalPunk) return 'heavy';
  if (has(mood, 'rock') && energy >= E.heavyRock) return 'heavy';
  if (has(mood, 'alternative') && energy >= E.heavyAlternative) return 'heavy';
  if (has(mood, 'hiphop') && energy >= E.hypeHiphop) return 'hype';
  if (has(mood, 'electronic', 'dance') && energy >= E.hypeDance) return 'hype';
  if (energy >= E.hypeAny) return 'hype';
  if (energy >= E.bounce && valence >= BOUNCE_VALENCE
    && (mood.mode === 'major' || has(mood, 'pop', 'dance', 'kpop', 'latin', 'funk', 'reggae', 'kids'))) return 'bounce';
  return 'groove';
}

/** debug `&cam=<language>`: a camera language forced on the song (a move id → null, the CameraLayer plays that) */
export function forcedLanguage(cam: string | undefined): CameraStyleId | null {
  return cam && (CAMERA_STYLE_IDS as readonly string[]).includes(cam) ? (cam as CameraStyleId) : null;
}

/** The style for a mood; the handheld amount additionally follows the song's energy. */
export function cameraStyleFor(mood: SongMood | null, pool?: Pool | null, seed = 0, kit?: StyleKit | null): CameraStyle {
  const base = STYLES[cameraStyleIdFor(mood, pool, seed, kit)];
  const energy = mood ? mood.energy : 0.5;
  return { ...base, handheld: Math.min(1, base.handheld * (0.75 + 0.5 * energy)) };
}

export function cameraStyleById(id: CameraStyleId): CameraStyle {
  return STYLES[id];
}

// ---------------------------------------------------------------------------------------

/**
 * Moves that are always big ('fly-to': the flights of a journey, one budget claim per journey).
 * A 'reveal' is big only when it rolls (rollDeg set), so it is not listed.
 */
export const BIG_CAMERA_MOVES: readonly CameraMoveId[] = [
  'crash-zoom', 'whip-pan', 'roll', 'fly-to', 'dolly-zoom', 'fisheye-push', 'wide-reveal', 'carousel', 'overhead',
];

/** Package 11C: the last line is held this long after its last word for the ascension (beats, clamped to seconds) */
export const ASCENSION_HOLD = { beats: 8, sec: [2.5, 4.5] as [number, number] };
/** carousel / overhead need a line on screen at least this long (seconds / beats) */
export const ORBIT_MIN = { carouselSec: 3, carouselBeats: 6, overheadSec: 2.5, overheadBeats: 4 };

/**
 * Package 11C — the ascension is decided from the plan alone (it changes how long the last line
 * stays, so the Director's line timeline and the schedule must agree before either is built):
 * the song's last text line, when the song ends on its vocals (no end-card window), by a seeded
 * draw of the style's chance × the kit lean. Returns that line and its hold in beats, or null.
 */
export function ascensionOf(
  plan: Plan | null, textLines: readonly number[], style: CameraStyle, beatSec: number, kit?: StyleKit | null,
): { lineIndex: number; holdBeats: number } | null {
  if (!plan || textLines.length === 0 || style.locked || style.more.ascension <= 0) return null;
  if (motionScale(planStyle(plan)).budget <= 0) return null; // calm: the last line just leaves
  if (endWindow(plan.lyrics.lines)) return null;
  const k = kit !== undefined ? kit : plan.styleKit ?? null;
  const draw = rng(mixSeed(plan.seed, 0x11c5))();
  if (draw >= Math.min(0.9, style.more.ascension * moveLean(k, 'ascension'))) return null;
  const sec = Math.min(ASCENSION_HOLD.sec[1], Math.max(ASCENSION_HOLD.sec[0], ASCENSION_HOLD.beats * beatSec));
  return { lineIndex: textLines[textLines.length - 1], holdBeats: sec / beatSec };
}

/** hold-push / hold-orbit need at least this vocal strength … */
export const HOLD_MIN_STRENGTH = 0.4;
/** … and a hold of at least this many seconds (and one beat) */
export const HOLD_MIN_SEC = 0.6;
/** fly-to length clamp, seconds */
export const FLY_SEC: [number, number] = [0.18, 0.7];
/** a flight never takes more than this share of the time since the previous word */
export const FLY_MAX_GAP_SHARE = 0.85;
// track anticipation (TRACK_SETTLE_*, TRACK_ANTICIPATE_GAP_SHARE): src/layers/camera/focus/moves.ts
/**
 * A camera-led line's reveal that the next track line's first word cuts short is kept only with
 * at least this share of its own length and REVEAL_MIN_SEC; shorter, it is dropped (the camera
 * goes straight from the last word to the next line's first word: one move instead of a jerk
 * out to the line and back in, and the first word is framed when it is sung).
 */
export const REVEAL_KEEP = 0.6;
export const REVEAL_MIN_SEC = 0.45;
/** a reveal rolls (90° / 180°) only with at least this much time */
export const REVEAL_ROLL_MIN_SEC = 0.6;

/** A cue on the song timeline (CameraCueState without the per-frame progress). */
export interface ScheduledCue {
  id: CameraMoveId;
  start: number;
  duration: number;
  intensity: number;
  sign: number;
  seed: number;
  big: boolean;
  reason: string;
  /** section block the cue is budgeted in */
  blockIndex: number;
  /** text line the cue belongs to */
  lineIndex: number;
  /** Stage 3b: what to frame (fixed target) */
  focus?: CameraCueState['focus'];
  /** Stage 3b, continuous 'track' cues: the focus word over time, ascending; overrides `focus` */
  targets?: { time: number; wordIndex: number; toWordIndex?: number }[];
  /** Stage 3b, big 'reveal' only: degrees of roll (90 / 180) */
  rollDeg?: number;
}

export interface CueScheduleInput {
  plan: Plan | null;
  /** indices of the lines that have words, ascending */
  textLines: readonly number[];
  /** seconds per beat (fallback 0.5 while the tempo is unknown) */
  beatSec: number;
  /** true when the beat grid is locked: punches are scheduled per beat, not per line */
  beatLocked: boolean;
  style: CameraStyle;
  /** resolved hero word of a line (the Director's cache, else the plan's static hero) */
  heroOf: (lineIndex: number) => number;
  /** is this entrance id a big text move */
  isBigEntrance: (id: string) => boolean;
  /**
   * vocal styles of a line's words (same indices as its words). Default: detectLineVocals at
   * this beat length. The Director passes its own cache so words and cues agree.
   */
  vocalsOf?: (lineIndex: number) => readonly (VocalInfo | null)[];
  /** Stage 6: the song's style kit; default plan.styleKit (none → every lean is 1) */
  kit?: StyleKit | null;
  /** song arc (budget caps, unlocks, the break's camera language); default songArc(plan), null = none */
  arc?: SongArc | null;
  /** debug `&moment=` (moments.ts MomentInput.force) */
  forceMoment?: string;
  /**
   * head start of a line's first word before it is sung (readability lead, src/director/readLead.ts);
   * default WORD_LEAD_MS. The Director passes its own so lines and cues agree.
   */
  leadOf?: (lineIndex: number) => number;
}

/**
 * Stage 6: how much the kit favours a camera move, around 1: (affinity / mean affinity)^1.5.
 * The mean is over the six single families, so a neutral kit gives exactly 1 for every move.
 */
export function moveLean(kit: StyleKit | null | undefined, id: CameraMoveId): number {
  if (!kit) return 1;
  const fam = getCameraMoveMeta(id)?.families;
  if (!fam || fam.length === 0) return 1;
  let mean = 0;
  for (const f of STYLE_FAMILIES) mean += familyAffinity(kit, [f]);
  mean /= STYLE_FAMILIES.length;
  return (familyAffinity(kit, fam) / mean) ** 1.5;
}

export interface CameraSchedule {
  /** line-based cues of the whole song, sorted by start */
  cues: ScheduledCue[];
  /** per text line (same order as textLines): where it is on screen and its camera mode in effect */
  lines: { lineIndex: number; plan: PlanLine; tl: LineTimeline; mode: CameraMode }[];
  /** big camera moves on the song timeline, ascending by start (a journey is one claim for its whole line) */
  claims: BigMoveClaim[];
  /** trauma kicks of the crash zooms and shouted words: song time of the impact + amount */
  kicks: { time: number; amount: number }[];
  /** time spans in which beat punches are suppressed (big cues + anticipation) */
  quiet: { start: number; end: number }[];
  beatSec: number;
  style: CameraStyle;
  seed: number;
  /** section blocks in the arc's 'break' stage: no beat punches there */
  breakBlocks?: ReadonlySet<number>;
  /** package 22: the song has a chorus → its verses are plain (no beat punches) */
  plainVerse?: boolean;
  /** package 11C: the song's director moments (blackouts, single light, title drop) at this tempo */
  moments: MomentPlan;
  /** package 11C: hold (beats) of lines that stay longer than lineHoldBeats says (the ascension's last line) */
  holds: Map<number, number>;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** crash zoom: the camera has slammed in this far into the cue (0..1) when the trauma kick lands */
export const CRASH_IMPACT_AT = 0.35;
/** trauma kick of a crash zoom for its cue intensity */
export function crashKick(intensity: number): number {
  return 0.25 + 0.4 * clamp(intensity, 0, 1);
}

/** trauma kick of a shouted word for its vocal strength */
export function shoutKick(strength: number): number {
  return 0.12 + 0.2 * clamp(strength, 0, 1);
}

const MIN_CUE_SEC = 0.1;

/**
 * Build all line-based cues of a song: big moves through the budget, their anticipation,
 * push-ins, pull-backs and (without a beat grid) the fallback punches. Pure.
 */
export function buildCameraSchedule(input: CueScheduleInput): CameraSchedule {
  const { plan, style, beatSec } = input;
  const out: CameraSchedule = {
    cues: [], lines: [], claims: [], kicks: [], quiet: [], beatSec, style, seed: plan?.seed ?? 0, moments: NO_MOMENTS, holds: new Map(),
  };
  if (!plan || input.textLines.length === 0) return out;
  const arc = input.arc === undefined ? songArc(plan) : input.arc;
  const arcOf = (lineIndex: number) => arc?.at(lineIndex) ?? null;
  const isBreak = (lineIndex: number) => arcOf(lineIndex)?.stage === 'break';
  out.plainVerse = out.lines.some((l) => l.plan.section === 'chorus');
  out.breakBlocks = new Set(arc ? arc.blocks.filter((b) => b.stage === 'break').map((b) => b.blockIndex) : []);
  const lyricLines = plan.lyrics.lines;
  const n = input.textLines.length;
  const leadOf = input.leadOf;
  // Stage 6: kit lean + the style's mix of the new moves
  const kit = input.kit !== undefined ? input.kit : plan.styleKit ?? null;
  // package 11C: the ascension holds the last line (decided from the plan, see ascensionOf)
  const ascend = ascensionOf(plan, input.textLines, style, beatSec, kit);
  if (ascend) out.holds.set(ascend.lineIndex, ascend.holdBeats);
  // … and the moments that lock the camera off: the single-light block, the title-drop line
  const lightBlock = style.locked && !arc ? -1 : lightBlockOf(plan, arc, style.id, kit, input.forceMoment);
  const titleLine = titleDropOf(plan)?.lineIndex ?? -1;
  for (let k = 0; k < n; k++) {
    const i = input.textLines[k];
    const ni = k + 1 < n ? input.textLines[k + 1] : -1;
    const next = ni >= 0 ? lyricLines[ni] : null;
    out.lines.push({
      lineIndex: i, plan: plan.lines[i], mode: 'static',
      tl: lineTimeline(lyricLines[i], next, beatSec, out.holds.get(i) ?? lineHoldBeats(plan.lines[i], lyricLines[i]), {
        line: leadOf?.(i), next: ni >= 0 ? leadOf?.(ni) : undefined,
      }),
    });
  }
  const follow = style.follow;
  const lockedLine = (pl: PlanLine) => !!style.locked || pl.blockIndex === lightBlock || pl.lineIndex === titleLine;
  const leanCache = new Map<string, number>();
  const lean = (id: CameraMoveId) => {
    let v = leanCache.get(id);
    if (v === undefined) { v = moveLean(kit, id); leanCache.set(id, v); }
    return v;
  };
  const X = style.extras;
  const chance = (base: number, id: CameraMoveId) => Math.min(0.9, base * lean(id));
  const lead = WORD_LEAD_MS / 1000;
  const vocalsOf = input.vocalsOf
    ?? ((i: number) => detectLineVocals(lyricLines[i], { beatSec, wordSynced: plan.lyrics.wordSynced }));
  const holdOk = (v: VocalInfo | null | undefined, dur: number) =>
    isHoldStyle(v) && v!.strength >= HOLD_MIN_STRENGTH && dur >= Math.max(HOLD_MIN_SEC, beatSec);

  // ---- Stage 3b: camera mode in effect + where each camera-led line reveals ---------------
  interface Follow {
    wantJourney: boolean; flyStart: number[]; flyDur: number[]; revealStart: number; vocals: readonly (VocalInfo | null)[]; chunks: PhraseChunk[];
    /** when the reveal ends at the latest: the line's exit, or the next track line's first-word switch */
    revealEnd: number;
    /** track: when the camera starts framing the line's first word / its anticipation lead (s) */
    trackStart: number; anticipate: number;
  }
  const fx: Follow[] = [];
  for (let k = 0; k < n; k++) {
    const l = out.lines[k];
    const { plan: pl, tl } = l;
    const words = lyricLines[l.lineIndex].words;
    const vocals = vocalsOf(l.lineIndex);
    let planned: CameraMode = pl.cameraMode ?? 'static';
    // package 11C oner: the long take follows every line (the hook's logo lines stay whole)
    if (follow.trackAll && planned === 'static' && !pl.signature) planned = 'track';
    if (lockedLine(pl)) planned = 'static';
    const kept = follow.journeys === 'all' || (follow.journeys === 'chorus' ? pl.section === 'chorus' : pl.flags.isLastChorus);
    // fast-sung lines: the camera frames phrases, not words; no word-to-word flights
    const chunks = phraseChunks(words, beatSec);
    const wantJourney = planned === 'journey' && kept && words.length >= JOURNEY_MIN_WORDS && !input.isBigEntrance(pl.heroEntrance.id)
      && !isFastLine(chunks, words.length);
    // the arc's break: the camera stops chasing words and holds back (a slow drift, below)
    l.mode = planned === 'static' || words.length < TRACK_MIN_WORDS || isBreak(l.lineIndex) ? 'static' : 'track'; // journeys: once granted
    const f: Follow = { wantJourney, flyStart: [], flyDur: [], revealStart: tl.exitEnd, revealEnd: tl.exitEnd, vocals, chunks, trackStart: tl.appear, anticipate: 0 };
    fx.push(f);
    if (l.mode === 'static') continue;

    // track anticipation (TRACK_SETTLE_*): frame the first word by the time it is sung, like
    // every other word — the switch leads the onset by the settle time, at most
    // TRACK_ANTICIPATE_GAP_SHARE of the time since the previous line's last word (that word keeps
    // its frame first), never later than the pre-anticipation rule. The first word wins over the
    // previous line's reveal: that reveal ends at the switch, or is dropped when too little of it
    // would be left (REVEAL_KEEP / REVEAL_MIN_SEC) — the camera then springs straight across.
    {
      const tight = clamp(follow.tightness * (0.8 + 0.2 * pl.intensity), 0, 1);
      f.anticipate = Math.max(trackSettleSec(tight), follow.leadBeats * beatSec);
      const prev = k > 0 ? out.lines[k - 1] : null;
      const prevEnd = prev ? prev.tl.exitEnd : -Infinity;
      const onset = words[0].start;
      const prevWords = prev ? lyricLines[prev.lineIndex].words : [];
      const prevLast = prevWords.length ? prevWords[prevWords.length - 1].start : -Infinity;
      const ahead = Math.min(f.anticipate, TRACK_ANTICIPATE_GAP_SHARE * Math.max(0, onset - prevLast));
      const old = Math.max(tl.appear - follow.leadBeats * beatSec, prevEnd);
      f.trackStart = Math.min(old, onset - ahead);
      // (a journey-to-be leaves the previous reveal alone: its first flight arrives on its own;
      // should it fall back to track, the cue pass below applies the same rule)
      if (prev && prev.mode !== 'static' && !wantJourney) {
        const pf = fx[k - 1];
        if (f.trackStart < pf.revealEnd) {
          const natural = pf.revealEnd - pf.revealStart;
          const left = f.trackStart - pf.revealStart;
          if (left < Math.max(REVEAL_MIN_SEC, REVEAL_KEEP * natural)) pf.revealStart = f.trackStart;
          pf.revealEnd = f.trackStart;
        }
      }
    }

    const last = words[words.length - 1];
    const lastSpan = Math.max(0, tl.sungEnd - last.start);
    // stay on the last word for a moment (a held last word: for most of the hold), then reveal
    let lower = wordAppearTime(last) + Math.min(0.5 * lastSpan, beatSec);
    if (holdOk(vocals[words.length - 1], last.end - last.start)) lower = Math.max(lower, last.start + 0.55 * lastSpan);
    const revealMove = clamp(follow.revealBeats * beatSec, 0.4, 2);
    f.revealStart = Math.min(Math.max(tl.exitStart - revealMove, lower), tl.exitEnd);

    if (wantJourney) {
      const fly = clamp(follow.flyBeats * beatSec, FLY_SEC[0], FLY_SEC[1]);
      const prevEnd = k > 0 ? out.lines[k - 1].tl.exitEnd : -Infinity;
      // one flight per phrase chunk (per word on a slowly sung line), indexed by chunk
      for (let c = 0; c < chunks.length; c++) {
        const w = chunks[c].from;
        const arrive = wordAppearTime(words[w]);
        const room = w === 0 ? arrive - prevEnd : FLY_MAX_GAP_SHARE * (arrive - wordAppearTime(words[w - 1]));
        const dur = Math.max(0, Math.min(fly, room));
        f.flyDur.push(dur);
        f.flyStart.push(arrive - dur);
      }
    }
  }

  const cooldown = BIG_MOVE_COOLDOWN_BEATS * beatSec;

  // ---- big text entrances: fixed by the plan, the camera works around them --------------
  // The whole stretch in which the line's words enter is blocked (independent of which word
  // ends up the hero, so the schedule does not depend on when heroes are resolved).
  const textBig: { start: number; end: number }[] = [];
  const used = new Map<number, number>();
  for (const { lineIndex, plan: pl, tl } of out.lines) {
    if (!input.isBigEntrance(pl.heroEntrance.id)) continue;
    const words = lyricLines[lineIndex].words;
    const lastAppear = words.length ? wordAppearTime(words[words.length - 1]) : tl.appear;
    textBig.push({ start: tl.appear, end: lastAppear + entranceSeconds(pl.heroEntrance.durationBeats, beatSec) });
    used.set(pl.blockIndex, (used.get(pl.blockIndex) ?? 0) + 1);
  }
  // Stage 6D: big line-to-line transitions (world turn, fly-through, shatter) are text big moves too
  for (let k = 1; k < out.lines.length; k++) {
    const { lineIndex, plan: pl } = out.lines[k];
    if (!pl.transitionIn?.big) continue;
    const prev = out.lines[k - 1];
    const next = out.lines[k + 1];
    const sp = transitionSpan(
      lyricLines[prev.lineIndex], prev.plan, lyricLines[lineIndex], next ? lyricLines[next.lineIndex] : null, pl.transitionIn, beatSec,
      {
        prev: leadOf?.(prev.lineIndex), line: leadOf?.(lineIndex), next: next ? leadOf?.(next.lineIndex) : undefined,
        readable: transitionReadableAt(pl.transitionIn.id),
      },
    );
    if (!sp) continue;
    textBig.push({ start: sp.start, end: sp.end });
    used.set(pl.blockIndex, (used.get(pl.blockIndex) ?? 0) + 1);
  }

  // ---- package 11C: director moments. A blackout beat is fixed like a big text move: it takes
  // one of the opening block's big moves and keeps the camera's a cooldown away -----------------
  const motionK = motionScale(planStyle(plan)).budget;
  out.moments = planMoments({
    plan, lines: out.lines, beatSec, language: style.id, kit, arc, motionK, used, isBigEntrance: input.isBigEntrance, lightBlock, force: input.forceMoment,
  });
  const momentClaims: BigMoveClaim[] = [];
  for (const b of out.moments.blackouts) {
    out.quiet.push({ start: b.start, end: b.open });
    if (b.kind !== 'beat') continue;
    textBig.push({ start: b.start, end: b.open });
    used.set(b.blockIndex, (used.get(b.blockIndex) ?? 0) + 1);
    momentClaims.push({ owner: 'director', blockIndex: b.blockIndex, start: b.start, end: b.open });
  }
  // package 12A poster hold: the camera answers nothing while the line stands
  for (const l of out.lines) if (l.plan.posterHold && l.lineIndex !== ascend?.lineIndex) out.quiet.push({ start: l.tl.sungEnd, end: l.tl.exitEnd });
  if (out.moments.titleDrop) out.quiet.push({ start: out.moments.titleDrop.start, end: out.moments.titleDrop.end });
  if (style.locked) {
    // `still`: the camera never moves — no cues, no kicks; only the moments above
    out.claims = momentClaims;
    return out;
  }

  // ---- candidates for big camera moves ---------------------------------------------------
  interface Draws { crash: number; move: number; sign: number; push: number; lineEnd: number }
  const draws: Draws[] = [];
  /** Stage 6 decisions: own stream per line, fixed number of draws */
  interface Draws6 { over: number; boom: number; change: number; pre: number; pre2: number; sign: number }
  const draws6: Draws6[] = [];
  const firstOf: boolean[] = [];
  /** a whip / roll candidate was made into this line (granted or not, the change slot is taken) */
  const changeTaken: boolean[] = [];
  /** 'over': a package 11C big move that runs over / at the end of its own line (no "incoming" bookkeeping) */
  interface Candidate extends ScheduledCue { kind?: 'journey' | 'reveal' | 'over' }
  /** package 11C decisions: own stream per line, fixed number of draws */
  interface Draws11 { snap: number; fish: number; wide: number; diopter: number; sign: number }
  const draws11: Draws11[] = [];
  const M = style.more;
  const candidates: Candidate[] = [];
  const journeys: Candidate[] = [];
  for (let k = 0; k < n; k++) {
    const { lineIndex, plan: pl, tl } = out.lines[k];
    const r = rng(mixSeed(pl.variantSeed, 0xca3e7a));
    // always the same number of draws, so one decision never shifts another
    const d: Draws = { crash: r(), move: r(), sign: r() < 0.5 ? -1 : 1, push: r(), lineEnd: r() };
    draws.push(d);
    const r6 = rng(mixSeed(pl.variantSeed, 0x6b));
    draws6.push({ over: r6(), boom: r6(), change: r6(), pre: r6(), pre2: r6(), sign: r6() < 0.5 ? -1 : 1 });
    const r11 = rng(mixSeed(pl.variantSeed, 0x11c));
    draws11.push({ snap: r11(), fish: r11(), wide: r11(), diopter: r11(), sign: r11() < 0.5 ? -1 : 1 });
    const firstOfBlock = k === 0 || out.lines[k - 1].plan.blockIndex !== pl.blockIndex;
    firstOf.push(firstOfBlock);
    changeTaken.push(false);
    const common = { seed: mixSeed(pl.variantSeed, 0xc4), big: true, blockIndex: pl.blockIndex, lineIndex };

    const f = fx[k];
    if (lockedLine(pl)) continue; // single light / title drop: the camera stands still
    if (f.wantJourney) {
      // the journey is this line's big move: no crash zoom on it, no whip / roll into it
      journeys.push({
        ...common, seed: mixSeed(pl.variantSeed, 0xf1), kind: 'journey', id: 'fly-to', reason: 'journey', sign: d.sign,
        start: f.flyStart[0], duration: Math.max(MIN_CUE_SEC, tl.exitEnd - f.flyStart[0]),
        intensity: clamp(follow.flyIntensity * (0.7 + 0.3 * pl.intensity), 0, 1),
      });
      continue;
    }
    if (out.lines[k].mode === 'track' && pl.section === 'chorus' && f.revealEnd - f.revealStart >= REVEAL_ROLL_MIN_SEC) {
      // own stream: never shifts the Stage 3 draws
      const rr = rng(mixSeed(pl.variantSeed, 0x3b0));
      const roll = rr();
      const half = rr() < 0.3;
      if (roll < follow.revealRollChance * (pl.flags.isLastChorus ? 1.5 : 1)) {
        candidates.push({
          ...common, seed: mixSeed(pl.variantSeed, 0x3b1), kind: 'reveal', id: 'reveal', reason: 'line-end', sign: d.sign,
          start: f.revealStart, duration: f.revealEnd - f.revealStart, rollDeg: half ? 180 : 90,
          intensity: clamp(0.5 + 0.5 * pl.intensity, 0, 1),
        });
      }
    }

    if (pl.section === 'chorus' && !input.isBigEntrance(pl.heroEntrance.id)) {
      const c = style.crash;
      const want = firstOfBlock
        ? (!c.lastChorusOnly || pl.flags.isLastChorus) && d.crash < c.chorusStart
        : pl.flags.isLastChorus && d.crash < c.lastChorusHeroes;
      const hero = lyricLines[lineIndex].words[input.heroOf(lineIndex)];
      if (want && hero) {
        candidates.push({
          ...common, id: 'crash-zoom', reason: 'hero', sign: 1,
          start: wordAppearTime(hero), duration: clamp(beatSec, 0.3, 0.7),
          intensity: clamp(c.strength * (0.6 + 0.4 * pl.intensity), 0, 1),
        });
      }
    }
    if (!firstOfBlock) {
      // into this line from the previous one of the same block
      const whipC = chance(style.whipChance, 'whip-pan');
      const rollC = chance(style.rollChance, 'roll');
      if (d.move < whipC) changeTaken[k] = true;
      else if (pl.section === 'chorus' && d.move < whipC + rollC) changeTaken[k] = true;
      if (d.move < whipC) {
        const duration = clamp(0.75 * beatSec, 0.25, 0.5);
        candidates.push({
          ...common, id: 'whip-pan', reason: 'line-change', sign: d.sign,
          start: tl.appear - duration / 2, duration, intensity: clamp(0.5 + 0.5 * pl.intensity, 0, 1),
        });
      } else if (pl.section === 'chorus' && d.move < whipC + rollC) {
        const duration = clamp(2 * beatSec, 0.6, 1.4);
        candidates.push({
          ...common, id: 'roll', reason: 'line-change', sign: d.sign,
          start: tl.appear - 0.15 * duration, duration, intensity: clamp(0.4 + 0.6 * pl.intensity, 0, 1),
        });
      }
    }
  }

  // ---- Stage 6: dolly zoom as the build into a new block (big; only if that block opens
  // without a crash zoom — two big moves back to back would only cancel each other) ----------
  for (let k = 0; k + 1 < n; k++) {
    if (!firstOf[k + 1] || fx[k].wantJourney || out.lines[k].mode !== 'static') continue;
    const { lineIndex, plan: pl, tl } = out.lines[k];
    if (lockedLine(pl)) continue; // package 11C: no build zoom on a locked-off line
    const nextIdx = out.lines[k + 1].lineIndex;
    if (candidates.some((c) => c.id === 'crash-zoom' && c.lineIndex === nextIdx)) continue;
    if (draws6[k].pre >= chance(X.dolly, 'dolly-zoom')) continue;
    const end = Math.min(out.lines[k + 1].tl.appear, tl.exitEnd);
    const start = Math.max(tl.appear, end - clamp(4 * beatSec, 1.2, 3));
    if (end - start < 0.8) continue;
    candidates.push({
      id: 'dolly-zoom', reason: 'build', start, duration: end - start, sign: draws6[k].sign > 0 || pl.section === 'bridge' ? 1 : -1,
      intensity: clamp(X.strength * (0.6 + 0.4 * pl.intensity), 0, 1),
      seed: mixSeed(pl.variantSeed, 0x6c), big: true, blockIndex: pl.blockIndex, lineIndex,
    });
  }

  // ---- package 11C: the new big moves (fisheye push, wide reveal, carousel, overhead) -----------
  const isOpenStatic = (k: number) => out.lines[k].mode === 'static' && !fx[k].wantJourney && !lockedLine(out.lines[k].plan)
    && out.lines[k].plan.section !== 'instrumental' && !input.isBigEntrance(out.lines[k].plan.heroEntrance.id);
  const over = (k: number, id: CameraMoveId, reason: string, start: number, duration: number, tag: number, sign = draws11[k].sign): Candidate => {
    const pl = out.lines[k].plan;
    return {
      id, kind: 'over', reason, start, duration, sign, intensity: clamp(X.strength * (0.6 + 0.4 * pl.intensity), 0, 1),
      seed: mixSeed(pl.variantSeed, tag), big: true, blockIndex: pl.blockIndex, lineIndex: out.lines[k].lineIndex,
    };
  };
  let carouselK = -1;
  let carouselLen = 0;
  let overheadK = -1;
  for (let k = 0; k < n; k++) {
    if (!isOpenStatic(k)) continue;
    const { lineIndex, plan: pl, tl } = out.lines[k];
    const words = lyricLines[lineIndex].words;
    const d = draws11[k];
    if (pl.section === 'chorus' && style.id !== 'ballad' && d.fish < chance(M.fisheye, 'fisheye-push')) {
      // the bulge is fully out as the hero word appears (the move's ease-in is its first 22 %)
      const hero = words[input.heroOf(lineIndex)];
      if (hero) {
        const dur = Math.min(clamp(4 * beatSec, 1.2, 2.4), (tl.exitStart - wordAppearTime(hero)) / 0.78);
        const start = wordAppearTime(hero) - 0.22 * dur;
        if (dur >= 1 && start >= tl.appear - 0.3) candidates.push(over(k, 'fisheye-push', 'hero', start, dur, 0x11c6, 1));
      }
    }
    if (tl.breathAfter && (k + 1 >= n || firstOf[k + 1]) && d.wide < chance(M.wide, 'wide-reveal')) {
      // pulls out as the last word lands, holds the wide frame until the line is gone
      const start = wordAppearTime(words[words.length - 1]);
      const end = Math.min(tl.exitEnd + 0.25, k + 1 < n ? out.lines[k + 1].tl.appear : Infinity);
      if (end - start >= 1.2) candidates.push(over(k, 'wide-reveal', 'block-end', start, end - start, 0x11c7));
    }
    const onScreen = tl.exitStart - tl.appear;
    const peak = arc ? arcOf(lineIndex)?.stage === 'peak' : pl.flags.isLastChorus;
    if (peak && pl.section === 'chorus' && onScreen >= Math.max(ORBIT_MIN.carouselSec, ORBIT_MIN.carouselBeats * beatSec) && onScreen > carouselLen) {
      carouselK = k;
      carouselLen = onScreen;
    }
    if (overheadK < 0 && isBreak(lineIndex) && firstOf[k] && onScreen >= Math.max(ORBIT_MIN.overheadSec, ORBIT_MIN.overheadBeats * beatSec)) overheadK = k;
  }
  if (carouselK >= 0 && rng(mixSeed(plan.seed, 0x11c3))() < chance(M.carousel, 'carousel')) {
    const { tl } = out.lines[carouselK];
    candidates.push(over(carouselK, 'carousel', 'peak', tl.appear + 0.1, tl.exitStart - tl.appear - 0.1, 0x11c8));
  }
  if (overheadK >= 0 && rng(mixSeed(plan.seed, 0x11c4))() < chance(M.overhead, 'overhead')) {
    const { tl } = out.lines[overheadK];
    candidates.push(over(overheadK, 'overhead', 'break', tl.appear, tl.exitStart - tl.appear, 0x11c9));
  }

  // ---- grant in time order: budget, cooldown, never near a big text entrance -------------
  // Journeys go first (the plan already rations them: at most one or two per block), then
  // everything else in time order around them.
  candidates.sort((a, b) => a.start - b.start);
  journeys.sort((a, b) => a.start - b.start);
  const granted: Candidate[] = [];
  const textUsed = new Map(used);
  // package 6A: the motion level (calm = 0) scales the block budget the camera shares with the text
  // (a line may hold one package 11C over-the-line move: the first granted wins)
  const overLines = new Set<number>();
  // once-per-song set pieces go before the everyday big moves, which would otherwise always take the budget
  const setPiece = (c: Candidate) => c.id === 'carousel' || c.id === 'overhead';
  for (const c of [...journeys, ...candidates.filter(setPiece), ...candidates.filter((c) => !setPiece(c))]) {
    if (c.kind === 'over' && overLines.has(c.lineIndex)) continue;
    const section = plan.lines[c.lineIndex].section;
    const blockUsed = used.get(c.blockIndex) ?? 0;
    // the arc caps the block's budget and unlocks big moves / camera turns chorus by chorus
    const ab = arcOf(c.lineIndex);
    const turn = c.id === 'roll' || c.kind === 'reveal' || c.id === 'carousel';
    if (ab) {
      // the break allows only the dolly zoom that builds into the next block (and the slow overhead); elsewhere the unlock decides
      if (ab.stage === 'break' ? c.id !== 'dolly-zoom' && c.id !== 'overhead' : !ab.unlocks.has(turn ? 'cameraTurns' : 'bigCamera')) continue;
      if (blockUsed - (textUsed.get(c.blockIndex) ?? 0) >= ab.camBudget) continue;
    }
    if (blockUsed >= budgetFor(BIG_MOVE_BUDGET[section], motionK)) continue;
    const end = c.start + c.duration;
    if (granted.some((g) => c.start < g.start + g.duration + cooldown && end > g.start - cooldown)) continue;
    if (textBig.some((w) => c.start < w.end + cooldown && end > w.start - cooldown)) continue;
    used.set(c.blockIndex, blockUsed + 1);
    granted.push(c);
    if (c.kind === 'over') overLines.add(c.lineIndex);
  }
  granted.sort((a, b) => a.start - b.start);
  out.claims = [
    ...granted.map((g) => ({ owner: 'camera', blockIndex: g.blockIndex, start: g.start, end: g.start + g.duration })),
    ...momentClaims,
  ].sort((a, b) => a.start - b.start);
  const lineK = new Map(out.lines.map((l, k) => [l.lineIndex, k]));
  const rollReveal = new Map<number, Candidate>();
  for (const g of granted) {
    if (g.kind === 'journey') out.lines[lineK.get(g.lineIndex)!].mode = 'journey';
    if (g.kind === 'reveal') rollReveal.set(g.lineIndex, g);
  }

  const cues: ScheduledCue[] = granted.filter((g) => !g.kind || g.kind === 'over').map(({ kind: _kind, ...c }) => c);
  /** package 11C: the granted over-the-line big move of a line */
  const overOf = new Map<number, ScheduledCue>();
  /** spans of the classic big cues (+ anticipation) and rolling reveals: vocal accents stay out of them */
  const bigSpans: { start: number; end: number }[] = [];
  const crashOf = new Map<number, ScheduledCue>();
  /** Stage 6: granted dolly zooms by line (the line's push-in ends where it starts) */
  const dollyOf = new Map<number, ScheduledCue>();
  /** start of the first thing (big cue / anticipation) that runs into a line */
  const incomingStart = new Map<number, number>();
  const incomingEnd = new Map<number, number>();
  for (const g of granted) {
    if (g.kind === 'journey') continue;
    if (g.kind === 'reveal') {
      out.quiet.push({ start: g.start, end: g.start + g.duration });
      bigSpans.push({ start: g.start, end: g.start + g.duration });
      continue;
    }
    let quietStart = g.start;
    if (g.kind === 'over') {
      overOf.set(g.lineIndex, g);
      out.quiet.push({ start: g.start, end: g.start + g.duration });
      bigSpans.push({ start: g.start, end: g.start + g.duration });
      continue;
    }
    if (g.id === 'dolly-zoom') {
      // runs at the END of its own line: no "incoming" bookkeeping
      dollyOf.set(g.lineIndex, g);
      out.quiet.push({ start: g.start, end: g.start + g.duration });
      bigSpans.push({ start: g.start, end: g.start + g.duration });
      continue;
    }
    if (g.id === 'crash-zoom') {
      crashOf.set(g.lineIndex, g);
      // anticipation: a short, small pull-back right before the zoom
      const duration = clamp(0.5 * beatSec, 0.15, 0.4);
      cues.push({
        id: 'pull-back', reason: 'anticipation', start: g.start - duration, duration, intensity: 0.35 * g.intensity,
        sign: -1, seed: mixSeed(g.seed, 1), big: false, blockIndex: g.blockIndex, lineIndex: g.lineIndex,
      });
      quietStart = g.start - duration;
      out.kicks.push({ time: g.start + CRASH_IMPACT_AT * g.duration, amount: crashKick(g.intensity) });
    } else {
      incomingEnd.set(g.lineIndex, g.start + g.duration);
    }
    incomingStart.set(g.lineIndex, Math.min(incomingStart.get(g.lineIndex) ?? Infinity, quietStart));
    out.quiet.push({ start: quietStart, end: g.start + g.duration });
    bigSpans.push({ start: quietStart, end: g.start + g.duration });
  }

  // ---- small line cues: push-in over the line, pull-back at its end ----------------------
  for (let k = 0; k < n; k++) {
    const { lineIndex, plan: pl, tl } = out.lines[k];
    const d = draws[k];
    const nextIdx = k + 1 < n ? out.lines[k + 1].lineIndex : -1;
    const nextAppear = k + 1 < n ? out.lines[k + 1].tl.appear : Infinity;
    // where the next line's big cue / anticipation takes over
    const takeover = nextIdx >= 0 ? (incomingStart.get(nextIdx) ?? Infinity) : Infinity;
    const base = { seed: mixSeed(pl.variantSeed, 0x9a), big: false, blockIndex: pl.blockIndex, lineIndex };

    const mode = out.lines[k].mode;
    if (mode !== 'static') {
      // ---- Stage 3b: the camera follows the words, then reveals the line -----------------
      const f = fx[k];
      const words = lyricLines[lineIndex].words;
      // the next track line's first-word switch takes the frame (the reveal ends there or is dropped)
      const nextTrack = k + 1 < n && out.lines[k + 1].mode === 'track' ? fx[k + 1].trackStart : Infinity;
      const lineEnd = Math.min(tl.exitEnd, takeover, nextTrack);
      let revealStart = Math.min(f.revealStart, lineEnd);
      // cut short by the next line's first word: too little left → no reveal, straight across
      if (nextTrack <= lineEnd && revealStart < lineEnd
        && lineEnd - revealStart < Math.max(REVEAL_MIN_SEC, REVEAL_KEEP * (tl.exitEnd - f.revealStart))) {
        revealStart = f.revealStart = lineEnd;
      }
      const hero = clamp(input.heroOf(lineIndex), 0, words.length - 1);
      const tight = clamp(follow.tightness * (0.8 + 0.2 * pl.intensity), 0, 1);
      const targets: { time: number; wordIndex: number; toWordIndex?: number }[] = [];
      const span = (ch: PhraseChunk) => (ch.to > ch.from ? { toWordIndex: ch.to } : {});
      let trackStart: number;
      if (mode === 'journey') {
        const jc = granted.find((g) => g.kind === 'journey' && g.lineIndex === lineIndex)!;
        trackStart = f.flyStart[0];
        for (let c = 0; c < f.chunks.length; c++) {
          const ch = f.chunks[c];
          const w = ch.from;
          const arrive = wordAppearTime(words[w]);
          targets.push({ time: c === 0 ? trackStart : arrive, wordIndex: w, ...span(ch) });
          if (f.flyDur[c] < 0.08 || arrive > revealStart) continue; // no room to fly: the base cue snaps
          cues.push({
            ...base, id: 'fly-to', reason: 'journey', big: true, seed: mixSeed(pl.variantSeed, 0xf0, w),
            start: f.flyStart[c], duration: f.flyDur[c], intensity: jc.intensity, sign: (c % 2 === 0 ? 1 : -1) * d.sign,
            focus: { mode: 'word', lineIndex, wordIndex: w, ...span(ch), since: f.flyStart[c], prevWordIndex: c > 0 ? f.chunks[c - 1].from : -1 },
          });
        }
      } else {
        trackStart = f.trackStart;
        // one target per phrase chunk: a slow line gets every word, a fast one its phrases; each
        // switch leads the onset by the spring's settle time (TRACK_SETTLE_*)
        for (let c = 0; c < f.chunks.length; c++) {
          const ch = f.chunks[c];
          const w = ch.from;
          if (c === 0) { targets.push({ time: trackStart, wordIndex: 0, ...span(ch) }); continue; }
          const a = words[w].start;
          const gap = a - words[w - 1].start;
          const time = Math.max(a - Math.min(f.anticipate, TRACK_ANTICIPATE_GAP_SHARE * gap), targets[c - 1].time);
          targets.push({ time, wordIndex: w, ...span(ch) });
        }
      }
      if (revealStart - trackStart >= MIN_CUE_SEC) {
        cues.push({
          ...base, id: 'track', reason: mode === 'journey' ? 'journey' : 'line', seed: mixSeed(pl.variantSeed, 0x7a),
          start: trackStart, duration: revealStart - trackStart, intensity: tight, sign: d.sign,
          targets: targets.filter((t) => t.time < revealStart),
          focus: { mode: 'word', lineIndex, wordIndex: 0, ...span(f.chunks[0]), since: trackStart, prevWordIndex: -1 },
        });
      }
      if (lineEnd - revealStart >= MIN_CUE_SEC) {
        const rolled = rollReveal.get(lineIndex);
        // a journey's reveal may roll inside the journey's own claim (its flights are over by then)
        let rollDeg = rolled?.rollDeg;
        let sign = rolled ? rolled.sign : -d.sign;
        if (mode === 'journey' && pl.section === 'chorus') {
          const rr = rng(mixSeed(pl.variantSeed, 0x3b0));
          const roll = rr();
          const half = rr() < 0.3;
          const turnsOk = !arc || !!arcOf(lineIndex)?.unlocks.has('cameraTurns');
          if (turnsOk && roll < follow.revealRollChance * (pl.flags.isLastChorus ? 1.5 : 1)) { rollDeg = half ? 180 : 90; sign = d.sign; }
        }
        cues.push({
          ...base, id: 'reveal', reason: 'line-end', seed: mixSeed(pl.variantSeed, 0x3b1), big: rollDeg !== undefined,
          start: revealStart, duration: lineEnd - revealStart,
          intensity: clamp((rollDeg !== undefined ? 0.5 : 0.35) + 0.5 * pl.intensity, 0, 1), sign,
          focus: { mode: 'line', lineIndex, wordIndex: hero, since: revealStart, prevWordIndex: words.length - 1 },
          ...(rollDeg !== undefined ? { rollDeg } : {}),
        });
      }
      continue;
    }

    if (lockedLine(pl)) continue; // package 11C: single light / title drop — the camera stands still
    const pushOk = pl.section === 'chorus' ? style.pushIn.chorus : pl.section !== 'instrumental';
    const d6 = draws6[k];
    const dolly = dollyOf.get(lineIndex);
    const lineIntensity = clamp(X.strength * (0.6 + 0.4 * pl.intensity), 0, 1);
    // ---- package 11C: non-big moves of the line, and what an over-the-line big move replaces ----
    const overCue = overOf.get(lineIndex);
    const d11 = draws11[k];
    const words11 = lyricLines[lineIndex].words;
    let snapped = false;
    if (!overCue && pl.section === 'chorus' && !crashOf.has(lineIndex) && d11.snap < chance(M.snap, 'snap-zoom')) {
      // snap zoom: cranked in as the hero word appears, held, let go before the line leaves
      const hero = words11[input.heroOf(lineIndex)];
      const start = hero ? wordAppearTime(hero) : NaN;
      const end = Math.min(start + clamp(2 * beatSec, 0.5, 1.2), tl.exitStart, takeover);
      if (hero && end - start >= 0.35 && !bigSpans.some((q) => start < q.end && end > q.start)) {
        cues.push({ ...base, id: 'snap-zoom', reason: 'hero', start, duration: end - start, sign: 1, intensity: clamp(style.follow.snap * (0.6 + 0.4 * pl.intensity), 0, 1), seed: mixSeed(pl.variantSeed, 0x11ca) });
        out.quiet.push({ start, end });
        snapped = true;
      }
    }
    if (!overCue && k > 0) {
      // split diopter: the answer to a question (both "in focus"), or a line set before its giant copy
      const prevPl = out.lines[k - 1].plan;
      const answers = prevPl.blockIndex === pl.blockIndex && /\?["'’”)\]]*$/.test(lyricLines[prevPl.lineIndex].text.trim());
      const end = Math.min(tl.exitEnd, takeover);
      if ((answers || pl.layoutId === 'giant-back') && end - tl.appear >= 1.2 && d11.diopter < chance(M.diopter, 'split-diopter')) {
        cues.push({ ...base, id: 'split-diopter', reason: answers ? 'answer' : 'depth', start: tl.appear, duration: end - tl.appear, sign: d11.sign, intensity: lineIntensity, seed: mixSeed(pl.variantSeed, 0x11cb) });
      }
    }
    if (ascend?.lineIndex === lineIndex) {
      // ascension: rises while the held last line is still there (70 % of the cue), levels after it is gone
      const start = wordAppearTime(words11[words11.length - 1]) + Math.min(beatSec, 0.5 * Math.max(0, tl.sungEnd - words11[words11.length - 1].start));
      const duration = (tl.exitEnd - start) / 0.7;
      if (duration >= 2.5) cues.push({ ...base, id: 'ascension', reason: 'ending', start, duration, sign: 1, intensity: clamp(0.5 + 0.5 * X.strength, 0, 1), seed: mixSeed(pl.variantSeed, 0x11cc) });
    }
    const lineTaken = !!overCue || snapped || ascend?.lineIndex === lineIndex;
    if (!lineTaken) {
      // Stage 6: the over-the-line move — push-in, or (kit-leaned) an arc / a slider drift
      const start = Math.max(tl.appear, incomingEnd.get(lineIndex) ?? -Infinity);
      const end = Math.min(tl.exitStart, takeover, dolly ? dolly.start : Infinity);
      const room = end - start >= Math.max(0.8, 2 * beatSec);
      if (isBreak(lineIndex)) {
        // the arc's break: a slow slider drift (every other line an arc) instead of the song's push-ins
        if (room) {
          const id: CameraMoveId = (k + (d6.sign > 0 ? 1 : 0)) % 2 === 0 ? 'drift' : 'arc';
          cues.push({ ...base, id, reason: 'break', start, duration: end - start, sign: d6.sign, intensity: 0.8 * lineIntensity });
        }
      } else if (pushOk && d.push < style.pushIn.chance && !crashOf.has(lineIndex)) {
        const wPush = lean('push-in');
        const wArc = X.arc * lean('arc');
        const wDrift = X.drift * lean('drift');
        const u = d6.over * (wPush + wArc + wDrift);
        const id: CameraMoveId = u < wPush ? 'push-in' : u < wPush + wArc ? 'arc' : 'drift';
        if (room) {
          cues.push({
            ...base, id, reason: 'line', start, duration: end - start, sign: id === 'push-in' ? 1 : d6.sign,
            intensity: id === 'push-in' ? style.pushIn.strength : lineIntensity,
          });
        }
      } else if (pl.section === 'chorus' && !crashOf.has(lineIndex) && room && d6.over < chance(X.arc * 0.5, 'arc')) {
        cues.push({ ...base, id: 'arc', reason: 'line', start, duration: end - start, sign: d6.sign, intensity: lineIntensity });
      }
    }

    if (!overCue && firstOf[k] && pl.section !== 'chorus' && pl.section !== 'instrumental' && d6.boom < chance(X.boom, 'boom')) {
      // Stage 6: crane onto the first line of a new section (rise while the old one clears, land on it)
      const prevExit = k > 0 ? out.lines[k - 1].tl.exitStart : -Infinity;
      const prevDolly = k > 0 && dollyOf.has(out.lines[k - 1].lineIndex);
      let dur = clamp(4 * beatSec, 1.5, 3.2);
      const rise = Math.min(0.35 * dur, tl.appear - prevExit);
      if (rise < 0.35 * dur) dur = rise / 0.35;
      const start = tl.appear - 0.35 * dur;
      if (!prevDolly && !incomingStart.has(lineIndex) && dur >= 1 && !bigSpans.some((q) => start < q.end && start + dur > q.start)) {
        cues.push({ ...base, id: 'boom', reason: 'section', start, duration: dur, sign: d6.sign, intensity: lineIntensity, seed: mixSeed(pl.variantSeed, 0x6d) });
      }
    }

    if (!lineTaken && !firstOf[k] && !changeTaken[k] && !incomingStart.has(lineIndex) && !isBreak(lineIndex)) {
      // Stage 6: the line change — dutch angle held over a chorus line, or a rack focus across the change
      const dutchC = pl.section === 'chorus' && !crashOf.has(lineIndex) ? chance(X.dutch, 'dutch-in') : 0;
      const rackC = chance(X.rack, 'rack-focus');
      if (d6.change < dutchC) {
        const end = Math.min(tl.exitEnd, takeover);
        if (end - tl.appear >= Math.max(0.8, 2 * beatSec)) {
          cues.push({ ...base, id: 'dutch-in', reason: 'line-change', start: tl.appear, duration: end - tl.appear, sign: d6.sign, intensity: lineIntensity, seed: mixSeed(pl.variantSeed, 0x6e) });
        }
      } else if (d6.change < dutchC + rackC) {
        const prev = out.lines[k - 1].tl;
        const end = tl.appear + clamp(0.5 * beatSec, 0.12, 0.3);
        const start = Math.max(prev.exitStart, end - 1.6);
        if (end - start >= 0.4 && !bigSpans.some((q) => start < q.end && end > q.start)) {
          cues.push({ ...base, id: 'rack-focus', reason: 'line-change', start, duration: end - start, sign: 1, intensity: lineIntensity, seed: mixSeed(pl.variantSeed, 0x6f) });
        }
      }
    }

    if (!lineTaken && input.beatLocked && k + 1 < n && firstOf[k + 1] && !dolly && d6.pre2 < chance(X.step, 'step-zoom')) {
      // Stage 6: count-in into the next block — a zoom step on each of the last 2–4 beats
      const end = Math.min(nextAppear, takeover, tl.exitEnd);
      const beats = Math.min(4, Math.floor((end - tl.appear) / beatSec));
      const start = end - beats * beatSec;
      if (beats >= 2 && !bigSpans.some((q) => start < q.end && end > q.start)) {
        cues.push({ ...base, id: 'step-zoom', reason: 'build', start, duration: end - start, sign: 1, intensity: lineIntensity, seed: mixSeed(pl.variantSeed, 0x70) });
        out.quiet.push({ start, end });
      }
    }

    // the wide reveal is the block's pull-out; the ascension leaves upwards
    if (overCue?.id === 'wide-reveal' || ascend?.lineIndex === lineIndex) continue;
    let pbEnd: number;
    let pbIntensity: number;
    let reason: string;
    if (tl.breathAfter) {
      pbEnd = Math.min(tl.exitStart + clamp(2 * beatSec, 0.6, 1.6), nextAppear);
      pbIntensity = style.pullBack.strength;
      reason = 'breath';
    } else if (d.lineEnd < style.pullBack.lineEndChance) {
      pbEnd = tl.exitEnd;
      pbIntensity = style.pullBack.strength * 0.6;
      reason = 'line-end';
    } else continue;
    pbEnd = Math.min(pbEnd, takeover);
    if (pbIntensity > 0 && pbEnd - tl.exitStart >= MIN_CUE_SEC) {
      cues.push({
        ...base, seed: mixSeed(pl.variantSeed, 0x9b), id: 'pull-back', reason,
        start: tl.exitStart, duration: pbEnd - tl.exitStart, intensity: pbIntensity, sign: -1,
      });
    }
  }

  // ---- Stage 3b: vocal styles — holds, spelled letters, stutters, shouts ------------------
  const inBig = (a: number, b: number) => bigSpans.some((q) => a < q.end && b > q.start);
  for (let k = 0; k < n; k++) {
    const { lineIndex, plan: pl, tl, mode } = out.lines[k];
    const f = fx[k];
    const d = draws[k];
    const words = lyricLines[lineIndex].words;
    const nextIdx = k + 1 < n ? out.lines[k + 1].lineIndex : -1;
    const takeover = nextIdx >= 0 ? (incomingStart.get(nextIdx) ?? Infinity) : Infinity;
    const lineEnd = Math.min(tl.exitEnd, takeover);
    const base = { big: false, blockIndex: pl.blockIndex, lineIndex };
    const crash = crashOf.get(lineIndex);
    if (lockedLine(pl)) continue;
    for (let w = 0; w < words.length && w < f.vocals.length; w++) {
      const v = f.vocals[w];
      if (!v) continue;
      const word = words[w];
      // holds move the camera only on camera-led lines (it is already on the word): on a static
      // line a push into one word and back out reads as a sudden in-and-out snap
      if (holdOk(v, word.end - word.start)) {
        if (mode === 'static') continue;
        let start = word.start;
        let end = Math.min(word.end, f.revealStart, lineEnd);
        // hand the frame over in time for the next word (track anticipation / the next flight)
        if (w + 1 < words.length) {
          const nx = words[w + 1].start;
          const c = f.chunks.findIndex((ch) => ch.from === w + 1);
          const handOver = mode === 'journey' && c >= 0 && f.flyStart[c] !== undefined
            ? f.flyStart[c]
            : nx - Math.min(f.anticipate, TRACK_ANTICIPATE_GAP_SHARE * (nx - word.start));
          end = Math.min(end, Math.max(start, handOver));
        }
        if (crash && crash.start < end && crash.start + crash.duration > start) start = crash.start + crash.duration;
        end = Math.min(end, takeover);
        if (end - start < 0.4) continue;
        const beats = (word.end - word.start) / beatSec;
        cues.push({
          ...base, id: beats >= follow.orbitFromBeats ? 'hold-orbit' : 'hold-push', reason: v.style,
          start, duration: end - start, intensity: clamp(follow.hold * (0.5 + 0.5 * v.strength), 0, 1),
          sign: w % 2 === 0 ? d.sign : -d.sign, seed: mixSeed(pl.variantSeed, 0x401, w),
          focus: { mode: 'word', lineIndex, wordIndex: w, since: start, prevWordIndex: w },
        });
      } else if ((v.style === 'spelled' || v.style === 'stutter') && v.units?.length) {
        const units = v.units;
        // a figure over several words is scheduled once, from its first word
        if (units[0].wordIndex !== undefined && units[0].wordIndex !== w) continue;
        // the next track line's first-word switch wins over a spelled / stuttered line ending
        const nextTrack = k + 1 < n && out.lines[k + 1].mode === 'track' ? fx[k + 1].trackStart : Infinity;
        const figEnd = Math.min(units[units.length - 1].end, lineEnd, nextTrack);
        const figStart = units[0].start - lead;
        if (inBig(figStart, figEnd)) continue;
        const punch = punchSeconds(beatSec) * 1.2;
        for (let u = 0; u < units.length; u++) {
          const start = units[u].start - lead;
          const until = u + 1 < units.length ? units[u + 1].start - lead : figEnd;
          const target = units[u].wordIndex ?? w;
          const duration = v.style === 'spelled' ? until - start : Math.min(punch, until - start);
          if (duration < 0.03) continue;
          const letter = v.style === 'spelled' && units[u].charIndex !== undefined;
          cues.push({
            ...base, id: v.style === 'spelled' ? 'letter-snap' : 'zoom-punch', reason: v.style, start, duration,
            intensity: v.style === 'spelled'
              ? clamp(follow.snap * (0.6 + 0.4 * v.strength), 0, 1)
              : clamp(follow.snap * (0.6 + 0.4 * (units.length > 1 ? u / (units.length - 1) : 1)), 0, 1),
            sign: v.style === 'spelled' ? (u % 2 === 0 ? 1 : -1) : 1, seed: mixSeed(pl.variantSeed, 0x402, w, u),
            focus: {
              mode: letter ? 'letter' : 'word', lineIndex, wordIndex: target, since: start,
              prevWordIndex: u > 0 ? (units[u - 1].wordIndex ?? w) : -1,
              ...(letter ? { letterIndex: units[u].charIndex } : {}),
            },
          });
        }
        out.quiet.push({ start: figStart, end: figEnd });
      } else if (v.style === 'shout') {
        const start = wordAppearTime(word);
        const duration = punchSeconds(beatSec);
        if (inBig(start, start + duration)) continue;
        cues.push({
          ...base, id: 'zoom-punch', reason: 'shout', start, duration, intensity: clamp(follow.snap * (0.6 + 0.4 * v.strength), 0, 1),
          sign: 1, seed: mixSeed(pl.variantSeed, 0x403, w),
          focus: { mode: 'word', lineIndex, wordIndex: w, since: start, prevWordIndex: -1 },
        });
        out.kicks.push({ time: start + lead, amount: shoutKick(v.strength) });
        out.quiet.push({ start, end: start + duration });
      }
    }
  }

  // ---- no beat grid: punches fall back to line starts and hero hits ----------------------
  if (!input.beatLocked) {
    const quiet = (a: number, b: number) => out.quiet.some((q) => a < q.end && b > q.start);
    for (const { lineIndex, plan: pl, tl } of out.lines) {
      const rule = punchRule(style, pl.section, pl.flags.isLastChorus);
      if (rule.every === 0 || lockedLine(pl)) continue;
      const duration = punchSeconds(beatSec);
      const intensity = punchIntensity(rule, pl.intensity);
      const add = (start: number, reason: string, tag: number) => {
        if (quiet(start, start + duration)) return;
        cues.push({
          id: 'zoom-punch', reason, start, duration, intensity, sign: 1,
          seed: mixSeed(pl.variantSeed, tag), big: false, blockIndex: pl.blockIndex, lineIndex,
        });
      };
      add(tl.appear, 'line', 0x71);
      const hero = lyricLines[lineIndex].words[input.heroOf(lineIndex)];
      if (hero && wordAppearTime(hero) - tl.appear >= Math.max(duration, beatSec)) add(wordAppearTime(hero), 'hero', 0x72);
    }
  }

  out.kicks.sort((a, b) => a.time - b.time);
  cues.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  out.cues = cues;
  return out;
}

function punchRule(style: CameraStyle, section: SectionKind | null, isLastChorus: boolean): PunchRule {
  if (section === 'chorus') return (isLastChorus && style.punchLastChorus) || style.punchChorus;
  if (section === 'verse' || section === 'bridge' || section === null) return style.punchVerse;
  return { every: 0, strength: 0 };
}

function punchSeconds(beatSec: number): number {
  return clamp(0.5 * beatSec, 0.12, 0.3);
}

function punchIntensity(rule: PunchRule, lineIntensity: number): number {
  return clamp(rule.strength * (0.55 + 0.45 * lineIntensity), 0, 1);
}

/** Text line on screen at `time` (appear ≤ time < exitEnd), or null (breath / before / after). */
function lineAt(schedule: CameraSchedule, time: number): CameraSchedule['lines'][number] | null {
  const ls = schedule.lines;
  let lo = 0;
  let hi = ls.length - 1;
  let pos = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ls[mid].tl.appear <= time) { pos = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return pos >= 0 && time < ls[pos].tl.exitEnd ? ls[pos] : null;
}

export interface BeatClock {
  /** parity of the beats the snare falls on (src/core/audio/parts.ts); default 0 */
  backbeat?: 0 | 1;
  /** song time (s) of any beat; beats are at phaseSec + k · beatSec */
  phaseSec: number;
  beatSec: number;
  bpm: number;
}

/** The zoom punch of beat `k`, or null when that beat gets none. Pure. */
export function beatPunch(schedule: CameraSchedule, clock: BeatClock, k: number): ScheduledCue | null {
  const { style } = schedule;
  const tb = clock.phaseSec + k * clock.beatSec;
  const hasText = schedule.lines.length > 0;
  const on = lineAt(schedule, tb);
  if (hasText && !on) return null; // breath: only drift
  if (on && schedule.breakBlocks?.has(on.plan.blockIndex)) return null; // the arc's break: no punches
  if (on && schedule.moments.light?.blockIndex === on.plan.blockIndex) return null; // single light: locked off
  if (schedule.plainVerse && on && on.plan.section === 'verse') return null;
  const rule = punchRule(style, on ? on.plan.section : null, on ? on.plan.flags.isLastChorus : false);
  if (rule.every === 0) return null;
  const every = rule.every * (clock.bpm >= 150 ? 2 : 1);
  // package 22: a punch is a cut, and cuts belong to the snare
  const n = k - (clock.backbeat ?? 0);
  if (((n % every) + every) % every !== 0) return null;
  const duration = punchSeconds(clock.beatSec);
  for (const q of schedule.quiet) if (tb < q.end && tb + duration > q.start) return null;
  return {
    id: 'zoom-punch', reason: 'beat', start: tb, duration,
    intensity: punchIntensity(rule, on ? on.plan.intensity : 0.5),
    sign: style.bounce && (((n / every) % 2) + 2) % 2 === 1 ? -1 : 1,
    seed: mixSeed(schedule.seed, k, 0x7b),
    big: false, blockIndex: on ? on.plan.blockIndex : -1, lineIndex: on ? on.lineIndex : -1,
  };
}

function toState(c: ScheduledCue, t: number): CameraCueState {
  const state: CameraCueState = {
    id: c.id, start: c.start, duration: c.duration,
    progress: Number.isFinite(c.duration) && c.duration > 0 ? clamp((t - c.start) / c.duration, 0, 1) : 0,
    intensity: c.intensity, sign: c.sign, seed: c.seed, big: c.big, reason: c.reason,
  };
  if (c.focus) {
    state.focus = c.focus;
    if (c.targets?.length) {
      // continuous cue: the focus is the latest target that has started
      let at = 0;
      for (let i = 1; i < c.targets.length && c.targets[i].time <= t; i++) at = i;
      const { toWordIndex: _drop, ...rest } = c.focus;
      const tg = c.targets[at];
      state.focus = {
        ...rest, wordIndex: tg.wordIndex, since: tg.time,
        prevWordIndex: at > 0 ? c.targets[at - 1].wordIndex : -1,
        ...(tg.toWordIndex !== undefined ? { toWordIndex: tg.toWordIndex } : {}),
      };
    }
  }
  if (c.rollDeg !== undefined) state.rollDeg = c.rollDeg;
  return state;
}

export interface CameraCuesAt {
  /** handheld first, then by start time */
  cues: CameraCueState[];
  /** scripted trauma of the crash zooms at this time (before the Director's max / clamp) */
  trauma: number;
  /** big camera cues that have started (for the big-move bookkeeping), any block */
  claims: BigMoveClaim[];
}

/**
 * Cues running at song time `t`: the always-on handheld, the line-based cues of the
 * schedule and (with a beat clock) the beat punches. Pure — nothing is accumulated.
 */
export function cameraCuesAt(schedule: CameraSchedule, t: number, clock: BeatClock | null, traumaDecayPerSec = 1.6): CameraCuesAt {
  const cues: CameraCueState[] = [{
    id: 'handheld', start: 0, duration: Infinity, progress: 0, intensity: schedule.style.handheld,
    sign: 1, seed: schedule.seed, big: false, reason: 'always',
  }];
  // package 11C: the long take's path never stops (pure in the song time)
  if (schedule.style.path) {
    cues.push({ id: 'oner', start: 0, duration: Infinity, progress: 0, intensity: schedule.style.path, sign: 1, seed: schedule.seed, big: false, reason: 'always' });
  }
  const claims: BigMoveClaim[] = [];
  for (const c of schedule.claims) {
    if (c.start > t) break;
    claims.push(c);
  }
  for (const c of schedule.cues) {
    if (c.start > t) break;
    if (t < c.start + c.duration) cues.push(toState(c, t));
  }
  if (clock && clock.beatSec > 0) {
    const k = Math.floor((t - clock.phaseSec) / clock.beatSec);
    const back = Math.ceil(punchSeconds(clock.beatSec) / clock.beatSec);
    for (let j = k - back; j <= k; j++) {
      const p = beatPunch(schedule, clock, j);
      if (p && p.start <= t && t < p.start + p.duration) cues.push(toState(p, t));
    }
  }
  let trauma = 0;
  for (const kick of schedule.kicks) {
    if (kick.time > t) break;
    trauma = Math.max(trauma, kick.amount - traumaDecayPerSec * (t - kick.time));
  }
  return { cues, trauma: Math.max(0, trauma), claims };
}
