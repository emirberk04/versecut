// The song emblem (package 1): choice, a schedule along the arc, state geometry, placement.
import { describe, expect, it } from 'vitest';
import { songArc } from '../../plan/arc';
import { BIG_MOVE_BUDGET, buildPlan } from '../../plan/PlanBuilder';
import { SONG, VERSE_A, VERSE_B, VERSE_C, makeLyrics, option } from '../../plan/testHelpers';
import type { Plan } from '../../core/types';
import {
  EMBLEM_LOOK, EMBLEM_OPS, EMBLEM_PEAK_SMALL, KIT_EMBLEM, bigEmblemBlocks, buildEmblemSchedule, chooseEmblem, emblemAt,
  emblemExtent, emblemPolys, emblemState,
} from './emblem';
import { emblemPlace, pickEmblemSpot, spotClear } from './emblemItem';
import { buildDecorSchedule } from './schedule';
import type { Rect } from './placement';

const registry = {
  entrances: [option('a'), option('b'), option('big', { isBig: true, role: 'hero' })],
  layouts: [option('center-hero'), option('trail', { cameraModes: ['track', 'static'] })],
};
const isBig = (id: string) => id === 'big';
const OUTRO = ['Fading slowly into grey', 'Nothing left for us to say'];
const plan = (texts: string[], seed = 7): Plan => buildPlan({ lyrics: makeLyrics(texts), seed, registry });

describe('emblem choice', () => {
  it('the strongest motif wins (fire ×many in the test song)', () => {
    const c = chooseEmblem(plan(SONG))!;
    expect(c.source).toBe('motif');
    expect(c.table).toBe('fire');
    expect(c.hits).toBeGreaterThanOrEqual(3);
  });

  it('without a motif: the hook line\'s concept', () => {
    const hook = ['Time keeps slipping away', 'Nothing here to hold'];
    const verse = ['I walk along the avenue', 'Talking to the people there', 'Nobody seems to notice me', 'Maybe I should go back home'];
    const verse2 = ['Coffee on the table now', 'Papers piling up again', 'Someone knocking at the door', 'Tell them that I am not in'];
    const c = chooseEmblem(plan([...verse, ...hook, ...verse2, ...hook]))!;
    expect(c.source).toBe('hook');
    expect(c.conceptId).toBe('time');
  });

  it('nothing in the lyrics: the edit family\'s symbol; forced; off', () => {
    const p = plan(['La la la la', 'Na na na na', 'Oh oh oh oh', 'Hey hey hey hey']);
    const c = chooseEmblem(p)!;
    expect(c.source).toBe('kit');
    expect(Object.values(KIT_EMBLEM)).toContain(c.conceptId);
    expect(chooseEmblem(p, { force: 'heart' })).toMatchObject({ source: 'forced', conceptId: 'heart' });
    expect(chooseEmblem(p, { force: 'off' })).toBeNull();
    expect(buildEmblemSchedule(p, { force: 'off' }).appearances).toEqual([]);
  });
});

describe('emblem schedule', () => {
  const p = plan([...SONG, ...OUTRO]);
  const arc = songArc(p);
  const s = buildEmblemSchedule(p, { isBigEntrance: isBig });
  const apps = s.appearances;

  it('follows the arc: open small → choruses growing → break state → big quiet peak → resolve', () => {
    expect(apps.map((a) => a.stage)).toEqual(['open', 'build', 'build', 'break', 'peak', 'resolve']);
    const [open, b1, b2, brk, peak, res] = apps;
    expect(open.size).toBe(EMBLEM_LOOK.open.size);
    expect(b2.size).toBeGreaterThan(b1.size);
    expect(b1.size).toBeGreaterThan(open.size);
    expect(b2.state.ops.length).toBeGreaterThanOrEqual(b1.state.ops.length);
    expect(brk.state.ops.some((o) => ['crack', 'erase', 'scatter'].includes(o))).toBe(true);
    expect(peak.size).toBeGreaterThan(b2.size);
    expect(peak.alpha).toBeLessThan(b2.alpha); // large and quiet
    expect(res.size).toBeLessThan(b1.size);
    expect(res.eraseSec).toBeGreaterThan(b1.eraseSec); // erased slowly
    // the resolve answers the open (same side, same height)
    expect(res.side).toBe(open.side);
    expect(res.y).toBe(open.y);
  });

  it('at most one per block, never overlapping, appears in gaps or at a block start', () => {
    const blocks = apps.filter((a) => a.stage !== 'resolve').map((a) => a.blockIndex);
    expect(new Set(blocks).size).toBe(blocks.length);
    for (let i = 1; i < apps.length; i++) expect(apps[i].start).toBeGreaterThanOrEqual(apps[i - 1].end);
    for (const a of apps) {
      expect(a.end).toBeGreaterThan(a.start);
      expect(a.drawEnd).toBeLessThanOrEqual(a.end);
      if (a.stage === 'resolve') continue;
      const b = arc.blocks[a.blockIndex];
      const first = p.lyrics.lines[b.textLines[0]];
      // in the gap before the block, or just after its first line starts
      expect(a.start).toBeLessThanOrEqual(first.start + 0.2 + 1e-9);
    }
    expect(emblemAt(s, apps[1].start + 0.01)).toBe(apps[1]);
    expect(emblemAt(s, apps[1].end + 0.01)).not.toBe(apps[1]);
  });

  it('is deterministic', () => {
    const again = buildEmblemSchedule(plan([...SONG, ...OUTRO]), { isBigEntrance: isBig });
    expect(again).toEqual(s);
  });

  it('the peak is big only when unlocked and the block budget has room after the text\'s big moves', () => {
    const peak = apps.find((a) => a.stage === 'peak')!;
    const b = arc.blocks[peak.blockIndex];
    const textBig = b.textLines.filter((i) => isBig(p.lines[i].heroEntrance.id) || p.lines[i].transitionIn?.big).length;
    expect(peak.big).toBe(BIG_MOVE_BUDGET.chorus - textBig >= 1 && p.lines[b.textLines[0]].cameraMode !== 'journey');
    for (const a of apps) if (a !== peak) expect(a.big).toBe(false);
    // every big text entrance → the peak falls back to a small, solid image
    const allBig = buildEmblemSchedule(p, { isBigEntrance: () => true }).appearances.find((a) => a.stage === 'peak')!;
    expect(allBig.big).toBe(false);
    expect(allBig.size).toBe(EMBLEM_PEAK_SMALL);
  });

  it('a big emblem block gets no other big decor', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const q = plan([...SONG, ...OUTRO], seed);
      const big = bigEmblemBlocks(buildEmblemSchedule(q, { isBigEntrance: isBig }));
      const d = buildDecorSchedule(q, { isBigEntrance: isBig, emblemBig: big });
      d.forEach((cues, i) => { if (big.has(q.lines[i].blockIndex)) expect(cues.some((c) => c.big)).toBe(false); });
    }
  });

  it('a chorus-less song: open, a few build steps, break-free, a soft (never big) peak, resolve', () => {
    const q = plan([...VERSE_A, '', ...VERSE_B, '', ...VERSE_C, '', ...VERSE_A.map((l) => `${l} again`), '', ...OUTRO]);
    const a = buildEmblemSchedule(q, { isBigEntrance: isBig }).appearances;
    expect(a[0].stage).toBe('open');
    expect(a.some((x) => x.stage === 'break')).toBe(false);
    expect(a.every((x) => !x.big)).toBe(true);
    expect(a[a.length - 1].stage).toBe('resolve');
  });
});

