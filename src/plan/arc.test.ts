// Song arc (package 1): shape, chorus-less songs, determinism, and the consumers that lean on it.
import { describe, expect, it } from 'vitest';
import { buildCameraSchedule, beatPunch, cameraStyleById, type CameraStyleId } from '../director/cameraCues';
import { ARC_WARM, sectionAt, sectionBlocks, sectionTarget, scaleBackgroundChroma } from '../layers/background/drive';
import { buildDecorSchedule } from '../layers/decor/schedule';
import { isEmoji, isHandDrawn } from '../layers/decor/types';
import { srgbToLch } from '../layers/shared/color';
import { ARC_STAGES, buildArc, songArc, type ArcStage } from './arc';
import { BIG_MOVE_BUDGET, buildPlan } from './PlanBuilder';
import { CHORUS, SONG, VERSE_A, VERSE_B, VERSE_C, makeLyrics, makeWordSynced, option } from './testHelpers';
import type { Plan } from '../core/types';

const registry = {
  entrances: [option('a'), option('b'), option('c'), option('big', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero'), option('trail', { cameraModes: ['track', 'static'] }), option('scatter-3d', { cameraModes: ['journey'] })],
};
const isBig = (id: string) => id === 'big';
// V C V C bridge C + outro (two non-repeating lines after the last chorus)
const OUTRO = ['Fading slowly into grey', 'Nothing left for us to say'];
const songPlan = (seed: number, texts = [...SONG, ...OUTRO]): Plan => buildPlan({ lyrics: makeLyrics(texts), seed, registry });
const stages = (plan: Plan) => songArc(plan).blocks.filter((b) => !b.instrumental).map((b) => b.stage);

describe('song arc', () => {
  const plan = songPlan(7);
  const arc = songArc(plan);
  const text = arc.blocks.filter((b) => !b.instrumental);

  it('opens, builds chorus by chorus, breaks in the bridge, peaks in the last chorus, resolves', () => {
    expect(text.map((b) => b.section)).toEqual(['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus', 'outro']);
    expect(text.map((b) => b.stage)).toEqual(['open', 'build', 'build', 'build', 'break', 'peak', 'resolve']);
    const [open, c1, v2, c2, brk, peak, res] = text;
    // every chorus a little richer than the one before; the peak the richest
    expect(c2.richness).toBeGreaterThan(c1.richness);
    expect(peak.richness).toBe(1);
    expect(open.richness).toBeLessThan(v2.richness);
    expect(v2.richness).toBeLessThan(c1.richness);
    expect(brk.richness).toBeLessThan(c1.richness);
    expect(res.richness).toBeLessThan(c1.richness);
    // a new layer unlocks per chorus
    expect(open.unlocks.size).toBe(0);
    expect(c1.unlocks.has('emoji') && c1.unlocks.has('bigCamera')).toBe(true);
    expect(c1.unlocks.has('cameraTurns') || c1.unlocks.has('bigDecor')).toBe(false);
    expect(c2.unlocks.has('cameraTurns') && c2.unlocks.has('bigDecor')).toBe(true);
    expect(peak.unlocks.has('emblemBig')).toBe(true);
    for (const b of text) if (b !== peak) expect(b.unlocks.has('emblemBig')).toBe(false);
    // camera budget: none in the open / resolve, rising later
    expect(open.camBudget).toBe(0);
    expect(res.camBudget).toBe(0);
    expect(c1.camBudget).toBe(1);
    expect(peak.camBudget).toBe(Infinity);
    // density follows the shape
    expect(open.decor).toBeLessThan(c1.decor);
    expect(brk.decor).toBeLessThan(c2.decor);
  });

  it('finds the block of a line and of a song time (instrumental gaps carry the stage before)', () => {
    for (const pl of plan.lines) expect(arc.at(pl.lineIndex).blockIndex).toBe(pl.blockIndex);
    const peak = text.find((b) => b.stage === 'peak')!;
    expect(arc.atTime(peak.start + 0.5).stage).toBe('peak');
    expect(arc.atTime(-5).stage).toBe(text[0].stage);
    const gapped = songPlan(3, [...VERSE_A, '', ...CHORUS, '', ...VERSE_B, ...CHORUS]);
    const ga = songArc(gapped);
    const inst = ga.blocks.filter((b) => b.instrumental);
    expect(inst.length).toBe(2);
    expect(inst[0].stage).toBe('open');
    expect(inst[1].stage).toBe('build');
  });

  it('is deterministic and cached per plan', () => {
    const again = buildArc(songPlan(7));
    expect(again.blocks.map((b) => [b.stage, b.richness, [...b.unlocks]])).toEqual(arc.blocks.map((b) => [b.stage, b.richness, [...b.unlocks]]));
    expect(songArc(plan)).toBe(arc);
    expect(songArc(plan, { force: 'break' })).not.toBe(arc);
  });

  it('a song without a chorus still rises gently and resolves', () => {
    // Radiohead "Nude"-like: verses and instrumental gaps only
    const nude = songPlan(11, [...VERSE_A, '', ...VERSE_B, '', ...VERSE_C, '', ...VERSE_A.map((l) => `${l} again`), '', ...OUTRO.map((l) => `${l} now`)]);
    const a = songArc(nude);
    expect(a.hasChorus).toBe(false);
    const t = a.blocks.filter((b) => !b.instrumental);
    expect(t.length).toBe(5);
    expect(t.map((b) => b.stage)).toEqual(['open', 'build', 'build', 'peak', 'resolve']);
    for (let i = 1; i < t.length - 1; i++) expect(t[i].richness).toBeGreaterThanOrEqual(t[i - 1].richness);
    const peak = t[3];
    expect(peak.richness).toBeLessThan(1); // a soft peak
    expect(peak.unlocks.has('bigDecor') || peak.unlocks.has('emblemBig') || peak.unlocks.has('cameraTurns')).toBe(false);
    expect(t[4].richness).toBeLessThan(peak.richness);
    // two blocks: open + build; one block: build
    expect(stages(songPlan(2, [...VERSE_A, '', ...VERSE_B]))).toEqual(['open', 'build']);
    expect(stages(songPlan(2, VERSE_A))).toEqual(['build']);
  });

  it('a single chorus is the peak', () => {
    expect(stages(songPlan(5, [...VERSE_A, ...CHORUS.slice(0, 2), ...VERSE_B, ...CHORUS.slice(0, 2)]))).toContain('peak');
  });

  it('&arc= forces one stage on every block', () => {
    for (const s of ARC_STAGES) {
      const f = songArc(plan, { force: s as ArcStage });
      expect(f.forced).toBe(s);
      expect(f.blocks.every((b) => b.stage === s)).toBe(true);
    }
  });
});

describe('arc consumers', () => {
  const lyrics = makeWordSynced([...SONG, ...CHORUS]);
  const plans = Array.from({ length: 12 }, (_, i) => buildPlan({ lyrics, seed: i + 1, registry }));
  const textLinesOf = (plan: Plan) => plan.lyrics.lines.map((l, i) => (l.words.length ? i : -1)).filter((i) => i >= 0);
  const schedule = (plan: Plan, style: CameraStyleId) => buildCameraSchedule({
    plan, textLines: textLinesOf(plan), beatSec: 0.5, beatLocked: true, style: cameraStyleById(style),
    heroOf: (i) => plan.lines[i].heroWordIndex, isBigEntrance: isBig,
  });

  it('camera: no big moves in the open, no turns before the 2nd chorus, never over the budget', () => {
    for (const plan of plans) {
      const arc = songArc(plan);
      for (const id of ['hype', 'heavy', 'bounce'] as CameraStyleId[]) {
        const s = schedule(plan, id);
        const perBlock = new Map<number, number>();
        for (const c of s.claims) perBlock.set(c.blockIndex, (perBlock.get(c.blockIndex) ?? 0) + 1);
        for (const [block, n] of perBlock) {
          const b = arc.blocks[block];
          expect(b.stage, `${id} big camera move in block ${block}`).not.toBe('open');
          expect(b.stage).not.toBe('resolve');
          expect(n).toBeLessThanOrEqual(BIG_MOVE_BUDGET[b.section]);
        }
        for (const c of s.cues) {
          const b = arc.at(c.lineIndex);
          if (c.id === 'roll' || (c.id === 'reveal' && c.rollDeg)) expect(b.unlocks.has('cameraTurns'), `${c.id} in ${b.stage}#${b.step}`).toBe(true);
          if (b.stage === 'break') expect(['crash-zoom', 'whip-pan', 'roll', 'dutch-in', 'rack-focus', 'fly-to']).not.toContain(c.id);
        }
        for (const l of s.lines) if (arc.at(l.lineIndex).stage === 'open') expect(l.mode).not.toBe('journey');
      }
    }
  });

  it('camera: the break has its own language — drift / arc, no beat punches', () => {
    let drifts = 0;
    for (const plan of plans) {
      const arc = songArc(plan);
      const s = schedule(plan, 'hype');
      const brk = s.lines.filter((l) => arc.at(l.lineIndex).stage === 'break');
      expect(brk.length).toBeGreaterThan(0);
      for (const l of brk) {
        drifts += s.cues.filter((c) => c.lineIndex === l.lineIndex && c.reason === 'break' && (c.id === 'drift' || c.id === 'arc')).length;
        expect(s.cues.some((c) => c.lineIndex === l.lineIndex && c.id === 'push-in')).toBe(false);
        for (let k = Math.ceil(l.tl.appear / 0.5); k * 0.5 < l.tl.exitEnd; k++) {
          const p = beatPunch(s, { phaseSec: 0, beatSec: 0.5, bpm: 120 }, k);
          if (p) expect(p.lineIndex).not.toBe(l.lineIndex);
        }
      }
    }
    expect(drifts).toBeGreaterThan(0);
  });

  it('decor: sparse open, emoji / pairs / big decor only where unlocked, richer later', () => {
    let openHand = 0, openN = 0, peakHand = 0, peakN = 0;
    for (const plan of plans) {
      const arc = songArc(plan);
      const sched = buildDecorSchedule(plan, { isBigEntrance: isBig });
      sched.forEach((cues, i) => {
        if (!cues.length && !plan.lyrics.lines[i]?.words.length) return;
        const b = arc.at(i);
        if (!b.unlocks.has('emoji')) expect(cues.some(isEmoji)).toBe(false);
        if (!b.unlocks.has('pairs')) expect(cues.length).toBeLessThanOrEqual(1);
        if (!b.unlocks.has('bigDecor')) expect(cues.some((c) => c.big)).toBe(false);
        if (b.stage === 'open') { openN++; if (cues.some(isHandDrawn)) openHand++; }
        if (b.stage === 'peak') { peakN++; if (cues.some(isHandDrawn)) peakHand++; }
      });
      // the emblem's big block keeps its one big moment
      const all = buildDecorSchedule(plan, { isBigEntrance: isBig, emblemBig: new Set(arc.blocks.filter((b) => b.stage === 'peak').map((b) => b.blockIndex)) });
      all.forEach((cues, i) => { if (arc.at(i).stage === 'peak') expect(cues.some((c) => c.big)).toBe(false); });
    }
    expect(openHand / openN).toBeLessThan(peakHand / peakN);
  });

  it('decor: the flat schedule (arc: null) is unchanged by the arc module', () => {
    const plan = plans[0];
    const flat = buildDecorSchedule(plan, { isBigEntrance: isBig, arc: null });
    expect(flat.some((c) => c.some(isEmoji))).toBe(true);
  });

  it('background: the break washes out and shifts, the resolve returns to the open light', () => {
    const plan = songPlan(7);
    const blocks = sectionBlocks(plan);
    const brk = blocks.find((b) => b.arc?.stage === 'break')!;
    const res = blocks.find((b) => b.arc?.stage === 'resolve')!;
    const peak = blocks.find((b) => b.arc?.stage === 'peak')!;
    expect(sectionTarget(brk)).toMatchObject({ warm: ARC_WARM.break, sat: 0.5 });
    expect(sectionTarget(res).warm).toBe(ARC_WARM.resolve);
    expect(sectionTarget(peak)).toMatchObject({ warm: 1, level: 1, sat: 1 });
    expect(sectionTarget(brk).level).toBeLessThan(sectionTarget({ ...brk, arc: undefined }).level);
    // pure in time, and sat blends through the change
    const mid = sectionAt(blocks, brk.start + 1);
    expect(mid.sat).toBeGreaterThan(0.5);
    expect(mid.sat).toBeLessThan(1);
    expect(sectionAt(blocks, brk.start + 10)).toEqual(sectionAt(blocks, brk.start + 10));
    // chroma scaling touches only the background roles
    const roles = { deep: [0.1, 0.2, 0.6], mid: [0.6, 0.2, 0.3], accent: [1, 0.5, 0.1], glow: [0.9, 0.8, 0.2], text: [1, 0.9, 0.8], hero: [1, 0.4, 0.2] } as const;
    const w = scaleBackgroundChroma(roles as never, 0.5);
    expect(srgbToLch(w.accent as never)[1]).toBeLessThan(srgbToLch(roles.accent as never)[1]);
    expect(w.text).toBe(roles.text);
    expect(w.hero).toBe(roles.hero);
  });
});
