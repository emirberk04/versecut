// Band pilot — music-video cinematography for the band (pure, no three.js).
// Hard cuts on downbeats. Bars are grouped into 4-bar phrases; each phrase gets a cut pattern
// from its section (verse: 2–4 bars a shot, chorus: 1–2) and every shot is picked by hash
// from the song seed, so the cut list is a pure function of (beat position, sections, seed).
import { BEATS_PER_BAR, sectionIndexAt, timeOfBeat, type BandClock, type BandSection } from './clock';

export type ShotId = 'wide' | 'wide-high' | 'drums-low' | 'bass-close' | 'keys-close' | 'guitar-close' | 'two-shot' | 'hands-insert';

export interface ShotSpec {
  id: ShotId;
  /** camera position at the start / end of the shot (world, metres) — a slow dolly between them */
  from: [number, number, number];
  to: [number, number, number];
  /** look-at point */
  target: [number, number, number];
  fov: number;
}

/** member stage positions (world, metres) — shared with the rig */
export const STAGE_POS = {
  drums: [0, 0.45, -1.7] as [number, number, number],
  guitar: [-1.85, 0, 0.35] as [number, number, number],
  bass: [1.9, 0, 0.2] as [number, number, number],
  keys: [-3.9, 0, -0.9] as [number, number, number],
};

const add = (a: readonly number[], x: number, y: number, z: number): [number, number, number] => [a[0] + x, a[1] + y, a[2] + z];

export const SHOTS: Record<ShotId, ShotSpec> = {
  wide: { id: 'wide', from: [0.6, 1.9, 11], to: [-0.4, 1.7, 9.6], target: [-0.4, 1.15, -0.4], fov: 36 },
  'wide-high': { id: 'wide-high', from: [-3, 5.2, 8.5], to: [3, 5, 8.5], target: [-0.4, 0.8, -0.5], fov: 34 },
  'drums-low': { id: 'drums-low', from: add(STAGE_POS.drums, 1.5, 0.35, 2.9), to: add(STAGE_POS.drums, 1.0, 0.3, 2.5), target: add(STAGE_POS.drums, 0, 0.95, 0), fov: 44 },
  'bass-close': { id: 'bass-close', from: add(STAGE_POS.bass, -1.0, 1.75, 3.3), to: add(STAGE_POS.bass, -0.8, 1.7, 2.8), target: add(STAGE_POS.bass, 0, 1.55, 0), fov: 30 },
  'keys-close': { id: 'keys-close', from: add(STAGE_POS.keys, 1.9, 1.55, 2.6), to: add(STAGE_POS.keys, 1.5, 1.5, 2.2), target: add(STAGE_POS.keys, 0.1, 1.1, 0), fov: 30 },
  'guitar-close': { id: 'guitar-close', from: add(STAGE_POS.guitar, 0.9, 1.5, 3.0), to: add(STAGE_POS.guitar, 0.6, 1.55, 2.6), target: add(STAGE_POS.guitar, 0, 1.45, 0), fov: 30 },
  'two-shot': { id: 'two-shot', from: [-5.4, 1.5, 5.6], to: [-4.8, 1.6, 5.0], target: [-0.6, 1.2, -0.4], fov: 32 },
  'hands-insert': { id: 'hands-insert', from: add(STAGE_POS.guitar, -0.25, 1.05, 1.5), to: add(STAGE_POS.guitar, -0.05, 1.0, 1.25), target: add(STAGE_POS.guitar, 0.05, 0.95, 0.2), fov: 34 },
};

const SHOT_IDS = Object.keys(SHOTS) as ShotId[];

/**
 * Weights per kind of moment. Under a lyric line the band must stay small (text readability
 * first): only wide framings. Close-ups and inserts are for the moments the band has the screen.
 */
const WEIGHTS: Record<'calm' | 'big' | 'forward', Record<ShotId, number>> = {
  calm: { wide: 3, 'wide-high': 1.5, 'drums-low': 0, 'bass-close': 0, 'keys-close': 0, 'guitar-close': 0, 'two-shot': 1.5, 'hands-insert': 0 },
  big: { wide: 2.5, 'wide-high': 2, 'drums-low': 0, 'bass-close': 0, 'keys-close': 0, 'guitar-close': 0, 'two-shot': 1.5, 'hands-insert': 0 },
  forward: { wide: 1.5, 'wide-high': 1, 'drums-low': 2, 'bass-close': 1.5, 'keys-close': 1.5, 'guitar-close': 2, 'two-shot': 1, 'hands-insert': 1.5 },
};

