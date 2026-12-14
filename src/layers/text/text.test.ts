// Pure parts of the text layer: entrances (pose maths), layouts, fonts, registry. No WebGL.
import { describe, expect, it } from 'vitest';
import type { SectionKind } from '../../core/types';
import { rng } from '../../plan/seed';
import { createRegistry } from '../registry';
import { getEase } from './easing';
import {
  REF_FONT_SIZE, getEntrance, getEntranceMeta, listEntrances, resetPose, restPose,
  type EntranceParams, type WordTarget,
} from './entrances';
import { FONTS, availableFonts, displayText, getFontForSong, setFontCoverage, uniqueChars, type FontEntry } from './fonts';
import { getLayout, listLayouts, type LayoutInput } from './layouts';
import { getSignatureLayout, listSignatureLayouts } from './signatures';
import { toLocalClip } from './clip';

function target(): WordTarget {
  return {
    pose: restPose(), bounds: [-150, -20, 150, 110], width: 300, height: 130, em: REF_FONT_SIZE,
    text: 'WORD', isHero: false, index: 0, count: 3, glyphs: null,
    mesh: null as never, object: null as never,
  };
}
const params = (over: Partial<EntranceParams> = {}): EntranceParams => ({
  durationBeats: 0.5, durationSec: 0.25, intensity: 0.5, direction: 'up', easing: null, phase: 'in', seed: 1, ...over,
});

describe('entrance registry', () => {
  it('lists every entrance with complete meta; all are at rest at progress 1 and hidden/off at 0', () => {
    const list = listEntrances();
    expect(list.map((e) => e.id)).toContain('mask-up');
    for (const { id, meta } of list) {
      expect(meta.bestFor.length).toBeGreaterThan(0);
      expect(meta.energy[0]).toBeLessThanOrEqual(meta.energy[1]);
      const e = getEntrance(id)!;
      const t = target();
      e.apply(t, 1, params());
      expect([t.pose.x, t.pose.y, t.pose.z, t.pose.rotX, t.pose.rotY, t.pose.rotZ].map((v) => v || 0)).toEqual([0, 0, 0, 0, 0, 0]);
      expect([t.pose.scaleX, t.pose.scaleY, t.pose.opacity]).toEqual([1, 1, 1]);
      resetPose(t.pose);
      e.apply(t, 0, params());
      const moved = t.pose.x !== 0 || t.pose.y !== 0 || t.pose.opacity < 1 || t.pose.scaleX !== 1 || t.pose.clip !== null;
      expect(moved).toBe(true);
    }
  });

  it('rejects duplicate ids', () => {
    const r = createRegistry<number>('thing');
    const meta = { bestFor: ['verse' as SectionKind], energy: [0, 1] as [number, number], isBig: false };
    r.register('a', 1, meta);
    expect(() => r.register('a', 2, meta)).toThrow();
    expect(r.list()).toEqual([{ id: 'a', meta }]);
  });
});

describe('mask-up', () => {
  const e = getEntrance('mask-up')!;

  it('rises from below a fixed mask with expo.out', () => {
    expect(getEntranceMeta('mask-up')?.isBig).toBe(false);
    const t = target();
    e.apply(t, 0, params());
    const h = t.pose.clip![3] - t.pose.clip![1];
    expect(t.pose.y).toBeLessThanOrEqual(-h); // completely below the mask
    expect(t.pose.opacity).toBe(0);
    const clip0 = [...t.pose.clip!];
    resetPose(t.pose);
    e.apply(t, 0.3, params());
    expect(t.pose.clip).toEqual(clip0); // mask does not move
    expect(t.pose.opacity).toBe(1);
    const y3 = t.pose.y;
    expect(y3).toBeLessThan(0);
    // expo.out: most of the way after 30 %
    expect(y3).toBeGreaterThan(-h * 0.25);
    expect(y3).toBeCloseTo(-h * (1 - getEase('expo.out')(0.3)) * 1.125, 5);
    // the mask covers the word box
    expect(t.pose.clip![0]).toBeLessThan(t.bounds[0]);
    expect(t.pose.clip![3]).toBeGreaterThan(t.bounds[3]);
  });

  it('exit continues upwards (reversed progress, phase out)', () => {
    const t = target();
    e.apply(t, 0.5, params({ phase: 'out' }));
    expect(t.pose.y).toBeGreaterThan(0);
  });

  it('honours direction and the easing override', () => {
    const t = target();
    e.apply(t, 0.5, params({ direction: 'down' }));
    expect(t.pose.y).toBeGreaterThan(0);
    resetPose(t.pose);
    e.apply(t, 0.5, params({ direction: 'left' }));
    expect(t.pose.x).toBeGreaterThan(0);
    expect(t.pose.y).toBe(0);
    resetPose(t.pose);
    e.apply(t, 0.5, params({ easing: 'none', intensity: 0 }));
    const h = t.pose.clip![3] - t.pose.clip![1];
    expect(t.pose.y).toBeCloseTo(-h * 0.5, 5);
  });
});

