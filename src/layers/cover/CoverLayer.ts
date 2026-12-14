// CoverLayer (package 2A) — the album cover as material, and the instrumental moments.
//
//   artwork ──loadCoverImage──► stats + textures (once per song) ─┐
//   plan + stats + seed × kit ──buildCoverPlan──► CoverPlan ───────┴──► cover store (shared)
//
// Draws (screen-locked, under decor and text, over the background; renderOrder 30–36):
//   • plates of the lyric blocks: a duotone print (a side plate, or full frame behind a break)
//     or a collage of cut / torn squares of the cover's details jumping to new places on the bar;
//   • instrumental moments of kind 'cover' (tight crops hard-cut on the beat, the whole sleeve on
//     the last shot — or a duotone plate) and 'words' (the hook words ghosted large and slow).
// Moments of kind 'emblem' are drawn by the DecorLayer (emblem schedule), 'title' by the
// TextLayer's title card; all read the same `store.momentAt(frame)`.
// Cover-in-type (the hero word filled with the cover) is drawn by the TextLayer from the store.
//
// Rules kept here: nothing enters the lyric's box (the shader carves the live box, pieces are
// placed beside the section box and fade when a tracked word drifts onto them); the big ones
// (a full-frame plate, a peak moment) step back (calm) when another layer owns the big moment;
// paper polarity (inks from the roles as seen); no cover / a flat cover → nothing fires.
// Seek-safe: every frame is a function of song time (+ caches: textures, meshes, smoothed boxes).
import { MeshBasicMaterial, Matrix4, type Camera, type PerspectiveCamera, type Scene } from 'three';
import { Text } from 'troika-three-text';
import type { DirectorFrame, Plan } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { frameDark, lightRoom } from '../decor/frameRules';
import { visualInfo } from '../../debug/visualInfo';
import { songArc, isArcStage } from '../../plan/arc';
import { SectionBoxLatch, TextBoxTracker, lineScreenBoxes, projectToScreen, sideAwayFrom, type ScreenBox } from '../background/textBox';
import { bigEmblemBlocks, buildEmblemSchedule, chooseEmblem } from '../decor/emblem';
import { glyphBox, screenFade, screenRect } from '../decor/placement';
import { mixSrgb, toLinear, type RGB } from '../shared/color';
import { getCoverStore, type ActiveMoment, type CoverStore, type ScreenRect } from '../shared/coverStore';
import { boxCorners, getFocusRegistry, type FocusRegistry } from '../shared/focus';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import type { PaletteRoles } from '../shared/palette';
import { getEntranceMeta } from '../text/entrances';
import { applyCase, renderableText } from '../text/fonts';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import type { StyleFamily } from '../../plan/styleKit';
import { loadCoverImage, type CoverImage } from './coverImage';
import { cropUv, type CoverStats } from './coverStats';
import { buildCoverPlan, describeCoverPlan, hookWords, plateAt, type CoverPlate } from './coverPlan';
import { frameBeatSec } from './instrumental';
import { collageLayout, collageStep, plateSpot, rectOf, pieceBounds } from './layout';
import { COVER_ORDER, CoverPiece, type PieceLook } from './pieceMesh';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const CALM_RATE = 6;
const MAX_PIECES = 5;
/** words moment: depth of the screen-locked text plane, ghost opacity */
const WORD_DEPTH = 540;
const WORD_ALPHA = 0.16;

/** How the kit prints (halftone screen / grain / torn edges); the scene family wins where it prints itself. */
export const KIT_PRINT: Record<StyleFamily, { halftone: number; grain: number; torn: boolean }> = {
  editorial: { halftone: 1, grain: 0.02, torn: false },
  kinetic: { halftone: 0.8, grain: 0.02, torn: false },
  cinematic: { halftone: 0, grain: 0.05, torn: false },
  dreamy: { halftone: 0, grain: 0.035, torn: true },
  raw: { halftone: 0.4, grain: 0.07, torn: true },
  neon: { halftone: 0, grain: 0.025, torn: false },
};
const PRINT_SCENES = new Set(['halftone', 'riso', 'dither']);

