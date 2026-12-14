// Test helpers (not used at runtime): synthetic "songs" for the lyric aligner.
import { fftMagDb } from '../audio/testSignal';
import { VocalActivity, type VocalSample } from '../audio/vocal';
import type { LyricLine, LyricWord } from '../types';

export const SR = 48000;
export const FFT = 2048;

export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Lines of 3–7 words with irregular rhythm and breaths between them; real word times. */
export function makeLyrics(seed: number, fromSec: number, toSec: number, opts: { periodic?: number } = {}): LyricLine[] {
  const rnd = lcg(seed);
  const lines: LyricLine[] = [];
  let t = fromSec;
  while (t < toSec - 4) {
    const n = 3 + Math.floor(rnd() * 5);
    const words: LyricWord[] = [];
    const start = t;
    for (let i = 0; i < n; i++) {
      const dur = opts.periodic ? opts.periodic * 0.8 : 0.16 + rnd() * 0.34;
      words.push({ text: `w${i}`, start: t, end: t + dur, syllables: 1, quantizeShiftMs: 0, held: false });
      t += opts.periodic ? opts.periodic : dur + (rnd() < 0.25 ? 0.12 + rnd() * 0.3 : 0.02);
    }
    lines.push({ text: words.map((w) => w.text).join(' '), start, end: t, words, sectionType: 'verse', groupId: null } as unknown as LyricLine);
    t += opts.periodic ? opts.periodic * 2 : 0.5 + rnd() * 1.6;
  }
  for (let i = 0; i < lines.length - 1; i++) lines[i].end = lines[i + 1].start;
  return lines;
}

/** A sung syllable: a harmonic tone with vibrato and a vowel-like spectrum. */
export function addSyllable(out: Float32Array, startSec: number, durSec: number, f0: number, gain = 0.25): void {
  const start = Math.round(startSec * SR);
  const len = Math.round(durSec * SR);
  let phase = 0;
  for (let i = 0; i < len && start + i < out.length; i++) {
    if (start + i < 0) continue;
    const t = i / SR;
    const f = f0 * (1 + 0.02 * Math.sin(2 * Math.PI * 5.5 * t));
    phase += (2 * Math.PI * f) / SR;
    const env = Math.min(1, i / (0.015 * SR), (len - i) / (0.04 * SR));
    let s = 0;
    for (let h = 1; h <= 14; h++) {
      const hz = f * h;
      // two broad "formants"
      const w = Math.exp(-((hz - 700) ** 2) / (2 * 350 ** 2)) + 0.6 * Math.exp(-((hz - 1800) ** 2) / (2 * 500 ** 2)) + 0.05;
      s += w * Math.sin(phase * h);
    }
    out[start + i] += gain * env * s * 0.4;
  }
}

/** Kick on the beat, snare on 2 & 4, hats on eighths. */
export function addDrums(out: Float32Array, bpm: number, gain = 0.5, seed = 7): void {
  const rnd = lcg(seed);
  const beat = 60 / bpm;
  for (let b = 0; b * beat * 0.5 < out.length / SR; b++) {
    const at = Math.round(b * beat * 0.5 * SR);
    const onBeat = b % 2 === 0;
    const beatNo = (b / 2) % 4;
    for (let i = 0; i < 0.12 * SR && at + i < out.length; i++) {
      const t = i / SR;
      let s = 0.25 * (rnd() * 2 - 1) * Math.exp(-t / 0.012); // hat
      if (onBeat) s += Math.sin(2 * Math.PI * (50 + 70 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.08);
      if (onBeat && (beatNo === 1 || beatNo === 3)) s += 0.8 * (rnd() * 2 - 1) * Math.exp(-t / 0.05);
      out[at + i] += gain * s;
    }
  }
}

/** A held chord of plain harmonic tones (a pad / organ). */
export function addPad(out: Float32Array, notesHz: number[], gain = 0.12): void {
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    let s = 0;
    for (const f of notesHz) for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f * h * t) / h;
    out[i] += gain * s;
  }
}

/** Sing the lyrics `audioLate` seconds after their timing says (so the true offset is −audioLate). */
export function singLyrics(out: Float32Array, lines: readonly LyricLine[], audioLate: number, seed = 3, skip: (line: number) => boolean = () => false): void {
  const rnd = lcg(seed);
  lines.forEach((l, li) => {
    for (const w of l.words) {
      const f0 = 160 + rnd() * 160;
      if (!skip(li)) addSyllable(out, w.start + audioLate, Math.max(0.1, w.end - w.start - 0.02), f0);
    }
  });
}

/** PCM → the vocal-like level at 60 analysed frames per second, as the app would hear it. */
export function analyse(pcm: Float32Array): VocalSample[] {
  const va = new VocalActivity(SR, FFT);
  const out: VocalSample[] = [];
  const frame = new Float32Array(FFT);
  for (let f = 0; ; f++) {
    const end = Math.round((f / 60) * SR) + FFT;
    if (end > pcm.length) break;
    frame.set(pcm.subarray(end - FFT, end));
    // the analysed window is centred FFT/2 samples before its end
    va.push(fftMagDb(frame), ((end - FFT / 2) / SR) * 1000, out);
  }
  return out;
}
