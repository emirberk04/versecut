// Shared background-scene state of the frame (text materials). The BackgroundLayer owns the
// scene lifecycle (neutral → chosen, 1 s crossfade) and writes here every frame; the TextLayer
// reads which scene the lyric is standing in, how far the crossfade is and the scene plane
// (camera view of the base field) so a text material can pin a pattern to the same plane as
// the scene (dither cells). One store per scene, like the palette store.
import type { Scene } from 'three';

export interface SceneLinkView {
  /** scene-plane offset (screen heights), zoom, roll (rad) — the base field's layerView */
  x: number;
  y: number;
  zoom: number;
  roll: number;
}

/** package 22: the one light everything in the frame stands in (screen heights, centre 0; colour linear) */
export interface SceneLight { x: number; y: number; k: number; rgb: [number, number, number] }
/** the key light of a scene without a visible source */
export const DEFAULT_LIGHT = { x: -0.55, y: 0.6, k: 0.35 } as const;

export class SceneLink {
  /** what lights the lyric, the drawings and the object this frame: the scene's own source, or the song's object while it is on stage */
  light: SceneLight = { ...DEFAULT_LIGHT, rgb: [1, 1, 1] };
  /** where the scene alone would be lit from (the object takes its key light from here) */
  sceneLightX = DEFAULT_LIGHT.x as number;
  /** the object on stage as a lamp (written by the SculptureLayer), k = 0 when it is not there */
  object: SceneLight = { x: 0, y: 0, k: 0, rgb: [1, 1, 1] };
  /** 0..1 how wet the frame is (rain-glass story): the letters bead */
  wet = 0;
  /** the neutral (pre-lock) scene and the song's chosen scene (null until chosen) */
  neutralId: string | null = null;
  id: string | null = null;
  /** 0..1 weight of the chosen scene (crossfade from the neutral one) */
  fade = 0;
  view: SceneLinkView = { x: 0, y: 0, zoom: 1, roll: 0 };
  /** dither scene: cell size in screen heights (0 = not drawn) */
  ditherCell = 0;
  /** the song's sculpture stands in the scene (src/layers/sculpture): the small emblem and the silhouettes give way */
  sculpture = false;
  /** the song ends on the word poster (src/layers/sculpture/finale.ts): no end title card */
  finale = false;

  reset(): void {
    this.neutralId = null;
    this.id = null;
    this.fade = 0;
    this.view = { x: 0, y: 0, zoom: 1, roll: 0 };
    this.light = { ...DEFAULT_LIGHT, rgb: [1, 1, 1] };
    this.object = { x: 0, y: 0, k: 0, rgb: [1, 1, 1] };
    this.wet = 0;
    this.ditherCell = 0;
    this.sculpture = false;
    this.finale = false;
  }
}

const KEY = 'sceneLink';

export function getSceneLink(scene: Scene): SceneLink {
  let s = scene.userData[KEY] as SceneLink | undefined;
  if (!s) {
    s = new SceneLink();
    scene.userData[KEY] = s;
  }
  return s;
}
