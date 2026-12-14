// "Merkezde tek kelime" (CLAUDE.md §5): the hero word fills the screen centre; the other
// words of the line sit small above it, in reading order, wrapped into centred rows.
import { overshoot, wordGap } from './gap';
import type { Layout, LayoutMeta, WordPlacement } from './types';

/** share of the viewport width the hero may take (grows with intensity) */
const HERO_WIDTH: [number, number] = [0.56, 0.84];
/** hero cap height limit as a share of the viewport height */
const HERO_MAX_CAP = 0.34;
const SMALL_SIZE = 0.052; // × viewport height
const SMALL_MAX_WIDTH = 0.7; // × viewport width
const SMALL_LINE = 1.25; // row pitch in em
const GAP = 0.045; // hero top → small rows, × viewport height

export const centerHero: Layout = {
  place({ words, heroIndex, viewport, font, intensity }) {
    const { width: W, height: H } = viewport;
    const out: WordPlacement[] = new Array(words.length);
    const hero = words[heroIndex];
    const others = words.filter((w) => w.index !== heroIndex);

    // hero: as wide as allowed, limited by its cap height
    let heroSize = 0;
    let heroCap = 0;
    const heroY = others.length ? -H * 0.07 : 0;
    if (hero) {
      const targetW = W * (HERO_WIDTH[0] + (HERO_WIDTH[1] - HERO_WIDTH[0]) * intensity);
      heroSize = Math.min(targetW / Math.max(hero.emWidth, 0.01), (H * HERO_MAX_CAP) / Math.max(font.capHeight, 0.01));
      heroCap = heroSize * font.capHeight;
      out[heroIndex] = { x: 0, y: heroY, fontSize: heroSize, anchor: { x: 0.5, y: 0.5 } };
    }

    // the rest: small rows above the hero (or centred when there is no hero)
    const size = H * SMALL_SIZE;
    const maxW = W * SMALL_MAX_WIDTH;
    const rows: { items: typeof others; width: number }[] = [];
    for (const w of others) {
      const ww = w.emWidth * size;
      const row = rows[rows.length - 1];
      const space = row ? wordGap(row.items[row.items.length - 1], w, font) * size : 0;
      if (row && row.width + space + ww <= maxW) {
        row.items.push(w);
        row.width += space + ww;
      } else {
        rows.push({ items: [w], width: ww });
      }
    }
    const pitch = size * SMALL_LINE;
    // baseline of the lowest row
    const baseY = hero ? heroY + heroCap / 2 + Math.max(H * GAP, hero.ink ? overshoot(hero, font).above * heroSize + H * GAP * 0.4 : 0) : -((rows.length - 1) * pitch) / 2 - (size * font.capHeight) / 2;
    rows.forEach((row, r) => {
      const y = baseY + (rows.length - 1 - r) * pitch;
      let x = -row.width / 2;
      row.items.forEach((w, j) => {
        out[w.index] = { x, y, fontSize: size, anchor: { x: 0, y: 0 }, opacity: hero ? 0.82 : 1 };
        x += (w.emWidth + wordGap(w, row.items[j + 1], font)) * size;
      });
    });
    return { words: out };
  },
};

export const centerHeroMeta: LayoutMeta = {
  label: 'Merkezde tek kelime',
  // the chorus punch layout; elsewhere stack / diagonal carry the variety
  bestFor: ['chorus'],
  energy: [0.5, 1],
  isBig: false,
  weight: 1.3,
  cameraModes: ['static', 'track'],
  families: ['kinetic', 'raw', 'cinematic'],
};
