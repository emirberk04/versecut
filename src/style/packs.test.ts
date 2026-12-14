import { describe, expect, it } from 'vitest';
import { PAPER_SCENES } from '../layers/shared/polarity';
import packInk from './packInk.json';
import { BUILT_IN_PACKS, packArt, packGroup, THEME_GROUPS } from './packs';
import {
  CAMERA_IDS, catalog, CUSTOMIZE_GROUPS, DECOR_LEVELS, FIELD_COPY, FIELD_OPTIONS, fontFace, FONT_FACES, LOOK_ITEMS, MOTION_LEVELS, POLARITIES,
  SCENE_ITEMS, TYPE_SYSTEMS, type CustomizeFieldId,
} from './catalog';
import { AUTO_PROFILE } from './profile';
import { translate } from '../ui/i18n';
import { SCENE_IDS } from '../layers/background/scenes';
import { LOOK_IDS } from '../layers/postfx/looks';
import { STYLE_FAMILIES } from '../plan/styleKit';
import fontsData from '../data/fonts.json';

const systemIds = new Set((fontsData as { systems: { id: string }[] }).systems.map((s) => s.id));
const sceneIds = new Set<string>(SCENE_IDS);
const lookIds = new Set<string>(LOOK_IDS.filter((l) => l !== 'neutral'));
const cameraIds = new Set<string>(CAMERA_IDS);

// the files themselves, without Node types: Vite lists them
const pictures = new Set(Object.keys(import.meta.glob('/public/previews/*.webp')).map((f) => f.replace(/^.*\/|\.webp$/g, '')));

describe('catalog', () => {
  it('mirrors the engine registries', () => {
    expect(TYPE_SYSTEMS.map((s) => s.id).sort()).toEqual([...systemIds].sort());
    expect(SCENE_ITEMS.map((s) => s.id).sort()).toEqual([...SCENE_IDS].sort());
    expect(LOOK_ITEMS.map((s) => s.id).sort()).toEqual([...lookIds].sort());
    expect(catalog.families.map((f) => f.id)).toEqual([...STYLE_FAMILIES]);
  });
  it('every item has EN + TR names and descriptions', () => {
    for (const list of Object.values(catalog)) {
      for (const it of list) {
        expect(it.name.en.length, it.id).toBeGreaterThan(0);
        expect(it.name.tr.length, it.id).toBeGreaterThan(0);
        expect(it.desc.en.length, it.id).toBeGreaterThan(0);
        expect(it.desc.tr.length, it.id).toBeGreaterThan(0);
      }
    }
  });
  it('type systems reference real fonts', () => {
    for (const s of TYPE_SYSTEMS) {
      for (const slot of [s.primary, s.accent, s.detail]) if (slot) expect(fontFace(slot.font), `${s.id} ${slot.font}`).toBeTruthy();
    }
    expect(FONT_FACES.every((f) => f.url.startsWith('/fonts/'))).toBe(true);
  });
});

