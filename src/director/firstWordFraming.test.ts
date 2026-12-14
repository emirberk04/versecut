// The camera has framed a track line's FIRST word by the time it is sung — also when the line
// follows the previous one with little or no breath, after a static / journey line and after a
// transition window. A 1-D model of the CameraLayer rig runs over the real schedule: the
// highest-priority focus cue drives; timed moves (reveal, fly-to, hold) start from where the
// camera was; the track / idle springs carry the velocity (CameraLayer.driveRig).
//
// Residual = distance left to the first word at its sung onset ÷ the step the camera had to make
// from where it was when the line's track took over (1 = did not move). The bar is the one other
// track words meet (readability.test.ts): what a spring at rest reaches in
// min(settle time, TRACK_ANTICIPATE_GAP_SHARE × the gap) — ≤ 0.10 once the gap leaves the room.
import { describe, expect, it } from 'vitest';
import type { LyricsResult, Plan } from '../core/types';
import { buildPlan } from '../plan/PlanBuilder';
import { makeWordSynced, option } from '../plan/testHelpers';
import { getFocusMoveMeta } from '../layers/camera/focus';
import { TRACK_ANTICIPATE_GAP_SHARE, trackSettleSec, trackSpring } from '../layers/camera/focus/moves';
import { speedRamp } from '../layers/camera/focus/ramp';
import { stepSpring, type SpringParams } from '../layers/camera/focus/spring';
import { getTransitionMeta } from '../layers/text/transitions';
import {
  REVEAL_KEEP, REVEAL_MIN_SEC, buildCameraSchedule, cameraCuesAt, cameraStyleById, type CameraSchedule, type CameraStyleId,
} from './cameraCues';
import { lineReadLeads } from './readLead';

const registry = { entrances: [option('mask-up')], layouts: [option('center-hero')] };
/** CameraLayer IDLE_SPRING */
const IDLE: SpringParams = { omega: 3.2, zeta: 1 };
const ENERGY = 0.35; // TRACK_SETTLE_ENERGY: the conservative energy the anticipation is sized for
const LINE_STEP = 3;
const WORD_STEP = 0.2;
const DT = 1 / 120;

type Mode = 'track' | 'static' | 'journey';

/** invented lines of 7 / 5 words, `wordSec` apart; the next line starts `gapSec` after the previous line's last word */
function song(wordSec: number, gapSec: number): LyricsResult {
  const texts = [
    'Cold light on an empty street tonight', 'I count the hours in the dark', 'Every window keeps a secret now',
    'Nobody answers when I call', 'Paper boats along the river', 'Slow trains leave the station late',
  ];
  return makeWordSynced(texts, {}, wordSec, 0, 2).lines.reduce<LyricsResult>((acc, l, i) => {
    // re-time: line i starts gapSec after line i-1's last word
    const prev = acc.lines[i - 1];
    const start = prev ? prev.words[prev.words.length - 1].start + gapSec : 2;
    const words = l.words.map((w, j) => ({ ...w, start: start + j * wordSec, end: start + j * wordSec + wordSec - 0.05, syllableTimes: [{ text: w.text, start: start + j * wordSec, end: start + j * wordSec + wordSec - 0.05 }] }));
    acc.lines.push({ ...l, start, end: words[words.length - 1].end, words });
    return acc;
  }, { source: 'none', synced: true, wordSynced: true, instrumental: false, lines: [] });
}

function wordPos(plan: Plan, line: number, w: number, to?: number): number {
  const n = plan.lyrics.lines[line].words.length;
  const at = (i: number) => LINE_STEP * line + WORD_STEP * (i - (n - 1) / 2);
  return to !== undefined ? (at(w) + at(to)) / 2 : at(w);
}
const linePos = (line: number) => LINE_STEP * line;

const easeOf: Record<string, (p: number) => number> = {
  reveal: speedRamp,
  'fly-to': speedRamp,
  'hold-push': (p) => 1 - (1 - Math.min(1, p / 0.25)) ** 3,
  'hold-orbit': (p) => 1 - (1 - Math.min(1, p / 0.25)) ** 3,
  'letter-snap': (p) => Math.min(1, p * 4),
};

interface FirstWord { line: number; r: number; bar: number; gap: number; intensity: number }

