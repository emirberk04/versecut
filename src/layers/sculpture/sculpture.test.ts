import { describe, expect, it } from 'vitest';
import { buildSolid, outline } from './solid';
import { MODEL_IDS } from './models';
import { setPoster, posterWords, finaleWindow } from './finale';
import { SOLO_KINDS, chooseSolos, soloPose } from './solo';
import { EDGE, placeAt, sculptureLook } from './SculptureLayer';
import { sculptureAt, buildSculpturePlan, castAt, materialOf, modelOf } from './plan';
import { separateWords } from '../text/layouts/separate';
import { shotPlan } from '../../director/shots';
import { chooseMoments } from '../cover/moments';
import { buildPlan } from '../../plan/PlanBuilder';
import { songArc } from '../../plan/arc';
import { srgbToLch, toSrgb } from '../shared/color';
import { listEntrances } from '../text/entrances';
import { listLayouts } from '../text/layouts';
import { listTransitions } from '../text/transitions';
import { buildLines } from '../../core/lyrics/LyricsService';
import { splitLineIntoWords } from '../../core/timing/wordTiming';
import type { LyricsResult } from '../../core/types';
import type { LayoutInput, LayoutResult } from '../text/layouts/types';

const song = (): LyricsResult => {
  const texts = ['quiet lanterns over water', 'we walk until the morning', 'paper boats are leaving', 'nobody counts them now',
    'hold the fire hold the fire', 'let it burn tonight', 'hold the fire hold the fire', 'let it burn again',
    'windows turning yellow', 'slowly up the avenue', 'every step a number', 'every number new',
    'hold the fire hold the fire', 'let it burn tonight', 'hold the fire hold the fire', 'let it burn again'];
  const out: string[] = [];
  let t = 8;
  texts.forEach((x, i) => { if (i === 8) t += 12; out.push(`[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]${x}`); t += 3; });
  const lines = buildLines(out.join('\n'), t + 14);
  for (const l of lines) l.words = splitLineIntoWords(l);
  return { source: 'none', synced: true, wordSynced: true, instrumental: false, lines };
};
const plan = buildPlan({
  title: 'Hold the Fire', lyrics: song(), seed: 11,
  registry: { entrances: listEntrances(), layouts: listLayouts(), transitions: listTransitions() },
});

describe('solids', () => {
  it.each(MODEL_IDS)('%s: closed, smooth, whole, inside its unit square', (id) => {
    const s = buildSolid(id);
    const n = s.position.length / 3;
    expect(s.index.length).toBeGreaterThan(100);
    expect(s.index.length / 3).toBeLessThan(200_000);
    let reach = 0;
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]);
      if (Math.abs(l - 1) > 1e-3) throw new Error(`normal ${i}: ${l}`);
      if (!Number.isFinite(s.position[i * 3] + s.extra[i * 2] + s.extra[i * 2 + 1])) throw new Error(`vertex ${i}`);
      reach = Math.max(reach, Math.abs(s.position[i * 3]), Math.abs(s.position[i * 3 + 1]));
    }
    expect(reach).toBeLessThan(0.75);
    if (id === 'diamond' || id === 'mirrorball') return;
    // no hole and no cut side: every edge is shared by exactly two faces going opposite ways
    const open = new Map<number, number>();
    for (let t = 0; t < s.index.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = s.index[t + e], b = s.index[t + ((e + 1) % 3)];
      const k = Math.min(a, b) * n + Math.max(a, b);
      open.set(k, (open.get(k) ?? 0) + (a < b ? 1 : -1));
    }
    expect([...open.values()].filter((v) => v !== 0).length).toBe(0);
  });
});

