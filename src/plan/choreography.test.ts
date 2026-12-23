// Package 12A: choreography across lines (choreography.ts), the dock column, the title drop
// layout, the montage timing and the split-diopter seam.
import { describe, expect, it } from 'vitest';
import { planIntertitles } from './choreography';
import { buildLines } from '../core/lyrics/LyricsService';
import { splitLineIntoWords } from '../core/timing/wordTiming';
import type { LyricsResult } from '../core/types';
import { Director } from '../director/Director';
import { seamBetween } from '../layers/camera/moves/splitDiopter';
import { DOCK_WIDTH, dockPlace, dockViewport } from '../layers/text/dock';
import { listEntrances } from '../layers/text/entrances';
import { listLayouts } from '../layers/text/layouts';
import { montageAt } from '../layers/text/montage';
import { getDropLayout } from '../layers/text/titleCard/dropLayout';
import { TITLE_CARDS } from '../layers/text/titleCard/card';
import { askPlace } from '../layers/text/transitions/callResponse';
import { listTransitions } from '../layers/text/transitions';
import { findMatch, similarLines } from './choreography';
import { defaultConcepts } from './concepts';
import { buildPlan } from './PlanBuilder';
import type { StyleFamily } from './styleKit';

// made-up lines (no real song)
const VERSE = ['Grey paper on the kitchen floor', 'You folded it a hundred times', 'The kettle hums a minor chord', 'I never asked you what it meant'];
const VERSE2 = ['A button rolls across the tiles', 'The tiles still hold the evening in', 'We count the buses going home', 'And nobody is saying much'];
const CHORUS = ['Silver harbour, let me in', 'All the little engines spin', 'Silver harbour, let me in', 'Every ending thin as tin'];
function lyrics(gapAfterVerse = 0): LyricsResult {
  const out: string[] = [];
  let t = 4;
  const st = () => `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]`;
  const block = (ls: string[], gap = 0) => { for (const l of ls) { out.push(st() + l); t += 3.2; } if (gap) { out.push(st()); t += gap; } };
  block(VERSE, gapAfterVerse); block(CHORUS, 2); block(VERSE2, gapAfterVerse); block(CHORUS, 2); block(CHORUS); out.push(st()); t += 12;
  const lines = buildLines(out.join('\n'), t);
  for (const l of lines) l.words = splitLineIntoWords(l);
  return { source: 'none', synced: true, wordSynced: false, instrumental: false, lines };
}
const registry = { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() };
const plan = (seed: number, kit: StyleFamily, gap = 0, extra = {}) => buildPlan({ lyrics: lyrics(gap), seed, title: 'Silver Harbour', registry, options: { forceKit: kit, ...extra } });
const seeds = Array.from({ length: 24 }, (_, i) => i * 7919 + 3);

describe('match-cut', () => {
  const line = (text: string) => buildLines(`[00:01.00]${text}\n[00:04.00]x`, 8).map((l) => ({ ...l, words: splitLineIntoWords(l) }))[0];
  it('finds the shared content word, never a stopword, never between identical lines', () => {
    const m = findMatch(line('I left the harbour open'), line('The harbour is asleep'), defaultConcepts)!;
    expect(m.exact).toBe(true);
    expect(m.pair).toEqual([3, 1]);
    expect(findMatch(line('You and me'), line('You or them'), defaultConcepts)).toBeNull();
    expect(findMatch(line('The harbour is asleep'), line('The harbour is asleep'), defaultConcepts)).toBeNull();
  });
  it('a planned match-cut always carries its pair', () => {
    let n = 0;
    for (const s of seeds) for (const l of plan(s, 'cinematic').lines) if (l.transitionIn?.id === 'match-cut') { n++; expect(l.transitionIn.match).toBeDefined(); }
    expect(n).toBeGreaterThan(0);
  });
  it('flap-swap wants lines of similar length', () => {
    expect(similarLines(line('Grey paper on the floor'), line('Blue letter on the door'))).toBe(true);
    expect(similarLines(line('Grey paper on the kitchen floor'), line('Go home'))).toBe(false);
  });
});

