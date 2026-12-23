// The sung words as the background sees them (package 22): slot 0 is the word being sung (its
// light), slots 1–3 the last three HERO words, with the time since each was sung — a drop that
// landed, a stone in the water. Positions are screen boxes (screen heights, centre 0): a word that
// moves with the camera carries its trace along; once it has left, the trace stays where it was.
// Only heroes make a mark (user: the voice moves the type; the scene answers what matters).
import type { DirectorFrame } from '../../core/types';
import { boxCorners, type FocusRegistry } from '../shared/focus';
import { projectToScreen } from './textBox';

export const WORD_SLOTS = 4;
/** a trace is over after this long, seconds */
export const HIT_LIFE = 4.5;

export class WordHits {
  /** per slot: x, y, seconds since it was sung, strength 0..1 */
  readonly at = new Float32Array(WORD_SLOTS * 4);
  /** per slot: half width, half height */
  readonly half = new Float32Array(WORD_SLOTS * 2);
  private keys: (string | null)[] = [null, null, null, null];
  private starts = new Float64Array(WORD_SLOTS);

  constructor() { this.reset(); }

  reset(): void {
    this.at.fill(0);
    this.half.fill(0.1);
    this.keys.fill(null);
    for (let i = 0; i < WORD_SLOTS; i++) this.at[i * 4 + 2] = 99;
  }

  update(frame: DirectorFrame, focus: FocusRegistry | null, m: ArrayLike<number>, aspect: number, dt: number, calm = 0): void {
    if (frame.jumped) this.reset();
    const t = frame.time;
    let lamp: { box: readonly number[] | null; power: number } | null = null;
    for (const l of frame.lines) {
      for (const w of l.words) {
        if (!w.sung) continue;
        const key = `${l.lineIndex}:${w.index}`;
        const lw = l.line.words[w.index];
        const box = this.box(focus, l.lineIndex, w.index, m, aspect);
        const hero = w.index === l.heroWordIndex;
        lamp = { box, power: (hero ? 1 : 0.6) * Math.exp(-2.2 * Math.max(0, t - (lw?.end ?? t))) };
        if (hero && lw && t - lw.start < HIT_LIFE) {
          let s = this.keys.indexOf(key, 1);
          if (s < 0) {
            s = 1;
            for (let k = 2; k < WORD_SLOTS; k++) if (this.at[k * 4 + 2] > this.at[s * 4 + 2]) s = k;
            this.keys[s] = key;
            this.starts[s] = lw.start;
            this.at[s * 4 + 3] = (l.plan.conceptWordIndex === w.index ? 1 : 0.7) * (0.6 + 0.4 * l.plan.intensity) * (1 - 0.6 * calm);
          }
          if (box) this.put(s, box);
        }
      }
    }
    for (let s = 1; s < WORD_SLOTS; s++) this.at[s * 4 + 2] = this.keys[s] ? Math.max(0, t - this.starts[s]) : 99;
    // the light glides from word to word
    if (lamp?.box) {
      const b = lamp.box, k = frame.jumped || this.at[3] < 0.05 ? 1 : 1 - Math.exp(-9 * dt);
      for (let i = 0; i < 2; i++) { this.at[i] += (b[i] - this.at[i]) * k; this.half[i] += (b[2 + i] - this.half[i]) * k; }
    }
    const want = lamp?.power ?? 0;
    this.at[3] += (want - this.at[3]) * (frame.jumped ? 1 : 1 - Math.exp(-dt * (want > this.at[3] ? 12 : 3)));
    this.at[2] = 0;
  }

  private put(s: number, b: readonly number[]): void {
    this.at[s * 4] = b[0]; this.at[s * 4 + 1] = b[1];
    this.half[s * 2] = b[2]; this.half[s * 2 + 1] = b[3];
  }

  private box(focus: FocusRegistry | null, line: number, word: number, m: ArrayLike<number>, aspect: number): [number, number, number, number] | null {
    const f = focus?.word(line, word);
    if (!f) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y, z] of boxCorners(f)) {
      const s = projectToScreen(m, x, y, z, aspect);
      if (!s) return null;
      x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]);
    }
    return [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
  }
}