describe('song object', () => {
  const p = buildSculpturePlan(plan, songArc(plan))!;
  it('is one object, the same all song; the last chorus has the most light; pure in time', () => {
    const peak = p.keys.find((k) => k.stage === 'peak')!;
    expect(peak.lit).toBe(1);
    for (const k of p.keys) { expect(k.size).toBeLessThanOrEqual(peak.size); expect(k.lit).toBeLessThanOrEqual(1); }
    expect(sculptureAt(p, 30)).toEqual(sculptureAt(p, 30));
    expect(p.model).toBe('flame');
  });
  it('says what the words say: pain is not a pill; unknown images get the family form', () => {
    expect(modelOf('pain', 'raw', 1)).toBe('heart');
    expect(modelOf('explode', 'raw', 1)).toBe('bomb');
    expect(MODEL_IDS).toContain(modelOf('walk', 'neon', 0));
  });
  it('thin forms never get the mirror finish', () => { expect(materialOf('butterfly', 'chrome')).toBe('candy'); expect(materialOf('heart', 'chrome')).toBe('chrome'); });
  it('off switch', () => expect(buildSculpturePlan(plan, songArc(plan), 'off')).toBeNull());
  it('its body is a clean colour even when the palette offers mud', () => {
    const roles = { deep: [0.1, 0.02, 0.06], mid: [0.2, 0.05, 0.12], accent: [0.42, 0.33, 0.2], glow: [0.45, 0.36, 0.2], text: [0.97, 0.97, 0.97], hero: [0.9, 0.8, 0.6] } as never;
    const body = srgbToLch(toSrgb(sculptureLook(roles, 0).body));
    expect(body[0]).toBeGreaterThan(0.55);
    expect(body[1]).toBeGreaterThan(0.1);
  });
  it('is whole in every seat, however far the camera carries it', () => {
    for (const aspect of [21 / 9, 16 / 9, 1, 9 / 16]) for (const seat of [-1, -0.6, 0, 0.6, 1]) for (const size of [0.3, 0.8, 1.2]) for (const d of [-0.4, 0, 0.4]) {
      const at = placeAt(seat, size, aspect, [d, -d]);
      expect(Math.abs(at.x) + at.size / 2).toBeLessThanOrEqual(aspect / 2 - EDGE + 1e-6);
      expect(Math.abs(at.y) + at.size / 2).toBeLessThanOrEqual(0.5 - EDGE + 1e-6);
    }
  });
  it('never jumps: seat, size and light move continuously through the whole song', () => {
    let last = { ...sculptureAt(p, 0) };
    for (let t = 0; t < 120; t += 1 / 60) {
      const s = { ...sculptureAt(p, t) };
      expect(Math.abs(s.seat - last.seat)).toBeLessThan(0.03);
      expect(Math.abs(s.size - last.size)).toBeLessThan(0.02);
      last = s;
    }
  });
  it('is a guest: a few scenes, never most of the song, eased in and out', () => {
    expect(p.on.length).toBeGreaterThan(0);
    const end = plan.lyrics.lines.at(-1)!.end;
    expect(p.on.reduce((n, [a, z]) => n + z - a, 0)).toBeLessThan(0.6 * end);
    for (const [a, z] of p.on) expect(z - a).toBeLessThanOrEqual(24);
    const peak = p.keys.find((k) => k.stage === 'peak')!;
    expect(castAt(p.on, peak.start + 3)).toBe(1);
    expect(castAt(p.on, 9)).toBe(0);
    for (let t = 0; t < end; t += 1 / 60) expect(Math.abs(castAt(p.on, t + 1 / 60) - castAt(p.on, t))).toBeLessThan(0.03);
  });
  it('under the words it is deeper than alone; on paper paler', () => {
    const roles = { deep: [0.05, 0.05, 0.2], mid: [0.1, 0.1, 0.4], accent: [0.3, 0.5, 0.95], glow: [0.5, 0.7, 1], text: [0.97, 0.97, 0.97], hero: [1, 0.8, 0.5] } as never;
    const L = (paper: number, behind: number) => srgbToLch(toSrgb(sculptureLook(roles, paper, behind).body))[0];
    expect(L(0, 1)).toBeLessThan(0.5);
    expect(L(0, 0)).toBeGreaterThan(0.57);
    expect(L(1, 1)).toBeGreaterThan(0.7);
  });
});

describe('solos', () => {
  const ws = Array.from({ length: 12 }, (_, i) => ({ key: i, intro: i === 0 }));
  it('never the same twice in a row; the intro and a calm picture only turn', () => {
    const k = [...chooseSolos(7, plan.styleKit, ws).values()];
    expect(k[0]).toBe('turn');
    for (let i = 2; i < k.length; i++) expect(k[i]).not.toBe(k[i - 1]);
    expect(new Set(chooseSolos(7, plan.styleKit, ws, true).values())).toEqual(new Set(['turn']));
  });
  it('finite poses; always whole; the last shot is fully lit', () => {
    for (const kind of SOLO_KINDS) for (let shot = 0; shot < 5; shot++) for (const shotT of [0, 0.5, 1]) {
      const p = soloPose(kind, 99, { progress: (shot + shotT) / 5, shot, shotT, last: shot === 4, t: 3 });
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
      if (shot === 4) { expect(p.size).toBeLessThan(0.9); if (shotT === 1) expect(p.light).toBe(1); }
    }
  });
  it('no words in the gaps unless asked for', () => {
    const w = [{ key: 3, start: 20, end: 30, intro: false }] as never;
    const o = { emblem: true, title: true, words: true };
    expect(chooseMoments(plan, w, o).map((m) => m.kind)).toEqual(['emblem']);
    expect(chooseMoments(plan, w, { ...o, force: 'words' }).map((m) => m.kind)).toEqual(['words']);
    expect(plan.intertitles).toBeUndefined();
  });
});

