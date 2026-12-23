// Background: scene selection (table, motif override, determinism), scene lifecycle (lock +
// crossfade), section drive, audio reaction / calm, palette lifecycle, scene params, camera view.
import { describe, expect, it } from 'vitest';
import type { DirectorFrame, Plan, PlanLine, SongMood } from '../../core/types';
import { contrastRatio } from '../shared/color';
import { MIN_TEXT_CONTRAST, backgroundCeiling, swatchFromSrgb } from '../shared/palette';
import { NEUTRAL_ROLES } from '../shared/paletteStore';
import {
  Envelopes, SECTION_FADE_CHORUS, SECTION_LEAD_CHORUS, calmTarget, computeDrive, sectionAt, sectionBlocks, travelSpeed,
} from './drive';
import { REST_VIEW, cameraView, layerView } from './gpu/view';
import { motifSpec } from './motifs';
import { PALETTE_FADE_SEC, PaletteTimeline } from './paletteState';
import { SCENES, SCENE_IDS, type SceneDrive } from './scenes';
import { SCENE_CROSSFADE_SEC, SceneTimeline } from './sceneState';
import {
  MOTIF_BONUS, countConcepts, lyricWordRate, motifBonuses, motifEnergyFit, motifOverride, scoreScenes, selectScene, varyScene,
} from './selectScene';
import { FALLBACK_TOKENS, wallRows, wallTokens } from './scenes/typeWallText';
import { FILM_FLASH_MAX, backBeat } from './scenes/filmGrit';
import { NEUTRAL_KIT, STYLE_FAMILIES, type StyleFamily, type StyleKit } from '../../plan/styleKit';

const mood = (over: Partial<SongMood> = {}): SongMood => ({
  energy: 0.5, valence: 0, tempo: 110, mode: null, genres: [], motifs: [], confidence: 0.9, locked: true, ...over,
});

function frame(over: Partial<DirectorFrame> = {}): DirectorFrame {
  return {
    time: 20, dt: 1 / 60, playing: true, jumped: false,
    beat: { bpm: 120, beatSec: 0.5, confidence: 1, locked: true, phase: 0, index: 40, pulse: 0 },
    audio: null, section: 'verse', activeLineIndex: 0, lines: [], upcoming: null, breath: false,
    trauma: 0, shake: { x: 0, y: 0, rot: 0 }, flash: 0,
    bigMove: { remaining: 1, owner: null, cooldownUntil: 0 }, camera: [], mood: null, ...over,
  };
}

const drive = (over: Partial<SceneDrive> = {}): SceneDrive => ({
  time: 10, travel: 8, energy: 0.5, level: 0.6, warm: 0.3, bass: 0.2, pulse: 0.1, snare: 0, story: { tide: 0.35, age: 0.2, turn: 0, hush: 0 }, spark: 0, treble: 0.2, calm: 0, text: 1, beat: 20, beatLocked: 1,
  textBox: [0, 0, 0.5, 0.18], textBoxSection: [0, 0, 0.5, 0.18], aspect: 16 / 9, ...over,
});

// ---------------------------------------------------------------------------------------

/** the table's best fit (what the seed most likely picks); the seeded choice itself is tested apart */
const bestScene = (m: SongMood | null, opts: Parameters<typeof selectScene>[2] = {}): string =>
  Object.entries(selectScene(m, 1, opts).scores).sort((a, b) => b[1] - a[1])[0][0];

