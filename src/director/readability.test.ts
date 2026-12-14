// Readability on time: every word is legible by the time it is sung (within READ_TOLERANCE),
// for every entrance and transition, at several tempos and word spacings — and the camera has
// framed the sung word by its onset in track lines.
import { describe, expect, it } from 'vitest';
import type { BeatGrid, LyricsResult, MotionDirection, Plan } from '../core/types';
import { buildPlan } from '../plan/PlanBuilder';
import { makeWordSynced, option } from '../plan/testHelpers';
import { getEntrance, getEntranceMeta, listEntrances } from '../layers/text/entrances';
import { readableAtProgress } from '../layers/text/entrances/readable';
import { getTransitionMeta, listTransitions } from '../layers/text/transitions';
import { transitionReadableAt } from '../layers/text/transitions/readable';
import { onTwos, shiftProgress } from '../layers/text/material/imperfect';
import { trackSpring } from '../layers/camera/focus/moves';
import { stepSpring } from '../layers/camera/focus/spring';
import { Director } from './Director';
import { buildCameraSchedule, cameraStyleById, type CameraStyleId } from './cameraCues';

/** a word may read at most this long after its onset */
const READ_TOLERANCE = 0.04;
const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };

/** lines of word-synced lyrics, words `wordSec` apart, the next line right after (no breath) */
function song(wordSec: number): LyricsResult {
  const texts = ['Cold light on an empty street tonight', 'I count the hours in the dark', 'Every window keeps a secret now', 'Nobody answers when I call'];
  const lineSec = 7 * wordSec + 0.15;
  return makeWordSynced(texts, {}, wordSec, lineSec, 2);
}

function forced(lyrics: LyricsResult, id: string, beats: number, intensity: number, dir: MotionDirection): Plan {
  const plan = buildPlan({ lyrics, seed: 77, registry });
  for (const pl of plan.lines) {
    pl.entrance = { id, durationBeats: beats, direction: dir };
    pl.heroEntrance = { id, durationBeats: beats, direction: dir };
    pl.intensity = intensity;
    pl.cameraMode = 'static';
    delete pl.transitionIn;
  }
  return plan;
}