describe('closing poster', () => {
  const inside = outline(buildSolid('heart'));
  const words = posterWords(plan, 700).map((w) => ({ ...w, width: w.text.length * 0.55 }));
  it('every word of the song is in it, inside the shape, none on another', () => {
    const out = setPoster(words, inside);
    expect(out.length).toBeGreaterThanOrEqual(words.length);
    const rows = new Map<number, typeof out>();
    for (const w of out) { expect(inside(w.x + 0.01, w.y + 0.3 * w.size)).toBe(true); rows.set(w.y, [...(rows.get(w.y) ?? []), w]); }
    for (const row of rows.values()) for (let i = 1; i < row.length; i++) expect(row[i].x).toBeGreaterThan(row[i - 1].x + row[i - 1].text.length * 0.55 * row[i - 1].size - 1e-6);
  });
  it('needs an outro', () => {
    const w = finaleWindow(plan)!;
    expect(w.written).toBeLessThan(w.end);
    const last = plan.lyrics.lines[plan.lyrics.lines.length - 1];
    const short = { ...plan, lyrics: { ...plan.lyrics, lines: plan.lyrics.lines.map((l) => (l === last ? { ...l, end: l.words[l.words.length - 1].end + 1 } : l)) } };
    expect(finaleWindow(short)).toBeNull();
  });
});

describe('shots', () => {
  it('two static neighbours never share a wide or a close; oner and calm never cut', () => {
    const sp = shotPlan(plan, 'hype');
    const list = plan.lines.filter((l) => l.cameraMode === 'static' && !l.transitionIn).map((l) => ({ i: l.lineIndex, s: sp.get(l.lineIndex)! }));
    for (let k = 1; k < list.length; k++) if (list[k].i === list[k - 1].i + 1 && list[k].s.size !== 'medium' && plan.lines[list[k].i].blockIndex === plan.lines[list[k - 1].i].blockIndex) expect(list[k].s.size).not.toBe(list[k - 1].s.size);
    expect([...sp.values()].some((s) => s.cut)).toBe(true);
    for (const s of [...shotPlan(plan, 'oner').values(), ...shotPlan(plan, 'hype', true).values()]) expect(s.cut || s.cutIn).toBe(false);
  });
});

describe('separateWords', () => {
  const w = (index: number, emWidth: number, ink: [number, number] = [0, 0.7]) => ({ index, text: 'x', isHero: false, emWidth, ink, inkX: [0, emWidth] as [number, number] });
  const input = (words: ReturnType<typeof w>[]) => ({ words, heroIndex: 0, viewport: { width: 1778, height: 1000 }, font: { capHeight: 0.7, ascender: 0.9, descender: -0.2, space: 0.25 }, intensity: 0.5, section: 'verse', seed: 1, cameraMode: 'static' }) as unknown as LayoutInput;
  const at = (x: number, y: number, rotation = 0) => ({ x, y, fontSize: 100, rotation, anchor: { x: 0, y: 0 } });
  it('leaves a clean layout alone', () => { const r = { words: [at(0, 0), at(300, 0)] } as LayoutResult; expect(separateWords(r, input([w(0, 2), w(1, 2)]))).toBe(r); });
  it('pushes a row clear of a deep script tail', () => {
    const out = separateWords({ words: [at(0, 100), at(0, 10)] } as LayoutResult, input([w(0, 2, [-0.5, 0.7]), w(1, 2)])).words;
    expect(out[0].y - 50).toBeGreaterThan(out[1].y + 70);
  });
  it('words at different angles are pushed apart', () => {
    const out = separateWords({ words: [at(0, 0), at(60, 20, 0.3)] } as LayoutResult, input([w(0, 2), w(1, 2)])).words;
    expect(Math.hypot(out[1].x - out[0].x, out[1].y - out[0].y)).toBeGreaterThan(70);
  });
});
