// Signature compositions (package 1B): same guarantees as every layout (every word placed, all
// inside the viewport with ascenders / descenders, nothing overlapping, pure) plus their own:
// the key (title) words are the big ones, reading order is kept, the same seed gives the same logo.
import { describe, expect, it } from 'vitest';
import type { LayoutInput, WordPlacement } from '../layouts/types';
import { getSignatureLayout, listSignatureLayouts } from '.';

const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
const input = (texts: string[], heroIndex: number, keyWords: number[] | undefined, width = 1778, intensity = 0.7, seed = 7, tracked = false): LayoutInput => ({
  // tracked: the non-key words are tracked detail caps (LayoutWord.tracking)
  words: texts.map((text, index) => ({
    index, text, isHero: index === heroIndex, emWidth: 0.45 * text.length,
    ...(tracked && !(keyWords ?? [heroIndex]).includes(index) ? { tracking: 0.07 } : {}),
  })),
  heroIndex, viewport: { width, height: 1000 }, font, intensity, section: 'chorus', seed, keyWords,
});

function box(p: WordPlacement, emWidth: number): [number, number, number, number] {
  const w = emWidth * p.fontSize;
  const ax = (p.anchor?.x ?? 0.5) * w;
  const ay = (p.anchor?.y ?? 0.5) * font.capHeight * p.fontSize;
  expect(p.rotation ?? 0).toBe(0);
  return [p.x - ax, p.y - ay + font.descender * p.fontSize, p.x - ax + w, p.y - ay + font.ascender * p.fontSize];
}