/** cut patterns of a 4-bar phrase (bar lengths of its shots) */
const PATTERNS = {
  calm: [[4], [2, 2], [4], [2, 2]],
  big: [[2, 2], [1, 1, 2], [2, 1, 1], [2, 2]],
  forward: [[2, 2], [2, 1, 1], [4]],
} as const;

function hash(n: number, seed: number): number {
  let h = (Math.imul(n | 0, 0x2c1b3c6d) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x297a2d39) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x9e3779b1) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export type ShotMood = keyof typeof PATTERNS;

/** what a phrase is: "forward" when the band has the screen, big in choruses, calm otherwise */
export function phraseMood(section: BandSection | null, forward: boolean): ShotMood {
  if (forward) return 'forward';
  return section && section.section === 'chorus' ? 'big' : 'calm';
}

function pick(weights: Record<ShotId, number>, r: number, avoid: ShotId | null): ShotId {
  let total = 0;
  for (const id of SHOT_IDS) if (id !== avoid) total += weights[id];
  let x = r * total;
  for (const id of SHOT_IDS) {
    if (id === avoid) continue;
    x -= weights[id];
    if (x <= 0) return id;
  }
  return SHOT_IDS[0];
}

export interface ShotState {
  shot: ShotSpec;
  /** 0..1 progress through the shot (drives the slow dolly) */
  progress: number;
  /** beat position the shot started on (a downbeat) */
  startBeat: number;
  lengthBars: number;
  /** stable id of this cut (changes on every cut) */
  cutKey: number;
}

interface Segment { startBar: number; bars: number; mood: ShotMood }

function segmentsOfPhrase(phrase: number, mood: ShotMood, seed: number): Segment[] {
  const pats = PATTERNS[mood];
  const pat = pats[Math.floor(hash(phrase, seed ^ 0x51ce) * pats.length)];
  const out: Segment[] = [];
  let bar = phrase * 4;
  for (const len of pat) {
    out.push({ startBar: bar, bars: len, mood });
    bar += len;
  }
  return out;
}

/**
 * The shot on screen at clock `c` (song time `time`). `forwardAt(t)` says whether the band
 * has the screen at song time t (breath / instrumental) — read at each phrase start only, so
 * the cut list does not flicker with the lyrics.
 */
export function shotAt(c: BandClock, time: number, sections: readonly BandSection[], seed: number, forwardAt: (t: number) => boolean): ShotState {
  const phraseBeats = 4 * BEATS_PER_BAR;
  const phraseOf = (bar: number) => Math.floor(bar / 4);
  const moodOf = (phrase: number): ShotMood => {
    const t0 = timeOfBeat(c, time, phrase * phraseBeats) + 0.01;
    const si = sectionIndexAt(sections, t0);
    return phraseMood(si >= 0 ? sections[si] : null, forwardAt(t0));
  };
  const segAt = (bar: number): Segment => {
    const ph = phraseOf(bar);
    const segs = segmentsOfPhrase(ph, moodOf(ph), seed);
    return segs.find((s) => bar >= s.startBar && bar < s.startBar + s.bars) ?? segs[segs.length - 1];
  };
  const seg = segAt(c.bar);
  const prev = segAt(seg.startBar - 1);
  // close-ups only when the whole shot is free of lyrics (a phrase can run into a verse)
  const weightsOf = (s: Segment) => {
    if (s.mood !== 'forward') return WEIGHTS[s.mood];
    const t0 = timeOfBeat(c, time, s.startBar * BEATS_PER_BAR);
    const t1 = timeOfBeat(c, time, (s.startBar + s.bars) * BEATS_PER_BAR);
    return forwardAt(t0 + 0.01) && forwardAt((t0 + t1) / 2) && forwardAt(t1 - 0.01) ? WEIGHTS.forward : WEIGHTS.calm;
  };
  const rawPick = (s: Segment, avoid: ShotId | null) => pick(weightsOf(s), hash(s.startBar, seed ^ 0x5407), avoid);
  const prevId = rawPick(prev, null);
  const id = rawPick(seg, prevId);
  const startBeat = seg.startBar * BEATS_PER_BAR;
  const progress = Math.max(0, Math.min(1, (c.b - startBeat) / (seg.bars * BEATS_PER_BAR)));
  return { shot: SHOTS[id], progress, startBeat, lengthBars: seg.bars, cutKey: seg.startBar };
}
