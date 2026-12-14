import { describe, expect, it } from 'vitest';
import { canSplitLetters, foreignSyllables, isRtlLine, lyricScript, segmentToken } from './script';
import { countSyllables, tokenizeLine } from '../timing/syllables';
import { segmentWord } from '../lyrics/lyricsfile';
import { mirrorLayout } from '../../layers/text/layouts/scale';
import { CodePointSet, readFontCoverage } from '../../layers/text/cmap';
import { createCmapCoverage } from '../../layers/text/fontCoverage';
import { FONTS, INTL_FONTS, setFontCoverage } from '../../layers/text/fonts';
import { chooseTypeSystem, INTL_SYSTEMS, resolveSystem, systemAvailable } from '../../layers/text/typeSystem';
import { PROBES } from '../../layers/text/fontMetrics';
import { rng } from '../../plan/seed';

// invented lines, no real lyrics
const LINES = {
  ja: '夜の電車が海まで走る', zh: '我們在雨中慢慢走回家', ko: '밤하늘 아래 너와 걷는다', cyrl: 'Ночной поезд идёт домой',
  grek: 'Το φως της πόλης σβήνει', arab: 'القمر يمشي فوق المدينة', hebr: 'הלילה הולך לאט הביתה', thai: 'คืนนี้ฝนตกที่ริมทะเล',
} as const;

describe('writing systems', () => {
  it('finds the script; Latin songs (English, Turkish) stay Latin', () => {
    for (const [k, v] of Object.entries(LINES)) expect(lyricScript(`hello tonight my love\n${v}`)).toBe(k);
    expect(lyricScript('Işığı söndür, gece bizim')).toBe('latin');
    expect(lyricScript('walking home ♪ 愛 tonight')).toBe('latin');
    expect(isRtlLine(LINES.arab)).toBe(true);
    expect(isRtlLine(LINES.hebr)).toBe(true);
    expect(isRtlLine(LINES.ja)).toBe(false);
    expect(canSplitLetters('قمر')).toBe(false);
    expect(canSplitLetters('ที่')).toBe(false);
    expect(canSplitLetters('güneş')).toBe(true);
  });

  it('cuts unspaced lines into words that join back, leaves spaced scripts alone', () => {
    for (const l of [LINES.ja, LINES.zh, LINES.thai, '「また明日」と、君は言った。']) {
      const parts = tokenizeLine(l);
      expect(parts.length).toBeGreaterThan(2);
      expect(parts.join('')).toBe(l);
    }
    expect(tokenizeLine(LINES.ko)).toEqual(LINES.ko.split(' '));
    expect(segmentToken("don't")).toEqual(["don't"]);
    expect(tokenizeLine('  Hello,  gece – ışığı ')).toEqual(['Hello,', 'gece', 'ışığı']);
  });

  it('counts syllables only where the Latin rules gave none', () => {
    expect(countSyllables('さくら')).toBe(3);
    expect(countSyllables('사랑해')).toBe(3);
    expect(countSyllables('дорога')).toBe(3);
    for (const w of ['love', 'ışığı', 'gece', 'ğ', '']) expect(foreignSyllables(w)).toBe(0);
  });

  it('a word-synced line without spaces is cut with its own fragment times', () => {
    const signs = [...LINES.ja];
    const frags = signs.map((text, i) => ({ text, start: 10 + i * 0.2, end: 10.2 + i * 0.2 }));
    const words = segmentWord({ text: LINES.ja, start: 10, end: 10 + signs.length * 0.2, syllables: signs.length, quantizeShiftMs: 0, held: false, syllableTimes: frags });
    expect(words.length).toBeGreaterThan(2);
    let at = 0;
    for (const w of words) { expect(w.start).toBeCloseTo(10 + at * 0.2, 5); at += [...w.text].length; expect(w.end).toBeGreaterThan(w.start); }
    expect(words[words.length - 1].end).toBeCloseTo(10 + signs.length * 0.2, 5);
  });

  it('mirrors a layout for right-to-left lines', () => {
    const l = { words: [{ x: -300, y: 10, fontSize: 90, anchor: { x: 0, y: 0 } }, { x: 120, y: 10, fontSize: 90, rotation: 0.1 }] };
    const before = structuredClone(l);
    mirrorLayout(l);
    expect(l.words[0]).toMatchObject({ x: 300, anchor: { x: 1, y: 0 } });
    mirrorLayout(l);
    expect(l).toEqual(before);
  });
});

describe('faces of the other scripts', () => {
  const files = import.meta.glob('/public/fonts/**/*.ttf', { query: '?url', import: 'default', eager: true });
  it('every file and licence is bundled, every face is used, systems resolve', () => {
    const used = new Set(INTL_SYSTEMS.flatMap((s) => [s.primary.font, s.accent?.font]));
    for (const f of INTL_FONTS) {
      expect(Object.keys(files)).toContain(`/public${f.url}`);
      expect(used.has(f.id), f.id).toBe(true);
      expect(FONTS.some((x) => x.id === f.id)).toBe(false);
    }
    for (const s of INTL_SYSTEMS) expect(resolveSystem(s, INTL_FONTS), s.id).not.toBeNull();
  });

  it('each script has at least three ways to be set; Latin songs never get one', async () => {
    const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises' as string) as { readFile(p: string): Promise<{ buffer: ArrayBuffer; byteOffset: number; byteLength: number }> };
    const sets = new Map<string, CodePointSet | null>();
    for (const f of [...FONTS, ...INTL_FONTS]) {
      const b = await readFile(`public${f.url}`);
      sets.set(f.id, await readFontCoverage(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
    }
    setFontCoverage(createCmapCoverage(sets));
    try {
      for (const f of INTL_FONTS) for (const ch of `${(PROBES[f.script![0]] ?? []).join('')}HxbdfkltoO`) expect(sets.get(f.id)!.has(ch.codePointAt(0)!), `${f.id} ${ch}`).toBe(true);
      for (const [script, text] of Object.entries(LINES)) {
        const ok = INTL_SYSTEMS.filter((s) => s.script?.includes(script as never) && systemAvailable(resolveSystem(s, INTL_FONTS)!, `${text} love 24`));
        expect(ok.length, `${script}: ${ok.map((s) => s.id)}`).toBeGreaterThanOrEqual(3);
        const seen = new Set<string>();
        for (let i = 0; i < 40; i++) {
          const r = chooseTypeSystem({ lyricsText: text, kit: null, random: rng(i) });
          expect(r.warnings).toEqual([]);
          seen.add(r.system.id);
        }
        expect(seen.size).toBeGreaterThanOrEqual(3);
      }
      // a sign no face has: still a face of the script, with a warning
      const rare = chooseTypeSystem({ lyricsText: `${LINES.ja}𠮷`, kit: null, random: rng(1) });
      expect(rare.system.primary.font.script).toEqual(['ja']);
      expect(rare.warnings.length).toBe(1);
      for (let i = 0; i < 60; i++) expect(chooseTypeSystem({ lyricsText: 'gece ışığı', kit: null, random: rng(i) }).system.primary.font.script).toBeUndefined();
    } finally {
      setFontCoverage(null);
    }
  });
});