/** Duotone inks from the roles as seen (paper-aware), linear. */
export function duotoneInks(roles: PaletteRoles, paper: number): { shadow: RGB; light: RGB } {
  const darkShadow = roles.deep.map((v) => v * 0.85) as RGB;
  const darkLight = mixSrgb(roles.accent, roles.glow, 0.45);
  // on paper the dark of the image is printed in ink, the light is the paper itself
  const paperShadow = mixSrgb(roles.text, roles.accent, 0.35);
  const paperLight = roles.deep;
  return {
    shadow: toLinear(mixSrgb(darkShadow, paperShadow, paper)),
    light: toLinear(mixSrgb(darkLight, paperLight, paper)),
  };
}

export class CoverLayer implements Layer {
  readonly id = 'cover';
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private store: CoverStore | null = null;
  private palette: PaletteStore | null = null;
  private focus: FocusRegistry | null = null;
  private aspect = 16 / 9;
  private track: TrackContext | null = null;
  private plan: Plan | null = null;
  private image: CoverImage | null = null;
  private token = 0;
  private planKey = '';
  private plate: CoverPiece | null = null;
  private pieces: CoverPiece[] = [];
  private words: Text[] = [];
  private wordsKey = '';
  private readonly textBox = new TextBoxTracker();
  private readonly lineBox = new TextBoxTracker();
  private readonly sectionBox = new SectionBoxLatch();
  private latchKey = -1;
  private calm = 0;
  /** 0..1: the title drop has the screen (smoothed) */
  private stage = 1;
  /** the plate that started inside a blackout: shown whole at the reopen */
  private cutPlate: CoverPlate | null = null;
  private readonly lm = new Matrix4();
  private readonly tm = new Matrix4();
  private readonly liveVP = new Matrix4();

  init(ctx: LayerContext): void {
    this.scene = ctx.scene;
    this.camera = ctx.camera;
    this.store = getCoverStore(ctx.scene);
    this.palette = getPaletteStore(ctx.scene);
    this.focus = getFocusRegistry(ctx.scene);
    this.aspect = ctx.viewport.aspect;
  }

  resize(vp: Viewport): void {
    this.aspect = vp.aspect;
  }

  onTrackChange(track: TrackContext | null): void {
    this.track = track;
    this.plan = null;
    this.clearMeshes();
    this.image?.dispose();
    this.image = null;
    this.store?.reset();
    this.planKey = '';
    this.textBox.reset();
    this.lineBox.reset();
    this.sectionBox.reset();
    this.calm = 0;
    visualInfo.cover = '';
    const token = ++this.token;
    const ov = getMotionOverrides();
    const url = track?.artworkDataUrl;
    // no cover (or `&cover=off`): the features simply do not fire — no image is invented
    if (!url || ov.cover === 'off' || typeof Image === 'undefined') { this.rebuild(); return; }
    loadCoverImage(url)
      .then((img) => {
        if (token !== this.token) { img?.dispose(); return; }
        this.image = img;
        if (this.store && img) {
          this.store.stats = img.stats;
          this.store.texture = img.texture;
          this.store.typeTextures = { dark: img.typeDark, light: img.typeLight };
        }
        this.planKey = '';
        this.rebuild();
      })
      .catch((e) => console.warn('[cover] artwork failed:', e));
  }

  setPlan(plan: Plan | null, opts?: { live?: boolean }): void {
    this.plan = plan;
    this.planKey = '';
    // package 6A: a live style swap of the same song keeps the pooled meshes (they are re-set
    // from the cover plan every frame), so nothing on screen disappears for a frame
    if (!opts?.live) this.clearMeshes();
    this.rebuild();
  }

  /** (Re)build the cover plan when the plan, the stats or the debug overrides changed. */
  private rebuild(): void {
    const store = this.store;
    if (!store) return;
    const ov = getMotionOverrides();
    const key = `${this.plan ? this.plan.seed : 'none'}|${this.image ? 'img' : '-'}|${ov.cover ?? ''}|${ov.instr ?? ''}|${ov.arc ?? ''}|${ov.emblem ?? ''}|${ov.decor ?? ''}`;
    if (key === this.planKey) return;
    this.planKey = key;
    const plan = this.plan;
    if (!plan) { store.setPlan(null, buildCoverPlan(null, { stats: null })); return; }
    const isBigEntrance = (id: string) => !!getEntranceMeta(id)?.isBig;
    const arc = songArc(plan, { force: isArcStage(ov.arc) ? ov.arc : null });
    // the emblem as the decor layer will draw it (forced off while &decor= forces line decor)
    const emblemForce = ov.decor ? 'off' : ov.emblem ?? null;
    const emblem = chooseEmblem(plan, { force: emblemForce });
    const emblemBig = emblem ? bigEmblemBlocks(buildEmblemSchedule(plan, { arc, isBigEntrance, force: emblemForce })) : new Set<number>();
    const stats: CoverStats | null = this.image?.stats ?? null;
    const cp = buildCoverPlan(plan, {
      stats, force: ov.cover ?? null, instrForce: ov.instr ?? null, arc, isBigEntrance,
      isPerGlyph: (id) => !!getEntranceMeta(id)?.perGlyph,
      emblem: !!emblem, emblemBigBlocks: emblemBig,
      title: !!this.track?.title.trim() && ov.titlecard !== 'off',
    });
    store.setPlan(plan, cp);
  }

