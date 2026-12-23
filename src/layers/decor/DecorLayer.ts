// DecorLayer (Stage 5) — the meaning layer: concept effects (animated Noto emoji, hand-drawn
// Rough.js drawings) and follower symbols attached to the lyric's words.
//
//   plan ──buildDecorSchedule──► ≤ 2 cues per line (deterministic: seed + plan; ./schedule.ts)
//   frame.lines × cues ──► ≤ 2 items on screen (./items.ts, ./doodleItem.ts), placed from the word boxes the
//   TextLayer publishes (focus registry), coloured from the palette store, drawn between the
//   background and the text (renderOrder 40–98; the text is 99/100).
//
// Seek-safe: items are rebuilt from (song time, line state) every frame; only caches persist
// (meshes, Lottie players, the free slot found for a line, the smoothed lyric box used by the
// screen-space pieces — snapped on frame.jumped). Items die with their line.
//
// Package 1: the song's emblem (./emblem.ts, ./emblemItem.ts) — one central drawing that
// returns along the song arc (src/plan/arc.ts); it takes one of the MAX_DECOR_ON_SCREEN slots
// while it is shown, and the arc scales the line decor (density, unlocks) through the schedule.
//
// "One big thing at a time": silhouettes and emoji rain / rise are scheduled only where the
// block's big-move budget has room (schedule.ts) and, at runtime, step back (`calm`) whenever
// the camera or the text owns the big moment (frame.bigMove.owner / a big camera cue).
import { Matrix4, PerspectiveCamera, type Scene } from 'three';
import type { DirectorFrame, Plan } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { debugControls, visualInfo } from '../../debug/visualInfo';
import { SectionBoxLatch, TextBoxTracker, lineScreenBoxes, projectToScreen } from '../background/textBox';
import { boxCorners, getFocusRegistry, type FocusBox, type FocusRegistry } from '../shared/focus';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import { getCoverStore, type CoverStore } from '../shared/coverStore';
import { getEntranceMeta } from '../text/entrances';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { EmojiLibrary } from './emoji';
import { frameDark, frameHeld, isTitleDrop, lightRoom } from './frameRules';
import { StickerLibrary } from './stickers';
import { STYLE_FAMILIES, type StyleFamily } from '../../plan/styleKit';
import { DoodleItem } from './doodleItem';
import { DOODLE_IDS, type DoodleId } from './doodles';
import { createItem, type DecorItem, type ItemContext, type Project } from './items';
import { glyphBox, screenRect, type Rect } from './placement';
import { buildDecorSchedule, decorKit, kitFor, type DecorScheduleOptions } from './schedule';
import { DECOR_KINDS, FOLLOWER_IDS, type DecorCue, type DecorKind, type FollowerId, type ParticleMode } from './types';
import { describeArc, isArcStage, songArc, type SongArc } from '../../plan/arc';
import { defaultConcepts } from '../../plan/concepts';
import { bigEmblemBlocks, buildEmblemSchedule, emblemAt, type EmblemSchedule } from './emblem';
import { EmblemItem } from './emblemItem';
import { payoffHold, payoffImpact } from '../../plan/payoff';
import { planStyle } from '../../plan/profile';
import { applyViewWindow, liveView } from '../../stage/viewInset';
import { getSceneLink, type SceneLink } from '../shared/sceneLink';
import { litRoles } from './litRoles';
import { PEN_META, choosePen, type PenId } from './pens';

/** Stage 6E: decor items on screen at once (both lines of a transition together) */
export const MAX_DECOR_ON_SCREEN = 2;

/** `&decor=` / panel value → schedule options */
export function decorForce(value: string | null | undefined, follower?: string | null): Pick<DecorScheduleOptions, 'force' | 'forceParticles' | 'forceFollower' | 'forceDoodle' | 'density'> {
  const f = FOLLOWER_IDS.includes(follower as FollowerId) ? (follower as FollowerId) : null;
  if (!value) return { force: null, forceFollower: f };
  if (value === 'off') return { force: 'off' };
  if (value === 'dense' || value === 'sparse') return { force: null, forceFollower: f, density: value };
  if (DOODLE_IDS.includes(value as DoodleId)) return { force: 'doodle', forceDoodle: value as DoodleId };
  const particles: Record<string, ParticleMode> = { 'emoji-rain': 'rain', 'emoji-rise': 'rise', 'emoji-burst': 'burst' };
  if (particles[value]) return { force: 'emoji-particles', forceParticles: particles[value], forceFollower: f };
  if (DECOR_KINDS.includes(value as DecorKind)) return { force: value as DecorKind, forceFollower: f };
  if (FOLLOWER_IDS.includes(value as FollowerId)) return { force: 'follower', forceFollower: value as FollowerId };
  return { force: null, forceFollower: f };
}