describe('scene selection table', () => {
  const pick = (m: Partial<SongMood>) => selectScene(mood(m), 1234).id;

  it('energy × valence corners follow the docs table', () => {
    expect(pick({ energy: 0.15, valence: -0.7, mode: 'minor' })).toBe('rain-glass');
    expect(pick({ energy: 0.3, valence: 0.7, mode: 'major' })).toBe('gradient');
    // high energy + dark: damaged film; mid energy + dark: smoke
    expect(pick({ energy: 0.9, valence: -0.6, mode: 'minor' })).toBe('film-grit');
    expect(pick({ energy: 0.5, valence: -0.6, mode: 'minor', genres: ['soundtrack'] })).toBe('nebula');
    expect(pick({ energy: 0.9, valence: 0.7, mode: 'major' })).toBe('starfield');
  });

  it('genre hints tip a middle mood', () => {
    expect(bestScene(mood({ energy: 0.38, valence: -0.45, mode: 'minor', genres: ['rnb'] }))).toBe('rain-glass');
    // a genre tag only chooses among the scenes the energy suits: the same tag, driving → not rain
    expect(bestScene(mood({ energy: 0.8, valence: -0.1, genres: ['rnb', 'soul'] }))).not.toBe('rain-glass');
    expect(bestScene(mood({ energy: 0.15, valence: 0, genres: ['pop'] }))).not.toBe('halftone');
    expect(bestScene(mood({ energy: 0.6, valence: 0.1, genres: ['electronic', 'dance'] }))).toMatch(/starfield|glow-lines/);
    expect(bestScene(mood({ energy: 0.6, valence: 0, genres: ['ambient'] }))).toBe('nebula');
  });

  it('scores are finite for every mood corner', () => {
    for (const e of [0, 0.5, 1]) for (const v of [-1, 0, 1]) {
      for (const s of Object.values(scoreScenes(mood({ energy: e, valence: v })))) expect(Number.isFinite(s)).toBe(true);
    }
  });

  it('a strong lyric motif pulls its scene, but only at an energy the scene suits', () => {
    // quiet, bright song about rain: the table alone says gradient, the motif says rain-glass
    const quietBright = mood({ energy: 0.3, valence: 0.5, mode: 'major' });
    expect(selectScene(quietBright, 1).id).not.toBe('rain-glass');
    const rainy = selectScene(quietBright, 1, { motifCounts: { rain: 4 } });
    expect(rainy.id).toBe('rain-glass');
    expect(rainy.override).toBe('rain');
    expect(selectScene(quietBright, 1, { motifCounts: { rain: 2 } }).id).not.toBe('rain-glass');
    // loud rock that says "rain" as a metaphor (10-song test): no rain on glass
    const loud = mood({ energy: 0.8, valence: -0.3, mode: 'minor', genres: ['alternative', 'rock'] });
    const believer = selectScene(loud, 1, { motifCounts: { rain: 4, water: 3, words: 3, fall: 8 } });
    expect(believer.id).not.toBe('rain-glass');
    expect(believer.id).toBe(selectScene(loud, 1, { motifCounts: { words: 3 } }).id);
    expect(motifEnergyFit('rain-glass', 0.4)).toBe(1);
    expect(motifEnergyFit('rain-glass', 0.6)).toBeCloseTo(0.5, 5);
    expect(motifEnergyFit('rain-glass', 0.75)).toBe(0);
    expect(motifEnergyFit('op-art', 0.2)).toBe(0);
    expect(motifEnergyFit('halftone', 0.9)).toBe(1); // scenes without a motif range
    // the bonus grows with the count, the strongest concept per scene is reported
    const b = motifBonuses({ rain: 3, water: 8, sky: 5, heart: 9 }, 0.4);
    expect(b['rain-glass']).toEqual({ bonus: MOTIF_BONUS + 1, concept: 'water' });
    expect(b.starfield!.bonus).toBeCloseTo(MOTIF_BONUS + 0.4, 5);
    expect(Object.keys(b).sort()).toEqual(['caustics', 'eclipse-totality', 'rain-glass', 'starfield']);
    expect(motifBonuses({ rain: 9 }, 0.9)).toEqual({});
    // the plain "most frequent motif" helper is unchanged
    expect(motifOverride({ fire: 3, sky: 5 })).toEqual({ id: 'starfield', concept: 'sky' });
    expect(motifOverride({ heart: 9 })).toBeNull();
  });

  it('is deterministic; the same scene still varies between songs', () => {
    const m = mood({ energy: 0.9, valence: 0.7 });
    expect(selectScene(m, 99)).toEqual(selectScene(m, 99));
    const a = selectScene(m, 1);
    const b = selectScene(m, 2);
    expect(a.id).toBe(b.id);
    expect(a.variation).not.toEqual(b.variation);
  });

  it('variation stays in its documented ranges', () => {
    for (let seed = 0; seed < 50; seed++) {
      for (const id of SCENE_IDS) {
        const v = varyScene(id, mood({ energy: seed / 50 }), seed);
        expect(Math.abs(v.hue)).toBeLessThanOrEqual(8);
        expect(v.density).toBeGreaterThanOrEqual(0.75);
        expect(v.density).toBeLessThanOrEqual(1.25);
        expect(v.speed).toBeGreaterThan(0.5);
        expect(v.speed).toBeLessThan(1.6);
      }
    }
  });

  it('forced scene ignores the table', () => {
    expect(selectScene(null, 1, { force: 'nebula' }).id).toBe('nebula');
    expect(selectScene(mood(), 1, { force: 'unknown' }).id).not.toBe('unknown');
  });

  it('counts lyric concepts', () => {
    expect(countConcepts([{ text: 'Rain, rain on the window' }, { text: 'Burning in the RAIN' }])).toMatchObject({ rain: 3, fire: 1 });
  });
});

