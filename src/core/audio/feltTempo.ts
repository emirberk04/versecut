// Felt tempo: the octave of the estimated tempo that the song is *felt* in (pure, unit-tested).
//
// Why: the estimator (tempo.ts) deliberately leans towards the double tempo — with a kick / snare
// backbeat the half tempo always scores as well, and double-time is the safer error for a song
// with drums. A slow song without drums is the opposite case: busy piano / guitar arpeggios put
// the strongest periodicity on the eighth notes, so Adele – "Someone Like You" (pulse ≈ 67) locks
// at ≈ 135 and Bon Iver – "Holocene" (≈ 74) at ≈ 148; text entrances and camera beats then run
// twice too fast for a ballad (10-song test, rounds 1 and 2).
//
// The envelope cannot tell the two cases apart (the eighth-note comb really is the strongest), the
// *song* can: no drums, a thin dark spectrum, few syllables per beat. So the octave is decided
// here, on top of the estimator, from context the estimator does not have:
//   energy        tempo-free timbre energy 0..1 (plan/mood.ts timbreEnergy: hit rate, brightness,
//                 fullness, bass share — no pulse / tempo term, so the decision cannot feed itself)
//   syllableRate  sung syllables per second (timing/wordTiming.ts lyricSyllableRate), tempo-free
//
// Measured on the logs of the test rounds (scripts/calibration replay, raw BPM ≥ 118 only):
//                                  raw BPM   energy      syllables / raw beat
//   Adele – Someone Like You       135       0.25–0.44   0.8      → 67.5
//   Bon Iver – Holocene            148       0.30–0.36   0.5      → 74
//   Billie Eilish – when the …     ~125      0.15–0.27   0.65     → ~62 (no usable grid anyway)
//   Slayyyter – brand new chanel$  126       0.35–0.46   1.2      stays (words are on the beat)
//   Blinding Lights (body)         171       0.54–0.68   0.8      stays
//   HUMBLE.                        150       0.67–0.82   1.8      stays
//   Believer / letty / Umbrella    125–174   ≥ 0.52               stay
//
// Rules (constants below):
//   • "slow" is a sticky property of the song, not of one estimate: it is entered after the
//     evidence has held for ENTER_HOLD_SEC and left after EXIT_HOLD_SEC, with a wide gap between
//     the two energy thresholds (ENTER_ENERGY … EXIT_ENERGY). A chorus that gets a little denser
//     does not flip the grid; drums coming in after a quiet intro do (once).
//   • with fewer than MIN_EVIDENCE_SEC of statistics (song start, the reset at the first lyric
//     line) the last decision stands; leaving "slow" needs only MIN_EXIT_EVIDENCE_SEC. The intro
//     counts as evidence on purpose: a ballad's intro is the ballad, so it is right from the first
//     line; a pop song with a quiet intro (Blinding Lights 171 → 85 during the intro) returns to
//     its tempo ≈ 5 s into the body — one change, in the safe direction.
//   • the half tempo is only applied to raw tempos ≥ APPLY_BPM (felt 59–90 BPM); once applied it
//     stays down to RELEASE_BPM, so a tempo refined around the limit does not flip-flop either.
//   • the half grid's beats are every other raw beat; which half is the estimator's job
//     (TempoEstimator.getHalfPhase: the stronger one, sticky).
import type { BeatGrid } from '../types';

/** raw tempo from which the half tempo may be applied */
export const APPLY_BPM = 118;
/** once applied, the half tempo stays while the raw tempo is above this */
export const RELEASE_BPM = 110;
/** energy below which a song counts as slow (with a low or unknown-but-plausible syllable rate) */
export const ENTER_ENERGY = 0.4;
/** without lyrics the energy alone decides: tighter */
export const ENTER_ENERGY_NO_LYRICS = 0.36;
/** below this the song is slow whatever the words do */
export const ENTER_ENERGY_ANY = 0.28;
/** energy above which a slow song stops being slow */
export const EXIT_ENERGY = 0.52;
/** syllables per raw beat from which the words say "this is the beat" (no halving) */
export const MAX_SYLLABLES_PER_BEAT = 1;
export const ENTER_HOLD_SEC = 4;
export const EXIT_HOLD_SEC = 2;
/** seconds of timbre statistics needed before they can make a song slow */
export const MIN_EVIDENCE_SEC = 6;
/**
 * … and before they can end it: shorter, because the statistics restart at the first lyric line
 * (plan/mood.ts) and a quiet intro must not keep a song with drums at half tempo for long.
 */