  update(frame: DirectorFrame): void {
    const scene = this.scene;
    const store = this.store;
    const cam = this.camera;
    if (!scene || !store || !cam || !this.focus || !this.palette) return;
    this.rebuild();
    store.rects = [];
    store.pieces = 0;
    const wallDt = frame.jumped ? 0 : Math.min(0.1, Math.max(0, frame.dt));
    const aspect = this.aspect;

    // lyric boxes on screen (as the decor / background keep-outs, Stage 4d)
    this.liveVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const liveM = this.liveVP.elements;
    const lines = this.focus.all();
    const raw = lineScreenBoxes(lines, liveM, aspect);
    let lineKey = -1;
    for (const l of lines) if (l.onScreen) lineKey = Math.max(lineKey, l.lineIndex);
    this.lineBox.update(raw.line, wallDt, frame.jumped);
    const key = frame.lines[0]?.lineIndex ?? this.latchKey;
    this.latchKey = key;
    const sb = this.sectionBox.update(frame.jumped ? -2 - key : key, this.lineBox, lineKey) as ScreenBox;
    const live = (p: [number, number, number]) => projectToScreen(liveM, p[0], p[1], p[2], aspect);
    const wordRects: ScreenRect[] = [];
    for (const l of lines) {
      if (!l.onScreen) continue;
      for (const w of l.words) {
        if (!w.visible) continue;
        const r = screenRect(live, boxCorners(glyphBox(w)));
        if (r) wordRects.push(r);
      }
      for (const b of l.extras ?? []) {
        const r = screenRect(live, boxCorners(b));
        if (r) wordRects.push(r);
      }
    }

    // big moment owned elsewhere → the big cover pieces step back
    const other = (frame.bigMove.owner !== null && frame.bigMove.owner !== 'cover') || frame.camera.some((c) => c.big && c.progress < 1);
    const target = other ? 1 : 0;
    this.calm = frame.jumped ? target : this.calm + (target - this.calm) * (1 - Math.exp(-CALM_RATE * wallDt));

    // package 12B (11C frame rules): the pieces leave for the single light and the title drop; what
    // starts while the picture is cut to black is simply there at the reopen (no fade after a cut)
    const keepOut = frame.titleDrop ? 0 : 1;
    this.stage = frame.jumped || frameDark(frame) ? keepOut : this.stage + (keepOut - this.stage) * (1 - Math.exp(-CALM_RATE * wallDt));
    const room = lightRoom(frame) * this.stage;

    const cp = store.plan;
    const img = this.image;
    const roles = this.palette.roles;
    const paper = this.palette.paper;
    const kit = this.plan?.styleKit?.primary ?? 'editorial';
    const print = KIT_PRINT[kit];
    const scenePrints = store.sceneId ? PRINT_SCENES.has(store.sceneId) : false;
    const halftone = scenePrints ? 1 : store.sceneId === 'film-grit' ? 0 : print.halftone;
    const torn = store.sceneId === 'cut-paper' ? false : print.torn;
    const inks = duotoneInks(roles, paper);
    const st = img?.stats;
    const tone: [number, number] = st ? [clamp01(st.meanL - 2.1 * st.stdL), clamp01(st.meanL + 2.1 * st.stdL) || 1] : [0.1, 0.9];
    const duo: PieceLook = {
      mode: 'duotone', shadowInk: inks.shadow, lightInk: inks.light, tone, halftone, grain: print.grain, torn: false,
    };
    const keep = null; // nothing is carved out behind the words (pieces stand elsewhere and fade when crossed)

    const moment = room > 0.02 ? store.momentAt(frame) : null;
    const plate = cp.cover && img && room > 0.02 ? plateAt(cp, frame.time) : null;
    if (!plate) this.cutPlate = null;
    else if (frameDark(frame) && frame.time - plate.start < 1.2) this.cutPlate = plate;
    let info = '';
    let usedPlate = false;
    let usedPieces = 0;
    let usedWords = false;

    if (moment && img && moment.kind === 'cover') {
      usedPlate = true;
      info = this.drawCoverMoment(moment, img, st!, duo, print.grain, aspect, wordRects, keep);
    } else if (moment && moment.kind === 'words') {
      usedWords = true;
      info = this.drawWords(moment, roles, aspect);
    } else if (plate && img && st) {
      if (plate.kind === 'duotone') {
        usedPlate = true;
        info = this.drawDuotonePlate(plate, frame.time, img, duo, sb, aspect, wordRects, keep, room);
      } else {
        usedPieces = this.drawCollage(plate, frame, img, st, print.grain, torn, paper, roles, sb, aspect, wordRects, keep, room);
        info = `kolaj ${usedPieces} parça · adım ${collageStep(this.beatIndex(frame), this.collageBars(plate)) }`;
      }
    }
    if (!usedPlate && this.plate) this.plate.mesh.visible = false;
    for (let i = usedPieces; i < this.pieces.length; i++) this.pieces[i].mesh.visible = false;
    if (!usedWords) for (const t of this.words) t.visible = false;
    if (moment && !info) info = `an ${moment.kind} (${moment.moment.stage}${moment.moment.big ? ', büyük' : ''}) shot ${moment.clock.shot}${moment.clock.frozen ? ' donuk' : ''}${moment.clock.dropped ? ' drop' : ''}`;

    if (import.meta.env?.DEV) {
      const forced = cp.forced ? ` · ${cp.forced}` : '';
      visualInfo.cover = `kapak ${describeCoverPlan(cp)} · anlar ${cp.moments.map((m) => `${m.kind[0]}${m.big ? '!' : ''}`).join('') || '–'}${info ? ` · şimdi ${info}` : ''}${forced}`;
    }
  }