describe('emblem geometry', () => {
  const icons = ['flame', 'heart', 'star', 'cloud'];
  it('every op draws something, the same seed the same strokes', () => {
    for (const icon of icons) {
      const base = emblemPolys(icon, ['outline'], 11);
      expect(base.length).toBeGreaterThan(0);
      for (const op of EMBLEM_OPS) {
        const a = emblemPolys(icon, op === 'outline' ? [op] : ['outline', op], 11);
        expect(a.length, `${icon} ${op}`).toBeGreaterThan(0);
        expect(a.every((pl) => pl.length >= 2 && pl.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))).toBe(true);
        expect(emblemPolys(icon, op === 'outline' ? [op] : ['outline', op], 11)).toEqual(a);
        expect(emblemExtent(a)).toBeGreaterThan(0);
      }
      // states change the drawing
      expect(emblemPolys(icon, ['outline', 'hatch'], 11).length).toBeGreaterThan(base.length);
      expect(emblemPolys(icon, ['outline', 'erase'], 11)).not.toEqual(base);
    }
  });

  it('the boil variants differ but keep the same state', () => {
    const v0 = emblemPolys('heart', ['outline', 'crack'], 5, 1, 0);
    const v1 = emblemPolys('heart', ['outline', 'crack'], 5, 1, 1);
    expect(v1).not.toEqual(v0);
    expect(Math.abs(emblemExtent(v1) - emblemExtent(v0)) / emblemExtent(v0)).toBeLessThan(0.25);
  });

  it('state tables cover every stage', () => {
    const c = { table: 'fire' };
    for (const st of ['open', 'build', 'break', 'peak', 'resolve'] as const) expect(emblemState(c, st, 3).ops.length).toBeGreaterThan(0);
    expect(emblemState({ table: 'unknown' }, 'break').ops.length).toBeGreaterThan(0);
  });
});

describe('emblem placement', () => {
  const rectOf = (s: { x: number; y: number; size: number }): Rect => [s.x - s.size / 2, s.y - s.size / 2, s.x + s.size / 2, s.y + s.size / 2];
  const boxRect = (b: readonly number[]): Rect => [b[0] - b[2], b[1] - b[3], b[0] + b[2], b[1] + b[3]];
  const hit = (a: Rect, b: Rect, pad: number) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;

  it('never enters the lyric box (+ pad), whatever its size', () => {
    const aspect = 16 / 9;
    for (const box of [[0, 0, 0.3, 0.08], [0.2, 0.1, 0.5, 0.15], [0, 0, 0.8, 0.12], [-0.3, -0.2, 0.25, 0.2], [0, 0, 0.85, 0.42]]) {
      for (const side of [-1, 1]) for (const size of [0.13, 0.21, 0.56]) {
        const s = emblemPlace(box, side, aspect, size, 0.05, size > 0.5);
        expect(hit(rectOf(s), boxRect(box), 0.04), `${box} ${side} ${size}`).toBe(false);
      }
    }
  });

  it('picks a spot clear of every word on screen when one exists', () => {
    const aspect = 16 / 9;
    const words: Rect[] = [[-0.7, -0.06, -0.2, 0.06], [-0.1, -0.06, 0.4, 0.06], [0.5, 0.15, 0.85, 0.3]];
    const s = pickEmblemSpot({ lineBox: [0, 0.07, 0.85, 0.23], shownBox: [-0.3, 0, 0.4, 0.06], wordRects: words, side: 1, aspect, size: 0.21, y: 0, big: false });
    expect(spotClear(rectOf(s), words)).toBe(true);
    expect(s.size).toBeGreaterThan(0.1);
  });
});
