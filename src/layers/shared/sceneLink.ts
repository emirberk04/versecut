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

export class SceneLink {
  /** the neutral (pre-lock) scene and the song's chosen scene (null until chosen) */
  neutralId: string | null = null;
  id: string | null = null;
  /** 0..1 weight of the chosen scene (crossfade from the neutral one) */
  fade = 0;
  view: SceneLinkView = { x: 0, y: 0, zoom: 1, roll: 0 };
  /** dither scene: cell size in screen heights (0 = not drawn) */
  ditherCell = 0;

  reset(): void {
    this.neutralId = null;
    this.id = null;
    this.fade = 0;
    this.view = { x: 0, y: 0, zoom: 1, roll: 0 };
    this.ditherCell = 0;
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
