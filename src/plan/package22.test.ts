// Package 22: plain verse / full chorus, and lines that come back in the same form, growing.
import { describe, expect, it } from 'vitest';
import { listEntrances } from '../layers/text/entrances';
import { listLayouts } from '../layers/text/layouts';
import { buildDecorSchedule } from '../layers/decor/schedule';
import { PLAIN_VERSE, buildPlan, recallScale } from './PlanBuilder';
import { CHORUS, SONG, makeLyrics } from './testHelpers';

const registry = { entrances: listEntrances(), layouts: listLayouts() };
const lyrics = makeLyrics([...SONG, ...CHORUS]);
const plans = Array.from({ length: 25 }, (_, i) => buildPlan({ lyrics, seed: i + 1, registry }));

describe('plain verse, full chorus', () => {
  it('a verse keeps one quiet composition and one entrance, never a big one', () => {
    for (const plan of plans) {
      const blocks = new Map<number, typeof plan.lines>();
      for (const l of plan.lines) if (l.section === 'verse' && !l.recall) blocks.set(l.blockIndex, [...(blocks.get(l.blockIndex) ?? []), l]);
      for (const b of blocks.values()) {
        const own = b.filter((l) => !l.titleDrop && !l.signature);
        expect(new Set(own.map((l) => l.entrance.id)).size).toBe(1);
        expect(new Set(own.filter((l) => l.cameraMode === 'static').map((l) => l.layoutId)).size).toBeLessThanOrEqual(1);
        for (const l of own) {
          expect(PLAIN_VERSE.layouts.has(l.layoutId), l.layoutId).toBe(true);
          expect(registry.entrances.find((e) => e.id === l.heroEntrance.id)?.meta.isBig ?? false).toBe(false);
        }
      }
    }
  });

  it('the chorus uses more of the library than the verse, and gets the drawings', () => {
    const kinds = (s: string) => plans.reduce((n, p) => n + new Set(p.lines.filter((l) => l.section === s && l.blockIndex < 2).map((l) => l.layoutId)).size, 0);
    expect(kinds('chorus')).toBeGreaterThan(kinds('verse') * 1.5);
    let verse = 0, chorus = 0;
    for (const p of plans) for (const c of buildDecorSchedule(p).flat()) (p.lines[c.lineIndex].section === 'chorus' ? chorus++ : verse++);
    expect(chorus).toBeGreaterThan(verse * 2.5);
  });

  it('a song without a chorus keeps its variety', () => {
    const free = makeLyrics(SONG.slice(0, 4).concat(['A lantern over open water', 'We walked until the road was gone', 'Somebody left the radio on', 'Tomorrow has another name']));
    const ids = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) for (const l of buildPlan({ lyrics: free, seed, registry }).lines) ids.add(l.layoutId);
    expect(ids.size).toBeGreaterThan(5);
  });
});

describe('repeated lines', () => {
  it('come back with the same layout, entrance and layout seed, counted', () => {
    for (const plan of plans) {
      const groups = new Map<number, typeof plan.lines>();
      for (const l of plan.lines) if (l.groupId >= 0) groups.set(l.groupId, [...(groups.get(l.groupId) ?? []), l]);
      expect(groups.size).toBeGreaterThan(0);
      for (const g of groups.values()) {
        if (g.length < 2) { expect(g[0].recall).toBeUndefined(); continue; }
        expect(g.map((l) => l.recall?.n)).toEqual(g.map((_, i) => i));
        expect(new Set(g.map((l) => l.recall?.of))).toEqual(new Set([g.length]));
        expect(new Set(g.map((l) => l.layoutSeed)).size).toBe(1);
        const still = g.filter((l) => l.cameraMode !== 'journey' && !l.titleDrop);
        expect(new Set(still.map((l) => l.layoutId)).size).toBeLessThanOrEqual(1);
      }
    }
  });

  it('are a little bigger each time', () => {
    const s = [0, 1, 2, 3].map((n) => recallScale({ n, of: 4 }));
    for (let i = 1; i < 4; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    expect(s[0]).toBeLessThan(1);
    expect(s[3]).toBeLessThanOrEqual(1.15);
    expect(recallScale(undefined)).toBe(1);
  });
});