const CALM_RATE = 6;
/** package 3: share of the decor's alpha taken away at the end of a full-strength payoff anticipation */
const PAYOFF_DECOR_CLEAR = 0.85;

export class DecorLayer implements Layer {
  readonly id = 'decor';
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private store: PaletteStore | null = null;
  private focus: FocusRegistry | null = null;
  private aspect = 16 / 9;
  private plan: Plan | null = null;
  private schedule: DecorCue[][] = [];
  private scheduleKey = '';
  private readonly lib = new EmojiLibrary();
  private readonly stickers = new StickerLibrary();
  /** package 12B (11C rules): items that would have started in a blackout — they stay out for their line */
  private readonly missed = new Set<number>();
  /** items that have been on screen (a blackout does not take those away) */
  private readonly begun = new Set<number>();
  /** key: lineIndex × 2 + slot */
  private readonly items = new Map<number, { cue: DecorCue; item: DecorItem }>();
  private readonly restCam = new PerspectiveCamera(40, 16 / 9, 10, 10000);
  private readonly restVP = new Matrix4();
  /** Stage 6D: world roll the resting camera is turned by */
  private restRoll = 0;
  private readonly liveVP = new Matrix4();
  private readonly textBox = new TextBoxTracker();
  private readonly lineBox = new TextBoxTracker();
  private readonly sectionBox = new SectionBoxLatch();
  private latchKey = -1;
  private calm = 0;
  private arc: SongArc | null = null;
  private emblem: EmblemSchedule = { choice: null, appearances: [] };
  private emblemItem: EmblemItem | null = null;
  /** package 2A: the album cover (instrumental moments, plate blocks, pieces on screen) */
  private cover: CoverStore | null = null;
  /** package 11B: the background scene the song stands in (scene ↔ decor affinity, the pen) */
  private sceneLink: SceneLink | null = null;
  /** the song's pen (kit + scene + seed); items capture it when they are built */
  private pen: PenId = 'plain';

  init(ctx: LayerContext): void {
    this.scene = ctx.scene;
    this.camera = ctx.camera;
    this.store = getPaletteStore(ctx.scene);
    this.focus = getFocusRegistry(ctx.scene);
    this.cover = getCoverStore(ctx.scene);
    this.sceneLink = getSceneLink(ctx.scene);
    this.resize(ctx.viewport);
  }

  resize(vp: Viewport): void {
    this.aspect = vp.aspect;
    const cam = this.camera;
    if (cam) {
      // the resting stage camera (Stage: FOV 40, z = 0 plane exactly STAGE_HEIGHT tall)
      this.restCam.fov = cam.fov;
      this.restCam.near = cam.near;
      this.restCam.far = cam.far;
      this.restCam.aspect = vp.aspect;
      this.restCam.position.set(0, 0, vp.height / 2 / Math.tan((cam.fov * Math.PI) / 360));
      this.restCam.rotation.set(0, 0, this.restRoll);
      this.restCam.updateProjectionMatrix();
      applyViewWindow(this.restCam, liveView.window);
      this.restCam.updateMatrixWorld(true);
      this.restVP.multiplyMatrices(this.restCam.projectionMatrix, this.restCam.matrixWorldInverse);
    }
    // slots were found for the old layout
    this.clearItems();
  }

  onTrackChange(_track: TrackContext | null): void {
    this.clearItems();
    this.lib.clear();
    this.stickers.clear();
    this.plan = null;
    this.schedule = [];
    this.scheduleKey = '';
    this.textBox.reset();
    this.lineBox.reset();
    this.sectionBox.reset();
    this.calm = 0;
    visualInfo.decor = '';
  }

  private viewVersion = -1;