describe('toLocalClip', () => {
  it('keeps the mask fixed in the rest frame while the mesh moves / scales', () => {
    // mesh offset (−150, −35); word moved down by 40
    expect(toLocalClip([-150, -20, 150, 110], 0, -40, 1, 1, -150, -35)).toEqual([0, 55, 300, 185]);
    // scaled ×2 around the anchor
    expect(toLocalClip([-100, -50, 100, 50], 0, 0, 2, 2, 0, 0)).toEqual([-50, -25, 50, 25]);
  });
});

describe('layouts', () => {
  const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
  const input = (texts: string[], heroIndex: number, width = 1778, intensity = 0.8): LayoutInput => ({
    words: texts.map((text, index) => ({ index, text, isHero: index === heroIndex, emWidth: 0.45 * text.length })),
    heroIndex, viewport: { width, height: 1000 }, font, intensity, section: 'chorus', seed: 7,
  });

  it('every layout places every word inside the viewport, for wide and narrow windows', () => {
    const cases = [
      input(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2),
      input(['BURNING'], 0),
      input(['A', 'VERY', 'LONG', 'LINE', 'WITH', 'MANY', 'SMALL', 'WORDS', 'BEFORE', 'THE', 'EXTRAORDINARILY', 'END'], 10, 800),
      input(['HOLD', 'ON'], 1, 1000, 0.1),
    ];
    for (const { id, meta } of listLayouts()) {
      expect(meta.bestFor.length).toBeGreaterThan(0);
      for (const inp of cases) {
        const res = getLayout(id)!.place(inp);
        expect(res.words).toHaveLength(inp.words.length);
        res.words.forEach((p, i) => {
          expect(p.fontSize).toBeGreaterThan(0);
          const w = inp.words[i].emWidth * p.fontSize;
          const ax = p.anchor?.x ?? 0.5;
          // the advance width along the word's (possibly rotated) baseline, from its anchor
          const r = p.rotation ?? 0;
          for (const t of [-ax, 1 - ax]) {
            const x = p.x + t * w * Math.cos(r);
            const y = p.y + t * w * Math.sin(r);
            expect(x, id).toBeGreaterThanOrEqual(-inp.viewport.width / 2 - 1e-6);
            expect(x, id).toBeLessThanOrEqual(inp.viewport.width / 2 + 1e-6);
            expect(Math.abs(y), id).toBeLessThan(inp.viewport.height / 2);
          }
        });
        // pure
        expect(getLayout(id)!.place(inp)).toEqual(res);
      }
    }
  });

  it('Paket 12D: words of a row never run together next to a tracked detail word', () => {
    // a primary with a narrow space and small detail caps tracked .12 em: "on the floor by the phone"
    const narrow = { ...font, space: 0.18 };
    const detail = new Set([0, 1, 4, 5]);
    const texts = ['ON', 'THE', 'floor', 'burning', 'BY', 'THE', 'phone'];
    const all = [...listLayouts().map((l) => [l.id, getLayout(l.id)!] as const), ...listSignatureLayouts().map((l) => [l.id, getSignatureLayout(l.id)!] as const)];
    for (const [id, layout] of all) {
      for (const width of [1778, 1000]) {
        const base = input(texts, 3, width);
        const inp: LayoutInput = {
          ...base, font: narrow,
          words: base.words.map((w, i) => (detail.has(i) ? { ...w, emWidth: 0.5 * 0.58 * w.text.length, tracking: 0.12 * 0.58 } : w)),
        };
        const out = layout.place(inp).words;
        let pairs = 0;
        for (let i = 1; i < out.length; i++) {
          const a = out[i - 1], b = out[i];
          const r = a.rotation ?? 0;
          if (a.z || b.z || Math.abs((b.rotation ?? 0) - r) > 0.5) continue;
          // end of a's letters → start of b's, along / across a's baseline
          const ea = (1 - (a.anchor?.x ?? 0.5)) * inp.words[i - 1].emWidth * a.fontSize;
          const sb = (b.anchor?.x ?? 0.5) * inp.words[i].emWidth * b.fontSize;
          const dx = b.x - Math.cos(b.rotation ?? 0) * sb - a.x - Math.cos(r) * ea;
          const dy = b.y - Math.sin(b.rotation ?? 0) * sb - a.y - Math.sin(r) * ea;
          const along = dx * Math.cos(r) + dy * Math.sin(r);
          const across = Math.abs(dy * Math.cos(r) - dx * Math.sin(r));
          const size = Math.min(a.fontSize, b.fontSize);
          if (across > 0.35 * size || along < -0.3 * size || along > 3 * size) continue; // another row
          pairs++;
          const tracked = detail.has(i - 1) || detail.has(i);
          // ≥ a full word space, and next to a detail word clearly wider than its letter spacing
          expect(along / size, `${id} "${texts[i - 1]} ${texts[i]}"`).toBeGreaterThanOrEqual((tracked ? narrow.space + 2 * 0.12 * 0.58 : narrow.space) - 1e-6);
        }
        if (['stack', 'center-hero', 'diagonal', 'kruger-bar', 'trail'].includes(id)) expect(pairs, id).toBeGreaterThan(0);
      }
    }
  });

  it('Paket 12D: a script / italic hero (measured ink) never touches the rows around it', () => {
    const ink: [number, number] = [-0.42, 0.92]; // far past the primary's caps and baseline
    for (const id of ['stack', 'billing-block', 'center-hero', 'diagonal-stair', 'swiss-grid']) {
      for (const seed of [1, 2, 3, 7]) {
        const base = input(['WE', 'ARE', 'burning', 'THROUGH', 'THE', 'NIGHT'], 2);
        const inp: LayoutInput = { ...base, seed, words: base.words.map((w, i) => ({ ...w, ink: i === 2 ? ink : [0, font.capHeight] as [number, number] })) };
        const out = getLayout(id)!.place(inp).words;
        const box = (i: number) => {
          const p = out[i], w = inp.words[i];
          const x0 = p.x - (p.anchor?.x ?? 0.5) * w.emWidth * p.fontSize, base0 = p.y - (p.anchor?.y ?? 0.5) * font.capHeight * p.fontSize;
          return [x0, base0 + w.ink![0] * p.fontSize, x0 + w.emWidth * p.fontSize, base0 + w.ink![1] * p.fontSize];
        };
        const h = box(2);
        for (const i of [0, 1, 3, 4, 5]) {
          const b = box(i);
          expect(b[0] < h[2] && b[2] > h[0] && b[1] < h[3] - 1e-6 && b[3] > h[1] + 1e-6, `${id} seed ${seed} word ${i}`).toBe(false);
        }
      }
    }
  });

  it('Stage 6D: layout repeats stay on screen; lyric copies (keepOut) never overlap a word of the line', () => {
    const cases = [
      input(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2),
      input(['BURNING'], 0),
      input(['HOLD', 'ON', 'TO', 'ME'], 1, 760),
    ];
    const box = (x: number, y: number, fs: number, emW: number, ax: number, ay: number) => {
      const w = emW * fs;
      const h = (font.ascender - font.descender) * fs;
      return [x - ax * w, y - ay * font.capHeight * fs + font.descender * fs, x + (1 - ax) * w, y - ay * font.capHeight * fs + font.descender * fs + h];
    };
    for (const id of ['echo-grid', 'giant-back']) {
      for (const inp of cases) {
        const res = getLayout(id)!.place(inp);
        const reps = res.words.flatMap((p, i) => (p.repeats ?? []).map((r) => ({ r, i })));
        expect(reps.length, id).toBeGreaterThan(0);
        for (const { r, i } of reps) {
          expect(r.opacity).toBeGreaterThan(0);
          expect(r.opacity).toBeLessThanOrEqual(0.6);
          if (!r.keepOut) continue; // the giant faint word may bleed off the edges by design
          const [x0, y0, x1, y1] = box(r.x, r.y, r.fontSize, inp.words[i].emWidth, r.anchor?.x ?? 0.5, r.anchor?.y ?? 0.5);
          expect(x0, id).toBeGreaterThanOrEqual(-inp.viewport.width / 2 - 1e-6);
          expect(x1, id).toBeLessThanOrEqual(inp.viewport.width / 2 + 1e-6);
          expect(y0, id).toBeGreaterThanOrEqual(-inp.viewport.height / 2 - 1e-6);
          expect(y1, id).toBeLessThanOrEqual(inp.viewport.height / 2 + 1e-6);
          // no lyric copy sits on a word of the line (cap-height boxes, a hair of tolerance)
          res.words.forEach((p, j) => {
            const fs = p.fontSize;
            const ax = p.anchor?.x ?? 0.5, ay = p.anchor?.y ?? 0.5;
            const cw = inp.words[j].emWidth * fs;
            const wx0 = p.x - ax * cw, wx1 = wx0 + cw;
            const wy0 = p.y - ay * font.capHeight * fs, wy1 = wy0 + font.capHeight * fs;
            const cx0 = r.x - (r.anchor?.x ?? 0.5) * inp.words[i].emWidth * r.fontSize;
            const cx1 = cx0 + inp.words[i].emWidth * r.fontSize;
            const cy0 = r.y - (r.anchor?.y ?? 0.5) * font.capHeight * r.fontSize, cy1 = cy0 + font.capHeight * r.fontSize;
            const ox = Math.min(wx1, cx1) - Math.max(wx0, cx0);
            const oy = Math.min(wy1, cy1) - Math.max(wy0, cy0);
            expect(ox > 2 && oy > 2, `${id} copy of ${i} over word ${j}`).toBe(false);
          });
        }
      }
    }
  });

  it('center-hero: hero huge in the centre, the others small above it in reading order', () => {
    const inp = input(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2);
    const { words } = getLayout('center-hero')!.place(inp);
    const hero = words[2];
    expect(hero.x).toBe(0);
    expect(hero.fontSize).toBeGreaterThan(words[0].fontSize * 4);
    const heroTop = hero.y + (hero.fontSize * font.capHeight) / 2;
    const others = [0, 1, 3, 4, 5].map((i) => words[i]);
    for (const o of others) expect(o.y).toBeGreaterThan(heroTop);
    for (let i = 1; i < others.length; i++) {
      const sameRow = others[i].y === others[i - 1].y;
      if (sameRow) expect(others[i].x).toBeGreaterThan(others[i - 1].x);
      else expect(others[i].y).toBeLessThan(others[i - 1].y);
    }
    // more intensity → bigger hero
    const calm = getLayout('center-hero')!.place(input(['WE', 'ARE', 'BURNING'], 2, 1778, 0.1)).words[2];
    const loud = getLayout('center-hero')!.place(input(['WE', 'ARE', 'BURNING'], 2, 1778, 1)).words[2];
    expect(loud.fontSize).toBeGreaterThan(calm.fontSize);
  });
});

