// Package 6A, layer side: the style profile's pools (scene, look, type system, polarity, palette),
// live re-selection after the mood lock, and the comfort text size (never cropping).
import { describe, expect, it } from 'vitest';
import type { SongMood } from '../core/types';
import { rng } from '../plan/seed';
import { SCENE_CROSSFADE_SEC, SceneTimeline } from './background/sceneState';
import { selectScene } from './background/selectScene';
import { PaletteTimeline } from './background/paletteState';
import { selectLook } from './postfx/selectLook';
import { LookTimeline } from './postfx/lookState';
import { LOOK_IDS } from './postfx/looks';
import { PAPER_SCENES, profilePolarity } from './shared/polarity';
import { chooseTypeSystem } from './text/typeSystem';
import { getLayout, listLayouts } from './text/layouts';
import type { LayoutInput } from './text/layouts/types';
import { scaleLayout } from './text/layouts/scale';
import { SCENE_IDS } from './background/scenes';
import { easeCalm } from '../stage/comfort';
import { ownPalette } from './shared/songColor';

const mood = (over: Partial<SongMood> = {}): SongMood => ({
  energy: 0.5, valence: 0, tempo: 110, mode: null, genres: [], motifs: [], confidence: 0.9, locked: true, ...over,
});
const moods = [
  mood(), mood({ energy: 0.9, valence: 0.6 }), mood({ energy: 0.2, valence: -0.6 }), mood({ energy: 0.8, valence: -0.7, genres: ['metal'] }),
  mood({ energy: 0.35, genres: ['folk'] }), mood({ energy: 0.7, genres: ['electronic'] }),
];

describe('scene pool', () => {
  it('picks inside the pool (seed + mood still choose), single item = that item', () => {
    const pool = ['riso', 'halftone', 'dither'] as const;
    for (const [i, m] of moods.entries()) {
      expect(pool).toContain(selectScene(m, i * 31, { pool: [...pool] }).id);
      expect(selectScene(m, i, { pool: ['op-art'] }).id).toBe('op-art');
    }
    // more than one pool member wins somewhere (a pool is not a lock)
    const won = new Set(moods.flatMap((m, i) => [1, 2, 3].map((s) => selectScene(m, s * 97 + i, { pool: [...pool] }).id)));
    expect(won.size).toBeGreaterThan(1);
  });

  it('auto / no pool is unchanged, unusable pool falls back', () => {
    for (const m of moods) expect(selectScene(m, 5, { pool: null }).id).toBe(selectScene(m, 5).id);
    expect(SCENE_IDS).toContain(selectScene(mood(), 5, { pool: [] }).id);
  });

  it('after the lock a pool change crossfades from the scene on screen (wall clock, also paused)', () => {
    const tl = new SceneTimeline();
    tl.reset(42);
    const locked = tl.update(10, mood({ energy: 0.9, valence: 0.7 }), false, 100);
    const first = locked.choice!.id;
    tl.update(12, mood(), false, 102); // lock fade done (song time)
    const target = first === 'riso' ? 'dither' : 'riso';
    tl.setProfile([target], 12);
    expect(tl.update(12, mood(), false, 102.1).from?.id).toBe(first); // the fade starts at the next frame
    const a = tl.update(12, mood(), false, 102.1 + SCENE_CROSSFADE_SEC / 2); // paused: song time frozen
    expect(a.choice!.id).toBe(target);
    expect(a.from?.id).toBe(first);
    expect(a.fade).toBeGreaterThan(0);
    expect(a.fade).toBeLessThan(1);
    const b = tl.update(12, mood(), false, 102 + SCENE_CROSSFADE_SEC * 2);
    expect(b.fade).toBe(1);
    expect(b.from).toBeNull();
  });
});

describe('look pool', () => {
  it('picks inside the pool, single item = that item, unusable pool falls back', () => {
    for (const [i, m] of moods.entries()) {
      expect(['vhs', 'kagit']).toContain(selectLook(m, i, undefined, null, 'dark', ['vhs', 'kagit']).id);
      expect(selectLook(m, i, undefined, null, 'dark', ['temiz']).id).toBe('temiz');
      expect(selectLook(m, i, undefined, null, 'dark', null).id).toBe(selectLook(m, i).id);
      expect(LOOK_IDS).toContain(selectLook(m, i, undefined, null, 'dark', ['nope']).id);
    }
  });

  it('a pool change after the lock crossfades to a look of the pool', () => {
    const tl = new LookTimeline();
    tl.reset(3);
    tl.update(5, mood({ genres: ['rock'], energy: 0.8 }), false, 50);
    tl.update(6, mood(), false, 60);
    tl.setProfile(['temiz'], 'dark');
    const f = tl.update(6, mood(), false, 60.3);
    expect(f.id).toBe('temiz');
    expect(f.fade).toBeLessThan(1);
    expect(tl.update(6, mood(), false, 63).fade).toBe(1);
  });

  it('a pool change during the lock fade (paused) never falls back to neutral afterwards', () => {
    const tl = new LookTimeline();
    tl.reset(3);
    tl.update(5, mood({ genres: ['rock'], energy: 0.8 }), false, 50);
    tl.update(5.3, mood(), false, 50.3);
    tl.setProfile(['temiz'], 'dark');
    tl.update(5.3, mood(), false, 50.9);
    const after = tl.update(5.3, mood(), false, 53);
    expect(after.id).toBe('temiz');
    expect(after.fade).toBe(1);
  });
});

