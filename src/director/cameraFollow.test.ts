// Stage 3b: camera-led lines (track / journey / reveal) and vocal-style cues.
import { describe, expect, it } from 'vitest';
import type { AudioFrame, BeatGrid, DirectorFrame, LyricsResult, Plan, SongMood } from '../core/types';
import type { SongArc } from '../plan/arc';
import { BIG_MOVE_BUDGET, buildPlan } from '../plan/PlanBuilder';
import { CHORUS, SONG, VERSE_A, makeLyrics, makeWordSynced, option } from '../plan/testHelpers';
import { BIG_MOVE_COOLDOWN_BEATS } from './bigMoves';
import {
  FLY_MAX_GAP_SHARE, buildCameraSchedule, cameraCuesAt, cameraStyleById, shoutKick, type CameraSchedule, type CameraStyleId,
} from './cameraCues';
import { Director } from './Director';
import { TRACK_ANTICIPATE_GAP_SHARE, trackSettleSec } from '../layers/camera/focus/moves';
import { wordAppearTime } from './timeline';

const STYLE_IDS: CameraStyleId[] = ['ballad', 'groove', 'bounce', 'hype', 'heavy'];
const isBig = (id: string) => id === 'big';
const registry = {
  entrances: [option('a'), option('b'), option('c'), option('big', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero'), option('trail', { cameraModes: ['track', 'static'] }), option('scatter-3d', { cameraModes: ['journey'] })],
};
// word-synced, every word 0.4 s after the previous one: V C V C V C C
const lyrics = makeWordSynced([...SONG, ...CHORUS]);
const planFor = (seed: number, ly: LyricsResult = lyrics) => buildPlan({ lyrics: ly, seed, registry });
const textLinesOf = (plan: Plan) => plan.lyrics.lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);
const grid: BeatGrid = { bpm: 120, confidence: 1, phaseMs: 0 };

function schedule(plan: Plan, style: CameraStyleId, beatSec = 0.5, arc?: SongArc | null): CameraSchedule {
  return buildCameraSchedule({
    plan, textLines: textLinesOf(plan), beatSec, beatLocked: true, style: cameraStyleById(style),
    heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: isBig, arc,
  });
}
const mood = (over: Partial<SongMood>): SongMood => ({
  energy: 0.5, valence: 0, tempo: 120, mode: null, genres: [], motifs: [], confidence: 0.9, locked: true, ...over,
});
const HYPE = mood({ energy: 0.8, genres: ['hiphop'] });
const BALLAD = mood({ energy: 0.2, valence: -0.4, mode: 'minor' });
const cuesOf = (s: CameraSchedule, lineIndex: number, id: string) => s.cues.filter((c) => c.lineIndex === lineIndex && c.id === id);
const focusAt = (s: CameraSchedule, t: number, id: string) => cameraCuesAt(s, t, null).cues.find((c) => c.id === id)?.focus;

describe('camera mode in effect', () => {
  it('follows the plan; the style decides which journeys survive', () => {
    let hypeJ = 0, grooveJ = 0, balladJ = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const plan = planFor(seed);
      const planned = plan.lines.filter((l) => l.cameraMode === 'journey').length;
      for (const id of STYLE_IDS) {
        // the style table alone (the song arc rations journeys further: arc tests)
        const s = schedule(plan, id, 0.5, null);
        for (const l of s.lines) {
          const want = l.plan.cameraMode;
          if (want === 'static') expect(l.mode).toBe('static');
          if (want === 'track') expect(l.mode).toBe('track');
          if (want === 'journey') expect(['journey', 'track']).toContain(l.mode); // never static, never upgraded
          if (l.mode === 'journey') {
            if (id === 'ballad') expect(l.plan.flags.isLastChorus).toBe(true);
            if (id === 'groove' || id === 'bounce') expect(l.plan.section).toBe('chorus');
            expect(isBig(l.plan.heroEntrance.id)).toBe(false);
          }
        }
        const got = s.lines.filter((l) => l.mode === 'journey').length;
        expect(got).toBeLessThanOrEqual(planned);
        if (id === 'hype') hypeJ += got;
        if (id === 'groove') grooveJ += got;
        if (id === 'ballad') balladJ += got;
      }
    }
    expect(hypeJ).toBeGreaterThanOrEqual(grooveJ);
    expect(grooveJ).toBeGreaterThan(balladJ);
    expect(balladJ).toBeGreaterThan(0);
  });

  it('static lines keep the Stage 3 cues and get nothing with a focus', () => {
    const plan = buildPlan({ lyrics, seed: 4, registry, options: { forceCameraMode: 'static' } });
    for (const id of STYLE_IDS) {
      const s = schedule(plan, id);
      expect(s.lines.every((l) => l.mode === 'static')).toBe(true);
      expect(s.cues.some((c) => c.focus)).toBe(false);
      expect(s.cues.some((c) => ['track', 'fly-to', 'reveal', 'hold-push', 'hold-orbit', 'letter-snap'].includes(c.id))).toBe(false);
    }
    expect(schedule(plan, 'groove').cues.some((c) => c.id === 'push-in')).toBe(true);
  });
});