describe('fonts', () => {
  it('ships at least one font and picks deterministically', () => {
    expect(FONTS.length).toBeGreaterThan(0);
    expect(FONTS[0].url).toMatch(/^\/fonts\/.+\.(ttf|otf|woff)$/);
    expect(getFontForSong('hello world', rng(5)).id).toBe(getFontForSong('hello world', rng(5)).id);
  });

  it('locks fonts whose coverage misses a character (hook for the cmap check)', () => {
    const fonts: FontEntry[] = [
      { id: 'latin', family: 'L', url: '/fonts/l.ttf', license: 'OFL-1.1', tags: [] },
      { id: 'full', family: 'F', url: '/fonts/f.ttf', license: 'OFL-1.1', tags: [], transform: 'uppercase' },
    ];
    setFontCoverage({ supports: (f, text) => f.id === 'full' || !/[ğşıİ]/.test(text) });
    try {
      expect(availableFonts('hello', fonts).map((f) => f.id)).toEqual(['latin', 'full']);
      expect(availableFonts('güneş ışığı', fonts).map((f) => f.id)).toEqual(['full']);
      for (let s = 0; s < 10; s++) expect(getFontForSong('güneş', rng(s), fonts).id).toBe('full');
    } finally {
      setFontCoverage({ supports: () => true });
    }
    expect(displayText(fonts[1], 'Night')).toBe('NIGHT');
    expect(uniqueChars('a b\nba c')).toBe('abc');
  });
});