  private beatIndex(frame: DirectorFrame): number {
    return frame.beat.locked ? frame.beat.index : Math.floor(frame.time / frameBeatSec(frame));
  }

  private collageBars(p: CoverPlate): number {
    const pl = this.plan?.lines.find((l) => l.blockIndex === p.blockIndex);
    return pl?.section === 'chorus' ? 1 : 2;
  }

  private ensurePlate(img: CoverImage): CoverPiece {
    if (!this.plate) {
      this.plate = new CoverPiece(img.texture, COVER_ORDER.plate, this.plan?.seed ?? 1);
      this.scene!.add(this.plate.mesh);
    }
    this.plate.setMap(img.texture);
    return this.plate;
  }

  /** A duotone print of the cover: a quiet square plate on the empty side, or full frame behind a break. */
  private drawDuotonePlate(p: CoverPlate, t: number, img: CoverImage, look: PieceLook, sb: ScreenBox, aspect: number, words: ScreenRect[], keep: number[] | null, room = 1): string {
    const piece = this.ensurePlate(img);
    const fade = room * (this.cutPlate === p ? 1 : smooth((t - p.start) / 1.2)) * smooth((p.end - t) / 1.0);
    if (p.full) {
      const calm = p.big ? 1 - 0.75 * this.calm : 1;
      // a slow push-in across the block (quiet, never a bounce)
      const k = 1 + 0.04 * clamp01((t - p.start) / Math.max(1, p.end - p.start));
      const size = Math.max(aspect, 1) * 1.06 * k;
      piece.set({ x: 0, y: 0, w: size, h: size, rot: 0 }, [0, 0, 1, 1], look, 0.2 * fade * calm, keep, Math.floor(t * 12));
      this.store!.rects.push(rectOf(0, 0, aspect / 2, 0.5));
      return `duotone tam kare${p.big ? ' [büyük]' : ''}`;
    }
    const spot = plateSpot(sb, sideAwayFrom(sb, p.side), aspect, 0.62);
    if (!spot) { piece.mesh.visible = false; return 'duotone (yer yok)'; }
    const r = rectOf(spot.x, spot.y, spot.size / 2, spot.size / 2);
    const vis = screenFade(r, words, aspect, 0.015, [0.05, 0.4]);
    piece.set({ x: spot.x, y: spot.y, w: spot.size, h: spot.size, rot: 0 }, [0, 0, 1, 1], look, 0.55 * fade * vis, keep, Math.floor(t * 12));
    if (piece.mesh.visible) { this.store!.rects.push(r); this.store!.pieces++; }
    return `duotone ${spot.where} ×${spot.size.toFixed(2)}`;
  }

