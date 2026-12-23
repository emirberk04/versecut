import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../plan/PlanBuilder';
import { CHORUS, SONG, makeLyrics, option } from '../../plan/testHelpers';
import { MEANING, buildStory, meaningAt, storyAt } from './story';
import concepts from '../../data/concepts.en.json';

const CONCEPT_IDS_22 = new Set(concepts.concepts.map((c) => c.id));

const lyrics = makeLyrics([...SONG, ...CHORUS]);
const plan = buildPlan({ lyrics, seed: 4, registry: { entrances: [option('a')], layouts: [option('stack')] } });
const story = buildStory(plan, 160)!;
const mid = (section: string, nth: number) => {
  const l = plan.lines.filter((p) => p.section === section);
  const blocks = [...new Set(l.map((p) => p.blockIndex))];
  const b = l.filter((p) => p.blockIndex === blocks[nth]);
  return lyrics.lines[b[Math.floor(b.length / 2)].lineIndex].start + 1;
};

describe('the scene has a story', () => {
  it('opens small, breaks loose in the chorus, is fullest in the last one and comes to rest', () => {
    const v1 = storyAt(story, mid('verse', 0)).tide, c1 = storyAt(story, mid('chorus', 0)).tide;
    const v2 = storyAt(story, mid('verse', 1)).tide, last = storyAt(story, story.sung - 1).tide;
    expect(v1).toBeLessThan(0.3);
    expect(c1).toBeGreaterThan(v1 + 0.3);
    expect(v2).toBeLessThan(c1);
    expect(last).toBeGreaterThan(c1);
    const end = storyAt(story, 160);
    expect(end.tide).toBeLessThan(last * 0.5);
    expect(end.turn).toBeGreaterThan(0.9);
    expect(end.age).toBe(1);
  });

  it('is continuous and pure in song time', () => {
    let prev = storyAt(story, 0).tide;
    for (let t = 0; t < 160; t += 1 / 60) {
      const s = storyAt(story, t);
      expect(Math.abs(s.tide - prev)).toBeLessThan(0.05);
      prev = s.tide;
    }
    const a = storyAt(story, 40);
    storyAt(story, 150);
    expect(storyAt(story, 40)).toEqual(a);
  });

  it('the meaning of a sung concept acts while it is sung and fades', () => {
    for (const id of Object.keys(MEANING)) expect(CONCEPT_IDS_22.has(id), id).toBe(true);
    const m = story.marks[0];
    const size = (t: number) => { const x = meaningAt(story, t); return Math.abs(x.level) + Math.abs(x.warm) + Math.abs(x.tide) + Math.abs(x.wind); };
    expect(size(m.start + 0.05)).toBeGreaterThan(0.05);
    expect(size(0)).toBe(0);
  });
});