describe('accumulate-then-clear', () => {
  it('only editorial / raw songs, before at most two choruses, rows 0.. and the last line free', () => {
    let used = 0;
    for (const s of seeds) {
      const p = plan(s, 'editorial');
      const groups = new Map<number, (number | null)[]>();
      for (const l of p.lines) if (l.dock) { groups.set(l.dock.until, [...(groups.get(l.dock.until) ?? []), l.dock.row]); expect(l.cameraMode).toBe('static'); }
      expect(groups.size).toBeLessThanOrEqual(2);
      for (const [until, rows] of groups) {
        used++;
        expect(p.lines[until].section).toBe('chorus');
        expect(p.lines[until].transitionIn).toBeUndefined();
        expect(rows[rows.length - 1]).toBeNull();
        expect(rows.slice(0, -1)).toEqual(rows.slice(0, -1).map((_, i) => i));
      }
    }
    expect(used).toBeGreaterThan(5);
  });
  it('the column stands while the verse goes on and is gone on the chorus', () => {
    const s = seeds.find((x) => plan(x, 'raw').lines.some((l) => l.dock))!;
    const p = plan(s, 'raw');
    const until = p.lines.find((l) => l.dock)!.dock!.until;
    const d = new Director();
    d.setPlan(p);
    const grid = { bpm: 120, confidence: 1, phaseMs: 0 };
    const at = (t: number) => d.update({ songTime: t, playing: true, grid, audio: null }).docked?.map((x) => x.row) ?? [];
    const on = p.lyrics.lines[until].words[0].start;
    const n = p.lines.filter((l) => l.dock?.until === until).length;
    expect(at(on - 1)).toHaveLength(n - 1);
    expect(at(on + 0.01)).toEqual([]);
    expect(at(p.lyrics.lines[until - n].words[0]?.start ?? 0)).toEqual([]);
  });
  it('rows stay inside the column, clear of the lines sung next to it', () => {
    const view = { width: 1778, height: 1000 };
    const free = dockViewport(view);
    const freeLeft = free.shift - free.width / 2;
    for (const b of [[-700, -60, 900, 60], [-300, -300, 500, 320], [100, -20, 300, 20]]) {
      for (let row = 0; row < 3; row++) {
        const p = dockPlace(b, row, view);
        const hw = ((b[2] - b[0]) * p.scale) / 2, hh = ((b[3] - b[1]) * p.scale) / 2;
        expect(p.x - hw).toBeGreaterThan(-view.width / 2);
        expect(2 * hw).toBeLessThanOrEqual(DOCK_WIDTH * view.width + 1e-6);
        expect(p.x + hw).toBeLessThan(freeLeft);
        expect(p.y + hh).toBeLessThan(view.height / 2);
        expect(p.y - hh).toBeGreaterThan(-view.height / 2);
        if (row) expect(p.y + hh).toBeLessThan(dockPlace(b, row - 1, view).y - hh);
      }
    }
  });
});

