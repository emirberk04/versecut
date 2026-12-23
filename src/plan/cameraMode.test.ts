import { describe, expect, it } from 'vitest';
import type { MotionOption, Plan } from '../core/types';
import { buildPlan } from './PlanBuilder';
import { chooseCameraModes, resolveCameraMode, type CameraModeLine } from './cameraMode';
import { CHORUS, SONG, VERSE_A, makeLyrics, makeWordSynced, option } from './testHelpers';

const layouts: MotionOption[] = [
  option('center-hero'),                                        // no cameraModes: static + track
  option('stack', { cameraModes: ['static', 'track'] }),
  option('trail', { cameraModes: ['track', 'static'] }),
  option('scatter-3d', { cameraModes: ['journey'] }),
];
const entrances = [option('a'), option('b'), option('c'), option('big', { isBig: true, role: 'hero' })];
const registry = { entrances, layouts };
const flat = { entrances, layouts: [option('center-hero'), option('stack')] };
const lyrics = makeLyrics([...SONG, ...CHORUS]); // V C V C V C C: the last block is 8 chorus lines
const modesOf = (id: string) => layouts.find((l) => l.id === id)?.meta.cameraModes ?? ['static', 'track'];

const blocksOf = (plan: Plan) => {
  const blocks = new Map<number, Plan['lines']>();
  for (const l of plan.lines) blocks.set(l.blockIndex, [...(blocks.get(l.blockIndex) ?? []), l]);
  return [...blocks.values()];
};

describe('chooseCameraModes', () => {
  const mk = (section: CameraModeLine['section'], blockIndex: number, over: Partial<CameraModeLine> = {}): CameraModeLine => ({
    section, blockIndex, chorusOccurrence: section === 'chorus' ? 0 : -1, isLastChorus: false, wordCount: 6, wordGap: 0.4, favoursTrack: false, ...over,
  });
  const song = (): CameraModeLine[] => [
    mk('intro', 0),
    ...[0, 1, 2, 3].map(() => mk('verse', 1)),
    ...[0, 1, 2, 3].map(() => mk('chorus', 2)),
    ...[0, 1, 2, 3].map(() => mk('verse', 3)),
    ...[0, 1, 2, 3].map(() => mk('chorus', 4, { chorusOccurrence: 1 })),
    ...[0, 1].map(() => mk('bridge', 5)),
    ...[0, 1, 2, 3].map(() => mk('chorus', 6, { chorusOccurrence: 2, isLastChorus: true })),
    mk('outro', 7),
  ];

  it('is deterministic per seed and differs between seeds', () => {
    expect(chooseCameraModes(song(), 7)).toEqual(chooseCameraModes(song(), 7));
    const variants = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) variants.add(chooseCameraModes(song(), seed).join());
    expect(variants.size).toBeGreaterThan(3);
  });

  it('edits like an editor: verses alternate, choruses mix, the last chorus is the most camera-led', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = chooseCameraModes(song(), seed);
      expect(m[0]).toBe('static');                 // intro
      expect(m[m.length - 1]).toBe('static');      // outro
      expect(m.slice(1, 5)).toEqual(['static', 'track', 'static', 'track']); // the first verse opens calm
      // second verse: alternating apart from one journey that is not its first line
      const v2 = m.slice(9, 13);
      expect(v2.filter((x) => x === 'journey')).toHaveLength(1);
      expect(v2[0]).not.toBe('journey');
      expect(v2.filter((x) => x === 'static').length).toBeGreaterThanOrEqual(1);
      // choruses: exactly one journey, never the opening line, at the same position each time
      const c1 = m.slice(5, 9);
      const c2 = m.slice(13, 17);
      const last = m.slice(19, 23);
      expect(c1.filter((x) => x === 'journey')).toHaveLength(1);
      expect(c1.indexOf('journey')).toBeGreaterThanOrEqual(2);
      expect(c2.indexOf('journey')).toBe(c1.indexOf('journey'));
      expect(m.slice(17, 19)).toEqual(['track', 'track']); // bridge
      // last chorus: nothing static, one or two journeys that are not neighbours
      expect(last).not.toContain('static');
      const j = last.map((x, i) => (x === 'journey' ? i : -1)).filter((i) => i >= 0);
      expect(j.length).toBeGreaterThanOrEqual(1);
      expect(j.length).toBeLessThanOrEqual(2);
      if (j.length === 2) expect(j[1] - j[0]).toBeGreaterThanOrEqual(2);
    }
  });

  it('later choruses track more often than the first', () => {
    let first = 0, second = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const m = chooseCameraModes(song(), seed);
      first += m.slice(5, 9).filter((x) => x === 'track').length;
      second += m.slice(13, 17).filter((x) => x === 'track').length;
    }
    expect(second).toBeGreaterThan(first * 1.15);
  });

  it('respects word counts and vocal words', () => {
    const lines = song();
    lines[1] = mk('verse', 1, { favoursTrack: true });           // would be static
    lines[2] = mk('verse', 1, { wordCount: 1 });                 // would be track
    for (let i = 5; i < 9; i++) lines[i] = mk('chorus', 2, { wordCount: 2 }); // too short for a journey
    for (let i = 13; i < 17; i++) lines[i] = mk('chorus', 4, { chorusOccurrence: 1, wordGap: 0.1 }); // too fast
    for (let seed = 1; seed <= 20; seed++) {
      const m = chooseCameraModes(lines, seed);
      expect(m[1]).toBe('track');
      expect(m[2]).toBe('static');
      expect(m.slice(5, 9)).not.toContain('journey');
      expect(m.slice(13, 17)).not.toContain('journey');
    }
  });

  it('resolveCameraMode falls back to the nearest supported mode', () => {
    expect(resolveCameraMode('journey', ['static', 'track'])).toBe('track');
    expect(resolveCameraMode('journey', undefined)).toBe('track');
    expect(resolveCameraMode('journey', ['static'])).toBe('static');
    expect(resolveCameraMode('static', ['journey'])).toBe('journey');
    expect(resolveCameraMode('static', ['track', 'journey'])).toBe('track');
    expect(resolveCameraMode('track', ['track', 'static'])).toBe('track');
  });
});