const CASES: [string[], number, number[] | undefined][] = [
  [['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2, [2, 3, 4, 5]],
  [['HEARTS', 'ON', 'FIRE,', 'HOLD', 'ON', 'TIGHT'], 2, [0, 1, 2]],
  [['WE', 'ARE', 'BURNING', 'YOU', 'AND', 'I'], 2, [2]],
  [['BURNING'], 0, [0]],
  [['HOLD', 'ON'], 0, undefined],
  [['A', 'VERY', 'LONG', 'LINE', 'WITH', 'MANY', 'SMALL', 'WORDS', 'BEFORE', 'THE', 'EXTRAORDINARILY', 'END'], 10, [10, 11]],
  [['SUPERCALIFRAGILISTICEXPIALIDOCIOUS', 'IS', 'LONG'], 0, [0]],
  [['blinding', 'lights', 'tonight'], 0, [0, 1]],
];

describe('signature layouts', () => {
  it('are registered with full meta', () => {
    expect(listSignatureLayouts().length).toBeGreaterThanOrEqual(4);
    for (const { meta } of listSignatureLayouts()) {
      expect(meta.isBig).toBe(false);
      expect(meta.cameraModes).toEqual(['static', 'track']);
      expect(meta.families?.length).toBeGreaterThan(0);
    }
  });

  it('every word inside the viewport (21:9 … 9:16), no two words overlap, pure', () => {
    for (const { id } of listSignatureLayouts()) {
      const layout = getSignatureLayout(id)!;
      for (const width of [2333, 1778, 1333, 563]) {
        for (const [texts, hero, key] of CASES) {
          for (const [intensity, tracked] of [[0.2, false], [1, false], [0.7, true]] as const) {
            const inp = input(texts, hero, key, width, intensity, 7, tracked);
            const res = layout.place(inp);
            expect(res.words).toHaveLength(texts.length);
            const boxes = res.words.map((p, i) => {
              expect(p, `${id} ${texts[i]}`).toBeTruthy();
              expect(p.fontSize).toBeGreaterThan(0);
              return box(p, inp.words[i].emWidth);
            });
            boxes.forEach(([x0, y0, x1, y1], i) => {
              const tag = `${id} ${width} ${texts.join(' ')} → ${texts[i]}`;
              expect(x0, tag).toBeGreaterThanOrEqual(-width / 2 - 1e-6);
              expect(x1, tag).toBeLessThanOrEqual(width / 2 + 1e-6);
              expect(y0, tag).toBeGreaterThanOrEqual(-500 - 1e-6);
              expect(y1, tag).toBeLessThanOrEqual(500 + 1e-6);
            });
            // cap-height boxes (the ink) never overlap
            res.words.forEach((a, i) => res.words.forEach((b, j) => {
              if (j <= i) return;
              const ca = [a.x, a.y, a.x + inp.words[i].emWidth * a.fontSize, a.y + font.capHeight * a.fontSize];
              const cb = [b.x, b.y, b.x + inp.words[j].emWidth * b.fontSize, b.y + font.capHeight * b.fontSize];
              const ox = Math.min(ca[2], cb[2]) - Math.max(ca[0], cb[0]);
              const oy = Math.min(ca[3], cb[3]) - Math.max(ca[1], cb[1]);
              expect(ox > 0.5 && oy > 0.5, `${id} ${width} ${texts[i]} × ${texts[j]}`).toBe(false);
            }));
            expect(layout.place(inp)).toEqual(res);
          }
        }
      }
    }
  });

  it('the key words are the big ones; the others sit back', () => {
    for (const { id } of listSignatureLayouts()) {
      for (const [texts, hero, key] of CASES) {
        const keys = key ?? [hero];
        if (keys.length === texts.length) continue;
        const { words } = getSignatureLayout(id)!.place(input(texts, hero, key));
        const keyMin = Math.min(...keys.map((k) => words[k].fontSize));
        const otherMax = Math.max(...words.filter((_, i) => !keys.includes(i)).map((w) => w.fontSize));
        expect(keyMin, `${id} ${texts.join(' ')}`).toBeGreaterThan(otherMax * 1.5);
        for (const k of keys) expect(words[k].opacity ?? 1).toBe(1);
      }
    }
  });

  it('reading order: rows top → bottom, words left → right within a row', () => {
    for (const { id } of listSignatureLayouts()) {
      for (const [texts, hero, key] of CASES) {
        const { words } = getSignatureLayout(id)!.place(input(texts, hero, key));
        for (let i = 1; i < words.length; i++) {
          const a = words[i - 1], b = words[i];
          if (Math.abs(a.y - b.y) < 1e-6) expect(b.x, id).toBeGreaterThan(a.x);
          else expect(b.y, `${id} ${texts[i]}`).toBeLessThan(a.y);
        }
      }
    }
  });

  it('a planned held key word: rows align on its ink, the reserve hangs past the edge', () => {
    // BURNING is held: its slot is 1.6× its ink and the ink sits centred in the slot (TextLayer)
    const held = (texts: string[], hero: number, key: number[], heldIdx: number): LayoutInput => {
      const inp = input(texts, hero, key);
      const w = inp.words[heldIdx];
      inp.words[heldIdx] = { ...w, restEmWidth: w.emWidth, emWidth: w.emWidth * 1.6 };
      return inp;
    };
    const inkL = (inp: LayoutInput, p: WordPlacement, i: number) =>
      p.x + ((inp.words[i].emWidth - (inp.words[i].restEmWidth ?? inp.words[i].emWidth)) / 2) * p.fontSize;
    const inkR = (inp: LayoutInput, p: WordPlacement, i: number) =>
      p.x + ((inp.words[i].emWidth + (inp.words[i].restEmWidth ?? inp.words[i].emWidth)) / 2) * p.fontSize;
    const texts = ['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'];
    for (const width of [1778, 563]) {
      // tucked: lead-in row flush left with the key's ink, run-out row flush right with it
      const t = held(texts, 2, [2], 2);
      t.viewport.width = width;
      const tw = getSignatureLayout('sig-tucked')!.place(t).words;
      expect(Math.abs(inkL(t, tw[0], 0) - inkL(t, tw[2], 2)), `tucked left ${width}`).toBeLessThan(0.5);
      expect(Math.abs(inkR(t, tw[5], 5) - inkR(t, tw[2], 2)), `tucked right ${width}`).toBeLessThan(0.5);
      // cascade: every row's ink steps right by the same indent, held row included
      const c = held(texts, 2, [2, 3], 2);
      c.viewport.width = width;
      const cw = getSignatureLayout('sig-cascade')!.place(c).words;
      const lefts = [0, 2, 3, 4].map((i) => inkL(c, cw[i], i));
      const steps = lefts.slice(1).map((l, i) => l - lefts[i]);
      for (const st of steps) expect(Math.abs(st - steps[0]), `cascade steps ${width} ${steps}`).toBeLessThan(0.5);
    }
  });
});