/** residual at each non-first track line's first onset (see the header) */
function firstWordResiduals(plan: Plan, s: CameraSchedule): FirstWord[] {
  const lines = plan.lyrics.lines;
  const checks = s.lines
    .map((l, k) => ({ l, k }))
    .filter(({ l, k }) => k > 0 && l.mode === 'track')
    .map(({ l, k }) => {
      const track = s.cues.find((c) => c.id === 'track' && c.lineIndex === l.lineIndex)!;
      const prevWords = lines[s.lines[k - 1].lineIndex].words;
      const onset = lines[l.lineIndex].words[0].start;
      return { line: l.lineIndex, onset, switchAt: track.start, track, gap: onset - prevWords[prevWords.length - 1].start, xSwitch: NaN };
    });
  const out: FirstWord[] = [];
  if (checks.length === 0) return out;
  const t0 = s.lines[0].tl.appear - 0.5;
  const tEnd = Math.max(...checks.map((c) => c.onset)) + DT;
  let x = wordPos(plan, s.lines[0].lineIndex, 0);
  const v = [0];
  let active: { key: string; from: number; p0: number } | null = null;
  for (let step = 0, t = t0; t <= tEnd; step++, t = t0 + step * DT) {
    for (const c of checks) if (Number.isNaN(c.xSwitch) && t >= c.switchAt) c.xSwitch = x;
    for (const c of checks) {
      if (c.onset > t - DT && c.onset <= t) {
        const tg = c.track.targets?.[0];
        const goal = wordPos(plan, c.line, 0, tg?.toWordIndex);
        const ahead = Math.min(trackSettleSec(c.track.intensity), TRACK_ANTICIPATE_GAP_SHARE * c.gap);
        const xs = [0];
        stepSpring(xs, [0], [1], trackSpring(c.track.intensity, ENERGY), ahead);
        out.push({ line: c.line, r: Math.abs(goal - x) / Math.max(1e-9, Math.abs(goal - c.xSwitch)), bar: 1 - xs[0], gap: c.gap, intensity: c.track.intensity });
      }
    }
    const cues = cameraCuesAt(s, t, null).cues.filter((c) => c.focus && getFocusMoveMeta(c.id));
    let cue: (typeof cues)[number] | null = null;
    let best = -Infinity;
    for (const c of cues) {
      const pr = getFocusMoveMeta(c.id)!.priority * 1e6 + c.start;
      if (pr > best) { best = pr; cue = c; }
    }
    const prevX = x;
    if (cue && cue.id !== 'track') {
      const f = cue.focus!;
      const target = f.mode === 'line' ? linePos(f.lineIndex) : wordPos(plan, f.lineIndex, f.wordIndex, f.toWordIndex);
      const key = `${cue.id}|${cue.start}|${f.mode}|${f.lineIndex}|${f.wordIndex}`;
      if (!active || active.key !== key) active = { key, from: x, p0: Math.min(cue.progress, 0.999) };
      const p = active.p0 > 0 ? Math.max(0, (cue.progress - active.p0) / (1 - active.p0)) : cue.progress;
      x = active.from + (target - active.from) * (easeOf[cue.id] ?? speedRamp)(p);
      v[0] = (x - prevX) / DT;
    } else {
      active = null;
      let target: number;
      let params = IDLE;
      if (cue) {
        const f = cue.focus!;
        target = wordPos(plan, f.lineIndex, f.wordIndex, f.toWordIndex);
        params = trackSpring(cue.intensity, ENERGY);
      } else {
        const on = s.lines.filter((l) => l.tl.appear <= t).pop() ?? s.lines[0];
        target = linePos(on.lineIndex);
      }
      const xs = [x];
      stepSpring(xs, v, [target], params, DT);
      x = xs[0];
    }
  }
  return out;
}

interface Setup { style: CameraStyleId; bpm: number; wordSec: number; gap: number; modes?: Mode[]; transition?: string }

function scheduleFor({ style, bpm, wordSec, gap, modes = ['track'], transition }: Setup) {
  const lyrics = song(wordSec, gap);
  const plan = buildPlan({ lyrics, seed: 5, registry });
  plan.lines.forEach((pl, i) => {
    pl.cameraMode = modes[i % modes.length];
    delete pl.transitionIn;
    if (transition && i > 0) {
      const meta = getTransitionMeta(transition)!;
      pl.transitionIn = { id: transition, durationBeats: meta.durationBeats, direction: (meta.directions ?? ['up'])[0], big: meta.isBig, ...meta.transition };
    }
  });
  const beatSec = 60 / bpm;
  const leadOf = (i: number) => lineReadLeads(lyrics.lines[i], plan.lines[i], plan.lines[i].heroWordIndex, beatSec, i > 0 ? lyrics.lines[i - 1] : null).lead[0];
  const s = buildCameraSchedule({
    plan, textLines: plan.lines.map((_, i) => i), beatSec, beatLocked: true, style: cameraStyleById(style),
    heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: () => false, arc: null, leadOf,
  });
  return { plan, s };
}

const report = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.READ_REPORT;
const STYLES: CameraStyleId[] = ['ballad', 'groove', 'hype'];

function check(setups: Setup[]): number {
  const rows: string[] = [];
  let checked = 0;
  for (const st of setups) {
    const { plan, s } = scheduleFor(st);
    const res = firstWordResiduals(plan, s);
    const label = `${st.style} ${st.bpm} BPM w${st.wordSec} gap ${st.gap}${st.modes ? ` ${st.modes.join('/')}` : ''}${st.transition ? ` ${st.transition}` : ''}`;
    rows.push(`${label}: ${res.map((x) => `${x.r.toFixed(2)}≤${x.bar.toFixed(2)}`).join(' ')}`);
    for (const x of res) {
      // as good as a word inside the line with the same gap (a little velocity carry-over allowed)
      expect(x.r, `${label} line ${x.line}`).toBeLessThanOrEqual(x.bar + 0.03);
      // with ≥ 0.7 s since the previous line's last word every style frames the first word on time
      // (+0.01: per-frame sampling and the tail velocity of a reveal that ended at the switch)
      if (x.gap >= 0.7) expect(x.r, `${label} line ${x.line}`).toBeLessThanOrEqual(0.1 + 0.01);
      checked++;
    }
  }
  if (report) console.log(rows.join('\n'));
  return checked;
}