describe('words are readable when they are sung', () => {
  for (const { id } of listEntrances()) {
    it(`${id}: at 70 / 120 / 180 BPM, slow and fast lines`, () => {
      const e = getEntrance(id)!;
      const meta = getEntranceMeta(id);
      const dir = (meta?.directions ?? ['up'])[0];
      let checked = 0;
      for (const bpm of [70, 120, 180]) {
        const grid: BeatGrid = { bpm, confidence: 1, phaseMs: 0 };
        for (const wordSec of [0.6, 0.32, 0.2]) {
          const lyrics = song(wordSec);
          for (const beats of [0.5, 1]) {
            for (const intensity of [0.3, 1]) {
              const d = new Director();
              d.setPlan(forced(lyrics, id, beats, intensity, dir));
              for (const line of lyrics.lines) {
                line.words.forEach((w, i) => {
                  const t = w.start + READ_TOLERANCE;
                  const f = d.update({ songTime: t, playing: true, grid, audio: null });
                  const dl = f.lines.find((l) => l.lineIndex === line.index);
                  expect(dl, `${id} line ${line.index} @${t}`).toBeDefined();
                  const dw = dl!.words[i];
                  const ok = readableAtProgress(e, meta, dw.enterProgress, {
                    durationBeats: beats, durationSec: dw.entrance.durationSec, intensity, direction: dir, easing: null, phase: 'in', seed: 7,
                  });
                  expect(ok, `${id} ${bpm} BPM, ${wordSec}s words, ${beats} beats, k ${intensity}: "${w.text}" p=${dw.enterProgress.toFixed(3)}`).toBe(true);
                  checked++;
                });
              }
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(500);
    });
  }

  it('on twos and the human offset never make a word later', () => {
    for (const dur of [0.1, 0.25, 0.6]) {
      for (let p = 0; p <= 1; p += 0.01) {
        expect(onTwos(p, dur)).toBeGreaterThanOrEqual(p - 1e-9);
        for (const o of [0.015, 0.025]) expect(shiftProgress(p, -o, dur)).toBeGreaterThanOrEqual(p - 1e-9);
      }
    }
  });
});

describe('transitions bring the in-line readable when its first word is sung', () => {
  for (const { id } of listTransitions()) {
    it(id, () => {
      const meta = getTransitionMeta(id)!;
      let checked = 0;
      let windows = 0;
      for (const bpm of [70, 120, 180]) {
        const grid: BeatGrid = { bpm, confidence: 1, phaseMs: 0 };
        for (const wordSec of [0.6, 0.32]) {
          const lyrics = song(wordSec);
          const plan = forced(lyrics, 'mask-up', 0.5, 0.8, 'up');
          for (let i = 1; i < plan.lines.length; i++) {
            plan.lines[i].transitionIn = {
              id, durationBeats: meta.durationBeats, direction: (meta.directions ?? ['up'])[0], big: meta.isBig, ...meta.transition,
            };
          }
          const d = new Director();
          d.setPlan(plan);
          for (let i = 1; i < lyrics.lines.length; i++) {
            const onset = lyrics.lines[i].words[0].start;
            const f = d.update({ songTime: onset + READ_TOLERANCE, playing: true, grid, audio: null });
            const dl = f.lines.find((l) => l.lineIndex === i)!;
            expect(dl, `${id} line ${i}`).toBeDefined();
            // inside the window the transition must be past its readable point; after it, done
            if (dl.transition) {
              windows++;
              expect(dl.transition.progress, `${id} ${bpm} BPM ${wordSec}s line ${i}`).toBeGreaterThanOrEqual(transitionReadableAt(id) - 1e-6);
            }
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(10);
      // (lead ≈ 1: the window is over before the line appears, its words have their own entrances)
      if (meta.transition.lead < 0.95) expect(windows, `${id}: no transition window at any onset`).toBeGreaterThan(0);
    });
  }
});

describe('the camera has framed the sung word by its onset (track lines)', () => {
  /** residual of a spring step started at `switchAt`, sampled at `onset` (1 = not moved) */
  function residualAt(intensity: number, energy: number, switchAt: number, onset: number): number {
    const x = [0], v = [0];
    stepSpring(x, v, [1], trackSpring(intensity, energy), Math.max(0, onset - switchAt));
    return Math.abs(1 - x[0]);
  }

  it('settle residual at the onset ≤ 0.1 where the words leave room, and better than a fixed lead', () => {
    const results: string[] = [];
    for (const styleId of ['ballad', 'groove', 'hype'] as CameraStyleId[]) {
      const style = cameraStyleById(styleId);
      for (const bpm of [80, 120, 170]) {
        for (const wordSec of [0.45, 0.7, 1.0]) {
          const lyrics = song(wordSec);
          const plan = buildPlan({ lyrics, seed: 5, registry });
          for (const pl of plan.lines) pl.cameraMode = 'track';
          const beatSec = 60 / bpm;
          const s = buildCameraSchedule({
            plan, textLines: plan.lines.map((_, i) => i), beatSec, beatLocked: true, style,
            heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: () => false, arc: null,
          });
          let worst = 0;
          let worstOld = 0;
          for (const c of s.cues.filter((x) => x.id === 'track')) {
            const words = lyrics.lines[c.lineIndex].words;
            for (const tg of c.targets ?? []) {
              if (tg.wordIndex === 0) continue;
              const onset = words[tg.wordIndex].start;
              const r = residualAt(c.intensity, 0.35, tg.time, onset);
              // the old rule: switch leadBeats before the word's appearance (≤ half the gap)
              const gap = onset - words[tg.wordIndex - 1].start;
              const oldSwitch = onset - 0.045 - Math.min(style.follow.leadBeats * beatSec, 0.5 * gap);
              worst = Math.max(worst, r);
              worstOld = Math.max(worstOld, residualAt(c.intensity, 0.35, oldSwitch, onset));
            }
          }
          results.push(`${styleId} ${bpm} ${wordSec}: ${worst.toFixed(2)} (old ${worstOld.toFixed(2)})`);
          expect(worst).toBeLessThanOrEqual(worstOld + 1e-9);
          // with ≥ 0.7 s between words every style frames the word by its onset
          if (wordSec >= 0.7) expect(worst, `${styleId} ${bpm} ${wordSec}`).toBeLessThanOrEqual(0.1 + 1e-6);
        }
      }
    }
    expect(results.length).toBe(27);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.READ_REPORT) console.log(results.join('\n'));
  });
});
