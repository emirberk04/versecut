// Per-frame filter intensities (pure): look params × DirectorFrame × camera motion → values
// for the shader uniforms. The look decides WHAT is on; this decides HOW MUCH right now.
//   bloom     base + pulse × (0.6 beat pulse + 0.4 bass)
//   RGB split base + caTrauma × trauma² + caHero during the hero's first 150 ms;
//             capped low while text is being read, higher only inside that 150 ms window
//   flash     Director's frame.flash × look.flash (capped)
//   smear     camera whip / crash-zoom blur
//   glitch    only looks with glitch > 0, only on selected hits (strong hero hit, crash zoom), ≤ 250 ms
//   defocus   camera rack focus (between lines only)
//   Stage 6:  scanlines / halftone / paper are fixed; the light leak breathes with the bass
//             (0.85 + 0.3 bass) and the section (frame level via bloom pulse); mist lifts a
//             little on the beat pulse — intensities only, never which filters are on
import type { DirectorFrame } from '../../core/types';
import type { CameraMotion } from '../camera/motion';
import type { LookParams } from './looks';

export const HERO_WINDOW_SEC = 0.15;
export const GLITCH_WINDOW_SEC = 0.25;
/** RGB split caps (fraction of screen width): while reading / inside the hero window */
export const CA_CAP_READING = 0.0025;
export const CA_CAP_HERO = 0.009;
export const FLASH_CAP = 0.6;
/** a hero hit glitches only when it is this strong (trauma) */
export const GLITCH_MIN_TRAUMA = 0.45;
/** bars never take more than this of the screen height per side (text safe margin is 7–8 %) */
export const BARS_MAX = 0.06;

export interface FxValues {
  bloomIntensity: number;
  bloomThreshold: number;
  rgbShift: number;
  smearX: number;
  smearY: number;
  smearZoom: number;
  glitch: number;
  glitchSeed: number;
  flash: number;
  /** fraction of screen height per bar */
  bars: number;
  grain: number;
  grainSize: number;
  vignette: number;
  /** Stage 6 */
  defocus: number;
  mist: number;
  scanlines: number;
  scanlineSize: number;
  leak: number;
  leakColor: [number, number, number];
  leakAngle: number;
  halftone: number;
  halftoneSize: number;
  paper: number;
  /** package 11D */
  halation: number;
  threshold: number;
  infra: number;
  corona: number;
}

export function emptyFx(): FxValues {
  return {
    bloomIntensity: 0, bloomThreshold: 1, rgbShift: 0, smearX: 0, smearY: 0, smearZoom: 0, glitch: 0, glitchSeed: 0,
    flash: 0, bars: 0, grain: 0, grainSize: 1, vignette: 0,
    defocus: 0, mist: 0, scanlines: 0, scanlineSize: 3, leak: 0, leakColor: [1, 0.6, 0.35], leakAngle: 0,
    halftone: 0, halftoneSize: 5, paper: 0,
    halation: 0, threshold: 0, infra: 0, corona: 0,
  };
}

/** Seconds since the hero word of the line on screen started being sung, or null. */
export function heroAge(frame: DirectorFrame): number | null {
  for (const l of frame.lines) {
    if (l.phase !== 'in') continue;
    const w = l.words.find((x) => x.index === l.heroWordIndex);
    const word = w && l.line.words[w.index];
    if (!word) continue;
    const age = frame.time - word.start;
    if (age >= 0) return age;
  }
  return null;
}

export function barsFraction(barsAspect: number, screenAspect: number, amount = 1): number {
  if (barsAspect <= 0 || screenAspect >= barsAspect) return 0;
  return Math.min(BARS_MAX, (1 - screenAspect / barsAspect) / 2) * amount;
}

/**
 * Package 6A: `comfort.calm` (0..1, eased) takes the hit spikes away (glitch, hero / payoff RGB
 * split, smear of violent moves); `comfort.spike` is the flash governor's scale of the hit being
 * drawn (src/director/flashGovernor.ts frameScale) — an attenuated flash takes its glitch /
 * colour split down with it.
 */
export function computeFx(
  frame: DirectorFrame, look: LookParams, motion: CameraMotion | null, screenAspect: number, out: FxValues = emptyFx(),
  comfort: { calm: number; spike: number } = { calm: 0, spike: 1 },
): FxValues {
  const quiet = (1 - Math.min(1, Math.max(0, comfort.calm))) * Math.min(1, Math.max(0, comfort.spike));
  const t2 = Math.min(1, Math.max(0, frame.trauma)) ** 2;
  const age = heroAge(frame);
  const heroBoost = age !== null && age < HERO_WINDOW_SEC ? 1 - age / HERO_WINDOW_SEC : 0;
  const bass = frame.audio?.bass ?? 0;

  out.bloomIntensity = look.bloom > 0 || look.bloomPulse > 0
    ? look.bloom + look.bloomPulse * (0.6 * frame.beat.pulse + 0.4 * bass) + 0.5 * look.bloom * frame.flash
    : 0;
  out.bloomThreshold = look.bloomThreshold;

  // package 3: a payoff hit gets the same short chroma accent as a hero hit (first 150 ms only)
  const pay = frame.music?.payoff;
  const payAge = pay && pay.phase !== 'anticipate' ? frame.time - pay.at : -1;
  const payBoost = payAge >= 0 && payAge < HERO_WINDOW_SEC ? (1 - payAge / HERO_WINDOW_SEC) * Math.min(1, pay!.strength) : 0;
  const cap = heroBoost > 0 || payBoost > 0 ? CA_CAP_HERO : CA_CAP_READING;
  out.rgbShift = Math.min(cap, look.ca + (look.caTrauma * t2 + look.caHero * Math.max(heroBoost, payBoost)) * quiet);

  out.smearX = motion?.blurX ?? 0;
  out.smearY = motion?.blurY ?? 0;
  out.smearZoom = motion?.blurZoom ?? 0;

  let g = 0;
  if (look.glitch > 0) {
    if (age !== null && age < GLITCH_WINDOW_SEC && frame.trauma >= GLITCH_MIN_TRAUMA) g = 1 - age / GLITCH_WINDOW_SEC;
    g = Math.max(g, out.smearZoom);
  }
  out.glitch = look.glitch * g * quiet;
  out.glitchSeed = Math.floor(frame.time * 24);

  out.flash = Math.min(FLASH_CAP, look.flash * frame.flash);
  out.bars = barsFraction(look.barsAspect, screenAspect, look.barsAmount ?? 1);
  out.grain = look.grain;
  out.grainSize = look.grainSize;
  out.vignette = look.vignette;
  out.defocus = Math.min(1, Math.max(0, motion?.defocus ?? 0));
  out.mist = Math.min(1, look.mist * (1 + 0.15 * frame.beat.pulse));
  out.scanlines = look.scanlines;
  out.scanlineSize = look.scanlineSize;
  out.leak = Math.min(1, look.leak * (0.85 + 0.3 * bass));
  out.leakColor = look.leakColor;
  out.leakAngle = look.leakAngle;
  out.halftone = look.halftone;
  out.halftoneSize = look.halftoneSize;
  out.paper = look.paper;
  out.halation = look.halation;
  out.threshold = look.threshold;
  out.infra = look.infra;
  // the discharge breathes with the bass and settles in calm mode
  out.corona = look.corona * (0.8 + 0.3 * bass) * (1 - 0.5 * Math.min(1, Math.max(0, comfort.calm)));
  return out;
}