describe('the first word of a track line is framed when it is sung', () => {
  it('back-to-back track lines at 120 BPM (no breath)', () => {
    const setups: Setup[] = [];
    for (const style of STYLES) for (const [wordSec, gap] of [[0.45, 0.45], [0.5, 0.7], [0.7, 0.7], [0.6, 1.0]]) setups.push({ style, bpm: 120, wordSec, gap });
    expect(check(setups)).toBeGreaterThan(40);
  });

  it('fast lines and tight gaps, 80–170 BPM', () => {
    const setups: Setup[] = [];
    for (const style of STYLES) {
      for (const bpm of [80, 120, 170]) for (const [wordSec, gap] of [[0.3, 0.3], [0.45, 0.2], [0.25, 0.7], [0.7, 0.35]]) setups.push({ style, bpm, wordSec, gap });
    }
    expect(check(setups)).toBeGreaterThan(150);
  });

  it('after a static or a journey line', () => {
    const setups: Setup[] = [];
    for (const style of [...STYLES, 'heavy'] as CameraStyleId[]) {
      for (const [wordSec, gap] of [[0.45, 0.45], [0.7, 0.7], [0.5, 1.0]]) {
        setups.push({ style, bpm: 120, wordSec, gap, modes: ['static', 'track'] });
        setups.push({ style, bpm: 120, wordSec, gap, modes: ['journey', 'track'] });
      }
    }
    expect(check(setups)).toBeGreaterThan(40);
    // the journey cases really follow a granted journey (one per verse block's budget)
    const journeys = setups.filter((st) => st.modes?.[0] === 'journey')
      .filter((st) => scheduleFor(st).s.lines.some((l) => l.mode === 'journey')).length;
    expect(journeys).toBeGreaterThanOrEqual(6);
  });

  it('right after a transition window', () => {
    const setups: Setup[] = [];
    for (const transition of ['push', 'morph', 'card-flip', 'shatter', 'fly-through']) {
      for (const style of STYLES) for (const [wordSec, gap] of [[0.45, 0.45], [0.7, 0.7]]) setups.push({ style, bpm: 120, wordSec, gap, transition });
    }
    expect(check(setups)).toBeGreaterThan(80);
  });

  it('a cut-short reveal either keeps enough of itself or is dropped — the camera goes straight across', () => {
    for (const style of STYLES) {
      for (const [wordSec, gap] of [[0.45, 0.45], [0.7, 0.7], [0.45, 2.0]]) {
        const { s } = scheduleFor({ style, bpm: 120, wordSec, gap });
        for (let k = 0; k + 1 < s.lines.length; k++) {
          const { lineIndex, tl } = s.lines[k];
          const reveal = s.cues.find((c) => c.id === 'reveal' && c.lineIndex === lineIndex);
          const nextTrack = s.cues.find((c) => c.id === 'track' && c.lineIndex === s.lines[k + 1].lineIndex)!;
          const track = s.cues.find((c) => c.id === 'track' && c.lineIndex === lineIndex)!;
          if (reveal) {
            // never overlaps the next line's first-word framing, and is long enough to read as a move
            expect(reveal.start + reveal.duration).toBeLessThanOrEqual(nextTrack.start + 1e-9);
            if (reveal.start + reveal.duration < tl.exitEnd - 1e-9) {
              expect(reveal.duration, `${style} ${wordSec}/${gap} line ${lineIndex}`).toBeGreaterThanOrEqual(Math.min(REVEAL_MIN_SEC, REVEAL_KEEP * (tl.exitEnd - reveal.start)) - 1e-9);
            }
          } else {
            // dropped: this line's track runs right up to the next one's (one continuous follow)
            expect(track.start + track.duration, `${style} ${wordSec}/${gap} line ${lineIndex}`).toBeCloseTo(nextTrack.start, 9);
          }
        }
        // with a breath every reveal survives whole
        if (gap >= 2) {
          for (let k = 0; k + 1 < s.lines.length; k++) {
            const reveal = s.cues.find((c) => c.id === 'reveal' && c.lineIndex === s.lines[k].lineIndex);
            expect(reveal, `${style} breath line ${k}`).toBeDefined();
            expect(reveal!.start + reveal!.duration).toBeCloseTo(s.lines[k].tl.exitEnd, 9);
          }
        }
      }
    }
  });

  it('is a pure function of the song (seek-safe)', () => {
    const a = scheduleFor({ style: 'groove', bpm: 120, wordSec: 0.45, gap: 0.45 }).s;
    const b = scheduleFor({ style: 'groove', bpm: 120, wordSec: 0.45, gap: 0.45 }).s;
    expect(JSON.stringify(a.cues)).toBe(JSON.stringify(b.cues));
  });
});