describe('type system pool', () => {
  it('chooses inside the pool and falls back to all with a warning', () => {
    for (let s = 0; s < 20; s++) {
      const r = chooseTypeSystem({ lyricsText: 'we are burning', kit: null, random: rng(s), pool: ['a24', 'poster-noir'] });
      expect(['a24', 'poster-noir']).toContain(r.system.id);
      expect(chooseTypeSystem({ lyricsText: 'we are burning', kit: null, random: rng(s), pool: ['a24'] }).system.id).toBe('a24');
    }
    const bad = chooseTypeSystem({ lyricsText: 'we are burning', kit: null, random: rng(1), pool: ['no-such-system'] });
    expect(bad.warnings.join()).toMatch(/style profile/);
    // auto = unchanged stream
    expect(chooseTypeSystem({ lyricsText: 'x', kit: null, random: rng(9), pool: null }).system.id)
      .toBe(chooseTypeSystem({ lyricsText: 'x', kit: null, random: rng(9) }).system.id);
  });
});

describe('polarity + palette from the profile', () => {
  it('light needs a paper scene in the pool; dark is dark; auto stays the song\'s decision', () => {
    expect(profilePolarity('light', null)).toBe('light');
    expect(profilePolarity('light', ['riso'])).toBe('light');
    expect(profilePolarity('light', ['starfield'])).toBe('dark');
    expect(profilePolarity('dark', null)).toBe('dark');
    expect(profilePolarity('auto', null)).toBeUndefined();
    expect(PAPER_SCENES.has('riso')).toBe(true);
  });

  it('fixed colours replace the cover like &palette=', () => {
    const p = new PaletteTimeline();
    p.reset(1, 0);
    p.setArtwork(null, 0);
    expect(p.source).toBe('fallback');
    p.setProfileColors(['ff3366', '1a1a2e'], 10);
    expect(p.source).toBe('override');
    p.setProfileColors(null, 20);
    expect(p.source).toBe('fallback');
    // the debug override wins
    const q = new PaletteTimeline('fallback');
    q.reset(1, 0);
    q.setProfileColors(['ff3366'], 10);
    expect(q.source).toBe('fallback');
  });
});

describe('comfort', () => {
  it('calm eases in and out (no pop)', () => {
    let c = 0;
    const steps: number[] = [];
    for (let i = 0; i < 60; i++) { c = easeCalm(c, true, 1 / 60); steps.push(c); }
    for (let i = 1; i < steps.length; i++) expect(steps[i] - steps[i - 1]).toBeLessThan(0.1);
    expect(c).toBeGreaterThan(0.9);
  });
});

describe('text size (comfort) on layouts', () => {
  const font = { ascender: 1.1, descender: -0.25, capHeight: 0.72, xHeight: 0.5, space: 0.26 };
  const input = (texts: string[], heroIndex: number, width = 1778): LayoutInput => ({
    words: texts.map((text, index) => ({ index, text, isHero: index === heroIndex, emWidth: 0.45 * text.length })),
    heroIndex, viewport: { width, height: 1000 }, font, intensity: 0.8, section: 'chorus', seed: 7,
  });
  const cases = [
    input(['WE', 'ARE', 'BURNING', 'THROUGH', 'THE', 'NIGHT'], 2),
    input(['BURNING'], 0),
    input(['HOLD', 'ON', 'TO', 'ME'], 1, 760),
  ];

  it('1 is identity; 0.8 shrinks; 1.3 never pushes a static word off screen', () => {
    for (const { id } of listLayouts()) {
      for (const inp of cases) {
        const res = getLayout(id)!.place(inp);
        expect(scaleLayout(res, inp, 1)).toBe(res);
        const small = scaleLayout(res, inp, 0.8);
        small.words.forEach((p, i) => expect(p.fontSize).toBeCloseTo(res.words[i].fontSize * 0.8));
        const big = scaleLayout(res, inp, 1.3);
        big.words.forEach((p, i) => {
          expect(p.fontSize).toBeGreaterThanOrEqual(res.words[i].fontSize - 1e-9);
          const w = inp.words[i].emWidth * p.fontSize;
          const ax = p.anchor?.x ?? 0.5;
          const r = p.rotation ?? 0;
          for (const t of [-ax, 1 - ax]) {
            const x = p.x + t * w * Math.cos(r);
            const y = p.y + t * w * Math.sin(r);
            expect(Math.abs(x), id).toBeLessThanOrEqual(inp.viewport.width / 2 + 1e-6);
            expect(Math.abs(y), id).toBeLessThan(inp.viewport.height / 2);
          }
        });
      }
    }
  });
});

