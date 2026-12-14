import { describe, expect, it } from 'vitest';
import { makeLyrics } from '../../../plan/testHelpers';
import { rng } from '../../../plan/seed';
import { STYLE_FAMILIES, type StyleFamily, type StyleKit } from '../../../plan/styleKit';
import {
  CARD, TITLE_CARDS, cardGate, cardRows, cardTitle, endWindow, glyphPose, layoutCard, openWindow, pickTitleCard,
  type MeasuredRow,
} from './card';

const kitOf = (f: StyleFamily): StyleKit => {
  const weights = Object.fromEntries(STYLE_FAMILIES.map((x) => [x, x === f ? 1 : 0.2])) as Record<StyleFamily, number>;
  return { weights, primary: f, secondary: STYLE_FAMILIES.find((x) => x !== f)! };
};
const texts = ['Cold light on an empty street', 'I count the hours', 'We are burning', 'We are burning'];

describe('title card timing', () => {
  it('opening card fits the intro and is gone before the first word appears', () => {
    for (const lead of [2.6, 3, 4.5, 8, 20, 45]) {
      const { lines } = makeLyrics(texts, 4, lead);
      const w = openWindow(lines);
      expect(w, `lead ${lead}`).not.toBeNull();
      const firstAppear = lines[0].words[0].start - 0.045;
      expect(w!.start).toBeGreaterThan(0);
      expect(w!.end).toBeLessThanOrEqual(firstAppear - CARD.gapBeforeLine + 1e-9);
      expect(w!.end - w!.start).toBeGreaterThanOrEqual(CARD.minOpen);
      expect(w!.end - w!.start).toBeLessThanOrEqual(CARD.maxOpen + 1e-9);
    }
  });

  it('skipped when the first lyric comes too soon', () => {
    for (const lead of [0, 0.5, 1.5, 2.2]) expect(openWindow(makeLyrics(texts, 4, lead).lines), `lead ${lead}`).toBeNull();
  });

  it('end card comes after the last line has left, only when the outro is long enough', () => {
    // last line ends at the song end (LRC: the last line runs to the song end); add an empty outro line
    const long = makeLyrics([...texts, '', ''], 4, 3);
    const lastText = long.lines[3];
    const w = endWindow(long.lines);
    expect(w).not.toBeNull();
    const sungEnd = lastText.words[lastText.words.length - 1].end;
    expect(w!.start).toBeGreaterThanOrEqual(sungEnd + CARD.endClear - 1e-9);
    expect(w!.end).toBeLessThanOrEqual(long.lines[long.lines.length - 1].end - CARD.endTail + 1e-9);
    // a song that ends with its last line: no end card
    const tight = makeLyrics(texts, 1.2, 3);
    tight.lines[3].end = tight.lines[3].words[tight.lines[3].words.length - 1].end + 1;
    expect(endWindow(tight.lines)).toBeNull();
  });

  it('gate: joining mid-card skips it, a seek back to the start re-arms it, never over a lyric', () => {
    const { lines } = makeLyrics(texts, 4, 8);
    const ws = [openWindow(lines), endWindow(lines)] as const;
    const o = ws[0]!;
    const mid = (o.start + o.end) / 2;
    // joined at mid-card: not armed → hidden, stays hidden through the card
    let g = cardGate(mid, ws, false, false);
    expect(g.win).toBeNull();
    expect(cardGate(mid + 0.5, ws, g.armed, false).win).toBeNull();
    // seek back to the start: armed, shows; later (playing on) still shows
    g = cardGate(0, ws, g.armed, false);
    expect(g.armed).toBe(true);
    expect(cardGate(mid, ws, g.armed, false).win?.kind).toBe('open');
    // a lyric on screen hides it
    expect(cardGate(mid, ws, true, true).win).toBeNull();
    // outside the windows nothing
    expect(cardGate(o.end + 0.01, ws, true, false).win).toBeNull();
  });
});

