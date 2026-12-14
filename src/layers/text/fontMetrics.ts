// Font metrics at font size 1, measured through troika (cached per font file).
//
// troika 0.54 documents ascender / capHeight / … on textRenderInfo but never fills them in,
// so they are derived from what it does return:
//   • ascender / descender — block bounds of a single line anchored on its baseline
//     (includes half of the font's lineGap on each side; 0 for most display fonts);
//   • capHeight / xHeight  — tight visible bounds of "H" and "x";
//   • space                — width("H H") − 2 · width("H");
//   • ascent               — tight top of "Hbdfhklt" (Stage 6: scripts' ascenders rise above their caps);
//   • oCentre / OCentre    — ink centre of "o" / "O" against the advance centre (Stage 6D: italics).
import { getTextRenderInfo } from 'troika-three-text';
import type { Script } from '../../core/text/script';
import type { LayoutFontMetrics } from './layouts/types';

const SIZE = 100;
const cache = new Map<string, Promise<LayoutFontMetrics>>();

function probe(font: string, text: string) {
  return new Promise<{ block: number[]; visible: number[] }>((resolve) => {
    getTextRenderInfo(
      { font, text, fontSize: SIZE, anchorX: 'left', anchorY: 'bottom-baseline', whiteSpace: 'nowrap' },
      (info) => resolve({ block: info.blockBounds, visible: info.visibleBounds }),
    );
  });
}

/**
 * Letters the heights are read from in other scripts: [body = the "capital", lower case, tallest].
 * Every face of the script must have them (tested): a missing one would make troika ask its CDN.
 * A Chinese sign or a Hangul block fills far more of the em than "H", and the rows are set by it.
 */
export const PROBES: Partial<Record<Script, readonly [string, string, string]>> = {
  ja: ['国', '国', '国書'], zh: ['国', '国', '国中'], ko: ['한', '한', '한를'],
  arab: ['ا', 'ح', 'لأطك'], hebr: ['ה', 'ה', 'הל'], thai: ['ก', 'ก', 'ที่ปั้'],
};

export function measureFont(fontUrl: string, scripts?: readonly Script[]): Promise<LayoutFontMetrics> {
  let p = cache.get(fontUrl);
  if (!p) {
    const [cap, low, tall] = PROBES[scripts?.[0] ?? 'latin'] ?? ['H', 'x', 'Hbdfhklt'];
    p = Promise.all([probe(fontUrl, cap), probe(fontUrl, low), probe(fontUrl, 'H H'), probe(fontUrl, tall), probe(fontUrl, 'o'), probe(fontUrl, 'O'), probe(fontUrl, 'H')]).then(([h, x, hh, asc, o, O, latinH]) => {
      const finite = (v: number, fallback: number) => (Number.isFinite(v) && v > 0 ? v : fallback);
      const centre = (g: { block: number[]; visible: number[] }): [number, number] | undefined => {
        const v = g.visible, b = g.block;
        if (!v || !b || !v.every(Number.isFinite) || !b.every(Number.isFinite) || v[2] <= v[0]) return undefined;
        return [((v[0] + v[2]) / 2 - (b[0] + b[2]) / 2) / SIZE, (v[1] + v[3]) / 2 / SIZE];
      };
      return {
        ascender: finite(h.block[3] / SIZE, 0.95),
        descender: -finite(-h.block[1] / SIZE, 0.25),
        capHeight: finite(h.visible[3] / SIZE, 0.7),
        xHeight: finite(x.visible[3] / SIZE, 0.5),
        space: finite((hh.block[2] - hh.block[0] - 2 * (latinH.block[2] - latinH.block[0])) / SIZE, 0.26),
        ascent: Math.max(finite(h.visible[3] / SIZE, 0.7), finite(asc.visible[3] / SIZE, 0.7)),
        oCentre: centre(o),
        OCentre: centre(O),
      };
    });
    cache.set(fontUrl, p);
  }
  return p;
}