describe('profile set before the plan / before the lock', () => {
  it('a scene pool given before the track and the lock is used at the lock', () => {
    const tl = new SceneTimeline();
    tl.setProfile(['riso', 'halftone', 'cut-paper'], 0); // UI preview before anything plays
    tl.reset(99); // track change keeps the profile
    expect(tl.update(1, mood({ confidence: 0.3, locked: false }), false, 1).choice).toBeNull();
    for (const m of moods) {
      const t2 = new SceneTimeline();
      t2.setProfile(['riso', 'halftone', 'cut-paper'], 0);
      t2.reset(7);
      expect(['riso', 'halftone', 'cut-paper']).toContain(t2.update(12, m, false, 12).choice!.id);
    }
  });

  it('a look pool given before the lock is used at the lock', () => {
    const tl = new LookTimeline();
    tl.setProfile(['kagit'], 'dark');
    tl.reset(5);
    expect(tl.update(12, mood({ genres: ['rock'], energy: 0.8 }), false, 12).id).toBe('kagit');
  });
});

describe('view inset', () => {
  it('maps the full frame into the visible area, centred vertically', async () => {
    const { PerspectiveCamera, Vector3 } = await import('three');
    const { viewWindow, applyViewWindow } = await import('../stage/viewInset');
    const W = 1600; const H = 1000; const inset = 560;
    const cam = new PerspectiveCamera(40, W / H, 10, 10000);
    cam.position.set(0, 0, 500 / Math.tan((40 * Math.PI) / 360));
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    const hw = 500 * (W / H);
    const toPx = (x: number, y: number) => {
      const v = new Vector3(x, y, 0).project(cam);
      return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
    };
    expect(toPx(hw, 500)[0]).toBeCloseTo(W);
    applyViewWindow(cam, viewWindow(W, H, inset));
    const s = (W - inset) / W;
    const [x0, y0] = toPx(-hw, 500);
    const [x1, y1] = toPx(hw, -500);
    expect(x0).toBeCloseTo(0, 3);
    expect(x1).toBeCloseTo(W - inset, 3);
    expect(y0).toBeCloseTo(((1 - s) * H) / 2, 3);
    expect(y1).toBeCloseTo(H - ((1 - s) * H) / 2, 3);
    applyViewWindow(cam, viewWindow(W, H, 0));
    expect(cam.view?.enabled ?? false).toBe(false);
  });

  it('eases out over ~240 ms', async () => {
    const { InsetTween, VIEW_INSET_SEC } = await import('../stage/viewInset');
    const tw = new InsetTween();
    tw.set(400, 0);
    tw.step(VIEW_INSET_SEC / 2);
    expect(tw.value).toBeGreaterThan(200); // ease-out: past half at half time
    tw.step(VIEW_INSET_SEC);
    expect(tw.value).toBe(400);
  });
});

describe('a one-look pack shows from the first second', () => {
  it('scene and look do not wait for the mood; removing the pack gives the song its wait back', () => {
    const t = new SceneTimeline();
    t.setProfile(['op-art'], 0);
    t.reset(5);
    const f = t.update(0.1, null);
    expect(f.choice?.id).toBe('op-art');
    expect(f.fade).toBe(1);
    t.setProfile(['riso'], 1);
    expect(t.update(1, null).choice?.id).toBe('riso');
    t.setProfile(null, 2);
    expect(t.update(2, null).choice).toBeNull();
    const l = new LookTimeline();
    l.reset(5);
    l.setProfile(['vhs'], 'dark');
    expect(l.update(0.1, null).id).toBe('vhs');
    l.setProfile(null, 'dark');
    expect(l.update(0.2, null).id).toBe('neutral');
  });
  it("a pack's first colour is the ground, not a guess", () => {
    const p = ownPalette(['#1f78c8', '#ffcf33'])!;
    const [r, , b] = p.chorus.mid;
    expect(b).toBeGreaterThan(r * 1.5);
    expect(ownPalette(['nope'])).toBeNull();
  });
});