  /** Cut / torn squares of the cover's details on the empty side, jumping to a new layout on the bar. */
  private drawCollage(
    p: CoverPlate, frame: DirectorFrame, img: CoverImage, st: CoverStats, grain: number, torn: boolean, paper: number,
    roles: PaletteRoles, sb: ScreenBox, aspect: number, words: ScreenRect[], keep: number[] | null, room = 1,
  ): number {
    const t = frame.time;
    const bi = this.beatIndex(frame);
    const stepIdx = collageStep(bi, this.collageBars(p));
    const layout = collageLayout(sb, sideAwayFrom(sb, p.side), aspect, 4, st.crops.length, p.seed, stepIdx);
    // pieces are pasted one per beat at the start, then jump together; gone at the end (hard)
    const bs = frameBeatSec(frame);
    const shown = Math.min(layout.length, 1 + Math.floor(Math.max(0, t - p.start) / bs));
    const end = smooth((p.end - t) / 0.15);
    const shadowCol: RGB = paper > 0.5 ? toLinear(mixSrgb(roles.deep, roles.text, 0.5)) : [0, 0, 0];
    const rim: RGB = toLinear(paper > 0.5 ? mixSrgb(roles.deep, [1, 1, 1], 0.5) : mixSrgb(roles.glow, [1, 1, 1], 0.4));
    let n = 0;
    for (let i = 0; i < shown && i < MAX_PIECES; i++) {
      const c = layout[i];
      let piece = this.pieces[i];
      if (!piece) {
        piece = new CoverPiece(img.texture, COVER_ORDER.piece + (i % 2), (p.seed + i * 31) >>> 0);
        this.pieces[i] = piece;
        this.scene!.add(piece.mesh);
      }
      piece.setMap(img.texture);
      const crop = st.crops[c.crop];
      const vis = screenFade(pieceBounds(c), words, aspect, 0.012, [0.1, 0.5]);
      piece.set({ x: c.x, y: c.y, w: c.size, h: c.size, rot: c.rot }, cropUv(crop), {
        mode: 'raw', grain, torn, shadow: 1, shadowCol, paperRim: rim,
      }, 0.92 * end * vis * room, keep, Math.floor(t * 12));
      if (piece.mesh.visible) { this.store!.rects.push(pieceBounds(c)); n++; }
    }
    if (n) this.store!.pieces++;
    return n;
  }

  /** Instrumental: the sleeve itself, tight crops hard-cut on the beat, the whole cover on the last shot. */
  private drawCoverMoment(m: ActiveMoment, img: CoverImage, st: CoverStats, duo: PieceLook, grain: number, aspect: number, words: ScreenRect[], keep: number[] | null): string {
    const piece = this.ensurePlate(img);
    const c = m.clock;
    const style = m.moment.coverStyle ?? 'crops';
    const big = m.moment.big;
    const calm = big ? 1 - 0.6 * this.calm : 1;
    const base = (big ? 0.78 : 0.6) * calm + (1 - calm) * 0.5;
    // the last shot (the window ends inside it): the whole sleeve
    const last = c.last && c.shot > 0;
    const crops = st.crops;
    let uv: number[] = [0, 0, 1, 1];
    let label = 'bütün kapak';
    if (!last && crops.length && (style === 'crops' || c.shot > 0)) {
      const k = (c.shot + (m.moment.seed % crops.length)) % crops.length;
      uv = cropUv(crops[k]);
      label = `kesit ${k + 1}/${crops.length}`;
    }
    const alt = c.shot % 2 ? 1 : -1;
    const size = base * (style === 'duotone' ? 1 + 0.05 * c.progress : last ? 1 : c.shot % 3 === 1 ? 0.88 : 1);
    const x = last ? 0 : alt * 0.035 * aspect;
    const fade = smooth(c.since / 0.12) * smooth((c.dur - c.since) / 0.35);
    const r = rectOf(x, 0, size / 2, size / 2);
    const vis = words.length ? screenFade(r, words, aspect, 0.015, [0.05, 0.4]) : 1;
    const look: PieceLook = style === 'duotone' ? duo : { mode: 'raw', grain: grain * 0.7 };
    piece.set({ x, y: 0, w: size, h: size, rot: 0 }, uv, look, fade * vis, keep, Math.floor(c.t * 12));
    if (piece.mesh.visible) { this.store!.rects.push(r); this.store!.pieces++; }
    return `an kapak ${style} · ${label} · shot ${c.shot}${c.frozen ? ' donuk' : ''}${c.dropped ? ' drop' : ''}${big ? ' [büyük]' : ''}`;
  }