describe('scene selection — all nine styles', () => {
  // one representative song per scene (genre + mood + tempo + sung words per second)
  const cases: [string, Partial<SongMood>, number][] = [
    ['gradient', { energy: 0.4, valence: 0.5, mode: 'major', genres: ['country'] }, 2],
    ['nebula', { energy: 0.5, valence: -0.4, mode: 'minor', genres: ['soundtrack'] }, 1.5],
    ['starfield', { energy: 0.85, valence: 0.6, mode: 'major', genres: ['dance'], tempo: 124 }, 2],
    ['rain-glass', { energy: 0.3, valence: -0.5, mode: 'minor', genres: ['rnb'] }, 1.8],
    ['halftone', { energy: 0.65, valence: 0.6, mode: 'major', genres: ['pop'] }, 2.3],
    ['riso', { energy: 0.3, valence: 0, genres: ['indie'] }, 1.6],
    ['cut-paper', { energy: 0.55, valence: 0.3, genres: ['jazz'], tempo: 105 }, 2],
    ['op-art', { energy: 0.85, valence: 0, genres: ['electronic'], tempo: 128 }, 1.5],
    ['type-wall', { energy: 0.7, valence: -0.2, genres: ['hiphop'], tempo: 90 }, 4],
    ['film-grit', { energy: 0.9, valence: -0.6, mode: 'minor', genres: ['metal', 'rock'] }, 2.5],
    ['dither', { energy: 0.42, valence: -0.3, mode: 'minor', genres: ['alternative'] }, 1.8],
    ['double-exposure', { energy: 0.35, valence: -0.1, genres: ['country', 'folk'] }, 1.8],
    ['glow-lines', { energy: 0.6, valence: -0.15, mode: 'minor', genres: ['pop'] }, 2.2],
    ['metaball', { energy: 0.7, valence: 0.8, mode: 'major', genres: ['latin'], tempo: 122 }, 2.4],
    // package 11D
    ['void-light', { energy: 0.3, valence: -0.4, genres: ['gospel'] }, 1.2],
    ['tape-minimal', { energy: 0.52, valence: 0, genres: ['hiphop'], tempo: 95 }, 2.2],
    ['pulsar-ridges', { energy: 0.62, valence: -0.4, mode: 'minor', genres: ['rock'] }, 2],
    ['charcoal-palimpsest', { energy: 0.2, valence: -0.25, genres: ['folk'] }, 1.6],
    ['title-list', { energy: 0.62, valence: 0.35, genres: ['hiphop'], tempo: 95 }, 2.6],
    ['ink-water', { energy: 0.2, valence: 0, genres: ['ambient'] }, 1.5],
    ['musica-viva', { energy: 0.48, valence: 0, genres: ['classical'], tempo: 126 }, 1.8],
    ['glacier', { energy: 0.36, valence: -0.65, mode: 'minor', genres: ['alternative'] }, 1.8],
    ['word-map', { energy: 0.5, valence: -0.1, genres: ['punk'], tempo: 95 }, 3.6],
    ['cel-sky', { energy: 0.5, valence: 0.7, mode: 'major', genres: ['kpop'] }, 2.2],
    ['wrapped-shapes', { energy: 0.82, valence: 0.6, genres: ['pop'], tempo: 118 }, 2.2],
    ['color-code', { energy: 0.56, valence: 0.1, genres: ['indie'], tempo: 124 }, 2],
    // package 12C
    ['stage-led', { energy: 0.78, valence: 0.05, genres: ['hiphop'] }, 2.4],
    ['caustics', { energy: 0.36, valence: 0.15, genres: ['rnb'] }, 2],
    ['candlelit', { energy: 0.15, valence: -0.35, genres: ['soul'] }, 1.2],
    ['eclipse-totality', { energy: 0.6, valence: -0.45, mode: 'minor', genres: ['soundtrack'] }, 2],
    ['chrome-relic', { energy: 0.48, valence: 0, genres: ['rnb'], tempo: 88 }, 2.2],
  ];

  it('every registered scene is the best fit for its kind of song; the seed only picks scenes that fit, the best one most often', () => {
    expect(new Set(cases.map((c) => c[0]))).toEqual(new Set(SCENE_IDS));
    for (const [id, m, wps] of cases) {
      const song = mood({ tempo: 110, ...m });
      expect(bestScene(song, { wordRate: wps }), id).toBe(id);
      const counts = new Map<string, number>();
      for (let seed = 1; seed <= 300; seed++) {
        const k = selectScene(song, seed * 7919, { wordRate: wps }).id;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      expect([...counts].sort((x, y) => y[1] - x[1])[0][0], id).toBe(id);
    }
  });

  it('spreads over a mood × genre grid: every scene wins somewhere, none dominates', () => {
    const genres = ['', 'pop', 'kpop', 'indie', 'folk', 'rock', 'metal', 'hiphop', 'electronic', 'dance', 'rnb', 'soul', 'jazz', 'funk', 'country', 'ambient', 'alternative', 'soundtrack'];
    const wins: Record<string, number> = {};
    let n = 0;
    for (const g of genres) for (let e = 0.05; e < 1; e += 0.15) for (let v = -0.8; v < 0.9; v += 0.4) {
      for (const tempo of [85, 110, 126]) for (const wordRate of [1.8, 3.8]) for (const mode of ['major', 'minor'] as const) {
        const id = selectScene(mood({ energy: e, valence: v, tempo, mode, genres: g ? [g] : [] }), n * 7919 + 17, { wordRate }).id;
        wins[id] = (wins[id] ?? 0) + 1;
        n++;
      }
    }
    for (const id of SCENE_IDS) expect(wins[id] ?? 0, id).toBeGreaterThan(0);
    for (const id of SCENE_IDS) expect((wins[id] ?? 0) / n, id).toBeLessThan(0.25);
  });

  it('Stage 6: the style kit leans the grid mildly — every scene still wins, none dominates, the kit family gains', () => {
    const genres = ['', 'pop', 'kpop', 'indie', 'folk', 'rock', 'metal', 'hiphop', 'electronic', 'dance', 'rnb', 'soul', 'jazz', 'funk', 'country', 'ambient', 'alternative', 'soundtrack'];
    const famShare = (kit: StyleKit | null, fam: StyleFamily) => {
      const wins: Record<string, number> = {};
      let n = 0;
      let inFam = 0;
      for (const g of genres) for (let e = 0.05; e < 1; e += 0.15) for (let v = -0.8; v < 0.9; v += 0.4) {
        for (const tempo of [85, 110, 126]) for (const wordRate of [1.8, 3.8]) for (const mode of ['major', 'minor'] as const) {
          const id = selectScene(mood({ energy: e, valence: v, tempo, mode, genres: g ? [g] : [] }), n * 7919 + 17, { wordRate, kit }).id;
          wins[id] = (wins[id] ?? 0) + 1;
          if (SCENES[id].meta.families?.includes(fam)) inFam++;
          n++;
        }
      }
      return { wins, n, share: inFam / n };
    };
    for (const fam of STYLE_FAMILIES) {
      const kit: StyleKit = { weights: { cinematic: 0.3, kinetic: 0.3, raw: 0.3, dreamy: 0.3, editorial: 0.3, neon: 0.3, [fam]: 1 }, primary: fam, secondary: 'cinematic' };
      const leaned = famShare(kit, fam);
      expect(leaned.share, fam).toBeGreaterThan(famShare(null, fam).share);
      for (const id of SCENE_IDS) expect((leaned.wins[id] ?? 0) / leaned.n, `${fam}: ${id}`).toBeLessThan(0.3);
    }
    // a neutral kit changes nothing
    expect(famShare(NEUTRAL_KIT, 'kinetic').wins).toEqual(famShare(null, 'kinetic').wins);
    // every scene is tagged
    for (const id of SCENE_IDS) expect(SCENES[id].meta.families?.length ?? 0, id).toBeGreaterThan(0);
  });

  it('Stage 6 metaball: hops on the beat grid (every beat in the chorus, every 2nd elsewhere), re-deals per state, swaps plates on the cut', () => {
    const def = SCENES.metaball;
    const v = varyScene('metaball', null, 3);
    const d = (over: Partial<SceneDrive>) => drive({ beatLocked: 1, ...over });
    const verse = def.params(d({ level: 0.55, beat: 40.5 }), v);
    const chorus = def.params(d({ level: 0.85, beat: 40.5, warm: 1 }), v);
    expect(verse.b[2]).toBe(2);
    expect(chorus.b[2]).toBe(1);
    expect(chorus.b[3]).toBe(1);
    expect(verse.b[3]).toBe(0);
    expect(verse.a[0]).toBe(40.5);
    // state changes only every 8 bars (verse) / 4 bars (chorus)
    expect(def.params(d({ level: 0.55, beat: 63.9 }), v).a[3]).toBe(def.params(d({ level: 0.55, beat: 32 }), v).a[3]);
    expect(def.params(d({ level: 0.85, beat: 48 }), v).a[3]).not.toBe(def.params(d({ level: 0.85, beat: 47.9 }), v).a[3]);
    // calm lowers the hop; never above the cap
    expect(def.params(d({ level: 0.85, calm: 1 }), v).a[1]).toBeLessThan(def.params(d({ level: 0.85, calm: 0 }), v).a[1]);
    expect(def.params(d({ level: 1, energy: 1 }), v).a[1]).toBeLessThanOrEqual(0.12);
    // no grid: song time drives pseudo beats (seek-safe, nothing accumulated)
    expect(def.params(d({ beatLocked: 0, time: 10 }), v).a[0]).toBe(20);
  });

  it('dense lyrics (words per second) tip a middle mood to the type wall', () => {
    const m = mood({ energy: 0.6, valence: -0.1, genres: ['alternative'] });
    expect(scoreScenes(m, { wordRate: 4.2 })['type-wall']).toBeGreaterThan(scoreScenes(m, { wordRate: 1.8 })['type-wall'] + 2);
    expect(selectScene(m, 5, { wordRate: 4.2 }).id).toBe('type-wall');
    expect(selectScene(m, 5, { wordRate: 1.8 }).id).not.toBe('type-wall');
  });

  it('lyric motifs: spin → op-art, words → type-wall', () => {
    expect(motifOverride({ spin: 4 })).toEqual({ id: 'op-art', concept: 'spin' });
    expect(motifOverride({ words: 3 })).toEqual({ id: 'type-wall', concept: 'words' });
    expect(countConcepts([{ text: 'Spinning, dizzy in a spiral' }, { text: 'I wrote you a letter' }])).toMatchObject({ spin: 3, words: 2 });
  });

  it('is deterministic with the lyric stats too', () => {
    const m = mood({ energy: 0.62, valence: 0.1, genres: ['electronic'], tempo: 126 });
    expect(selectScene(m, 42, { wordRate: 3 })).toEqual(selectScene(m, 42, { wordRate: 3 }));
  });

  it('lyricWordRate: sung words per second, held last words do not slow it down', () => {
    const words = (starts: number[]) => starts.map((s, i) => ({
      text: `w${i}`, start: s, end: s + 0.2, syllables: 1, quantizeShiftMs: 0, held: false,
    }));
    const lyrics = (lines: number[][]) => ({
      lyrics: {
        source: 'none' as const, synced: true, wordSynced: true, instrumental: false,
        lines: lines.map((st, i) => ({ index: i, text: '', start: st[0], end: st[st.length - 1] + 5, words: words(st), groupId: i, section: 'verse' as const })),
      },
    });
    // 9 gaps over 3 s per line → 3 words / s
    const fast = lyrics([[0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3, 2, 7 / 3, 8 / 3, 3], [10, 10 + 1 / 3, 10 + 2 / 3, 11, 11 + 1 / 3, 11 + 2 / 3, 12, 12 + 1 / 3, 12 + 2 / 3, 13]]);
    expect(lyricWordRate(fast as never)).toBeCloseTo(3, 5);
    expect(lyricWordRate(null)).toBe(0);
    expect(lyricWordRate(lyrics([[0, 1]]) as never)).toBe(0); // too little to tell
  });
});

describe('type wall text', () => {
  const plan = {
    lyrics: {
      source: 'none', synced: true, wordSynced: false, instrumental: false,
      lines: [
        { index: 0, text: 'We are burning tonight', start: 0, end: 2, groupId: 0, section: 'chorus',
          words: ['We', 'are', 'burning', 'tonight'].map((t, i) => ({ text: t, start: i * 0.4, end: i * 0.4 + 0.3, syllables: 1, quantizeShiftMs: 0, held: false })) },
        { index: 1, text: 'tonight tonight', start: 2, end: 4, groupId: 1, section: 'chorus',
          words: ['tonight', 'tonight,'].map((t, i) => ({ text: t, start: 2 + i * 0.4, end: 2 + i * 0.4 + 0.3, syllables: 1, quantizeShiftMs: 0, held: false })) },
      ],
    },
    lines: [{ lineIndex: 0, heroWordIndex: 2 }, { lineIndex: 1, heroWordIndex: -1 }],
  } as unknown as Plan;

  it('tokens: uppercase, no stopwords, hero ×3, hooks ×2', () => {
    const t = wallTokens(plan);
    expect(t).toEqual([{ text: 'BURNING', weight: 3 }, { text: 'TONIGHT', weight: 2 }]);
    expect(wallTokens(null)).toEqual([]);
  });

  it('rows tile exactly: tokens fit inside the period, deterministic, fallback without lyrics', () => {
    const measure = (s: string) => s.length * 30;
    const rows = wallRows(wallTokens(plan), 9, 8, 2048, 20, measure);
    expect(rows).toHaveLength(8);
    expect(rows).toEqual(wallRows(wallTokens(plan), 9, 8, 2048, 20, measure));
    for (const row of rows) {
      expect(row.length).toBeGreaterThan(3);
      const last = row[row.length - 1];
      // the last token ends before the first one starts again one period later
      expect(last.x + measure(last.text)).toBeLessThanOrEqual(2048 + row[0].x + 1e-6);
      for (let i = 1; i < row.length; i++) expect(row[i].x).toBeGreaterThan(row[i - 1].x + measure(row[i - 1].text));
    }
    const fallback = wallRows([], 1, 2, 2048, 20, measure).flat().map((x) => x.text);
    for (const t of fallback) expect(FALLBACK_TOKENS).toContain(t);
  });

  it('the scene texture is browser-only (null in node), other scenes have none', () => {
    expect(SCENES['type-wall'].texture?.({ plan, seed: 1 })).toBeNull();
    expect(SCENES.gradient.texture).toBeUndefined();
  });
});

describe('graphic scenes: hard cuts, beat-driven, seek-safe', () => {
  it('film-grit: back-beat flash and jitter only on 2 and 4 of a locked grid, short and capped', () => {
    const v = varyScene('film-grit', null, 3);
    const at = (beat: number, beatLocked = 1, calm = 0) => SCENES['film-grit'].params(drive({ beat, beatLocked, calm, level: 1 }), v);
    // the drive counts beats so that every even one is a back-beat (package 22)
    expect(at(40).a[1]).toBeCloseTo(FILM_FLASH_MAX, 6);
    expect(at(40.2).a[1]).toBeLessThan(FILM_FLASH_MAX * 0.01);
    expect(at(41).a[1]).toBe(0);
    expect(at(40, 0).a[1]).toBe(0);
    expect(at(40, 1, 1).a[1]).toBeLessThan(FILM_FLASH_MAX * 0.3);
    expect(backBeat(40.05, 1)).toBeLessThan(0.25);
    for (let b = 0; b < 8; b += 0.05) expect(at(b).a[1]).toBeLessThanOrEqual(FILM_FLASH_MAX + 1e-9);
  });

  it('dither and double-exposure cut their layout / reveal with the section warmth', () => {
    const v = varyScene('dither', null, 3);
    // centred lyric: the sphere swaps sides at the chorus cut; off-centre it stays away from the text
    const verse = SCENES.dither.params(drive({ warm: 0.4 }), v).a[3];
    expect(Math.abs(verse)).toBe(1);
    expect(SCENES.dither.params(drive({ warm: 0.6 }), v).a[3]).toBe(-verse);
    for (const warm of [0.4, 0.6]) {
      expect(SCENES.dither.params(drive({ warm, textBoxSection: [0.3, 0, 0.3, 0.1] }), v).a[3]).toBe(-1);
      expect(SCENES.dither.params(drive({ warm, textBoxSection: [-0.3, 0, 0.3, 0.1] }), v).a[3]).toBe(1);
    }
    const dv = varyScene('double-exposure', null, 3);
    expect(SCENES['double-exposure'].params(drive({ warm: 0.7 }), dv).a[2]).toBe(0.7);
  });

  it('glow-lines: one layout state per 4 bars (chorus) / 8 bars, the bass breathes the light', () => {
    const v = varyScene('glow-lines', null, 3);
    const p = (beat: number, level = 0.9) => SCENES['glow-lines'].params(drive({ beat, beatLocked: 1, level }), v).a;
    expect(Math.floor(p(15.9)[0])).toBe(0);
    expect(Math.floor(p(16)[0])).toBe(1);
    expect(Math.floor(p(16, 0.5)[0])).toBe(0);
    expect(SCENES['glow-lines'].params(drive({ bass: 1 }), v).a[1]).toBeGreaterThan(p(16)[1]);
  });

  it('double-exposure silhouette follows the song motif, else the seed', () => {
    const shape = (motifs: string[]) => SCENES['double-exposure'].params(drive(), varyScene('double-exposure', mood({ motifs }), 9)).a[0];
    expect(shape(['road'])).toBe(3);
    expect(shape(['xyz', 'mind'])).toBe(0);
    expect(shape(['fall'])).toBe(2);
    expect(varyScene('double-exposure', mood({ motifs: ['road'] }), 9)).toEqual(varyScene('double-exposure', mood({ motifs: ['road'] }), 9));
  });

  it('halftone swaps its plates with a hard cut at the chorus threshold', () => {
    const v = varyScene('halftone', null, 3);
    expect(SCENES.halftone.params(drive({ warm: 0.49 }), v).a[3]).toBe(0);
    expect(SCENES.halftone.params(drive({ warm: 0.51 }), v).a[3]).toBe(1);
  });

  it('cut-paper snaps on the beat grid (or song time without one); the snap is short', () => {
    const v = varyScene('cut-paper', null, 3);
    const locked = SCENES['cut-paper'].params(drive({ beat: 33.5, beatLocked: 1, level: 0.6 }), v).a;
    expect(locked[0]).toBe(33.5);
    expect(locked[1]).toBe(8);
    expect(SCENES['cut-paper'].params(drive({ beat: 33.5, beatLocked: 1, level: 0.9 }), v).a[1]).toBe(4);
    const free = SCENES['cut-paper'].params(drive({ beatLocked: 0, time: 12 }), v).a;
    expect(free[0]).toBe(12);
    for (const a of [locked, free]) expect(a[2]).toBeLessThan(0.2);
  });

  it('computeDrive carries the beat clock only with a locked grid', () => {
    const f = frame({ beat: { ...frame().beat, index: 41, phase: 0.25 } });
    const d = computeDrive(f, { warm: 0, level: 0.5 }, new Envelopes(), 0, 0.5);
    expect(d.beat).toBe(41.25);
    expect(d.beatLocked).toBe(1);
    const u = computeDrive(frame({ beat: { ...frame().beat, locked: false } }), { warm: 0, level: 0.5 }, new Envelopes(), 0, 0.5);
    expect(u.beatLocked).toBe(0);
  });

  it('pattern scenes render at a crisper RT scale than the soft ones', () => {
    for (const id of ['halftone', 'op-art', 'type-wall', 'dither', 'glow-lines'] as const) expect(SCENES[id].meta.resolution).toBeGreaterThan(SCENES.gradient.meta.resolution);
  });
});

describe('motif objects', () => {
  const v = varyScene('starfield', null, 1);
  it('the song motif replaces the scene default', () => {
    const m = motifSpec(SCENES.starfield, ['rain'], v);
    expect(m.concept).toBe('rain');
    expect(m.spec.mode).toBe('rain');
  });
  it('never doubles the scene\'s own particle kind', () => {
    expect(motifSpec(SCENES['rain-glass'], ['rain'], v).concept).toBeNull();
    expect(motifSpec(SCENES.nebula, ['fire', 'cold'], v).concept).toBe('cold');
    expect(motifSpec(SCENES.gradient, ['fire'], v).spec.lift).toBe(1);
  });
  it('unknown motifs fall back to the default', () => {
    expect(motifSpec(SCENES.gradient, ['xyz'], v)).toEqual({ spec: SCENES.gradient.motifs(v), concept: null });
  });
});

describe('SceneTimeline', () => {
  it('neutral until the mood locks, then a ~1 s crossfade, then fixed for the song', () => {
    const tl = new SceneTimeline();
    tl.reset(7);
    expect(tl.update(5, mood({ confidence: 0.4, locked: false })).choice).toBeNull();
    const locked = tl.update(10, mood({ energy: 0.9, valence: 0.7 }));
    expect(locked.justLocked).toBe(true);
    expect(locked.choice?.id).toBe('starfield');
    expect(locked.fade).toBe(0);
    expect(tl.update(10 + SCENE_CROSSFADE_SEC / 2, mood()).fade).toBeCloseTo(0.5, 5);
    const later = tl.update(60, mood({ energy: 0.1, valence: -0.9 }));
    expect(later.fade).toBe(1);
    expect(later.justLocked).toBe(false);
    expect(later.choice?.id).toBe('starfield');
    // seeking back before the lock keeps the scene
    expect(tl.update(2, mood()).fade).toBe(1);
  });

  it('a lock found right after a seek needs no fade; jumped frames snap', () => {
    const tl = new SceneTimeline();
    tl.reset(1);
    expect(tl.update(40, mood(), true).fade).toBe(1);
    const tl2 = new SceneTimeline();
    tl2.reset(1);
    tl2.update(10, mood());
    expect(tl2.update(10.2, mood(), true).fade).toBe(1);
  });

  it('song position alone never locks the scene: only a settled mood does', () => {
    const tl = new SceneTimeline();
    tl.reset(1);
    const weak = mood({ confidence: 0.5, locked: false });
    // a seek to 0:30 or later with a mood that has heard almost nothing (10-song test)
    expect(tl.update(31, weak).choice).toBeNull();
    expect(tl.update(200, weak).choice).toBeNull();
    expect(tl.update(200, null).choice).toBeNull();
    expect(tl.update(200.1, mood({ confidence: 0.5, locked: true })).choice).not.toBeNull();
  });

  it('`&scene=` locks immediately; a new track forgets the choice', () => {
    const tl = new SceneTimeline('rain-glass');
    tl.reset(3);
    const f = tl.update(0, null);
    expect(f.choice?.id).toBe('rain-glass');
    expect(f.fade).toBe(1);
    const free = new SceneTimeline();
    free.reset(3);
    free.update(10, mood());
    free.reset(4);
    expect(free.update(11, null).choice).toBeNull();
  });

  it('uses the lyric motif counts at lock time', () => {
    const tl = new SceneTimeline();
    tl.reset(3);
    tl.setMotifCounts({ night: 6 });
    expect(tl.update(10, mood({ energy: 0.5, valence: -0.8 })).choice?.id).toBe('starfield');
  });
});

// ---------------------------------------------------------------------------------------

function planWith(sections: { section: PlanLine['section']; start: number; block: number; last?: boolean; occ?: number }[]): Plan {
  const lines = sections.map((s, i) => ({
    index: i, text: 'x', start: s.start, end: s.start + 2, words: [], groupId: 0, section: s.section,
  }));
  return {
    seed: 1,
    lyrics: { source: 'none', synced: true, wordSynced: false, instrumental: false, lines },
    lines: sections.map((s, i) => ({
      lineIndex: i, section: s.section, groupId: 0, blockIndex: s.block, chorusOccurrence: s.occ ?? (s.section === 'chorus' ? 0 : -1),
      heroWordIndex: -1, heroScores: [], conceptId: null, layoutId: 'stack',
      entrance: { id: 'mask-up', durationBeats: 1, direction: 'up' }, heroEntrance: { id: 'mask-up', durationBeats: 1, direction: 'up' },
      intensity: 0.5, paletteKey: s.section, layoutSeed: 1, variantSeed: 1, flags: { isLastChorus: !!s.last, breathBefore: false },
    })),
  };
}

describe('section drive', () => {
  const plan = planWith([
    { section: 'verse', start: 10, block: 0 }, { section: 'verse', start: 14, block: 0 },
    { section: 'chorus', start: 20, block: 1 }, { section: 'chorus', start: 24, block: 1 },
    { section: 'verse', start: 30, block: 2 },
    { section: 'chorus', start: 40, block: 3, last: true, occ: 1 },
  ]);
  // the section table alone (the song arc on top: arc tests)
  const blocks = sectionBlocks(plan, null);

  it('one block per section block', () => {
    expect(blocks.map((b) => b.section)).toEqual(['verse', 'chorus', 'verse', 'chorus']);
  });

  it('verse cool + calm, chorus warm + richer, last chorus most intense', () => {
    expect(sectionAt(blocks, 0)).toEqual({ warm: 0.15, level: 0.45 });
    expect(sectionAt(blocks, 16)).toEqual({ warm: 0, level: 0.55 });
    expect(sectionAt(blocks, 23)).toEqual({ warm: 1, level: 0.8 });
    const last = sectionAt(blocks, 45);
    expect(last.level).toBe(1);
    expect(last.level).toBeGreaterThan(sectionAt(blocks, 23).level);
  });

  it('the chorus change lands on its first line, other changes drift slowly', () => {
    const start = 20 - SECTION_LEAD_CHORUS;
    expect(sectionAt(blocks, start - 0.01).warm).toBe(0);
    expect(sectionAt(blocks, start + SECTION_FADE_CHORUS / 2).warm).toBeCloseTo(0.5, 1);
    expect(sectionAt(blocks, start + SECTION_FADE_CHORUS).warm).toBe(1);
    // chorus → verse takes longer than the 0.9 s chorus entry
    expect(sectionAt(blocks, 30 + 0.5).warm).toBeGreaterThan(0.5);
  });

  it('is a pure function of time (seek-safe)', () => {
    expect(sectionAt(blocks, 21)).toEqual(sectionAt(blocks, 21));
    expect(sectionBlocks(null)).toEqual([]);
  });
});

describe('audio reaction and calm', () => {
  it('calm while another layer owns the big moment or trauma is high', () => {
    expect(calmTarget(frame())).toBe(0);
    expect(calmTarget(frame({ bigMove: { remaining: 0, owner: 'camera', cooldownUntil: 0 } }))).toBeGreaterThanOrEqual(0.65);
    expect(calmTarget(frame({ trauma: 1 }))).toBe(1);
  });

  it('calm scales every reaction down; no pulse without a kick', () => {
    const env = new Envelopes();
    env.bass = 0.8; env.spark = 1;
    const sec = { warm: 0, level: 0.6 };
    const f = frame({ parts: { kick: 1, snare: 1, voice: 0, backbeat: 0 } });
    const free = computeDrive(f, sec, env, 0, 0.5);
    env.calm = 1;
    const calm = computeDrive(f, sec, env, 0, 0.5);
    expect(calm.bass).toBeLessThan(free.bass * 0.3);
    expect(calm.pulse).toBeLessThan(free.pulse * 0.3);
    expect(calm.spark).toBeLessThan(free.spark * 0.3);
    expect(computeDrive(frame({ beat: { ...frame().beat, pulse: 1 } }), sec, new Envelopes(), 0, 0.5).pulse).toBe(0);
    expect(travelSpeed(0.6, 0.5, 1)).toBeLessThan(travelSpeed(0.6, 0.5, 0));
  });

  it('envelopes never strobe: one loud frame does not jump the bass to 1; a sung hero sparks and decays, an onset does not', () => {
    const env = new Envelopes();
    const audio = { time: 0, rms: 1, bass: 1, mid: 0, treble: 0, onset: true, onsetStrength: 1 };
    env.step(frame({ audio }), 1 / 60);
    expect(env.bass).toBeLessThan(0.2);
    expect(env.spark).toBe(0);
    const line = { heroWordIndex: 0, line: { words: [{ start: 20 }] }, plan: { intensity: 1 } } as unknown as DirectorFrame['lines'][number];
    env.step(frame({ audio, lines: [line] }), 1 / 60);
    expect(env.spark).toBeCloseTo(0.9, 6);
    for (let i = 0; i < 60; i++) env.step(frame({ audio: { ...audio, bass: 0, rms: 0, onset: false } }), 1 / 60);
    expect(env.spark).toBeLessThan(0.1);
  });
});

describe('scenes', () => {
  it('every scene has GLSL, sane specs and finite params over the drive space', () => {
    for (const id of SCENE_IDS) {
      const s = SCENES[id];
      expect(s.meta.id).toBe(id);
      expect(s.fragment).toContain('vec3 sceneColor(vec2 p)');
      expect(s.meta.resolution).toBeGreaterThan(0.1);
      expect(s.meta.resolution).toBeLessThanOrEqual(0.8);
      const v = varyScene(id, null, 5);
      for (const spec of [s.particles(v), s.motifs(v)]) {
        expect(spec.count).toBeGreaterThan(0);
        expect(spec.count).toBeLessThanOrEqual(3000);
        expect(spec.size[0]).toBeLessThanOrEqual(spec.size[1]);
        expect(spec.opacity).toBeGreaterThan(0);
        expect(spec.opacity).toBeLessThanOrEqual(1);
      }
      for (const level of [0, 0.5, 1]) for (const bass of [0, 1]) for (const energy of [0, 1]) {
        const p = s.params(drive({ level, bass, energy }), v);
        for (const x of [...p.a, ...p.b]) expect(Number.isFinite(x)).toBe(true);
      }
      // params are pure
      expect(s.params(drive(), v)).toEqual(s.params(drive(), v));
    }
  });

  it('the section level moves the scenes (chorus richer than verse)', () => {
    const v = varyScene('nebula', null, 1);
    expect(SCENES.nebula.params(drive({ level: 1, warm: 1 }), v).a[3]).toBeGreaterThan(SCENES.nebula.params(drive({ level: 0.5, warm: 0 }), v).a[3]);
    expect(SCENES.gradient.params(drive({ level: 1 }), v).a[2]).toBeGreaterThan(SCENES.gradient.params(drive({ level: 0.5 }), v).a[2]);
    expect(SCENES['rain-glass'].params(drive({ story: { tide: 1, age: 0.6, turn: 0, hush: 0 } }), v).a[0]).toBeGreaterThan(SCENES['rain-glass'].params(drive({ story: { tide: 0.2, age: 0.1, turn: 0, hush: 0 } }), v).a[0]);
  });

  it('bass only breathes the light a little (no strobe)', () => {
    const v = varyScene('gradient', null, 1);
    const a = SCENES.gradient.params(drive({ bass: 0, pulse: 0 }), v).a[3];
    const b = SCENES.gradient.params(drive({ bass: 1, pulse: 1 }), v).a[3];
    expect(b / a).toBeLessThan(1.15);
  });
});

describe('PaletteTimeline', () => {
  const cover = [swatchFromSrgb([0.05, 0.13, 0.26], 0.6), swatchFromSrgb([1, 0.54, 0.16], 0.4)];

  it('fallback → artwork → mood-toned, each with a fade', () => {
    const tl = new PaletteTimeline();
    tl.reset(5, 0);
    expect(tl.source).toBe('fallback');
    tl.update(PALETTE_FADE_SEC * 1000, 0);
    tl.setArtwork(cover, 2000);
    expect(tl.source).toBe('artwork');
    const before = tl.update(2000, 0);
    const after = tl.update(2000 + PALETTE_FADE_SEC * 1000, 0);
    expect(after).not.toEqual(before);
    expect(tl.update(9999, 0)).toEqual(after);
    tl.lock({ ...{ energy: 1, valence: 0.5, tempo: 120, mode: 'major', genres: [], motifs: [], confidence: 1 } }, 10_000);
    expect(tl.update(20_000, 1)).not.toEqual(tl.update(20_000, 0));
  });

  it('text contrast holds while fading between palettes', () => {
    const tl = new PaletteTimeline();
    tl.reset(5, 0);
    tl.setArtwork([swatchFromSrgb([0.95, 0.9, 0.85], 1)], 0);
    for (let t = 0; t <= 1000; t += 100) {
      const r = tl.update(t, t / 1000);
      expect(contrastRatio(r.text, backgroundCeiling(r))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST * 0.95);
    }
  });

  it('nothing playing → neutral roles; override wins over artwork', () => {
    const tl = new PaletteTimeline();
    tl.reset(null, 0);
    expect(tl.update(5000, 0)).toEqual(NEUTRAL_ROLES);
    const ov = new PaletteTimeline('00ff88,101010');
    ov.reset(1, 0);
    ov.setArtwork(cover, 0);
    expect(ov.source).toBe('override');
    const fb = new PaletteTimeline('fallback');
    fb.reset(1, 0);
    fb.setArtwork(cover, 0);
    expect(fb.source).toBe('fallback');
  });
});

describe('camera view (parallax)', () => {
  const rest = { position: { x: 0, y: 0, z: 1373.7 }, rotation: { x: 0, y: 0, z: 0 }, fov: 40 };
  it('rest camera = rest view', () => {
    const v = cameraView(rest, 40, 1373.7);
    for (const k of Object.keys(REST_VIEW) as (keyof typeof REST_VIEW)[]) expect(v[k]).toBeCloseTo(REST_VIEW[k], 9);
  });
  it('roll follows fully, translation by the parallax factor, narrower fov zooms in', () => {
    const v = cameraView({ ...rest, position: { x: 500, y: 0, z: 1373.7 }, rotation: { x: 0, y: 0, z: 0.5 }, fov: 30 }, 40, 1373.7);
    expect(v.roll).toBe(0.5);
    expect(v.fovZoom).toBeGreaterThan(1);
    expect(layerView(v, 0.05).x).toBeCloseTo(0.025, 6);
    expect(layerView(v, 0.5).x).toBeGreaterThan(layerView(v, 0.05).x);
    // looking left (yaw +) moves the view centre to −x
    expect(cameraView({ ...rest, rotation: { x: 0, y: 0.2, z: 0 } }, 40, 1373.7).rotX).toBeLessThan(0);
    // flying far forward does not explode
    expect(cameraView({ ...rest, position: { x: 0, y: 0, z: -9000 } }, 40, 1373.7).dolly).toBe(3);
  });
});
