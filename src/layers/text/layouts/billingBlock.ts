// "Künye bloğu" (billing-block) — Saul Bass and Kyle Cooper's credit cards, the "role / NAME"
// hierarchy (docs L7): the hero is the giant name; the words sung before it sit above it as a
// small centred line, the words after it below — read in order, one block. The small words come
// in the type system's detail face where it has one (tracked caps for the little words), so the
// layout opens their word space when they are tracked. ≤ 4 words (motionRules).
import { rng } from '../../../plan/seed';
import { overshoot, rowGaps, wordGap } from './gap';
import type { Layout, LayoutMeta, LayoutWord, WordPlacement } from './types';

const MARGIN_X = 0.08;
const MARGIN_Y = 0.12;
const HERO_CAP: [number, number] = [0.16, 0.27];
/** small words × hero size, and their floor (cap × viewport height) */
const SMALL = 0.24;
const SMALL_MIN_CAP = 0.03;
const GAP = 0.32;

export const billingBlock: Layout = {
  place({ words, heroIndex, viewport, font, intensity, seed }) {
    const { width: W, height: H } = viewport;
    const random = rng(seed);
    const cap = Math.max(font.capHeight, 0.01);
    const availW = W - 2 * Math.max(W, H) * MARGIN_X;
    const availH = H * (1 - 2 * MARGIN_Y);
    const hero = words[heroIndex] ?? words[0];
    const pre = words.filter((w) => w.index < hero.index);
    const post = words.filter((w) => w.index > hero.index);
    const rowEm = (r: LayoutWord[]) => r.reduce((s, w) => s + w.emWidth, 0) + rowGaps(r, font);
    let heroSize = Math.min(availW / Math.max(hero.emWidth, 0.01), (H * (HERO_CAP[0] + (HERO_CAP[1] - HERO_CAP[0]) * intensity)) / cap);
    const smallOf = (hs: number) => Math.max(hs * SMALL, (H * SMALL_MIN_CAP) / cap);
    let small = smallOf(heroSize);
    // small rows must fit the width too
    for (const r of [pre, post]) if (r.length && rowEm(r) * small > availW) small = availW / rowEm(r);
    // a lower-case name has stems above the cap line and tails below the base line: the small
    // rows keep clear of them
    const lower = hero.text !== hero.text.toUpperCase();
    const reach = overshoot(hero, font);
    const above = Math.max(hero.ink ? reach.above : 0, GAP * cap * 0.4 + (lower ? Math.max(0, Math.max(font.ascender, font.ascent ?? 0) - cap) * 0.8 : 0));
    const below = Math.max(hero.ink ? reach.below : 0, GAP * cap * 0.4 + (/[gjpqyf,]/.test(hero.text) ? -font.descender * 0.7 : 0));
    const height = () => heroSize * cap + (pre.length ? (GAP + 1) * small * cap + above * heroSize : 0)
      + (post.length ? (GAP + 1) * small * cap + below * heroSize : 0);
    if (height() > availH) {
      const k = availH / height();
      heroSize *= k;
      small *= k;
    }
    const h = height();
    const cy = (random() - 0.5) * Math.max(0, availH - h) * 0.4;
    const top = cy + h / 2;
    const out: WordPlacement[] = new Array(words.length);
    const setRow = (r: LayoutWord[], baseline: number) => {
      let x = -rowEm(r) * small / 2;
      r.forEach((w, j) => {
        out[w.index] = { x, y: baseline, fontSize: small, anchor: { x: 0, y: 0 } };
        x += (w.emWidth + wordGap(w, r[j + 1], font)) * small;
      });
    };
    let y = top;
    if (pre.length) {
      y -= small * cap;
      setRow(pre, y);
      y -= GAP * small * cap + above * heroSize;
    }
    y -= heroSize * cap;
    out[hero.index] = { x: 0, y, fontSize: heroSize, anchor: { x: 0.5, y: 0 } };
    if (post.length) {
      y -= GAP * small * cap + below * heroSize + small * cap;
      setRow(post, y);
    }
    return { words: out };
  },
};

export const billingBlockMeta: LayoutMeta = {
  label: 'Künye bloğu',
  bestFor: ['verse', 'chorus', 'bridge', 'intro'],
  energy: [0.15, 0.9],
  isBig: false,
  cameraModes: ['static', 'track'],
  families: ['cinematic', 'editorial'],
};