  /** Instrumental: the hook words ghosted large and slow, one per shot. */
  private drawWords(m: ActiveMoment, roles: PaletteRoles, aspect: number): string {
    const face = this.store?.face;
    const words = hookWords(this.plan);
    if (!face || !words.length) return 'an kelimeler (yüz yok)';
    const key = `${face.font.url}|${words.join(' ')}`;
    if (key !== this.wordsKey) {
      for (const t of this.words) { t.dispose(); t.removeFromParent(); }
      this.words = [];
      this.wordsKey = key;
      for (const w of words) {
        const t = new Text();
        t.text = renderableText(face.font, applyCase(w, face.transform));
        t.font = face.font.url;
        if (face.font.sdf) t.sdfGlyphSize = face.font.sdf;
        t.fontSize = 100;
        t.anchorX = 'center';
        t.anchorY = 'middle';
        t.letterSpacing = 0.02;
        t.whiteSpace = 'nowrap';
        t.material = new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
        t.renderOrder = COVER_ORDER.words;
        t.frustumCulled = false;
        t.matrixAutoUpdate = false;
        t.visible = false;
        const base = Text.prototype.onBeforeRender;
        t.onBeforeRender = (r, s, c, g, mat, grp) => {
          this.lockText(t, c);
          base.call(t, r, s, c, g, mat, grp);
        };
        t.sync();
        this.scene!.add(t);
        this.words.push(t);
      }
    }
    const c = m.clock;
    const i = c.shot % this.words.length;
    const fadeIn = smooth(c.shotT / 0.3);
    const fadeOut = smooth((1 - c.shotT) / 0.25);
    const edge = smooth(c.since / 0.3) * smooth((c.dur - c.since) / 0.4);
    const calm = m.moment.big ? 1 - 0.6 * this.calm : 1;
    this.words.forEach((t, k) => {
      t.visible = k === i;
      if (k !== i) return;
      const b = t.textRenderInfo?.blockBounds;
      const wEm = b ? (b[2] - b[0]) / 100 : 3;
      // cap ≈ 0.5 screen h, never wider than the screen
      const h = Math.min(m.moment.big ? 0.62 : 0.5, (0.92 * aspect) / Math.max(0.5, wEm));
      const drift = (0.5 - c.shotT) * 0.08 * (c.shot % 2 ? 1 : -1);
      t.userData.place = { x: drift * aspect, y: 0, h };
      t.color = (roles.text[0] * 255 << 16) | (roles.text[1] * 255 << 8) | (roles.text[2] * 255);
      t.fillOpacity = WORD_ALPHA * fadeIn * fadeOut * edge * calm;
    });
    return `an kelimeler «${words[i]}» shot ${c.shot}${c.frozen ? ' donuk' : ''}`;
  }

  private lockText(t: Text, camera: Camera): void {
    const cam = camera as PerspectiveCamera;
    const p = t.userData.place as { x: number; y: number; h: number } | undefined;
    if (!p) return;
    const k = 2 * WORD_DEPTH * Math.tan(((cam.fov ?? 40) * Math.PI) / 360);
    const s = (p.h * k) / 100;
    this.lm.set(
      s, 0, 0, p.x * k,
      0, s, 0, p.y * k,
      0, 0, s, -WORD_DEPTH,
      0, 0, 0, 1,
    );
    t.matrixWorld.multiplyMatrices(this.tm.copy(camera.matrixWorld), this.lm);
  }

  private clearMeshes(): void {
    this.plate?.dispose();
    this.plate = null;
    for (const p of this.pieces) p.dispose();
    this.pieces = [];
    for (const t of this.words) { t.dispose(); t.removeFromParent(); }
    this.words = [];
    this.wordsKey = '';
  }

  dispose(): void {
    this.clearMeshes();
    this.image?.dispose();
    this.image = null;
    this.store?.reset();
  }
}
