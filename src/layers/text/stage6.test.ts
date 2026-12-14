// Stage 6A: typography (fonts + type systems) and the 24-entrance library. Pure, no WebGL.
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../plan/PlanBuilder';
import { rng, songSeed } from '../../plan/seed';
import { STYLE_FAMILIES, styleKitFor, type StyleKit } from '../../plan/styleKit';
import { SONG, makeLyrics } from '../../plan/testHelpers';
import {
  REF_FONT_SIZE, getEntrance, getEntranceMeta, listEntrances, resetPose, restPose,
  type EchoTarget, type EntranceParams, type GlyphTarget, type Pose, type Rect, type WordTarget,
} from './entrances';
import { GLITCH_SEC } from './entrances/glitchIn';
import { FONTS, setFontCoverage, type FontEntry } from './fonts';
import { listLayouts } from './layouts';
import {
  ASCENT_LIMIT, DETAIL_WORDS, TYPE_SYSTEMS, chooseTypeSystem, hookWords, layoutMetrics, resolveSystem, roleOf, roleSizeFactor,
  systemFonts, visualHeight, wordRole, type TypeSystem,
} from './typeSystem';

// the shipped files, by path (keys only) and the licence texts
const FONT_FILES = new Set(Object.keys(import.meta.glob('../../../public/fonts/*.{ttf,otf}')).map((k) => k.replace('../../../public', '')));
const LICENSES = import.meta.glob('../../../public/fonts/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

// ---- fonts --------------------------------------------------------------------------------

describe('fonts.json', () => {
  it('has ≥ 20 faces, unique ids, every file and its OFL / Apache licence shipped in public/fonts', () => {
    expect(FONTS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(FONTS.map((f) => f.id)).size).toBe(FONTS.length);
    for (const f of FONTS) {
      expect(f.url, f.id).toMatch(/^\/fonts\/.+\.(ttf|otf)$/);
      expect(FONT_FILES.has(f.url), f.url).toBe(true);
      expect(['OFL-1.1', 'Apache-2.0']).toContain(f.license);
      expect(f.licenseFile, f.id).toBeTruthy();
      const lic = LICENSES[`../../../public${f.licenseFile}`] ?? '';
      expect(lic, f.licenseFile).toMatch(f.license === 'OFL-1.1' ? /SIL OPEN FONT LICENSE/i : /Apache License\s+Version 2\.0/i);
      if (f.optical !== undefined) { expect(f.optical, f.id).toBeGreaterThanOrEqual(0.9); expect(f.optical, f.id).toBeLessThanOrEqual(1.2); }
      expect(f.families?.length, f.id).toBeGreaterThan(0);
      for (const fam of f.families!) expect(STYLE_FAMILIES).toContain(fam);
      expect(f.roles?.length, f.id).toBeGreaterThan(0);
    }
    // nothing shipped that no entry uses (files and licence texts)
    const refs = new Set(FONTS.flatMap((f) => [f.url, f.licenseFile!]));
    for (const k of [...FONT_FILES, ...Object.keys(LICENSES).map((x) => x.replace('../../../public', ''))]) expect(refs.has(k), k).toBe(true);
    // the type-wall scene takes the first condensed face; it must stay Anton
    expect(FONTS.find((f) => f.tags.includes('condensed'))?.id).toBe('anton');
  });
});

describe('type systems (approved pairings)', () => {
  it('only reference existing faces, in roles those faces are approved for', () => {
    expect(new Set(TYPE_SYSTEMS.map((s) => s.id)).size).toBe(TYPE_SYSTEMS.length);
    for (const spec of TYPE_SYSTEMS) {
      const sys = resolveSystem(spec);
      expect(sys, spec.id).not.toBeNull();
      for (const role of ['primary', 'accent', 'detail'] as const) {
        const r = sys![role];
        if (!r) continue;
        expect(r.font.roles, `${spec.id} ${role} ${r.font.id}`).toContain(role);
      }
      expect(spec.families.length).toBeGreaterThan(0);
      if (spec.accent) expect(spec.accentUse).not.toBe('none');
      // a pairing pairs two different faces (a roman + its italic counts as two)
      if (sys!.accent) expect(sys!.accent.font.id).not.toBe(sys!.primary.font.id);
    }
  });

  it('cover every style family with at least two systems, some of them single-face', () => {
    for (const fam of STYLE_FAMILIES) {
      expect(TYPE_SYSTEMS.filter((s) => s.families.includes(fam)).length, fam).toBeGreaterThanOrEqual(2);
    }
    expect(TYPE_SYSTEMS.some((s) => !s.accent && !s.detail)).toBe(true);
    // every shipped face is used by some system
    const used = new Set(TYPE_SYSTEMS.flatMap((s) => [s.primary.font, s.accent?.font, s.detail?.font]));
    for (const f of FONTS) expect(used.has(f.id), f.id).toBe(true);
  });

  const kitOf = (genre: string, lines = SONG.map((text) => ({ text }))) => styleKitFor({ genre, lines, seed: 1 });

  it('the choice is deterministic and leans towards the kit', () => {
    const metal = kitOf('Metal');
    const ambient = kitOf('Ambient');
    const pick = (kit: StyleKit, s: number) => chooseTypeSystem({ lyricsText: 'we are burning', kit, random: rng(s) }).system;
    expect(pick(metal, 7).id).toBe(pick(metal, 7).id);
    const share = (kit: StyleKit, fam: string) => {
      let n = 0;
      for (let s = 0; s < 300; s++) {
        const id = pick(kit, s).id;
        if (TYPE_SYSTEMS.find((x) => x.id === id)!.families.includes(fam as never)) n++;
      }
      return n / 300;
    };
    expect(share(metal, 'raw')).toBeGreaterThan(0.5);
    expect(share(metal, 'raw')).toBeGreaterThan(share(ambient, 'raw') * 2);
    expect(share(ambient, 'dreamy')).toBeGreaterThan(share(metal, 'dreamy') * 2);
    // never a monoculture: a kit still sees several systems
    const ids = new Set(Array.from({ length: 300 }, (_, s) => pick(metal, s).id));
    expect(ids.size).toBeGreaterThanOrEqual(4);
  });

  it('respects the cmap lock for every face of a pairing, falling back to another pairing / a single face', () => {
    // pretend the accent faces with Turkish gaps cannot draw ş
    const lacking = new Set(['mr-dafoe', 'instrument-serif-italic']);
    setFontCoverage({ supports: (f: FontEntry, text: string) => !(lacking.has(f.id) && /ş/i.test(text)) });
    try {
      for (let s = 0; s < 100; s++) {
        const { system } = chooseTypeSystem({ lyricsText: 'güneş', kit: kitOf('Synthwave'), random: rng(s) });
        for (const f of systemFonts(system)) expect(lacking.has(f.id), `${system.id}`).toBe(false);
      }
      // a forced accent that is locked is refused (with a warning), the rest stays
      const r = chooseTypeSystem({ lyricsText: 'güneş', kit: null, random: rng(1), forcedAccent: 'mr-dafoe' });
      expect(r.warnings.join()).toMatch(/mr-dafoe/);
      expect(r.system.accent?.font.id).not.toBe('mr-dafoe');
      // everything locked → a single face with a warning
      setFontCoverage({ supports: () => false });
      const all = chooseTypeSystem({ lyricsText: '夜', kit: null, random: rng(1) });
      expect(all.system.accent).toBeNull();
      expect(all.warnings.length).toBeGreaterThan(0);
    } finally {
      setFontCoverage(null);
    }
  });

  it('&font= forces the primary (an approved pairing with it when one exists), &accent= the accent', () => {
    const a = chooseTypeSystem({ lyricsText: 'x', kit: null, random: rng(3), forcedPrimary: 'league-gothic' }).system;
    expect(a.primary.font.id).toBe('league-gothic');
    expect(['instrument-serif-italic', 'ultra', 'syne']).toContain(a.accent?.font.id); // an approved pairing
    const b = chooseTypeSystem({ lyricsText: 'x', kit: null, random: rng(3), forcedPrimary: 'big-shoulders-stencil', forcedAccent: 'playfair-italic' }).system;
    expect(b.primary.font.id).toBe('big-shoulders-stencil');
    expect(b.accent?.font.id).toBe('playfair-italic');
    expect(b.accent?.transform).toBe('lowercase'); // italic serif under caps
    expect(b.accentUse).not.toBe('none');
  });
});

describe('which word gets which face', () => {
  const sys = (id: string) => resolveSystem(TYPE_SYSTEMS.find((s) => s.id === id)!)!;
  const w = (over: Partial<Parameters<typeof wordRole>[1]> = {}) => ({
    isHero: false, text: 'night', section: 'verse' as const, wordCount: 5, isConcept: false, isHook: false, ...over,
  });

  it('accent only ever on the hero, per the system policy; detail on connectors of longer lines', () => {
    const noir = sys('poster-noir'); // hero
    expect(wordRole(noir, w({ isHero: true }))).toBe('accent');
    expect(wordRole(noir, w())).toBe('primary');
    const title = sys('title-card'); // chorus + detail
    expect(wordRole(title, w({ isHero: true }))).toBe('primary');
    expect(wordRole(title, w({ isHero: true, section: 'chorus' }))).toBe('accent');
    expect(wordRole(title, w({ text: 'the' }))).toBe('detail');
    expect(wordRole(title, w({ text: 'The,' }))).toBe('detail');
    expect(wordRole(title, w({ text: 'the', wordCount: 2 }))).toBe('primary');
    expect(wordRole(title, w({ text: 'I' }))).toBe('primary'); // pronouns carry the line
    expect(wordRole(title, w({ text: 'the', isHero: true }))).toBe('primary');
    const pop = sys('pop-round'); // sparse
    expect(wordRole(pop, w({ isHero: true, section: 'chorus' }))).toBe('primary');
    expect(wordRole(pop, w({ isHero: true, section: 'chorus', isHook: true }))).toBe('accent');
    expect(wordRole(pop, w({ isHero: true, section: 'verse', isHook: true }))).toBe('primary');
    expect(DETAIL_WORDS.has('you')).toBe(false);
  });

  it('a repeated chorus line gets the same faces every time', () => {
    const lyrics = makeLyrics(SONG);
    const plan = buildPlan({ lyrics, seed: 9, registry: { entrances: listEntrances(), layouts: listLayouts() } });
    const hooks = hookWords(lyrics.lines);
    expect(hooks.has('burning')).toBe(true);
    const s = sys('pop-round');
    const faces = (i: number) => lyrics.lines[i].words.map((word, j) => wordRole(s, {
      isHero: j === plan.lines[i].heroWordIndex, text: word.text, section: plan.lines[i].section,
      wordCount: lyrics.lines[i].words.length, isConcept: j === plan.lines[i].conceptWordIndex, isHook: hooks.has(word.text.toLowerCase()),
    }));
    const byGroup = new Map<number, string>();
    plan.lines.forEach((pl, i) => {
      if (pl.section !== 'chorus') return;
      const f = JSON.stringify(faces(i));
      if (byGroup.has(pl.groupId)) expect(f).toBe(byGroup.get(pl.groupId));
      else byGroup.set(pl.groupId, f);
    });
    expect(byGroup.size).toBeGreaterThan(0);
  });
});

describe('optical normalisation of mixed faces', () => {
  const caps = { ascender: 0.95, descender: -0.25, capHeight: 0.72, xHeight: 0.52, space: 0.25 };
  const script = { ascender: 1.1, descender: -0.4, capHeight: 0.64, xHeight: 0.3, space: 0.25 };
  const serif = { ascender: 0.9, descender: -0.25, capHeight: 0.66, xHeight: 0.42, space: 0.25 };

  it('accent words read as tall as the primary: caps by cap height, lower case by x-height', () => {
    const s = resolveSystem(TYPE_SYSTEMS.find((x) => x.id === 'poster-noir')!)!; // caps + lowercase italic
    expect(roleSizeFactor(s.primary, caps, s.primary, caps)).toBe(1);
    const k = roleSizeFactor(s.primary, caps, s.accent!, serif);
    expect(k).toBeGreaterThan(1);
    // the lower case word's x-height ends up at X_TO_CAP of the caps (cap height match is the floor)
    expect(visualHeight(serif, 'lowercase') * k).toBeCloseTo(caps.capHeight * (s.accent!.font.optical ?? 1), 6);
    // a tiny-x-height script with tall ascenders: its ascenders may not rise more than
    // ASCENT_LIMIT above the primary's caps (the layout sets rows around those)
    const ks = roleSizeFactor(s.primary, caps, { ...s.accent!, font: { ...s.accent!.font, optical: 1 } }, { ...script, ascent: 0.8 });
    expect(ks).toBeLessThan(caps.capHeight / (0.72 * script.capHeight));
    expect(0.8 * ks).toBeCloseTo(ASCENT_LIMIT * caps.capHeight, 6);
    // detail words are small
    const t = resolveSystem(TYPE_SYSTEMS.find((x) => x.id === 'title-card')!)!;
    expect(roleSizeFactor(t.primary, caps, t.detail!, caps)).toBeLessThan(0.7);
    // the layout sees the primary's metrics with the anchor height = its visual height
    expect(layoutMetrics(t.primary, caps).capHeight).toBe(caps.capHeight);
    expect(roleOf(t, 'accent')).toBe(t.accent);
    expect(roleOf({ ...t, accent: null } as TypeSystem, 'accent')).toBe(t.primary);
  });
});

// ---- entrances ------------------------------------------------------------------------------

function target(glyphCount: number, copies: number): WordTarget {
  const glyphs: GlyphTarget[] | null = glyphCount
    ? Array.from({ length: glyphCount }, (_, index) => ({
      index, char: 'WORD'[index % 4], pose: restPose(), bounds: [-150 + index * 75, -20, -75 + index * 75, 110] as Rect,
      text: { text: 'WORD'[index % 4] } as never,
    }))
    : null;
  const cp: EchoTarget[] | null = copies ? Array.from({ length: copies }, (_, index) => ({ index, pose: restPose() })) : null;
  return {
    pose: restPose(), bounds: [-150, -20, 150, 110], width: 300, height: 130, em: REF_FONT_SIZE,
    text: 'WORD', isHero: true, index: 0, count: 3, glyphs, copies: cp, mesh: null as never, object: null as never,
  };
}
const params = (over: Partial<EntranceParams> = {}): EntranceParams => ({
  durationBeats: 0.5, durationSec: 0.3, intensity: 0.7, direction: 'up', easing: null, phase: 'in', seed: 11, ...over,
});
function run(id: string, progress: number, over: Partial<EntranceParams> = {}, glyphs = 4, copies = getEntranceMeta(id)?.copies ?? 0): WordTarget {
  const t = target(glyphs, copies);
  resetPose(t.pose);
  for (const g of t.glyphs ?? []) resetPose(g.pose);
  for (const c of t.copies ?? []) { resetPose(c.pose); c.pose.opacity = 0; }
  getEntrance(id)!.apply(t, progress, params(over));
  return t;
}
const poses = (t: WordTarget): Pose[] => [t.pose, ...(t.glyphs ?? []).map((g) => g.pose)];

describe('entrance library (24)', () => {
  const all = listEntrances();

  it('has 38 entrances (24 + Paket 11A), each with full meta and style families; every family has a choice', () => {
    expect(all.length).toBe(38);
    for (const { id, meta } of all) {
      expect(getEntranceMeta(id)?.label, id).toBeTruthy();
      expect(meta.bestFor.length, id).toBeGreaterThan(0);
      expect(meta.families?.length, id).toBeGreaterThan(0);
      expect(meta.directions?.length, id).toBeGreaterThan(0);
    }
    for (const fam of STYLE_FAMILIES) {
      expect(all.filter((e) => e.meta.families?.includes(fam)).length, fam).toBeGreaterThanOrEqual(4);
    }
    // the budget still has a non-big hero entrance and several big ones
    expect(all.filter((e) => e.meta.isBig).map((e) => e.id).sort()).toEqual(['from-behind-camera', 'spin-in']);
    expect(all.filter((e) => e.meta.isBig).every((e) => e.meta.role === 'hero')).toBe(true);
  });

  it('every entrance (in and out, every direction) ends exactly at the rest pose with no clip anywhere', () => {
    for (const { id, meta } of all) {
      for (const phase of ['in', 'out'] as const) {
        for (const direction of meta.directions ?? ['up']) {
          const t = run(id, 1, { phase, direction });
          const norm = (p: Pose) => ({ ...p, x: p.x + 0, y: p.y + 0, z: p.z + 0, rotX: p.rotX + 0, rotY: p.rotY + 0, rotZ: p.rotZ + 0 });
          expect(norm(t.pose), `${id} ${phase} ${direction}`).toEqual(restPose());
          for (const g of t.glyphs!) expect(norm(g.pose), `${id} glyph`).toEqual(restPose());
          // copies are invisible at rest (the real word is drawn)
          for (const c of t.copies ?? []) expect(c.pose.opacity, `${id} copy`).toBe(0);
          // scramble puts every real letter back
          for (const g of t.glyphs!) expect((g.text as unknown as { text: string }).text).toBe(g.char);
        }
      }
    }
  });

  it('every entrance is hidden at progress 0 (in and out) and pure in between', () => {
    for (const { id } of all) {
      for (const phase of ['in', 'out'] as const) {
        for (const glyphs of [0, 4]) {
          const t = run(id, 0, { phase }, glyphs);
          const wordHidden = t.pose.opacity === 0 || (t.pose.clip !== null && id === 'mask-up');
          const glyphsHidden = !!t.glyphs && t.glyphs.every((g) => g.pose.opacity === 0);
          const copiesHidden = (t.copies ?? []).every((c) => c.pose.opacity === 0);
          expect((wordHidden || glyphsHidden) && copiesHidden, `${id} ${phase} glyphs=${glyphs}`).toBe(true);
        }
        for (const p of [0.13, 0.5, 0.91]) {
          expect(run(id, p, { phase })).toEqual(run(id, p, { phase }));
        }
      }
    }
  });

  it('a mask only ever bounds one axis — the other stays open beyond the word (no cropping)', () => {
    const b: Rect = [-150, -20, 150, 110];
    const em = REF_FONT_SIZE;
    const openOneAxis = (c: Rect) => (c[0] <= b[0] - em && c[2] >= b[2] + em) || (c[1] <= b[1] - em && c[3] >= b[3] + em);
    for (const { id, meta } of all) {
      for (const direction of meta.directions ?? ['up']) {
        for (const p of [0.05, 0.3, 0.6, 0.95]) {
          const t = run(id, p, { direction });
          const clips = [t.pose.clip, ...(t.glyphs ?? []).map((g) => g.pose.clip), ...(t.copies ?? []).map((c) => c.pose.clip)];
          for (const c of clips) if (c) expect(openOneAxis(c), `${id} ${direction} ${p}`).toBe(true);
        }
      }
    }
  });

  it('entrances ease out: most of the way there by 60 % (exits then ease in automatically)', () => {
    const offset = (t: WordTarget) => poses(t).reduce((s, p) => s + Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z) * 0.2
      + 100 * (Math.abs(p.rotX) + Math.abs(p.rotY) + Math.abs(p.rotZ)) + 100 * Math.abs(p.scaleX - 1) + 100 * (1 - p.opacity) + p.blur, 0);
    for (const { id } of all) {
      // stepped / linear by design, or drawn by copies (slice-in hides the word itself)
      if (['typewriter', 'scramble', 'random-letters', 'glitch-in', 'slice-in', 'quick-cut-in', 'cut-on'].includes(id)) continue;
      const start = offset(run(id, 0.02));
      if (start === 0) continue; // pure masks (split-center, sweep-reveal): covered by the mask test
      const late = offset(run(id, 0.6));
      expect(late, id).toBeLessThan(start * 0.5);
    }
  });

  it('glitch chaos is limited to the first ~150 ms', () => {
    const t = run('glitch-in', (GLITCH_SEC + 0.05) / 1, { durationSec: 1 });
    for (const g of t.glyphs!) {
      expect(g.pose.opacity).toBe(1);
      expect(g.pose.whiten).toBe(0);
    }
  });

  it('typewriter strikes letters in reading order; backspaces on exit', () => {
    const t = run('typewriter', 0.5);
    expect(t.glyphs!.map((g) => g.pose.opacity > 0)).toEqual([true, true, false, false]);
    const o = run('typewriter', 0.6, { phase: 'out' });
    expect(o.glyphs![3].pose.opacity).toBe(0);
  });

  it('scramble shows only the word\'s own letters and locks left to right', () => {
    const t = run('scramble', 0.75);
    const chars = t.glyphs!.map((g) => (g.text as unknown as { text: string }).text);
    for (const c of chars) expect('WORD').toContain(c);
    expect(chars[0]).toBe('W');
  });

  it('slice-in draws the word as strips (the word itself hidden) until it lands', () => {
    const t = run('slice-in', 0.4);
    expect(t.pose.opacity).toBe(0);
    expect(t.copies!.length).toBe(getEntranceMeta('slice-in')!.copies);
    expect(t.copies!.every((c) => c.pose.clip !== null)).toBe(true);
    // without copies it degrades to a plain slide
    const plain = run('slice-in', 0.4, {}, 0, 0);
    expect(plain.pose.opacity).toBeGreaterThan(0);
  });

  it('outline-fill starts as a contour and fills in', () => {
    expect(run('outline-fill', 0.2).pose.stroke).toBe(1);
    expect(run('outline-fill', 0.9).pose.stroke).toBeLessThan(0.3);
  });
});

describe('style kit drives the entrance choice', () => {
  const lyrics = makeLyrics(SONG);
  const reg = { entrances: listEntrances(), layouts: listLayouts() };
  const famShare = (genre: string, fam: string) => {
    let hit = 0;
    let n = 0;
    for (let s = 0; s < 12; s++) {
      const plan = buildPlan({ lyrics, seed: songSeed('artist', `song ${s}`), registry: reg, genre });
      for (const l of plan.lines) {
        for (const id of [l.entrance.id, l.heroEntrance.id]) {
          n++;
          if (getEntranceMeta(id)?.families?.includes(fam as never)) hit++;
        }
      }
    }
    return hit / n;
  };

  it('is deterministic', () => {
    const a = buildPlan({ lyrics, seed: 42, registry: reg, genre: 'Rock' });
    const b = buildPlan({ lyrics, seed: 42, registry: reg, genre: 'Rock' });
    expect(a).toEqual(b);
  });

  it('leans towards the kit families', () => {
    expect(famShare('Ambient', 'dreamy')).toBeGreaterThan(famShare('Metal', 'dreamy') * 1.4);
    expect(famShare('Metal', 'raw')).toBeGreaterThan(famShare('Ambient', 'raw') * 1.2);
  });
});
