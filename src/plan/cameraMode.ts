// Camera mode per line (Stage 3b): how camera and text cooperate — PlanLine.cameraMode.
//
// Thinks like an editor: the camera does not chase the words on every line.
//
//   section        | desired mode
//   ---------------+-----------------------------------------------------------------------------
//   intro / outro  | static
//   verse          | alternates static / track line by line (the song's first verse opens static,
//                  | later verses start on a seeded phase); from the 2nd verse on one line per
//                  | block (≥ 4 words, not the first) is a journey — see "live downgrade"
//   chorus         | one journey per block, at the same position in every chorus (≥ 3 words; not the
//                  | first line, so the chorus can open with its crash zoom; from the 3rd line on
//                  | when the block is long enough); the other lines mix track / static with
//                  | P(track) = 0.5 + 0.2 · chorus occurrence (≤ 0.9)
//   last chorus    | most camera-led: every line track, the usual journey plus a second one ≥ 2
//                  | lines away
//   bridge         | track
//
//   • a line with a held / melisma (strength ≥ 0.45) or spelled word is never static (→ track);
//   • track needs ≥ 2 words; a journey needs ≥ 3 words that are on average ≥ 0.22 s apart.
//
// This is the DESIRED mode. PlanBuilder then (mode first, layout second) picks the layout among
// those whose meta.cameraModes contain the mode; when none does — or a repeated chorus line
// keeps a layout that does not — the mode falls back journey → track → static (or, for a layout
// that is only built for the camera, up to the nearest mode it supports). A journey also never
// goes with a big hero entrance ("one big thing at a time").
//
// Live downgrade: the song's character (SongMood) is only known while it plays, so the plan
// stores the most camera-led version and the camera-cue scheduler downgrades journey → track
// per camera style (ballad: journeys only in the last chorus; groove / bounce: only in
// choruses; hype / heavy: all) and when the block's big-move budget / cooldown says no. The
// mode in effect is DirectorLine.cameraMode. Nothing is ever upgraded live.
import type { SectionKind } from '../core/types';
import { rng } from './seed';

export type CameraMode = 'static' | 'track' | 'journey';

export const DEFAULT_CAMERA_MODES: readonly CameraMode[] = ['static', 'track'];
export const TRACK_MIN_WORDS = 2;
export const JOURNEY_MIN_WORDS = 3;
/** a journey needs this much time per word on average, seconds */
export const JOURNEY_MIN_WORD_GAP = 0.22;

export interface CameraModeLine {
  section: SectionKind;
  blockIndex: number;
  chorusOccurrence: number;
  isLastChorus: boolean;
  wordCount: number;
  /** average distance between word starts, seconds (Infinity for < 2 words) */
  wordGap: number;
  /** has a held / melisma / spelled word: never static */
  favoursTrack: boolean;
}

function mix(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h ^= p >>> 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 15;
  }
  return h >>> 0;
}
const draw = (...parts: number[]) => rng(mix(...parts))();

/** Desired camera mode of every line (same indices as the input). Pure and deterministic. */
export function chooseCameraModes(lines: readonly CameraModeLine[], seed: number): CameraMode[] {
  const out: CameraMode[] = lines.map(() => 'static');
  const journeyOk = (i: number, minWords = JOURNEY_MIN_WORDS) =>
    lines[i].wordCount >= minWords && lines[i].wordGap >= JOURNEY_MIN_WORD_GAP;

  // text lines of each block, in order
  const blocks: number[][] = [];
  let prevBlock = NaN;
  lines.forEach((l, i) => {
    if (l.wordCount === 0) return;
    if (l.blockIndex !== prevBlock) { blocks.push([]); prevBlock = l.blockIndex; }
    blocks[blocks.length - 1].push(i);
  });

  const chorusPick = mix(seed, 0x10a7);
  let verseBlocks = 0;
  for (const block of blocks) {
    const first = lines[block[0]];
    const section = first.section;
    if (section === 'chorus') {
      const minPos = block.length >= 3 ? 2 : 1;
      let eligible = block.filter((i, j) => j >= minPos && journeyOk(i));
      if (eligible.length === 0) eligible = block.filter((i, j) => j >= 1 && journeyOk(i));
      const journeys: number[] = [];
      if (eligible.length > 0) {
        journeys.push(eligible[chorusPick % eligible.length]);
        if (first.isLastChorus) {
          const pos = block.indexOf(journeys[0]);
          const second = block.filter((i, j) => j >= 1 && Math.abs(j - pos) >= 2 && journeyOk(i));
          if (second.length > 0) journeys.push(second[mix(seed, 0x10a8) % second.length]);
        }
      }
      for (const i of block) {
        const l = lines[i];
        if (journeys.includes(i)) out[i] = 'journey';
        else if (l.isLastChorus) out[i] = 'track';
        else out[i] = draw(seed, 0x7c, i, l.chorusOccurrence + 1) < Math.min(0.9, 0.5 + 0.2 * Math.max(0, l.chorusOccurrence)) ? 'track' : 'static';
      }
    } else if (section === 'verse') {
      const phase = verseBlocks === 0 ? 0 : mix(seed, 0x5e, first.blockIndex) & 1;
      block.forEach((i, j) => { out[i] = (j + phase) % 2 === 1 ? 'track' : 'static'; });
      if (verseBlocks >= 1) {
        const eligible = block.filter((i, j) => j >= 1 && journeyOk(i, 4));
        if (eligible.length > 0) out[eligible[mix(seed, 0x5f, first.blockIndex) % eligible.length]] = 'journey';
      }
      verseBlocks++;
    } else if (section === 'bridge') {
      for (const i of block) out[i] = 'track';
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (out[i] === 'static' && l.favoursTrack) out[i] = 'track';
    if (out[i] === 'journey' && !journeyOk(i)) out[i] = 'track';
    if (out[i] === 'track' && l.wordCount < TRACK_MIN_WORDS) out[i] = 'static';
  }
  return out;
}

/**
 * The mode a line gets with a layout that supports `supported`: the desired one when possible,
 * else the nearest (journey → track → static; static → track → journey).
 */
export function resolveCameraMode(desired: CameraMode, supported: readonly CameraMode[] | undefined): CameraMode {
  const modes = supported && supported.length ? supported : DEFAULT_CAMERA_MODES;
  const order: CameraMode[] = desired === 'journey' ? ['journey', 'track', 'static']
    : desired === 'track' ? ['track', 'static', 'journey'] : ['static', 'track', 'journey'];
  return order.find((m) => modes.includes(m)) ?? 'static';
}