describe('customize copy', () => {
  const fields = Object.keys(AUTO_PROFILE) as CustomizeFieldId[];
  const filled = (x: { en: string; tr: string }, what: string) => {
    expect(x.en.trim().length, `${what} en`).toBeGreaterThan(0);
    expect(x.tr.trim().length, `${what} tr`).toBeGreaterThan(0);
  };
  it('every profile field has a title, an explanation and an Auto line in EN + TR', () => {
    for (const f of fields) {
      filled(FIELD_COPY[f].title, `${f} title`);
      filled(FIELD_COPY[f].desc, `${f} desc`);
      filled(FIELD_COPY[f].auto, `${f} auto`);
    }
  });
  it('every option id of every customize field has EN + TR name and description', () => {
    for (const f of fields) {
      const opts = FIELD_OPTIONS[f];
      expect(opts.length, f).toBeGreaterThan(0);
      for (const it of opts) {
        filled(it.name, `${f}:${it.id} name`);
        filled(it.desc, `${f}:${it.id} desc`);
        // descriptions are written for people, not engine ids or bare font lists
        expect(it.desc.en.includes(' + '), `${f}:${it.id}`).toBe(false);
      }
    }
  });
  it('options mirror the engine ids', () => {
    const ids = (f: CustomizeFieldId) => FIELD_OPTIONS[f].map((o) => o.id);
    expect(ids('kit')).toEqual([...STYLE_FAMILIES]);
    expect(ids('typeSystems').sort()).toEqual([...systemIds].sort());
    expect(ids('scenes').sort()).toEqual([...sceneIds].sort());
    expect(ids('looks').sort()).toEqual([...lookIds].sort());
    expect(ids('camera').sort()).toEqual([...cameraIds].sort());
    expect(ids('motion')).toEqual([...MOTION_LEVELS]);
    expect(ids('decor')).toEqual([...DECOR_LEVELS]);
    expect(ids('polarity')).toEqual([...POLARITIES]);
    expect(ids('palette')).toEqual(['cover', 'custom']);
  });
  it('groups show every field exactly once, advanced last', () => {
    const shown = CUSTOMIZE_GROUPS.flatMap((g) => g.fields);
    expect([...shown].sort()).toEqual([...fields].sort());
    expect(new Set(shown).size).toBe(shown.length);
    expect(CUSTOMIZE_GROUPS.at(-1)?.id).toBe('advanced');
    for (const g of CUSTOMIZE_GROUPS) filled(g.title, g.id);
  });
  it('sheet strings exist in both languages', () => {
    for (const k of ['custom.intro', 'custom.poolHint', 'custom.poolCount', 'custom.autoTitle', 'custom.advancedHint']) {
      expect(translate('en', k), k).not.toBe(k);
      expect(translate('tr', k), k).not.toBe(translate('en', k));
    }
  });
});