describe('title card compositions', () => {
  it('one per family, the pick is seeded and leans to the kit', () => {
    for (const f of STYLE_FAMILIES) {
      expect(TITLE_CARDS.some((v) => v.families.includes(f)), f).toBe(true);
      const n = new Map<string, number>();
      for (let s = 0; s < 300; s++) { const id = pickTitleCard(kitOf(f), rng(s)).id; n.set(id, (n.get(id) ?? 0) + 1); }
      const top = [...n].sort((a, b) => b[1] - a[1])[0][0];
      expect(TITLE_CARDS.find((v) => v.id === top)!.families, f).toContain(f);
    }
    expect(pickTitleCard(kitOf('raw'), rng(9)).id).toBe(pickTitleCard(kitOf('raw'), rng(9)).id);
  });

  it('cleans versions from the title; rows per composition', () => {
    expect(cardTitle('Get Lucky (Radio Edit)')).toBe('Get Lucky');
    expect(cardTitle('Hey Jude - Remastered 2015')).toBe('Hey Jude');
    expect(cardTitle('Love (Song)')).toBe('Love (Song)');
    const stack = TITLE_CARDS.find((v) => v.stack)!;
    const rows = cardRows(stack, 'Do I Wanna Know?', 'Arctic Monkeys', 'AM');
    expect(rows.filter((r) => r.kind === 'title').length).toBeLessThanOrEqual(3);
    expect(rows.filter((r) => r.kind === 'title').map((r) => r.text).join(' ')).toBe('Do I Wanna Know?');
    const ruled = TITLE_CARDS.find((v) => v.id === 'ruled')!;
    expect(cardRows(ruled, 'AM', 'Arctic Monkeys', 'AM').some((r) => r.kind === 'album')).toBe(false); // album = title
  });

  it('every row of every composition stays inside the safe area at 21:9 … 9:16; the end card is smaller', () => {
    const measure = (text: string, kind: MeasuredRow['kind']): MeasuredRow => ({
      kind, em: 0.55 * text.length, chars: text.length, capHeight: 0.7, ascender: 1.0, descender: -0.25,
    });
    for (const v of TITLE_CARDS) {
      for (const title of ['Up', 'Blinding Lights', 'Supercalifragilisticexpialidocious And Another Very Long Title']) {
        const specs = cardRows(v, title, 'The Artist With A Long Name', 'Some Album');
        const rows = specs.map((r) => measure(r.text, r.kind));
        for (const width of [2333, 1778, 1333, 563]) {
          for (const kind of ['open', 'end'] as const) {
            const l = layoutCard(v, rows, { width, height: 1000 }, kind);
            l.rows.forEach((p, i) => {
              if (kind === 'end' && rows[i].kind !== 'title') return;
              // widest the row gets (title tracking grows to trackTo)
              const extra = rows[i].kind === 'title' && v.trackTo ? (v.trackTo - v.track.title) * (rows[i].chars - 1) * p.size : 0;
              const x0 = v.align === 'center' ? p.x - extra / 2 : p.x;
              expect(x0, `${v.id} ${width} ${title}`).toBeGreaterThanOrEqual(-width / 2);
              expect(x0 + p.width + extra, `${v.id} ${width} ${title}`).toBeLessThanOrEqual(width / 2);
              expect(p.y + rows[i].ascender * p.size).toBeLessThanOrEqual(500);
              expect(p.y + rows[i].descender * p.size).toBeGreaterThanOrEqual(-500);
            });
            if (l.rule) {
              expect(l.rule.x0).toBeGreaterThanOrEqual(-width / 2);
              expect(l.rule.x1).toBeLessThanOrEqual(width / 2);
            }
          }
          const open = layoutCard(v, rows, { width, height: 1000 }, 'open');
          const end = layoutCard(v, rows, { width, height: 1000 }, 'end');
          expect(end.rows[0].size).toBeLessThanOrEqual(open.rows[0].size + 1e-9);
        }
      }
    }
  });

  it('glyphs: readable mid-card, gone at the end (every composition)', () => {
    for (const v of TITLE_CARDS) {
      for (const card of ['open', 'end'] as const) {
        const dur = 4;
        for (let i = 0; i < 12; i++) {
          const ctx = { row: 0, kind: 'title' as const, titleRow: 0, i, n: 12, dur, seed: 5, card };
          const mid = glyphPose(v, { ...ctx, t: dur / 2 });
          expect(mid.opacity, `${v.id} mid`).toBeGreaterThan(0.85);
          expect(mid.blur, `${v.id} mid`).toBeLessThan(0.02);
          expect(Math.abs(mid.dx) + Math.abs(mid.dy), `${v.id} mid`).toBeLessThan(0.1);
          expect(glyphPose(v, { ...ctx, t: dur }).opacity, `${v.id} end`).toBe(0);
          // pure
          expect(glyphPose(v, { ...ctx, t: 0.3 })).toEqual(glyphPose(v, { ...ctx, t: 0.3 }));
        }
      }
    }
  });
});
