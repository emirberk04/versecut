// Scene registry. To add a scene: ./myScene.ts exporting a SceneDef (copy gradient.ts), add
// its id to SceneId (./types.ts), register it below and give it a row in ../selectScene.ts.
import { candlelitScene } from './candlelit';
import { causticsScene } from './caustics';
import { celSkyScene } from './celSky';
import { charcoalPalimpsestScene } from './charcoalPalimpsest';
import { chromeRelicScene } from './chromeRelic';
import { colorCodeScene } from './colorCode';
import { cutPaperScene } from './cutPaper';
import { ditherScene } from './dither';
import { doubleExposureScene } from './doubleExposure';
import { eclipseTotalityScene } from './eclipseTotality';
import { filmGritScene } from './filmGrit';
import { glacierScene } from './glacier';
import { glowLinesScene } from './glowLines';
import { gradientScene } from './gradient';
import { halftoneScene } from './halftone';
import { inkWaterScene } from './inkWater';
import { metaballScene } from './metaball';
import { musicaVivaScene } from './musicaViva';
import { nebulaScene } from './nebula';
import { opArtScene } from './opArt';
import { pulsarRidgesScene } from './pulsarRidges';
import { rainGlassScene } from './rainGlass';
import { risoScene } from './riso';
import { stageLedScene } from './stageLed';
import { starfieldScene } from './starfield';
import { tapeMinimalScene } from './tapeMinimal';
import { titleListScene } from './titleList';
import { typeWallScene } from './typeWall';
import { voidLightScene } from './voidLight';
import { wordMapScene } from './wordMap';
import { wrappedShapesScene } from './wrappedShapes';
import type { SceneDef, SceneId } from './types';

export * from './types';

export const SCENES: Record<SceneId, SceneDef> = {
  gradient: gradientScene,
  nebula: nebulaScene,
  starfield: starfieldScene,
  'rain-glass': rainGlassScene,
  // Stage 4b: graphic styles — hard cuts on the beat / section, stepped texture, no drift
  halftone: halftoneScene,
  riso: risoScene,
  'cut-paper': cutPaperScene,
  'op-art': opArtScene,
  'type-wall': typeWallScene,
  'film-grit': filmGritScene,
  dither: ditherScene,
  'double-exposure': doubleExposureScene,
  'glow-lines': glowLinesScene,
  // Stage 6: kinetic family (visual music — discs hop on the beat and fuse)
  metaball: metaballScene,
  // Package 11D: one master reference each (see the file heads). Appended, so the seeded
  // selection jitter of the older scenes keeps its draws.
  'void-light': voidLightScene,
  'tape-minimal': tapeMinimalScene,
  'pulsar-ridges': pulsarRidgesScene,
  'charcoal-palimpsest': charcoalPalimpsestScene,
  'title-list': titleListScene,
  'ink-water': inkWaterScene,
  'musica-viva': musicaVivaScene,
  glacier: glacierScene,
  'word-map': wordMapScene,
  'cel-sky': celSkyScene,
  'wrapped-shapes': wrappedShapesScene,
  'color-code': colorCodeScene,
  // Package 12C, appended for the same reason
  'stage-led': stageLedScene,
  caustics: causticsScene,
  candlelit: candlelitScene,
  'eclipse-totality': eclipseTotalityScene,
  'chrome-relic': chromeRelicScene,
};

export const SCENE_IDS = Object.keys(SCENES) as SceneId[];

/** Scene shown before the song's mood is understood (with a calm "neutral" variation). */
export const NEUTRAL_SCENE: SceneId = 'gradient';

export const getScene = (id: string): SceneDef | undefined => (SCENES as Record<string, SceneDef>)[id];
export const isSceneId = (id: string | undefined | null): id is SceneId => !!id && id in SCENES;
