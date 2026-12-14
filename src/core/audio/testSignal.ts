// Test helper (not used at runtime): an AnalyserNode-like spectrum for synthesized PCM.

/** Blackman-windowed FFT magnitude in dB (fftSize/2 bins), as AnalyserNode.getFloatFrequencyData with smoothing 0. */
export function fftMagDb(frame: Float32Array): Float32Array<ArrayBuffer> {
  const n = frame.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    re[i] = frame[i] * (0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a));
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const t = re[i];
      re[i] = re[j];
      re[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(ang * k);
      const wi = Math.sin(ang * k);
      for (let i = 0; i < n; i += len) {
        const a = i + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  const out = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) out[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / n);
  return out;
}

/** MIDI note number → Hz (A4 = 69 = 440 Hz). */
export function midiHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** Add a note with a few decaying harmonics (a plain "organ" tone) to `out`. */
export function addNote(out: Float32Array, sampleRate: number, note: number, startSec: number, durSec: number, gain = 0.2): void {
  const f = midiHz(note);
  const start = Math.round(startSec * sampleRate);
  const len = Math.round(durSec * sampleRate);
  const harmonics = [1, 0.5, 0.3, 0.2];
  for (let i = 0; i < len && start + i < out.length; i++) {
    const t = i / sampleRate;
    // short fades so note changes do not click
    const env = Math.min(1, i / 400, (len - i) / 400);
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) s += harmonics[h] * Math.sin(2 * Math.PI * f * (h + 1) * t);
    out[start + i] += gain * env * s;
  }
}