  setPlan(plan: Plan | null, opts?: { live?: boolean }): void {
    // package 6A: a live style swap keeps the items of the lines on screen (and the emblem being
    // shown) until they leave; the new schedule takes over line by line
    const live = !!opts?.live && !!plan && !!this.plan && plan.lyrics === this.plan.lyrics;
    this.keepCues.clear();
    if (live) {
      for (const key of this.items.keys()) {
        const li = Math.floor(key / 2);
        if (!this.keepCues.has(li)) this.keepCues.set(li, this.schedule[li] ?? []);
      }
      this.keepEmblem = this.emblemItem ? this.emblem : null;
    } else {
      this.keepEmblem = null;
    }
    this.plan = plan;
    this.scheduleKey = '';
    this.liveSwap = live;
    if (!live) this.clearItems();
  }

  /** package 6A: cues of lines on screen at a live swap (until the line leaves) */
  private readonly keepCues = new Map<number, DecorCue[]>();
  private keepEmblem: EmblemSchedule | null = null;
  private liveSwap = false;
  /** the schedule as built (keepCues are laid over it) */
  private fresh: DecorCue[][] = [];

  /** debug `&decor=` (panel / URL) wins; else the style profile's decor level (package 6A) */
  private decorChoice(): string {
    const o = getMotionOverrides();
    const dbg = debugControls.decor ?? o.decor;
    if (dbg) return dbg;
    const d = planStyle(this.plan).profile.decor;
    return d === 'off' || d === 'sparse' || d === 'dense' ? d : '';
  }

  private forceKey(): string {
    const o = getMotionOverrides();
    return `${this.decorChoice()}|${o.follower ?? ''}|${o.kit ?? ''}|${o.arc ?? ''}|${o.emblem ?? ''}|${this.cover?.version ?? 0}|${this.sceneLink?.id ?? ''}|${o.pen ?? ''}|${o.emblang ?? ''}`;
  }

  private ensureSchedule(): void {
    const key = this.forceKey();
    if (key === this.scheduleKey) return;
    // package 11B: the scene is chosen at the mood lock — the marks already on screen stay (like a
    // live style swap), the new scene leans the lines still to come
    const prevScene = this.scheduleKey.split('|')[6];
    if (this.scheduleKey && prevScene !== key.split('|')[6] && key.split('|').slice(0, 6).join('|') === this.scheduleKey.split('|').slice(0, 6).join('|')) {
      for (const k of this.items.keys()) {
        const li = Math.floor(k / 2);
        if (!this.keepCues.has(li)) this.keepCues.set(li, this.schedule[li] ?? []);
      }
      this.keepEmblem = this.emblemItem ? this.emblem : null;
      this.liveSwap = true;
    }
    this.scheduleKey = key;
    const [decor, follower, kit, arcForce, emblemForce, , sceneId, penForce, langForce] = key.split('|');
    const decorKitNow = STYLE_FAMILIES.includes(kit as StyleFamily) ? kitFor(kit as StyleFamily) : decorKit(this.plan, null);
    this.pen = choosePen(decorKitNow, sceneId || null, this.plan?.seed ?? 0, penForce || null);
    const isBigEntrance = (id: string) => !!getEntranceMeta(id)?.isBig;
    this.arc = this.plan ? songArc(this.plan, { force: isArcStage(arcForce) ? arcForce : null }) : null;
    const forced = decorForce(decor || null, follower || null);
    // the emblem is the song's own image: off while the debug forces line decor (&decor=…)
    this.emblem = buildEmblemSchedule(this.plan, {
      arc: this.arc ?? undefined, isBigEntrance, force: forced.force ? 'off' : emblemForce || null,
      // package 2A: emblem moments in instrumental windows; other moments keep the emblem off their screen
      moments: this.cover?.songPlan === this.plan ? this.cover?.plan.moments : undefined,
      language: langForce || null,
    });
    // blocks holding a big emblem or a cover plate: no big decor of the line schedule there
    const coverBlocks = this.cover?.songPlan === this.plan ? this.cover?.plan.plateBlocks : undefined;
    const bigBlocks = new Set([...bigEmblemBlocks(this.emblem), ...(coverBlocks ?? [])]);
    this.schedule = buildDecorSchedule(this.plan, {
      isBigEntrance,
      ...forced,
      kit: STYLE_FAMILIES.includes(kit as StyleFamily) ? kitFor(kit as StyleFamily) : null,
      arc: this.arc,
      emblemBig: bigBlocks,
      scene: sceneId || null,
    });
    this.fresh = this.schedule.slice();
    for (const [li, cues] of this.keepCues) this.schedule[li] = cues;
    if (!this.liveSwap) this.clearItems();
    this.liveSwap = false;
    // load the song's emojis ahead of their lines
    for (const c of this.schedule.flat()) {
      if (c.emoji) this.lib.preload(c.emoji);
      for (const s of c.sticker ?? []) this.stickers.preload(s);
    }
  }