describe('built-in packs', () => {
  it('a pack is one look: one scene, film, type and its own colours, with a real picture of it', () => {
    for (const p of BUILT_IN_PACKS) {
      if (p.id === 'auto') continue;
      for (const pool of [p.profile.scenes, p.profile.looks, p.profile.typeSystems]) expect(pool, p.id).toHaveLength(1);
      expect(Array.isArray(p.profile.palette), p.id).toBe(true);
      expect(['dark', 'light'], p.id).toContain(p.profile.polarity);
      if (p.profile.polarity === 'light') expect(PAPER_SCENES.has((p.profile.scenes as string[])[0]), p.id).toBe(true);
      expect(p.profile.typeSystems, p.id).toEqual([packArt(p).system]);
      expect(packInk, p.id).toHaveProperty(p.id);
      for (const f of [p.id, `${p.id}-card`]) expect(pictures.has(f), f).toBe(true);
    }
    for (const id of SCENE_IDS) expect(pictures.has(`scene-${id}`), id).toBe(true);
  });
  it('Auto first, then the six families, then signature packs', () => {
    expect(BUILT_IN_PACKS[0].id).toBe('auto');
    expect(BUILT_IN_PACKS[0].profile).toEqual({});
    expect(BUILT_IN_PACKS.slice(1, 7).map((p) => p.profile.kit)).toEqual([...STYLE_FAMILIES]);
    for (const g of THEME_GROUPS) {
      expect(BUILT_IN_PACKS.filter((p) => packGroup(p) === g).length, g).toBeGreaterThanOrEqual(5);
      for (const l of ['en', 'tr'] as const) expect(translate(l, `gallery.group.${g}`)).not.toBe(`gallery.group.${g}`);
    }
    // the menu and the gallery rely on groups being contiguous
    const runs = BUILT_IN_PACKS.map((p) => packGroup(p)).filter((g, i, a) => g !== a[i - 1]);
    expect(runs).toEqual(['auto', 'family', ...THEME_GROUPS]);
  });
  it('no two packs are the same recipe: scenes + look + type differ clearly', () => {
    const sig = BUILT_IN_PACKS.filter((p) => p.id !== 'auto');
    const set = (p: (typeof sig)[number]) => new Set([...(p.profile.scenes as string[]), ...(p.profile.looks as string[]), ...(p.profile.typeSystems as string[])]);
    for (const a of sig) for (const b of sig) {
      if (a.id >= b.id || a.id.startsWith('family-') || b.id.startsWith('family-')) continue;
      const A = set(a), B = set(b);
      const same = [...A].filter((x) => B.has(x)).length;
      expect(same / Math.min(A.size, B.size), `${a.id} ~ ${b.id}`).toBeLessThan(0.67); // of scene / look / type at most two are shared
      expect(JSON.stringify([a.profile.scenes, a.profile.looks, a.profile.typeSystems])).not.toBe(JSON.stringify([b.profile.scenes, b.profile.looks, b.profile.typeSystems]));
    }
    // together they show everything the engine can do
    for (const id of sceneIds) expect(sig.some((p) => (p.profile.scenes as string[]).includes(id)), id).toBe(true);
    for (const id of lookIds) expect(sig.some((p) => (p.profile.looks as string[]).includes(id)), id).toBe(true);
  });
  it('ids are unique and names are localized', () => {
    expect(new Set(BUILT_IN_PACKS.map((p) => p.id)).size).toBe(BUILT_IN_PACKS.length);
    for (const p of BUILT_IN_PACKS) {
      expect(p.builtIn).toBe(true);
      for (const t of [p.name, p.tagline]) { expect(t.en).toBeTruthy(); expect(t.tr).toBeTruthy(); }
    }
  });
  it('only use ids that exist in the engine registries', () => {
    for (const p of BUILT_IN_PACKS) {
      const pr = p.profile;
      const check = (pool: unknown, ids: Set<string>, what: string) => {
        if (pool === undefined || pool === 'auto') return;
        expect(Array.isArray(pool), `${p.id} ${what}`).toBe(true);
        const list = pool as string[];
        expect(list.length, `${p.id} ${what}`).toBeGreaterThan(0);
        expect(list.length, `${p.id} ${what} pool size`).toBeLessThanOrEqual(4);
        for (const id of list) expect(ids.has(id), `${p.id} ${what} ${id}`).toBe(true);
      };
      check(pr.typeSystems, systemIds, 'typeSystems');
      check(pr.scenes, sceneIds, 'scenes');
      check(pr.looks, lookIds, 'looks');
      check(pr.camera, cameraIds, 'camera');
      if (pr.kit && pr.kit !== 'auto') expect(STYLE_FAMILIES).toContain(pr.kit);
      expect(['auto', 'subtle', 'normal', 'bold', undefined]).toContain(pr.motion);
      expect(['auto', 'off', 'sparse', 'normal', 'dense', undefined]).toContain(pr.decor);
      expect(['auto', 'dark', 'light', undefined]).toContain(pr.polarity);
    }
  });
  it('poster art uses a real type system and readable hex colours', () => {
    for (const p of BUILT_IN_PACKS) {
      const a = packArt(p);
      expect(systemIds.has(a.system), p.id).toBe(true);
      for (const c of [a.bg, a.ink, a.accent]) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
      // neutral invented words only — short
      for (const w of a.words) expect(w.length).toBeLessThanOrEqual(12);
    }
  });
  it('custom packs inherit their base poster and take their own colours', () => {
    const a = packArt({ id: 'custom-x', name: { en: 'x', tr: 'x' }, tagline: { en: '', tr: '' }, builtIn: false, basedOn: 'sig-chrome', profile: { palette: ['#112233', '#ff0000'] } });
    expect(a.bg).toBe('#112233');
    expect(a.accent).toBe('#ff0000');
    expect(a.motif).toBe(packArt(BUILT_IN_PACKS.find((p) => p.id === 'sig-chrome')).motif);
  });
});
