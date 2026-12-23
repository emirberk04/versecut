// Instrument parts (package 22, user 22 Dec 2026: "her enstrümanın tek bir işi olsun"). An editor
// gives every instrument ONE job; a picture in which everything jumps on every beat says nothing:
//
//   kick   moves the background      (scene-plane push, particles)
//   snare  makes the cuts            (scene cuts, chorus punches; both sit on the back-beat)
//   bass   is the light              (level swell, bloom)
//   voice  moves the type — and only the type
//
// Heard from the gain-invariant transients of the frame (timbre.ts): a jump of the low bands is a
// kick, a broadband percussive hit a snare; with a locked grid the snare must also sit on a beat,
// and which parity of beats is the BACK-BEAT is learned from where the hits fall. Without audio
// (demo, no permission) the grid plays the kit: kick on the front beats, snare on the back-beat.
import type { AudioFrame, LyricLine } from '../types';

export interface InstrumentParts {
  /** 0..1 envelopes: on at the hit, gone in a fraction of a second */
  kick: number;
  snare: number;
  /** 0..1 a voice is singing now (from the lyric timing) */
  voice: number;
  /** parity (0 | 1) of the beat indices the snare falls on */
  backbeat: 0 | 1;
}

export const PARTS = {
  /** release time constants, seconds */
  kickRelease: 0.16, snareRelease: 0.2, voiceAttack: 0.06, voiceRelease: 0.28,
  /** mean dB jump of the low bands / of the whole spectrum that can be a drum at all */
  kickMinDb: 3, snareMinDb: 2.4,
  /** … and the share of the recent strongest one it must reach */
  relative: 0.5, peakHalfLifeSec: 5,
  kickGapSec: 0.17, snareGapSec: 0.2,
  /** a snare sits this close to a beat, beats */
  snareWindow: 0.16,
  /** evidence kept per snare heard, and the lead the other parity needs to take over */
  parityKeep: 0.93, parityLead: 1.35,
  /** strength of the grid's own kit (no audio) */
  gridKick: 0.75, gridSnare: 0.75,
} as const;

export interface PartsInput {
  dt: number;
  jumped: boolean;
  playing: boolean;
  beat: { index: number; phase: number; beatSec: number; locked: boolean };
  audio: AudioFrame | null;
  /** a word is being sung now */
  singing: boolean;
}

const mod2 = (n: number): 0 | 1 => ((((n % 2) + 2) % 2) as 0 | 1);

export class PartsTracker {
  readonly parts: InstrumentParts = { kick: 0, snare: 0, voice: 0, backbeat: 1 };
  private lowPeak = 0;
  private allPeak = 0;
  private sinceKick = 9;
  private sinceSnare = 9;
  private score: [number, number] = [0, 0];

  reset(): void {
    Object.assign(this.parts, { kick: 0, snare: 0, voice: 0, backbeat: 1 });
    this.lowPeak = this.allPeak = 0;
    this.sinceKick = this.sinceSnare = 9;
    this.score = [0, 0];
  }

  update(i: PartsInput): InstrumentParts {
    const p = this.parts, P = PARTS;
    if (i.jumped) { p.kick = p.snare = 0; p.voice = i.singing ? 1 : 0; this.sinceKick = this.sinceSnare = 9; }
    const dt = Math.max(0, Math.min(0.1, i.dt));
    const fall = (v: number, tau: number) => v * Math.exp(-dt / tau);
    p.voice += ((i.singing ? 1 : 0) - p.voice) * (1 - Math.exp(-dt / (i.singing ? P.voiceAttack : P.voiceRelease)));
    if (!i.playing) return p; // a paused picture holds its pose
    p.kick = fall(p.kick, P.kickRelease);
    p.snare = fall(p.snare, P.snareRelease);
    this.sinceKick += dt;
    this.sinceSnare += dt;
    const { index, phase, beatSec, locked } = i.beat;
    const tim = i.audio?.timbre;
    if (!i.audio) {
      if (locked) {
        const e = phase * beatSec;
        if (mod2(index) === p.backbeat) p.snare = Math.max(p.snare, P.gridSnare * Math.exp(-e / P.snareRelease));
        else p.kick = Math.max(p.kick, P.gridKick * Math.exp(-e / P.kickRelease));
      }
      return p;
    }
    if (!tim) return p;
    const half = Math.pow(0.5, dt / P.peakHalfLifeSec);
    this.lowPeak = Math.max(this.lowPeak * half, tim.riseLow);
    this.allPeak = Math.max(this.allPeak * half, tim.rise);
    if (tim.riseLow >= P.kickMinDb && tim.riseLow >= P.relative * this.lowPeak && this.sinceKick >= P.kickGapSec) {
      p.kick = Math.max(p.kick, 0.4 + 0.6 * Math.min(1, tim.riseLow / Math.max(1e-6, this.lowPeak)));
      this.sinceKick = 0;
    }
    if (tim.hit && tim.rise >= P.snareMinDb && tim.rise >= P.relative * this.allPeak && this.sinceSnare >= P.snareGapSec) {
      const near = phase < 0.5 ? index : index + 1;
      const onBeat = Math.min(phase, 1 - phase) <= P.snareWindow;
      let snare = true;
      if (locked) {
        // the back-beat is where the bright, less bassy hits pile up
        if (onBeat) {
          this.score[0] *= P.parityKeep; this.score[1] *= P.parityKeep;
          this.score[mod2(near)] += Math.max(0.2, tim.rise - 0.5 * tim.riseLow);
          const other = (1 - p.backbeat) as 0 | 1;
          if (this.score[other] > this.score[p.backbeat] * P.parityLead + 4) p.backbeat = other;
        }
        snare = onBeat && mod2(near) === p.backbeat;
      }
      if (snare) {
        p.snare = Math.max(p.snare, 0.4 + 0.6 * Math.min(1, tim.rise / Math.max(1e-6, this.allPeak)));
        this.sinceSnare = 0;
      }
    }
    return p;
  }
}

/** Is a word being sung at song time t? `idx` = the lines with words, in song order. */
export function singingAt(lines: readonly LyricLine[], idx: readonly number[], t: number): boolean {
  let lo = 0, hi = idx.length - 1, at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lines[idx[mid]].words[0]?.start ?? Infinity) <= t) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at >= 0 && lines[idx[at]].words.some((w) => t >= w.start && t < w.end);
}