  update(frame: DirectorFrame): void {
    if (!this.scene || !this.camera || !this.focus || !this.store) return;
    this.ensureSchedule();
    const wallDt = frame.jumped ? 0 : Math.min(0.1, Math.max(0, frame.dt));

    // live camera of the last drawn frame (the CameraLayer updates after us)
    const cam = this.camera;
    // package 6A: the resting camera shares the stage's view inset (picture scaled beside a UI sheet)
    if (this.viewVersion !== liveView.version) {
      this.viewVersion = liveView.version;
      applyViewWindow(this.restCam, liveView.window);
      this.restVP.multiplyMatrices(this.restCam.projectionMatrix, this.restCam.matrixWorldInverse);
    }
    // Stage 6D: the resting camera of a turned world is turned with it
    const worldRoll = frame.worldRoll ?? 0;
    if (worldRoll !== this.restRoll) {
      this.restRoll = worldRoll;
      this.restCam.rotation.set(0, 0, worldRoll);
      this.restCam.updateMatrixWorld(true);
      this.restVP.multiplyMatrices(this.restCam.projectionMatrix, this.restCam.matrixWorldInverse);
    }
    this.liveVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const liveM = this.liveVP.elements;
    const restM = this.restVP.elements;
    const aspect = this.aspect;
    const live: Project = (p) => projectToScreen(liveM, p[0], p[1], p[2], aspect);
    const rest: Project = (p) => projectToScreen(restM, p[0], p[1], p[2], aspect);

    // lyric boxes on screen (same logic as the background keep-out, Stage 4d)
    const lines = this.focus.all();
    const raw = lineScreenBoxes(lines, liveM, aspect);
    const tb = this.textBox.update(raw.shown, wallDt, frame.jumped);
    let lineKey = -1;
    for (const l of lines) if (l.onScreen) lineKey = Math.max(lineKey, l.lineIndex);
    // the whole line's box, latched per line: a silhouette picks its side once, it never drifts
    this.lineBox.update(raw.line, wallDt, frame.jumped);
    const key = frame.lines[0]?.lineIndex ?? this.latchKey;
    this.latchKey = key;
    const sb = this.sectionBox.update(frame.jumped ? -2 - key : key, this.lineBox, lineKey);

    // big moment owned elsewhere → big decor steps back (smoothed; snapped on a jump)
    const other = (frame.bigMove.owner !== null && frame.bigMove.owner !== 'decor') || frame.camera.some((c) => c.big && c.progress < 1);
    // package 3: before a payoff the decor clears (contrast by subtraction); on the hit the emblem swells once
    const pay = frame.music?.payoff;
    const dim = 1 - PAYOFF_DECOR_CLEAR * payoffHold(pay);
    const pulse = payoffImpact(pay, frame.time, 0.35);
    const target = other ? 1 : 0;
    this.calm = frame.jumped ? target : this.calm + (target - this.calm) * (1 - Math.exp(-CALM_RATE * wallDt));

    // package 11C frame rules: nothing starts in a blackout, nothing big beside the single light
    const dark = frameDark(frame);
    const room1 = lightRoom(frame);
    if (frame.jumped) { this.missed.clear(); this.begun.clear(); }
    // package 22: the drawings take the light of the frame too (a hair of its colour in every ink)
    const roles = litRoles(this.store.roles, this.sceneLink?.light ?? null, this.store.paper);
    const seen = new Set<number>();
    const infos: string[] = [];
    // ≤ MAX_DECOR_ON_SCREEN items at once: the leaving line keeps what it shows (it fades in the
    // first 40 % of a transition); the arriving line's items wait for the room. The song emblem,
    // while it is shown, takes one slot first.
    // package 2A: the instrumental moment of this frame (emblem moments show only while theirs is live)
    const moment = this.cover?.momentAt(frame) ?? null;
    const emblemMoment = moment && moment.kind === 'emblem'
      ? { key: moment.moment.key, shot: moment.clock.shot, shotT: moment.clock.shotT, frozen: moment.clock.frozen } : null;
    // package 6A: the kept lines return to the new schedule once they are off screen
    for (const li of [...this.keepCues.keys()]) {
      if (frame.lines.some((l) => l.lineIndex === li)) continue;
      this.keepCues.delete(li);
      this.schedule[li] = this.fresh[li] ?? [];
    }
    if (this.keepEmblem && (frame.jumped || !emblemAt(this.keepEmblem, frame.time))) this.keepEmblem = null;
    const app = emblemAt(this.keepEmblem ?? this.emblem, frame.time);
    const appShown = !!app && (app.moment === undefined || emblemMoment?.key === app.moment);
    if (!app || this.emblemItem?.appearance !== app) {
      this.emblemItem?.dispose();
      this.emblemItem = null;
    }
    if (app && !this.emblemItem) {
      this.emblemItem = new EmblemItem(app, decorKit(this.plan, null)?.primary ?? 'editorial', this.pen, this.emblem.choice?.language ?? 'drawing');
      this.scene.add(this.emblemItem.object);
    }
    // cover pieces on screen (a plate / a collage) take one slot too
    let room = MAX_DECOR_ON_SCREEN - (appShown && !this.sceneLink?.sculpture ? 1 : 0) - Math.min(1, this.cover?.pieces ?? 0);
    const coverRects = (this.cover?.rects ?? []) as Rect[];
    const emblemFamily = this.emblem.choice ? this.familyOf(this.emblem.choice.conceptId) : null;
    const allRects: Rect[] = [];
    // a next-line preview (ghost) is lyric too: the emblem / big decor never covers it
    for (const lf of lines) {
      if (!lf.ghost) continue;
      allRects.push(...lf.words.map((w) => screenRect(live, boxCorners(glyphBox(w)))).filter((r): r is Rect => !!r));
    }
    for (const dl of frame.lines) {
      const cues = this.schedule[dl.lineIndex] ?? [];
      const lf = this.focus.line(dl.lineIndex);
      if (!cues.length || !lf || !lf.onScreen) continue;
      if (isTitleDrop(frame, dl.lineIndex)) continue; // the song's name stands alone
      // the words shown so far (+ the next), on screen now
      const shown: Rect[] = [];
      let last = -1;
      lf.words.forEach((w, i) => { if (w.visible) last = i; });
      for (let i = 0; i <= Math.min(lf.words.length - 1, last + 1); i++) {
        const r = screenRect(live, boxCorners(glyphBox(lf.words[i])));
        if (r) shown.push(r);
      }
      // Stage 6D: echo-grid copies are lyric too (decor never enters them)
      for (const b of lf.extras ?? []) {
        const r = screenRect(live, boxCorners(b));
        if (r) shown.push(r);
      }
      allRects.push(...lf.words.filter((w) => w.visible).map((w) => screenRect(live, boxCorners(glyphBox(w)))).filter((r): r is Rect => !!r));
      // items that hug a word first: the line's "beside" item keeps off what they take
      const entries: { cue: DecorCue; item: DecorItem }[] = [];
      for (const cue of cues) {
        const key = dl.lineIndex * 2 + (cue.slot ?? 0);
        let entry = this.items.get(key);
        if (!entry || entry.cue !== cue) {
          entry?.item.dispose();
          const item = cue.kind === 'doodle' ? new DoodleItem(cue) : createItem(cue, this.lib, this.stickers);
          if (!item) continue;
          item.object.visible = false;
          this.scene.add(item.object);
          entry = { cue, item };
          this.items.set(key, entry);
        }
        seen.add(key);
        entries.push(entry);
      }
      entries.sort((a, b) => Number(!!b.item.hugs) - Number(!!a.item.hugs));
      const obstacles: FocusBox[] = [];
      for (const { cue, item } of entries) {
        // the emblem on screen IS the song's image of this concept: its emoji / drawing step back
        if (app && emblemFamily && cue.kind !== 'doodle' && cue.kind !== 'follower' && cue.conceptId && this.familyOf(cue.conceptId) === emblemFamily) {
          item.object.visible = false;
          continue;
        }
        const ikey = dl.lineIndex * 2 + (cue.slot ?? 0);
        if (room <= 0 || this.missed.has(ikey)) {
          item.object.visible = false;
          continue;
        }
        const ctx: ItemContext = {
          frame, dl, cue, line: lf, roles, live, rest, aspect, wordRects: coverRects.length ? [...shown, ...coverRects] : shown, textBox: tb, sectionBox: sb,
          calm: cue.big ? this.calm : 0, dim: cue.big ? dim * room1 : dim, beat: frame.beat, obstacles: [...obstacles], pen: this.pen,
        };
        item.update(ctx);
        if (item.object.visible) {
          if (dark && !this.begun.has(ikey)) {
            this.missed.add(ikey);
            item.object.visible = false;
            continue;
          }
          this.begun.add(ikey);
        }
        // the song's sculpture is the big image: no second one beside it
        if (cue.kind === 'silhouette' && this.sceneLink?.sculpture) item.object.visible = false;
        const occ = item.occupied?.();
        if (occ) obstacles.push(occ);
        if (item.object.visible) room--;
        const concept = cue.conceptId ?? (cue.kind === 'doodle' ? 'line' : 'character');
        infos.push(`${concept} → ${item.info}${cue.big ? ' [big]' : ''}`);
      }
    }
    // the emblem: screen-locked beside the lyric, kept off every word on screen
    const sculpture = (!!this.sceneLink?.sculpture || !!this.sceneLink?.finale) && !getMotionOverrides().emblem;
    if (this.emblemItem && sculpture) this.emblemItem.object.visible = false;
    else if (this.emblemItem) {
      this.emblemItem.update({
        time: frame.time, aspect, roles, textBox: tb, sectionBox: sb, wordRects: coverRects.length ? [...allRects, ...coverRects] : allRects,
        calm: pulse > 0.02 ? 0 : this.calm, dim: dim * room1, pulse, jumped: frame.jumped, moment: emblemMoment,
        dark, held: frameHeld(frame), clear: !!frame.titleDrop,
      });
    }
    for (const [key, e] of this.items) {
      if (!seen.has(key)) {
        e.item.dispose();
        this.items.delete(key);
        this.missed.delete(key);
        this.begun.delete(key);
      }
    }
    const l = frame.lines[0];
    const pl = l ? this.plan?.lines[l.lineIndex] : undefined;
    const lineConcept = pl ? `concept ${pl.conceptId ?? '–'}${pl.conceptId && pl.conceptWordIndex !== undefined && pl.conceptWordIndex >= 0 ? ` ("${l!.line.words[pl.conceptWordIndex]?.text ?? ''}")` : ''}` : '';
    const fk = this.scheduleKey.split('|');
    const forcedKey = [...fk.slice(0, 5), ...fk.slice(7)];
    const forced = forcedKey.join('') ? ` · forced ${forcedKey.join('|').replace(/\|+$/, '')}` : '';
    const kit = decorKit(this.plan, null);
    const kitTxt = (this.forceKey().split('|')[2] ? `hand ${this.forceKey().split('|')[2]} (&kit)` : kit ? `hand ${kit.primary}` : '')
      + ` · pen ${this.pen} (${PEN_META[this.pen].label}${getMotionOverrides().pen ? ', &pen' : `, scene ${this.sceneLink?.id ?? '–'}`})`;
    const ab = this.arc?.atTime(frame.time);
    const ch = this.emblem.choice;
    const next = this.emblem.appearances.find((a) => a.start > frame.time);
    const emblemTxt = !ch ? 'emblem off'
      : `emblem ${ch.conceptId} (${ch.source}${ch.hits ? ` ×${ch.hits}` : ''}, ${this.emblem.appearances.map((a) => a.stage[0]).join('')})`
        + (this.emblemItem?.object.visible ? ` · ${this.emblemItem.info}` : next ? ` · next ${next.stage} "${next.state.label}" at ${next.start.toFixed(1)} s` : '');
    visualInfo.arc = `arc ${ab ? describeArc(ab) : '–'}${this.arc?.forced ? ' (&arc)' : ''} · ${emblemTxt}`;
    visualInfo.decor = l ? `decor ${lineConcept} · ${infos.join(' · ') || 'nothing'} · ${kitTxt}${forced}` : `decor –${forced}`;
  }

  private familyOf(id: string): string {
    const e = defaultConcepts.entry(id);
    return e?.family ?? id;
  }

  private clearItems(): void {
    for (const e of this.items.values()) e.item.dispose();
    this.items.clear();
    this.missed.clear();
    this.begun.clear();
    this.emblemItem?.dispose();
    this.emblemItem = null;
  }

  dispose(): void {
    this.clearItems();
    this.lib.clear();
    this.stickers.clear();
  }
}