export const MIN_EXIT_EVIDENCE_SEC = 3;

export interface TempoContext {
  /** tempo-free timbre energy 0..1; null when unknown (no timbre data yet) */
  energy: number | null;
  /** seconds of audio behind `energy` */
  seconds: number;
  /** sung syllables per second over the song; null without synced lyrics */
  syllableRate: number | null;
}

export type SlowEvidence = 'slow' | 'fast' | 'none';

/** What the context says about a raw tempo right now (no memory). */
export function slowEvidence(rawBpm: number, ctx: TempoContext | null): SlowEvidence {
  if (!ctx || ctx.energy === null || ctx.seconds < MIN_EXIT_EVIDENCE_SEC) return 'none';
  if (ctx.energy > EXIT_ENERGY) return 'fast';
  if (ctx.seconds < MIN_EVIDENCE_SEC) return 'none';
  if (ctx.energy < ENTER_ENERGY_ANY) return 'slow';
  if (ctx.syllableRate === null) return ctx.energy < ENTER_ENERGY_NO_LYRICS ? 'slow' : 'none';
  const perBeat = ctx.syllableRate / (rawBpm / 60);
  return ctx.energy < ENTER_ENERGY && perBeat < MAX_SYLLABLES_PER_BEAT ? 'slow' : 'none';
}

export class FeltTempo {
  private slow = false;
  private applied = false;
  private holdSec = 0;
  private lastMs = NaN;

  /** Track change. (A seek keeps the decision: the octave is a property of the song.) */
  reset(): void {
    this.slow = false;
    this.applied = false;
    this.holdSec = 0;
    this.lastMs = NaN;
  }

  /** true while the reported grid is the half of the estimator's */
  get halved(): boolean {
    return this.applied;
  }

  /** true once the song was judged slow (even while the raw tempo needs no halving) */
  get isSlow(): boolean {
    return this.slow;
  }

  /**
   * @param raw the estimator's grid
   * @param halfPhaseMs a beat of the half-tempo grid (TempoEstimator.getHalfPhase()); null: raw.phaseMs
   * @param nowMs monotonic clock, ms (only differences are used)
   */
  update(raw: BeatGrid, halfPhaseMs: number | null, ctx: TempoContext | null, nowMs: number): BeatGrid {
    const dt = Number.isNaN(this.lastMs) ? 0 : Math.min(3, Math.max(0, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    if (raw.bpm === null) return raw;

    // the evidence is about a tempo in the range where halving is in question
    const ev = slowEvidence(Math.max(raw.bpm, APPLY_BPM), ctx);
    const against = this.slow ? ev === 'fast' : ev === 'slow';
    if (against) {
      this.holdSec += dt;
      if (this.holdSec >= (this.slow ? EXIT_HOLD_SEC : ENTER_HOLD_SEC)) {
        this.slow = !this.slow;
        this.holdSec = 0;
      }
    } else {
      this.holdSec = 0;
    }

    this.applied = this.slow && raw.bpm >= (this.applied ? RELEASE_BPM : APPLY_BPM);
    return this.map(raw, halfPhaseMs);
  }

  /** The grid under the decision as it stands (no new evidence, no clock). */
  map(raw: BeatGrid, halfPhaseMs: number | null): BeatGrid {
    if (!this.applied || raw.bpm === null) return raw;
    return { bpm: raw.bpm / 2, confidence: raw.confidence, phaseMs: raw.phaseMs === null ? null : (halfPhaseMs ?? raw.phaseMs) };
  }
}
