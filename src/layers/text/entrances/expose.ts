// "Banyo" (expose) — Man Ray's rayographs, darkroom photograms (docs E14): the word first shows
// as an over-exposed white bloom, then "develops": the light value comes down and the word takes
// its colour while it sharpens. Local and small (a word, not the frame): not a flash.
//   intensity → how blown-out it starts
// Exit: the word bleaches back out into white and goes.
import { clamp01, getEase } from '../easing';
import type { Entrance, EntranceMeta } from './types';

export const expose: Entrance = {
  apply(target, progress, params) {
    if (progress >= 1) return;
    const p = clamp01(progress);
    const pose = target.pose;
    if (p <= 0) { pose.opacity = 0; return; }
    const k = clamp01(params.intensity);
    const e = getEase(params.easing ?? 'expo.out')(p);
    pose.whiten = (0.7 + 0.3 * k) * (1 - e);
    pose.blur = target.em * (0.06 + 0.05 * k) * (1 - e);
    pose.opacity = clamp01(p / 0.1);
  },
};

export const exposeMeta: EntranceMeta = {
  label: 'Banyo',
  bestFor: ['verse', 'outro', 'bridge', 'intro'],
  energy: [0, 0.65],
  isBig: false,
  role: 'any',
  directions: ['in'],
  families: ['cinematic', 'dreamy'],
};
