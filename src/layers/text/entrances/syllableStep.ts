// "Hece hece" (syllable-step) — Apple Music Sing's syllable sync (docs E6): the word is built
// from its REAL sung syllables (LRCLIB lyricsfile fragments, "e" + "nough"): each syllable's
// letters rise a hair (0.16 em) and light up at the moment that syllable is sung, so a long word
// is assembled with the music. Never guessed: without real fragments (line-synced lyrics, the
// readability measurement) the word rises softly as one piece.
//
// Timing: the TextLayer stretches this entrance over the word's sung span and passes the
// syllable onsets as progress points (`params.syllables`); every syllable rises over
// RISE_SEC of real time, starting LEAD_SEC before its onset (readable when sung).
//   intensity → rise height
// Exit: the word sinks as one piece (no syllables on the way out).
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

/** one syllable's rise, seconds of real time */
export const SYLLABLE_RISE_SEC = 0.13;
/** a syllable starts rising this long before it is sung */
export const SYLLABLE_LEAD_SEC = 0.05;
const RISE_EM = [0.1, 0.18] as const;

export const syllableStep: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const ease = getEase(params.easing ?? 'expo.out');
    const rise = target.em * (RISE_EM[0] + (RISE_EM[1] - RISE_EM[0]) * params.intensity);
    const glyphs = target.glyphs;
    const syl = params.syllables;
    if (!glyphs || glyphs.length === 0 || !syl || syl.length < 2) {
      // fallback: one piece
      const e = ease(p);
      target.pose.y = -rise * (1 - e);
      target.pose.opacity = p <= 0 ? 0 : clamp01(e * 1.6);
      return;
    }
    const riseP = Math.max(0.02, SYLLABLE_RISE_SEC / Math.max(params.durationSec, 1e-3));
    let j = 0;
    for (const g of glyphs) {
      while (j + 1 < syl.length && g.index >= syl[j + 1].from) j++;
      const q = clamp01((p - syl[j].at) / riseP);
      const e = ease(q);
      g.pose.y = -rise * (1 - e);
      g.pose.opacity = q <= 0 ? 0 : clamp01(e * 1.8);
    }
    if (p <= 0) target.pose.opacity = 0;
  },
};

export const syllableStepMeta: EntranceMeta = {
  label: 'Hece hece',
  perGlyph: true,
  bestFor: ['verse', 'chorus', 'bridge'],
  energy: [0, 1],
  isBig: false,
  role: 'hero',
  directions: ['up'],
  families: ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'],
};