describe('title drop', () => {
  it('sets the first line that sings the name like the title card, once; later hooks keep the signature', () => {
    for (const kit of ['cinematic', 'kinetic', 'raw', 'dreamy', 'editorial', 'neon'] as const) {
      const p = plan(11, kit);
      const drops = p.lines.filter((l) => l.titleDrop);
      expect(drops).toHaveLength(1);
      const d = drops[0];
      expect(d.lineIndex).toBe(p.hook!.lineIndices[0]);
      expect(d.layoutId).toBe(`title-${d.titleDrop!.variant}`);
      expect(d.titleDrop!.keyWords).toEqual([0, 1]);
      expect(d.transitionIn).toBeUndefined();
      for (const i of p.hook!.lineIndices.slice(1)) expect(p.lines[i].layoutId).toBe(p.hook!.signatureId);
    }
  });
  it('every card composition keeps the whole line on the screen', () => {
    const font = { ascender: 0.95, descender: -0.25, capHeight: 0.7, xHeight: 0.5, space: 0.26 };
    const ws = ['and', 'the', 'silver', 'harbour', 'lets', 'me', 'in'].map((t, index) => ({ index, text: t, isHero: index === 3, emWidth: t.length * 0.55 }));
    for (const v of TITLE_CARDS) for (const [width, keyWords] of [[1778, [2, 3]], [562, [2, 3]], [1778, [0, 1, 2, 3]]] as const) {
      const r = getDropLayout(`title-${v.id}`)!.place({ words: ws, heroIndex: 3, viewport: { width, height: 1000 }, font, intensity: 0.8, section: 'chorus', seed: 1, keyWords: [...keyWords] });
      r.words.forEach((p, i) => {
        expect(p.x).toBeGreaterThanOrEqual(-width / 2);
        expect(p.x + ws[i].emWidth * p.fontSize).toBeLessThanOrEqual(width / 2);
        expect(Math.abs(p.y)).toBeLessThan(500);
      });
      expect(r.words[3].fontSize).toBeGreaterThan(r.words[5].fontSize * 1.5);
    }
  });
});

describe('cards, holds, montage, answers', () => {
  it('word cards: none on their own (user, 22 Dec 2026); asked for, ≤ 3 and always before a new block', () => {
    let n = 0;
    for (const s of seeds) {
      const p = plan(s, 'editorial', 3);
      expect(p.intertitles).toBeUndefined();
      planIntertitles(p, true);
      for (const c of p.intertitles ?? []) { n++; expect(p.lines[c.lineIndex].blockIndex).toBeGreaterThan(0); }
      expect((p.intertitles ?? []).length).toBeLessThanOrEqual(3);
    }
    expect(n).toBeGreaterThan(4);
  });
  it('poster hold: only the last line of the last chorus', () => {
    let n = 0;
    for (const s of seeds) {
      const p = plan(s, 'cinematic');
      const held = p.lines.filter((l) => l.posterHold);
      expect(held.length).toBeLessThanOrEqual(1);
      for (const l of held) { n++; expect(l.flags.isLastChorus).toBe(true); }
    }
    expect(n).toBeGreaterThan(4);
  });
  it('montage: whole film frames in the last beat, two empty frames before the hit', () => {
    const on = (t: number) => montageAt(t, 10, 0.5, 6, 5);
    expect(on(9.4)).toBeNull();
    expect(on(9.99)).toBeNull();
    const seen = new Set<number>();
    for (let t = 9.4; t < 10; t += 0.002) { const c = on(t); if (c) seen.add(c.i); }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(montageAt(9.8, 10, 0.25, 6, 5)).toBeNull(); // too fast a tempo: no room for four words
  });
  it('the waiting question never touches the answer', () => {
    const view = { width: 1778, height: 1000 };
    const p = askPlace([-600, -150, 600, 200], [-700, -180, 700, 120], view)!;
    expect(p.y - (350 * p.scale) / 2).toBeGreaterThan(120);
    expect(askPlace([-600, -150, 600, 200], [-700, -460, 700, 470], view)).toBeNull();
  });
});

describe('split diopter seam', () => {
  const A = 16 / 9;
  it('runs between two words, or not at all', () => {
    const off = seamBetween([[0.1, 0.4, 0.42, 0.6], [0.6, 0.4, 0.9, 0.6]], 0.12, A, 0.1)!;
    expect(off + 0.5).toBeGreaterThan(0.43);
    expect(off + 0.5).toBeLessThan(0.59);
    expect(seamBetween([[0.1, 0.4, 0.9, 0.6]], 0.12, A, 0.1)).toBeNull();
    expect(seamBetween([[0.1, 0.4, 0.49, 0.6], [0.51, 0.4, 0.9, 0.6]], 0.12, A, 0.1)).toBeNull();
  });
});
