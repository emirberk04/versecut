// Shared album-cover state (package 2A). The CoverLayer owns the cover's lifecycle (artwork →
// stats + GPU textures → the song's CoverPlan) and writes it here; the TextLayer reads the
// cover-in-type lines / fill textures and the title-return moment, the DecorLayer the emblem
// moments, the plate blocks and the cover pieces on screen. One store per scene (like the
// palette store), so two stages never share a cover.
//
// `momentAt(frame)` is pure in the frame (windows from the plan at the frame's tempo, preferring
// frame.music) so every layer agrees on the moment without depending on the update order.
import type { Scene, Texture } from 'three';
import type { DirectorFrame, Plan } from '../../core/types';
import { EMPTY_COVER_PLAN, type CoverPlan } from '../cover/coverPlan';
import type { CoverStats } from '../cover/coverStats';
import { WindowCache, activeWindow, frameBeatSec, momentClock, type MomentClock } from '../cover/instrumental';
import { momentFor, type Moment, type MomentKind } from '../cover/moments';
import type { TypeRole } from '../text/typeSystem';

/** screen rect [x0, y0, x1, y1] in screen heights (centre 0, +y up) */
export type ScreenRect = [number, number, number, number];

export interface ActiveMoment {
  moment: Moment;
  /** the kind played now (words → title / none under the type-wall scene) */
  kind: MomentKind;
  start: number;
  end: number;
  clock: MomentClock;
}

export class CoverStore {
  /** the song's plan the cover plan was built for */
  songPlan: Plan | null = null;
  plan: CoverPlan = EMPTY_COVER_PLAN;
  /** bumps whenever `plan` changes (consumers rebuild schedules) */
  version = 0;
  stats: CoverStats | null = null;
  /** the cover as loaded (sRGB) and its fill versions for type (dark ground: lifted, paper: deepened) */
  texture: Texture | null = null;
  typeTextures: { dark: Texture | null; light: Texture | null } = { dark: null, light: null };
  /** the song's primary type role (written by the TextLayer) — ghost words of the hook use it */
  face: TypeRole | null = null;
  /** background scene id of the frame (written by the BackgroundLayer; null until chosen) */
  sceneId: string | null = null;
  /** cover pieces on screen this frame (decor keeps off them) and whether one counts as a decor item */
  rects: ScreenRect[] = [];
  pieces = 0;
  private readonly cache = new WindowCache();

  setPlan(songPlan: Plan | null, plan: CoverPlan): void {
    this.songPlan = songPlan;
    this.plan = plan;
    this.version++;
  }

  /** The instrumental moment playing at this frame (null: none). */
  momentAt(frame: Pick<DirectorFrame, 'time' | 'beat' | 'music'>): ActiveMoment | null {
    if (!this.plan.moments.length || !this.songPlan) return null;
    const bs = frameBeatSec(frame);
    const aw = activeWindow(this.cache.get(this.songPlan, bs), frame.time, frame.music ?? null);
    if (!aw) return null;
    const moment = momentFor(this.plan.moments, aw.window.key);
    if (!moment) return null;
    let kind = moment.kind;
    // the type-wall scene already is a wall of the song's words: the ghosted hook would double it
    if (kind === 'words' && this.sceneId === 'type-wall') kind = 'title';
    return { moment, kind, start: aw.start, end: aw.end, clock: momentClock(aw, frame.time, bs, moment.shotBeats, frame.music ?? null) };
  }

  reset(): void {
    this.songPlan = null;
    this.plan = EMPTY_COVER_PLAN;
    this.version++;
    this.stats = null;
    this.texture = null;
    this.typeTextures = { dark: null, light: null };
    this.rects = [];
    this.pieces = 0;
  }
}

const KEY = 'coverStore';

export function getCoverStore(scene: Scene): CoverStore {
  let s = scene.userData[KEY] as CoverStore | undefined;
  if (!s) {
    s = new CoverStore();
    scene.userData[KEY] = s;
  }
  return s;
}