describe('buildPlan: cameraMode', () => {
  it('is deterministic and every line has a mode its layout supports', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const plan = buildPlan({ lyrics, seed, registry });
      expect(buildPlan({ lyrics, seed, registry })).toEqual(plan);
      for (const l of plan.lines) {
        expect(['static', 'track', 'journey']).toContain(l.cameraMode);
        expect(modesOf(l.layoutId), `${seed}/${l.lineIndex} ${l.layoutId} ${l.cameraMode}`).toContain(l.cameraMode);
      }
    }
  });

  it('journeys: only on layouts built for them, at most one per block (two in the last chorus), never with a big hero entrance', () => {
    let journeys = 0;
    let track = 0;
    let statics = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const plan = buildPlan({ lyrics, seed, registry });
      for (const block of blocksOf(plan)) {
        const j = block.filter((l) => l.cameraMode === 'journey');
        expect(j.length).toBeLessThanOrEqual(block[0].flags.isLastChorus ? 2 : 1);
        for (const l of j) {
          journeys++;
          expect(l.layoutId).toBe('scatter-3d');
          expect(l.heroEntrance.id).not.toBe('big');
          expect(lyrics.lines[l.lineIndex].words.length).toBeGreaterThanOrEqual(3);
        }
        // a journey-only layout never ends up on another kind of line
        for (const l of block) if (l.layoutId === 'scatter-3d') expect(l.cameraMode).toBe('journey');
      }
      track += plan.lines.filter((l) => l.cameraMode === 'track').length;
      statics += plan.lines.filter((l) => l.cameraMode === 'static').length;
      // package 22: a verse of a song with a chorus holds still
      expect(plan.lines.filter((l) => l.section === 'verse').every((l) => l.cameraMode === 'static')).toBe(true);
      // the last chorus is the most camera-led: nothing static
      expect(plan.lines.filter((l) => l.flags.isLastChorus).every((l) => l.cameraMode !== 'static')).toBe(true);
    }
    expect(journeys).toBeGreaterThan(30);   // at least one per song
    expect(journeys).toBeLessThan(track);   // …but not every line
    expect(statics).toBeGreaterThan(journeys);
  });

  it('a chorus keeps its layout; its camera mode may change per occurrence', () => {
    let changed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const plan = buildPlan({ lyrics, seed, registry });
      const byGroup = new Map<number, Plan['lines']>();
      for (const l of plan.lines) if (l.section === 'chorus') byGroup.set(l.groupId, [...(byGroup.get(l.groupId) ?? []), l]);
      for (const group of byGroup.values()) {
        expect(new Set(group.map((l) => l.layoutId)).size).toBe(1);
        if (new Set(group.map((l) => l.cameraMode)).size > 1) changed++;
      }
    }
    expect(changed).toBeGreaterThan(5);
  });

  it('track lines prefer the layout made for tracking; static lines avoid it', () => {
    const loose = makeLyrics([...VERSE_A, ...VERSE_A.map((l) => `${l} again`), 'Somebody left the radio on', 'Tomorrow has another name']); // no chorus: free verses
    let trailTrack = 0, trailStatic = 0, nTrack = 0, nStatic = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const l of buildPlan({ lyrics: loose, seed, registry }).lines) {
        if (l.recall) continue; // a line that returns keeps its layout
        if (l.cameraMode === 'track') { nTrack++; if (l.layoutId === 'trail') trailTrack++; }
        if (l.cameraMode === 'static') { nStatic++; if (l.layoutId === 'trail') trailStatic++; }
      }
    }
    expect(trailTrack / nTrack).toBeGreaterThan(1.4 * (trailStatic / nStatic));
  });

  it('without a journey layout the journeys become track lines, and nothing else in the plan moves', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const plan = buildPlan({ lyrics, seed, registry: flat });
      expect(plan.lines.some((l) => l.cameraMode === 'journey')).toBe(false);
      expect(plan.lines.some((l) => l.cameraMode === 'track')).toBe(true);
      // the mode choice has its own randomness: the Stage 2 choices are those of an all-static plan
      const stat = buildPlan({ lyrics, seed, registry: flat, options: { forceCameraMode: 'static' } });
      expect(stat.lines.every((l) => l.cameraMode === 'static')).toBe(true);
      const strip = (p: Plan) => p.lines.map(({ cameraMode: _m, ...rest }) => rest);
      expect(strip(plan)).toEqual(strip(stat));
    }
  });

  it('stores the static vocal styles; lines with a held or spelled word are camera-led', () => {
    const texts = [...VERSE_A];
    texts[0] = 'Give me your L-O-V-E tonight';     // would be static (first verse, first line)
    texts[2] = 'I will always find you';           // "you" held for 3 s
    const ly = makeWordSynced([...texts, ...CHORUS, ...VERSE_A.map((t) => `${t} again`), ...CHORUS], { 'L-O-V-E': 1.6, you: 3 });
    for (let seed = 1; seed <= 10; seed++) {
      const plan = buildPlan({ lyrics: ly, seed, registry });
      expect(plan.lines[0].vocals!.map((v) => v?.style ?? null)).toEqual([null, null, null, 'spelled', null]);
      expect(plan.lines[2].vocals![4]).toMatchObject({ style: 'held' });
      expect(plan.lines[1].vocals!.every((v) => v === null)).toBe(true);
      expect(plan.lines[0].cameraMode).not.toBe('static');
      expect(plan.lines[2].cameraMode).not.toBe('static');
      for (const l of plan.lines) expect(l.vocals).toHaveLength(ly.lines[l.lineIndex].words.length);
    }
  });
});
