// Wire format of the process tap's PCM stream (`audiotap://localhost/pull`, src-tauri/src/audio_tap.rs)
// and the latency bookkeeping of the tap source. Pure; unit-tested.

export const TAP_MAGIC = 0x31544753; // "SGT1"
export const TAP_HEADER_BYTES = 40;

export interface TapBlock {
  /** 0 = no tap is running */
  generation: number;
  sampleRate: number;
  /** running index of samples[0] within this generation */
  firstFrame: number;
  /** wall clock (Unix ms) at which the last sample was delivered by Core Audio */
  endEpochMs: number;
  /** mono float PCM (a view on the response buffer) */
  samples: Float32Array<ArrayBuffer>;
}

/** Parse one pull response; null when it is not a tap block (wrong magic / truncated). */
export function parseTapBlock(buf: ArrayBuffer): TapBlock | null {
  if (buf.byteLength < TAP_HEADER_BYTES) return null;
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== TAP_MAGIC) return null;
  const frames = v.getUint32(32, true);
  if (buf.byteLength < TAP_HEADER_BYTES + frames * 4) return null;
  return {
    generation: v.getUint32(4, true),
    sampleRate: v.getFloat64(8, true),
    firstFrame: v.getFloat64(16, true),
    endEpochMs: v.getFloat64(24, true),
    samples: new Float32Array(buf, TAP_HEADER_BYTES, frames),
  };
}

/**
 * Query of the next pull for a reader that has everything up to `block` (null = nothing yet).
 * `minFrames` > 1: answer only once that many new frames exist (several Core Audio blocks per
 * response: fewer requests, their length more delay).
 */
export function nextPullQuery(block: Pick<TapBlock, 'generation' | 'firstFrame' | 'samples'> | null, minFrames = 1): string {
  const min = minFrames > 1 ? `&min=${Math.round(minFrames)}` : '';
  if (!block || block.generation === 0) return `gen=0&after=0${min}`;
  return `gen=${block.generation}&after=${block.firstFrame + block.samples.length}${min}`;
}

/**
 * Smoothed capture → analyser delay of the tap path (ms): the measured age of the sample leaving
 * the jitter buffer plus one render quantum (the analyser sees it within that quantum).
 *
 * The measurements arrive every ~0.25 s and wobble by a millisecond or two; onset times and the
 * beat phase are shifted by this value, so it follows slowly (a step of the true delay — the
 * buffer re-primed with a larger guard — is taken over ~1 s) and ignores implausible values.
 */
export class TapLatency {
  private value: number;
  private seeded = false;
  private readonly quantumMs: number;
  private readonly fallbackMs: number;

  /** `fallbackMs`: assumed age until the first measurement (one block + guard ≈ 15 ms). */
  constructor(sampleRate: number, fallbackMs = 15) {
    this.quantumMs = (128 / sampleRate) * 1000;
    this.fallbackMs = fallbackMs;
    this.value = fallbackMs;
  }

  /** Feed a measured age (ms). Values outside 0…500 ms (clock step, no timestamps) are ignored. */
  push(ageMs: number): void {
    if (!(ageMs >= 0 && ageMs <= 500)) return;
    if (!this.seeded) {
      this.seeded = true;
      this.value = ageMs;
      return;
    }
    this.value += (ageMs - this.value) * 0.25;
  }

  reset(): void {
    this.seeded = false;
    this.value = this.fallbackMs;
  }

  get measured(): boolean {
    return this.seeded;
  }

  /** capture → analyser, ms */
  get ms(): number {
    return this.value + this.quantumMs;
  }
}
