// Minimal WAV (PCM 16-bit) reader + helpers for the offline calibration tools.
import { readFileSync } from 'node:fs';

export function readWavMono(path: string): { sampleRate: number; pcm: Float32Array } {
  const buf = readFileSync(path);
  let off = 12;
  let sampleRate = 48000;
  let channels = 1;
  let bits = 16;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(off + 10);
      sampleRate = buf.readUInt32LE(off + 12);
      bits = buf.readUInt16LE(off + 22);
    } else if (id === 'data') {
      if (bits !== 16) throw new Error(`${path}: only 16-bit PCM is supported`);
      const n = Math.floor(Math.min(size, buf.length - off - 8) / 2 / channels);
      const pcm = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let c = 0; c < channels; c++) s += buf.readInt16LE(off + 8 + (i * channels + c) * 2);
        pcm[i] = s / channels / 32768;
      }
      return { sampleRate, pcm };
    }
    off += 8 + size + (size & 1);
  }
  throw new Error(`${path}: no data chunk`);
}

/** Loop every stem to `seconds`, sum, normalise the peak to `peak`. */
export function mixLoops(stems: Float32Array[], sampleRate: number, seconds: number, peak = 0.9): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (const s of stems) {
    if (s.length === 0) continue;
    for (let i = 0; i < out.length; i++) out[i] += s[i % s.length];
  }
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  if (max > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / max;
  return out;
}
