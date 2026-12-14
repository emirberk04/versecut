// Stage 6D — paper polarity: does this song print dark ink on light paper instead of light
// type on a dark ground? Pure and deterministic (same song → same answer).
//
// Light paper is the editorial / dreamy exception, not a second default: it needs ALL of
//   • a style kit leaning editorial or dreamy (primary, or a strong secondary),
//   • a light cover (area-weighted OKLab lightness of the artwork swatches) when the cover gives
//     the colours; with the song's own colours (songColor.ts) a clearly bright mood instead,
//   • a mood that is not dark or aggressive (valence ≥ ≈0, energy not driving hard),
// and the product of the three must clear LIGHT_THRESHOLD. Songs without artwork never go light
// (the fallback palette is generated dark). Tuned so roughly one song in seven to eight prints on
// paper (polarity.test.ts measures the share over a grid of inputs: ≤ 20 %).
//
// The decision is made at the mood lock (with the scene, look and camera style) and kept for the
// song. `&polarity=light|dark` overrides it.
import type { SongMood } from '../../core/types';
import type { StyleKit } from '../../plan/styleKit';
import type { Swatch } from './palette';

export type Polarity = 'light' | 'dark';

/** scenes that read as print on paper; the others are light-emitting (night sky, neon, smoke, film) */
export const PAPER_SCENES: ReadonlySet<string> = new Set([
  'gradient', 'halftone', 'riso', 'cut-paper', 'type-wall', 'op-art', 'dither', 'metaball',
  // package 11D: the scenes that print their own paper version (meta.paperNative)
  'tape-minimal', 'pulsar-ridges', 'charcoal-palimpsest', 'title-list', 'musica-viva', 'cel-sky', 'wrapped-shapes',
  // package 12C
  'chrome-relic',
]);

export const LIGHT_THRESHOLD = 0.4;

export interface PolarityInput {
  kit: StyleKit | null | undefined;
  /** artwork swatches (null: no artwork → dark) */
  swatches: readonly Swatch[] | null;
  mood: SongMood | null;
  /** the colours come from the song's mood, not the cover: the cover's lightness says nothing */
  songColours?: boolean;
  seed: number;
  /** `&polarity=` */
  force?: Polarity;
}

export interface PolarityChoice {
  polarity: Polarity;
  score: number;
  reason: string;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** area-weighted OKLab lightness of the cover */
export function coverLightness(swatches: readonly Swatch[]): number {
  let w = 0, l = 0;
  for (const s of swatches) { w += s.weight; l += s.lab[0] * s.weight; }
  return w > 0 ? l / w : 0;
}

export function choosePolarity(i: PolarityInput): PolarityChoice {
  if (i.force) return { polarity: i.force, score: i.force === 'light' ? 1 : 0, reason: 'forced' };
  if (!i.songColours && (!i.swatches || i.swatches.length === 0)) return { polarity: 'dark', score: 0, reason: 'no artwork' };
  const kit = i.kit;
  const fam = (f: 'editorial' | 'dreamy') => (!kit ? 0 : kit.primary === f ? 1 : kit.secondary === f ? 0.6 * kit.weights[f] : 0);
  const kitK = Math.max(fam('editorial'), fam('dreamy'));
  const m = i.mood;
  const valence = m?.valence ?? 0;
  const L = i.songColours ? 0 : coverLightness(i.swatches ?? []);
  const lightK = i.songColours ? smoothstep(0.2, 0.5, valence) : smoothstep(0.52, 0.78, L);
  const energy = m?.energy ?? 0.5;
  const moodK = smoothstep(-0.15, 0.25, valence) * (1 - 0.7 * smoothstep(0.62, 0.85, energy));
  // a whisper of seed so two borderline songs need not land the same way
  const jitter = 0.9 + 0.2 * (((i.seed >>> 0) % 997) / 996);
  const score = kitK * lightK * moodK * jitter;
  const polarity: Polarity = score >= LIGHT_THRESHOLD ? 'light' : 'dark';
  const reason = `kit ${kitK.toFixed(2)} · ${i.songColours ? `bright ${lightK.toFixed(2)}` : `cover L ${L.toFixed(2)}`} · mood ${moodK.toFixed(2)}`;
  return { polarity, score, reason };
}

/**
 * Package 6A: the polarity a style profile asks for, given the profile's scene pool. Light paper
 * needs a scene that can print on it (PAPER_SCENES): a pool without one keeps the dark polarity
 * (the scene pool wins — it is the more specific choice). 'auto' → undefined (the song decides).
 */
export function profilePolarity(choice: 'auto' | Polarity, scenePool: readonly string[] | null): Polarity | undefined {
  if (choice === 'auto') return scenePool && scenePool.length && !scenePool.some((s) => PAPER_SCENES.has(s)) ? 'dark' : undefined;
  if (choice === 'light' && scenePool && scenePool.length && !scenePool.some((s) => PAPER_SCENES.has(s))) return 'dark';
  return choice;
}