describe('track lines', () => {
  it('one continuous track cue whose focus follows the sung word, then a reveal of the whole line', () => {
    let checked = 0;
    for (const id of STYLE_IDS) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const plan = planFor(seed);
        const s = schedule(plan, id);
        for (const l of s.lines.filter((x) => x.mode === 'track')) {
          const words = lyrics.lines[l.lineIndex].words;
          const [track, ...more] = cuesOf(s, l.lineIndex, 'track');
          expect(more).toHaveLength(0);
          expect(track).toMatchObject({ big: false, reason: 'line' });
          // starts before the line appears (anticipation: the spring's settle time), never before
          // the previous line starts leaving
          expect(track.start).toBeLessThanOrEqual(l.tl.appear + 1e-9);
          const k = s.lines.indexOf(l);
          if (k > 0) expect(track.start).toBeGreaterThanOrEqual(Math.min(s.lines[k - 1].tl.exitStart, s.lines[k - 1].tl.exitEnd) - 1e-9);
          // the camera is on every word by the time it is sung — switched one settle time ahead,
          // never earlier than TRACK_ANTICIPATE_GAP_SHARE of the gap since the previous word
          const follow = cameraStyleById(id).follow;
          const settle = Math.max(trackSettleSec(Math.min(1, follow.tightness * (0.8 + 0.2 * l.plan.intensity))), follow.leadBeats * 0.5);
          words.forEach((w, i) => {
            const at = w.start;
            if (at >= track.start + track.duration) return; // the reveal has taken over
            expect(focusAt(s, at + 1e-6, 'track')).toMatchObject({ mode: 'word', lineIndex: l.lineIndex, wordIndex: i, prevWordIndex: i - 1 });
            if (i > 0) {
              const ahead = Math.min(settle, TRACK_ANTICIPATE_GAP_SHARE * (w.start - words[i - 1].start));
              expect(focusAt(s, at - ahead + 1e-6, 'track')!.wordIndex).toBe(i);
              expect(focusAt(s, at - ahead - 0.01, 'track')!.wordIndex).toBe(i - 1);
            }
            expect(focusAt(s, at + 1e-6, 'track')!.since).toBeLessThanOrEqual(at);
            checked++;
          });
          // reveal: right after the track cue, on the whole line, gone with the line
          const [reveal, ...extra] = cuesOf(s, l.lineIndex, 'reveal');
          expect(extra).toHaveLength(0);
          expect(reveal.focus).toMatchObject({ mode: 'line', lineIndex: l.lineIndex, wordIndex: l.plan.heroWordIndex });
          expect(reveal.start).toBeCloseTo(track.start + track.duration, 9);
          expect(reveal.start).toBeGreaterThan(wordAppearTime(words[words.length - 1]));
          expect(reveal.start + reveal.duration).toBeLessThanOrEqual(l.tl.exitEnd + 1e-9);
          expect(reveal.start).toBeLessThan(l.tl.exitStart);
          // the line's own push-in / pull-back are replaced
          expect(cuesOf(s, l.lineIndex, 'push-in')).toHaveLength(0);
          expect(s.cues.filter((c) => c.lineIndex === l.lineIndex && c.id === 'pull-back' && c.reason !== 'anticipation')).toHaveLength(0);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('the mood changes the feel: ballads follow loosely and reveal slowly, heavy snaps', () => {
    const plan = planFor(3);
    const line = schedule(plan, 'ballad').lines.find((l) => l.mode === 'track')!.lineIndex;
    const get = (id: CameraStyleId) => {
      const s = schedule(plan, id);
      const reveal = cuesOf(s, line, 'reveal')[0];
      const tl = s.lines.find((l) => l.lineIndex === line)!.tl;
      return { tight: cuesOf(s, line, 'track')[0].intensity, revealLead: tl.exitStart - reveal.start };
    };
    const ballad = get('ballad'), groove = get('groove'), heavy = get('heavy');
    expect(ballad.tight).toBeLessThan(groove.tight);
    expect(groove.tight).toBeLessThan(heavy.tight);
    expect(ballad.revealLead).toBeGreaterThan(heavy.revealLead);
    expect(ballad.revealLead).toBeGreaterThan(0.9); // 2 beats, as far as the last word allows
    expect(heavy.revealLead).toBeCloseTo(0.5, 6); // 1 beat
  });

  it('some chorus reveals roll (big, through the budget); ballads never', () => {
    let rolls = 0, plain = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planFor(seed);
      for (const id of ['hype', 'ballad'] as const) {
        const s = schedule(plan, id);
        for (const c of s.cues.filter((x) => x.id === 'reveal')) {
          if (c.rollDeg === undefined) { expect(c.big).toBe(false); plain++; continue; }
          expect(id).toBe('hype');
          expect([90, 180]).toContain(c.rollDeg);
          expect(c.big).toBe(true);
          expect(Math.abs(c.sign)).toBe(1);
          expect(plan.lines[c.lineIndex].section).toBe('chorus');
          rolls++;
        }
      }
    }
    expect(rolls).toBeGreaterThan(5);
    expect(plain).toBeGreaterThan(rolls * 5);
  });
});

describe('journey lines', () => {
  it('fly-tos arrive exactly when each word appears, one after another, then the reveal', () => {
    let flights = 0;
    for (const id of ['groove', 'hype', 'heavy'] as const) {
      for (let seed = 1; seed <= 12; seed++) {
        const plan = planFor(seed);
        const s = schedule(plan, id);
        for (const l of s.lines.filter((x) => x.mode === 'journey')) {
          const words = lyrics.lines[l.lineIndex].words;
          const fly = cuesOf(s, l.lineIndex, 'fly-to');
          expect(fly.map((c) => c.focus!.wordIndex)).toEqual(words.map((_, i) => i));
          const maxFly = cameraStyleById(id).follow.flyBeats * 0.5;
          fly.forEach((c, i) => {
            flights++;
            expect(c.big).toBe(true);
            expect(c.focus).toMatchObject({ mode: 'word', lineIndex: l.lineIndex, prevWordIndex: i - 1 });
            // ARRIVES on the word's appear time
            expect(c.start + c.duration).toBeCloseTo(wordAppearTime(words[i]), 9);
            expect(c.duration).toBeLessThanOrEqual(maxFly + 1e-9);
            if (i > 0) {
              expect(c.start).toBeGreaterThanOrEqual(fly[i - 1].start + fly[i - 1].duration - 1e-9);
              expect(c.duration).toBeLessThanOrEqual(FLY_MAX_GAP_SHARE * (wordAppearTime(words[i]) - wordAppearTime(words[i - 1])) + 1e-9);
              expect(c.sign).toBe(-fly[i - 1].sign); // banks alternate
            }
          });
          // underneath: what to hold between flights = the word the camera has arrived on
          const base = cuesOf(s, l.lineIndex, 'track');
          expect(base).toHaveLength(1);
          expect(base[0].reason).toBe('journey');
          words.forEach((w, i) => {
            if (i === 0) return;
            expect(focusAt(s, wordAppearTime(w) - 1e-6, 'track')!.wordIndex).toBe(i - 1);
            expect(focusAt(s, wordAppearTime(w) + 1e-6, 'track')!.wordIndex).toBe(i);
          });
          const reveal = cuesOf(s, l.lineIndex, 'reveal');
          expect(reveal).toHaveLength(1);
          expect(reveal[0].focus!.mode).toBe('line');
          expect(reveal[0].start).toBeGreaterThanOrEqual(fly[fly.length - 1].start + fly[fly.length - 1].duration);
          // one budget claim for the whole journey; no crash zoom on it, no whip / roll into it
          const claims = s.claims.filter((c) => c.start <= fly[0].start + 1e-9 && c.end >= reveal[0].start + reveal[0].duration - 1e-9);
          expect(claims).toHaveLength(1);
          expect(s.cues.some((c) => c.lineIndex === l.lineIndex && ['crash-zoom', 'whip-pan', 'roll'].includes(c.id))).toBe(false);
        }
      }
    }
    expect(flights).toBeGreaterThan(100);
  });

  it('hype flies faster and harder than groove', () => {
    const seed = Array.from({ length: 30 }, (_, i) => i + 1).find((n) => schedule(planFor(n), 'groove').lines.some((l) => l.mode === 'journey'))!;
    const plan = planFor(seed);
    const line = schedule(plan, 'groove').lines.find((l) => l.mode === 'journey')!.lineIndex;
    const g = cuesOf(schedule(plan, 'groove'), line, 'fly-to')[2];
    const h = cuesOf(schedule(plan, 'hype'), line, 'fly-to')[2];
    expect(h.duration).toBeLessThan(g.duration);
    expect(h.intensity).toBeGreaterThan(g.intensity);
  });
});

describe('big-move budget with camera-led lines', () => {
  it('claims respect the block budget (shared with big text entrances) and the cooldown', () => {
    let claims = 0;
    for (const id of STYLE_IDS) {
      for (let seed = 1; seed <= 15; seed++) {
        const plan = planFor(seed);
        const s = schedule(plan, id);
        const perBlock = new Map<number, number>();
        for (const l of s.lines) if (isBig(l.plan.heroEntrance.id)) perBlock.set(l.plan.blockIndex, (perBlock.get(l.plan.blockIndex) ?? 0) + 1);
        const textOnly = new Map(perBlock);
        for (const c of s.claims) perBlock.set(c.blockIndex, (perBlock.get(c.blockIndex) ?? 0) + 1);
        for (const [block, n] of perBlock) {
          const section = plan.lines.find((l) => l.blockIndex === block)!.section;
          if (n > (textOnly.get(block) ?? 0)) expect(n).toBeLessThanOrEqual(BIG_MOVE_BUDGET[section]);
        }
        for (let i = 1; i < s.claims.length; i++) {
          expect(s.claims[i].start).toBeGreaterThanOrEqual(s.claims[i - 1].end + BIG_MOVE_COOLDOWN_BEATS * 0.5 - 1e-9);
        }
        // every big cue lies inside a claim
        for (const c of s.cues.filter((x) => x.big)) {
          expect(s.claims.some((k) => k.start <= c.start + 1e-9 && k.end >= c.start + c.duration - 1e-9)).toBe(true);
        }
        claims += s.claims.length;
      }
    }
    expect(claims).toBeGreaterThan(100);
  });

  it('Director: one big cue at a time, never during a big text entrance, owner is the camera', () => {
    let bigFrames = 0;
    for (const m of [HYPE, BALLAD, mood({ energy: 0.58, valence: 0.5, mode: 'major', genres: ['pop'] })]) {
      for (const seed of [2, 5, 9]) {
        const d = new Director({ isBigEntrance: isBig });
        d.setPlan(planFor(seed));
        for (let t = 0; t < 118; t += 1 / 30) {
          const f = d.update({ songTime: t, playing: true, grid, audio: null, mood: m });
          const big = f.camera.filter((c) => c.big);
          expect(big.length).toBeLessThanOrEqual(1);
          if (big.length === 0) continue;
          bigFrames++;
          expect(f.bigMove.owner).toBe('camera');
          for (const l of f.lines) {
            const hero = l.words[l.heroWordIndex];
            expect(isBig(l.plan.heroEntrance.id) && hero.visible && hero.enterProgress < 1, `seed ${seed} t=${t}`).toBe(false);
          }
        }
      }
    }
    expect(bigFrames).toBeGreaterThan(100);
  });
});

// ---- vocal styles ---------------------------------------------------------------------------
const special = [...VERSE_A];
special[0] = 'Give me your L-O-V-E tonight';
special[1] = 'I will always find you';        // "you" held 2.2 s (4.4 beats)
special[2] = 'we go go go right now';
special[3] = 'they all said hey! to me';
const extra = ['oh b-b-baby come back home', 'stay with me tonight', 'l o v e is all', 'and I feel it nowww'];
const vocalLyrics = makeWordSynced([...special, ...CHORUS, ...extra, ...CHORUS], { 'L-O-V-E': 1.6, you: 2.2, 'b-b-baby': 0.9, tonight: 1.2 });
const L = { spelled: 0, held: 1, stutter: 2, shout: 3, stutterWord: 8, heldMid: 9, spelledWords: 10, heldText: 11 };

describe('vocal cues', () => {
  it('a held word gets a hold spanning the hold, focused on it; very long holds orbit', () => {
    for (const id of STYLE_IDS) {
      for (const seed of [1, 2, 3]) {
        const s = schedule(planFor(seed, vocalLyrics), id);
        const line = s.lines.find((l) => l.lineIndex === L.held)!;
        const you = vocalLyrics.lines[L.held].words[4];
        const holds = s.cues.filter((c) => c.lineIndex === L.held && (c.id === 'hold-push' || c.id === 'hold-orbit'));
        expect(holds).toHaveLength(1);
        const h = holds[0];
        expect(h.id).toBe('hold-orbit'); // ≥ 4 beats
        expect(h.focus).toMatchObject({ mode: 'word', lineIndex: L.held, wordIndex: 4 });
        expect(h.reason).toBe('held');
        expect(h.big).toBe(false);
        expect(h.start).toBeCloseTo(you.start, 9);
        // spans the hold; on a camera-led line it releases into the reveal, which then starts mid-hold at the earliest
        if (line.mode === 'static') expect(h.start + h.duration).toBeCloseTo(Math.min(you.end, line.tl.exitStart), 9);
        else {
          const reveal = cuesOf(s, L.held, 'reveal')[0];
          expect(h.start + h.duration).toBeCloseTo(Math.min(you.end, reveal.start), 9);
          expect(reveal.start).toBeGreaterThanOrEqual(you.start + 0.55 * (you.end - you.start) - 1e-9);
        }
        expect(h.duration).toBeGreaterThanOrEqual(0.55 * (you.end - you.start) - 1e-9);
        // a shorter hold in the middle of a line pushes ("tonight", 1.2 s = 2.4 beats)
        const mid = s.cues.filter((c) => c.lineIndex === L.heldMid && (c.id === 'hold-push' || c.id === 'hold-orbit'));
        expect(mid).toHaveLength(1);
        expect(mid[0].id).toBe('hold-push');
        expect(mid[0].focus!.wordIndex).toBe(3);
        // written stretch only ("nowww", 0.35 s): text treatment, no camera hold
        expect(s.cues.some((c) => c.lineIndex === L.heldText && c.id.startsWith('hold-'))).toBe(false);
      }
    }
    // ballads hold harder than hype
    const hold = (id: CameraStyleId) => schedule(planFor(1, vocalLyrics), id).cues.find((c) => c.lineIndex === L.heldMid && c.id === 'hold-push')!;
    expect(hold('ballad').intensity).toBeGreaterThan(hold('hype').intensity);
  });

  it('a spelled word gets one letter-snap per letter, on the letter', () => {
    for (const id of STYLE_IDS) {
      const s = schedule(planFor(1, vocalLyrics), id);
      const w = vocalLyrics.lines[L.spelled].words[3];
      const snaps = cuesOf(s, L.spelled, 'letter-snap');
      expect(snaps.map((c) => c.focus)).toEqual([0, 2, 4, 6].map((letterIndex) => expect.objectContaining({ mode: 'letter', wordIndex: 3, letterIndex })));
      snaps.forEach((c, i) => {
        expect(c.start).toBeCloseTo(w.start + i * 0.4 - 0.045, 9);
        if (i > 0) expect(c.start).toBeCloseTo(snaps[i - 1].start + snaps[i - 1].duration, 9); // back to back
      });
      expect(snaps[3].start + snaps[3].duration).toBeCloseTo(w.end, 9);
      // letters written as words: the snap frames each word
      const ws = cuesOf(s, L.spelledWords, 'letter-snap');
      expect(ws.map((c) => [c.focus!.mode, c.focus!.wordIndex])).toEqual([['word', 0], ['word', 1], ['word', 2], ['word', 3]]);
      vocalLyrics.lines[L.spelledWords].words.slice(0, 4).forEach((word, i) => expect(ws[i].start).toBeCloseTo(wordAppearTime(word), 9));
    }
  });

  it('a stutter gets a growing punch per repeat; a shout a punch and a kick', () => {
    const s = schedule(planFor(1, vocalLyrics), 'hype');
    const st = s.cues.filter((c) => c.lineIndex === L.stutter && c.reason === 'stutter');
    expect(st.map((c) => [c.id, c.focus!.wordIndex])).toEqual([['zoom-punch', 1], ['zoom-punch', 2], ['zoom-punch', 3]]);
    vocalLyrics.lines[L.stutter].words.slice(1, 4).forEach((word, i) => expect(st[i].start).toBeCloseTo(wordAppearTime(word), 9));
    expect(st[0].intensity).toBeLessThan(st[1].intensity);
    expect(st[1].intensity).toBeLessThan(st[2].intensity);
    const one = s.cues.filter((c) => c.lineIndex === L.stutterWord && c.reason === 'stutter');
    expect(one).toHaveLength(3);
    expect(one.every((c) => c.focus!.wordIndex === 1 && c.focus!.mode === 'word')).toBe(true);
    // beat punches stay out of the figure
    for (const q of [st[0], st[2]]) expect(s.quiet.some((x) => x.start <= q.start && x.end >= q.start + q.duration - 1e-9)).toBe(true);

    const hey = vocalLyrics.lines[L.shout].words[3];
    const shout = s.cues.filter((c) => c.reason === 'shout');
    expect(shout).toHaveLength(1);
    expect(shout[0]).toMatchObject({ id: 'zoom-punch', lineIndex: L.shout, big: false });
    expect(shout[0].focus).toMatchObject({ mode: 'word', wordIndex: 3 });
    expect(shout[0].start).toBeCloseTo(wordAppearTime(hey), 9);
    expect(s.kicks.some((k) => Math.abs(k.time - hey.start) < 1e-9 && k.amount === shoutKick(0.6))).toBe(true);
  });

  it('ordinary lines get no vocal cues', () => {
    const s = schedule(planFor(1), 'hype');
    expect(s.cues.some((c) => ['hold-push', 'hold-orbit', 'letter-snap'].includes(c.id) || c.reason === 'stutter' || c.reason === 'shout')).toBe(false);
  });
});

describe('determinism', () => {
  it('the schedule is a pure function of its inputs', () => {
    for (const id of STYLE_IDS) {
      expect(schedule(planFor(6, vocalLyrics), id)).toEqual(schedule(planFor(6, vocalLyrics), id));
    }
    expect(JSON.stringify(schedule(planFor(6), 'hype').cues)).not.toBe(JSON.stringify(schedule(planFor(7), 'hype').cues));
  });

  it('Director: any path to a time gives the same cues, modes and vocal state', () => {
    const snap = (f: DirectorFrame) => JSON.stringify({
      camera: f.camera, big: f.bigMove,
      lines: f.lines.map((l) => ({ mode: l.cameraMode, words: l.words.map((w) => [w.vocal, w.vocalProgress, w.unitIndex]) })),
    });
    const make = () => { const d = new Director({ isBigEntrance: isBig }); d.setPlan(planFor(11, vocalLyrics)); return d; };
    const at = (d: Director, t: number) => d.update({ songTime: t, playing: true, grid, audio: null, mood: HYPE });
    const times = [2.1, 3.3, 4.2, 6.7, 8.05, 9.9, 11.2, 14.6, 22.4, 35.9, 44.3, 51.7, 60.2];
    const straight = make();
    const expected = new Map<number, string>();
    for (let t = 0; t <= 61; t = Math.round((t + 0.05) * 100) / 100) {
      const f = at(straight, t);
      if (times.some((x) => Math.abs(x - t) < 1e-9)) expected.set(t, snap(f));
    }
    expect(expected.size).toBe(times.length);
    const jumpy = make();
    for (const t of [...times].reverse()) expect(snap(at(jumpy, t)), `t=${t}`).toBe(expected.get(t));
    for (const t of [44.3, 2.1, 60.2, 8.05]) expect(snap(at(jumpy, t))).toBe(expected.get(t));
  });
});

describe('Director: vocal state per word', () => {
  const make = (m: SongMood | null = HYPE) => {
    const d = new Director({ isBigEntrance: isBig });
    d.setPlan(planFor(1, vocalLyrics));
    return { d, at: (t: number, audio: AudioFrame | null = null, playing = true) => d.update({ songTime: t, playing, grid, audio, mood: m }) };
  };

  it('fills vocal, vocalProgress and unitIndex; normal words have none', () => {
    const { at } = make();
    const w = vocalLyrics.lines[L.spelled].words[3];
    const word = (t: number) => at(t).lines[0].words[3];
    expect(word(w.start - 0.2)).toMatchObject({ vocalProgress: 0, unitIndex: -1 });
    expect(word(w.start - 0.2).vocal).toMatchObject({ style: 'spelled' });
    expect(word(w.start + 0.01).unitIndex).toBe(0);
    expect(word(w.start + 0.45).unitIndex).toBe(1);
    expect(word(w.start + 0.8).vocalProgress).toBeCloseTo(0.5, 6);
    expect(word(w.end + 0.1)).toMatchObject({ vocalProgress: 1, unitIndex: 3 });
    const f = at(w.start + 0.45);
    expect(f.lines[0].words[0].vocal).toBeUndefined();
    expect(f.lines[0].words[0].vocalProgress).toBeUndefined();
    expect(f.lines[0].words[0].unitIndex).toBeUndefined();
    // the letter-snap of that moment is in the frame
    expect(f.camera.find((c) => c.id === 'letter-snap')!.focus).toMatchObject({ mode: 'letter', wordIndex: 3, letterIndex: 2 });

    const you = vocalLyrics.lines[L.held].words[4];
    const held = at(you.start + 1.1).lines[0].words[4];
    expect(held.vocal).toMatchObject({ style: 'held', strength: 1, stretchRange: [1, 3] });
    expect(held.vocalProgress).toBeCloseTo(0.5, 6);
    expect(held.unitIndex).toBeUndefined();

    // a figure over several words: every word reports the repeat being sung
    const go = vocalLyrics.lines[L.stutter].words;
    const st = at(go[2].start + 0.01).lines[0].words;
    expect(st.slice(1, 4).map((x) => x.unitIndex)).toEqual([1, 1, 1]);
    expect(st[1].vocal!.units).toHaveLength(3);
  });

  it('reports the camera mode in effect per line', () => {
    const plan = planFor(1, vocalLyrics);
    const j = plan.lines.find((l) => l.cameraMode === 'journey' && !l.flags.isLastChorus)!;
    const t = vocalLyrics.lines[j.lineIndex].words[1].start;
    const hype = make(HYPE);
    const ballad = make(BALLAD);
    expect(hype.at(t).lines[0].cameraMode).toBe(hype.d.getCameraSchedule()!.lines.find((l) => l.lineIndex === j.lineIndex)!.mode);
    expect(ballad.at(t).lines[0].cameraMode).toBe('track');
    expect(ballad.at(t).camera.some((c) => c.id === 'fly-to')).toBe(false);
    expect(ballad.at(t).camera.find((c) => c.id === 'track')!.focus!.wordIndex).toBe(1);
  });
});

describe('Director: live vocal refinement', () => {
  const audio = (time: number, rms: number, onsetStrength = 0): AudioFrame => (
    { time, rms, bass: 0, mid: 0, treble: 0, onset: onsetStrength > 0, onsetStrength }
  );
  /** play from → to at 60 fps with rms(t) / onsets at the given song times */
  function play(d: Director, from: number, to: number, rms: (t: number) => number, onsets: number[] = [], strength = 0.9) {
    let last: DirectorFrame | null = null;
    const pending = [...onsets];
    for (let t = from; t <= to; t += 1 / 60) {
      const hit = pending.length > 0 && t >= pending[0];
      if (hit) pending.shift();
      last = d.update({ songTime: t, playing: true, grid, audio: audio(t * 1000, rms(t), hit ? strength : 0), mood: null });
    }
    return last!;
  }
  // line-synced lyrics: the last word of a line gets the rest of the line (an estimated "hold")
  const est = makeLyrics(VERSE_A, 6);
  const estPlan = buildPlan({ lyrics: est, seed: 3, registry });
  const last = est.lines[0].words[est.lines[0].words.length - 1];
  const lastIdx = est.lines[0].words.length - 1;

  it('sustained level without new onsets confirms a hold: stronger text, but no late camera push (it read as a snap)', () => {
    const d = new Director();
    d.setPlan(estPlan);
    const before = d.update({ songTime: last.start + 0.05, playing: true, grid, audio: null }).lines[0].words[lastIdx];
    expect(before.vocal).toMatchObject({ style: 'held' });
    expect(before.vocal!.strength).toBeLessThanOrEqual(0.3);
    d.setPlan(estPlan);
    const f = play(d, 1.5, last.start + 0.7 * (last.end - last.start), () => 0.5);
    const w = f.lines[0].words[lastIdx];
    expect(w.vocal!.strength).toBeCloseTo(before.vocal!.strength + 0.3, 6);
    expect(f.camera.some((c) => c.reason === 'held-live')).toBe(false);
    // the verdict is kept: seeking back into the word shows the confirmed hold from the start
    const back = d.update({ songTime: last.start + 0.1, playing: true, grid, audio: null });
    expect(back.jumped).toBe(true);
    expect(back.lines[0].words[lastIdx].vocal!.strength).toBeCloseTo(w.vocal!.strength, 9);
    // …and a new song forgets it
    d.setPlan(estPlan);
    expect(d.update({ songTime: last.start + 0.1, playing: true, grid, audio: null }).lines[0].words[lastIdx].vocal!.strength).toBeLessThanOrEqual(0.3);
  });

  it('a level that dies away weakens the hold; a busy word is left alone', () => {
    const fade = new Director();
    fade.setPlan(estPlan);
    // (the next line appears up to READ_LEAD_MAX_SEC before it is sung: judge before that)
    const f = play(fade, 1.5, last.end - 0.4, (t) => (t < last.start + 0.2 ? 0.5 : 0.05));
    expect(f.lines[0].words[lastIdx].vocal!.strength).toBeLessThan(0.2);
    expect(f.camera.some((c) => c.id === 'hold-push')).toBe(false);

    const busy = new Director();
    busy.setPlan(estPlan);
    const onsets = [];
    for (let t = last.start + 0.25; t < last.end; t += 0.2) onsets.push(t);
    const b = play(busy, 1.5, last.end - 0.4, () => 0.5, onsets, 0.5);
    expect(b.lines[0].words[lastIdx].vocal!.strength).toBeLessThanOrEqual(0.3);
    expect(b.camera.some((c) => c.id === 'hold-push')).toBe(false);
  });

  it('a seek into the middle of a word is not judged', () => {
    const d = new Director();
    d.setPlan(estPlan);
    const mid = last.start + 0.5 * (last.end - last.start);
    const f = play(d, mid, last.end - 0.4, () => 0.5);
    expect(f.lines[0].words[lastIdx].vocal!.strength).toBeLessThanOrEqual(0.3);
  });

  it('an onset + level peak on a short last word makes it a shout (kick + focused punch); normal levels do not', () => {
    const plan = planFor(1);
    const words = lyrics.lines[0].words;
    const li = words.length - 1;
    const w = words[li];
    const loud = new Director();
    loud.setPlan(plan);
    const quietTrauma = (() => {
      const d = new Director();
      d.setPlan(plan);
      const f = play(d, 1.5, w.start + 0.15, () => 0.2, [w.start + 0.02], 0.9); // onset but no level peak
      expect(f.lines[0].words[li].vocal).toBeUndefined();
      return f.trauma;
    })();
    const f = play(loud, 1.5, w.start + 0.15, (t) => (t >= w.start - 0.01 && t < w.start + 0.1 ? 0.6 : 0.2), [w.start + 0.02], 0.9);
    const dw = f.lines[0].words[li];
    expect(dw.vocal).toMatchObject({ style: 'shout' });
    expect(dw.vocal!.strength).toBeGreaterThanOrEqual(0.5);
    expect(f.trauma).toBeGreaterThan(quietTrauma + 0.1);
    const punch = f.camera.find((c) => c.reason === 'shout')!;
    expect(punch).toMatchObject({ id: 'zoom-punch', big: false });
    expect(punch.focus).toMatchObject({ mode: 'word', lineIndex: 0, wordIndex: li });
    // other words of the line were not touched, and a weak onset is not enough
    expect(f.lines[0].words.slice(0, li).every((x) => x.vocal === undefined)).toBe(true);
    const weak = new Director();
    weak.setPlan(plan);
    const g = play(weak, 1.5, w.start + 0.15, (t) => (t >= w.start - 0.01 && t < w.start + 0.1 ? 0.6 : 0.2), [w.start + 0.02], 0.4);
    expect(g.lines[0].words[li].vocal).toBeUndefined();
  });
});
