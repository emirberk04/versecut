// Band pilot — the musical clock and drum-hit envelopes (pure, no three.js).
// Everything the band does is a function of (song time, beat state, plan sections), so a seek
// or a pause re-poses the band exactly; nothing is accumulated frame to frame.
import type { BeatState, Plan, SectionKind } from '../../core/types';

/** tempo the band idles at while no beat grid is locked (gentle groove, low amplitude) */
export const IDLE_BEAT_SEC = 0.6;
export const BEATS_PER_BAR = 4;

export interface BandClock {
  /** continuous beat position (beat index + phase); downbeat when b % 4 == 0 */
  b: number;
  beatSec: number;
  /** a live grid drives the clock (else: idle groove on the song clock) */
  locked: boolean;
  bar: number;
  /** 0..3.999 position inside the bar */
  inBar: number;
}

export function bandClock(time: number, beat: BeatState): BandClock {
  const locked = beat.locked && beat.bpm != null;
  const beatSec = locked ? beat.beatSec : IDLE_BEAT_SEC;
  const b = locked ? beat.index + beat.phase : Math.max(0, time) / IDLE_BEAT_SEC;
  const bar = Math.floor(b / BEATS_PER_BAR);
  return { b, beatSec, locked, bar, inBar: b - bar * BEATS_PER_BAR };
}

/** song time of beat position `bTarget`, seen from the clock at song time `time` */
export const timeOfBeat = (c: BandClock, time: number, bTarget: number) => time + (bTarget - c.b) * c.beatSec;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const frac = (x: number) => x - Math.floor(x);

export interface Strike {
  /** 0 = stick / hand / pedal down on the hit, 1 = raised highest (ready for the next hit) */
  lift: number;
  /** 1 on the hit, decays within ~¼ beat — drives skin / cymbal wobble and light accents */
  impact: number;
}

/**
 * A repeating hit every `period` beats, landing at beat positions offset + k·period.
 * The stick rebounds after the hit, hangs, and comes down fast in the last quarter (anticipation).
 */
export function strike(b: number, period: number, offset = 0): Strike {
  const u = frac((b - offset) / period);
  const lift = smooth(0, 0.35, u) * (1 - smooth(0.7, 1, u));
  const beatsSince = u * period;
  return { lift, impact: Math.exp(-beatsSince * 9) };
}

// ---- song sections from the plan --------------------------------------------------------

export interface BandSection {
  start: number;
  section: SectionKind;
  lastChorus: boolean;
}

/** consecutive lines of one block → one entry (start of its first line) */
export function bandSections(plan: Plan | null): BandSection[] {
  if (!plan) return [];
  const out: BandSection[] = [];
  let last = -1;
  for (const pl of plan.lines) {
    if (pl.blockIndex === last) continue;
    last = pl.blockIndex;
    const line = plan.lyrics.lines[pl.lineIndex];
    if (line) out.push({ start: line.start, section: pl.section, lastChorus: pl.flags.isLastChorus });
  }
  return out;
}

export function sectionIndexAt(sections: readonly BandSection[], t: number): number {
  let i = -1;
  for (let k = 0; k < sections.length; k++) {
    if (sections[k].start - 0.15 <= t) i = k;
    else break;
  }
  return i;
}

/** how hard the band plays in a section (0..1): verse calm, chorus big, last chorus biggest */
export function sectionDrive(s: BandSection | null): number {
  if (!s) return 0.4;
  switch (s.section) {
    case 'chorus': return s.lastChorus ? 1 : 0.85;
    case 'bridge': return 0.6;
    case 'instrumental': return 0.7;
    case 'verse': return 0.45;
    case 'intro': return 0.35;
    case 'outro': return 0.4;
  }
}

/**
 * Crash on bar 1 of a section change: the first downbeat at / after the section start (≤ 1 bar
 * late). Returns the impact envelope of that crash (0 when none is ringing).
 */
export function crashAt(c: BandClock, time: number, sections: readonly BandSection[]): Strike {
  const none: Strike = { lift: 1, impact: 0 };
  if (!c.locked || !sections.length) return none;
  const downbeat = c.bar * BEATS_PER_BAR;
  const tDown = timeOfBeat(c, time, downbeat);
  const barSec = BEATS_PER_BAR * c.beatSec;
  // the section whose start lies within (one bar before this downbeat, this downbeat + a little]
  const hit = sections.some((s, i) => i > 0 && s.start > tDown - barSec + 0.05 && s.start <= tDown + 0.15);
  if (!hit) return none;
  const since = c.b - downbeat; // beats since the crash
  return { lift: smooth(0.2, 1.2, since), impact: Math.exp(-since * 1.6) };
}

/** Intensity 0..1 the band plays at: section drive mixed with the song's energy. */
export function bandIntensity(section: BandSection | null, energy: number | null): number {
  const d = sectionDrive(section);
  const e = energy == null ? 0.5 : Math.max(0, Math.min(1, energy));
  return Math.max(0.15, Math.min(1, d * 0.7 + e * 0.3 + (d > 0.8 ? 0.05 : 0)));
}
