// BackgroundLayer (Stage 4) — the 4-layer background behind the text, under post-processing:
//   1. base shader    (gpu/BaseField: per-scene GLSL into a low-res RT, composited full screen)
//   2. particles      (gpu/ParticleField, instanced, analytic positions)
//   3. motif objects  (gpu/ParticleField with the song's motif concept, ./motifs.ts)
//   4. depth fog      (gpu/BaseField fog quad: flattens towards `deep`, more behind the text)
// Song identity: the scene is chosen once the mood is settled (./sceneState.ts, 1 s crossfade
// from the neutral gradient) and stays for the song; the palette comes from the album art
// (./paletteState.ts) and is published to the PaletteStore for the text layer. Per frame only
// intensities move (./drive.ts): section warmth / level, bass swell, beat pulse, onset sparks,
// RMS speed — all scaled down while another layer owns the big moment.
import { wallNow } from '../../core/clock';
import type { DirectorFrame, Plan, SongMood } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { isArcStage, songArc } from '../../plan/arc';
import { debugControls, visualInfo } from '../../debug/visualInfo';
import { srgbToOklab, toHex, toLinear, type RGB } from '../shared/color';
import { paperDisplay, rotateBackground, type PaletteRoles } from '../shared/palette';
import { chooseScript, COLOR_SCRIPTS, namedColours, scriptPalette, type ColorScript } from '../shared/songColor';
import { planTitleConcept } from '../../plan/titleConcept';
import { choosePolarity, profilePolarity, type PolarityChoice } from '../shared/polarity';
import { AUTO_STYLE, narrowPool, type EngineStyle } from '../../plan/profile';
import { liveComfort } from '../../stage/comfort';
import { liveFlash } from '../../director/flashGovernor';
import { getCoverStore } from '../shared/coverStore';
import { DEFAULT_LIGHT, getSceneLink } from '../shared/sceneLink';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { artworkSwatches } from './artwork';
import { IDLE_STORY, buildStory, meaningAt, storyAt, type StoryPlan } from './story';
import { WordHits } from './wordHits';
import { Envelopes, IDLE_TARGET, applyMusic, computeDrive, scaleBackgroundChroma, sectionAt, sectionBlocks, sectionIndexAt, travelSpeed, type SectionBlock } from './drive';
import { BaseField, BaseInstance, type BaseUniformValues } from './gpu/BaseField';
import { ParticleField } from './gpu/ParticleField';
import { BASE_PARALLAX, NO_TURN, REST_VIEW, WRAP_BOX, cameraView, layerView, uprightTurn, worldTurn, type BgView, type WorldTurn } from './gpu/view';
import { getCameraMotion } from '../camera/motion';
import { PaletteTimeline } from './paletteState';
import { SCENES, SCENE_IDS, type ParticleSpec, type SceneDrive, type SceneId, type SceneLive, type SceneVariation } from './scenes';
import { SceneTimeline } from './sceneState';
import { countConcepts, lyricWordRate } from './selectScene';
import { SectionBoxLatch, TextBoxTracker, lineScreenBoxes } from './textBox';
import { getFocusRegistry, type FocusRegistry } from '../shared/focus';
import { Matrix4 } from 'three';
import { liveQuality } from '../../stage/qualityState';

/** fog: always-on flattening, the same everywhere (never darker behind the text) */
export const FOG_BASE = 0.07;
/** without lyrics the early colours wait this long for a plan, ms */
const EARLY_COLOURS_MS = 4000;

interface Instance {
  key: string;
  id: SceneId;
  variation: SceneVariation;
  base: BaseInstance;
  particles: ParticleField;
  motifs: ParticleField;
  seed: [number, number, number, number];
  /** bumps on every texture rebuild (stale async rebuilds are dropped) */
  textureToken: number;
  /** package 11D: live data helper of the scene (spectrum history, plan schedule…) */
  live: SceneLive | null;
  /** package 12C: how the world is turned for this scene this frame */
  turn: WorldTurn;
}

const NO_WORDS = new WordHits();

export class BackgroundLayer implements Layer {
  readonly id = 'background';
  private ctx: LayerContext | null = null;
  private field: BaseField | null = null;
  private store: PaletteStore | null = null;
  private readonly overrides = getMotionOverrides();
  private readonly scenes = new SceneTimeline(this.overrides.scene);
  private readonly palette = new PaletteTimeline(this.overrides.palette);
  private readonly env = new Envelopes();
  private blocks: SectionBlock[] = [];
  private seed = 0;
  private active = false;
  private artworkToken = 0;
  private travel = 0;
  private rise = 0;
  private lastNow = 0;
  private instances = new Map<string, Instance>();
  private view: BgView = { ...REST_VIEW };
  /** package 12C: the world turning behind the lyric; `spriteView` = the view with that pan / sink */
  private turn: WorldTurn = { ...NO_TURN };
  private spriteView: BgView = { ...REST_VIEW };
  private baseFov = 40;
  private restDist = 1373.7;
  private drive: SceneDrive = {} as SceneDrive;
  private uniforms: BaseUniformValues | null = null;
  private moodAtLock: SongMood | null = null;
  private plan: Plan | null = null;
  private focus: FocusRegistry | null = null;
  private readonly textBox = new TextBoxTracker();
  /** package 22: the scene's story over the song and the sung words as the scene sees them */
  private story: StoryPlan | null = null;
  private readonly words = new WordHits();
  private readonly lineBox = new TextBoxTracker();
  private readonly sectionBox = new SectionBoxLatch();
  private readonly viewProj = new Matrix4();
  /** Stage 6D: the song's paper polarity decision (at the lock) */
  private polarityChoice: PolarityChoice | null = null;
  private readonly display = {} as PaletteRoles;
  private qualityVersion = -1;
  /** package 6A: the active style profile (kept across tracks) and its scene pool */
  private style: EngineStyle = AUTO_STYLE;
  private scenePool: SceneId[] | null = null;
  /** package 11D: the track's names (title-list, color-code) */
  private track: { title: string; artist: string; album: string } | null = null;
  /** last hard-cut state per scene instance (flash governor reports) */
  private cutState = new Map<string, number>();

  init(ctx: LayerContext): void {
    // `&scene=` seeds the panel's live scene control so it shows (and keeps) the URL choice
    debugControls.scene ??= this.overrides.scene ?? null;
    this.ctx = ctx;
    this.baseFov = ctx.camera.fov;
    this.restDist = ctx.camera.position.z;
    this.field = new BaseField();
    ctx.scene.add(this.field.composite);
    ctx.scene.add(this.field.fog);
    this.store = getPaletteStore(ctx.scene);
    this.focus = getFocusRegistry(ctx.scene);
    // follow the camera of THIS frame: the camera layer updates after us, the draw happens after it
    this.field.composite.onBeforeRender = () => this.followCamera();
    this.palette.reset(null, wallNow());
    this.scenes.reset(0);
    // Stage 6D: paper polarity is decided at the lock, from the kit, the cover and the mood
    this.scenes.polarityFor = (mood) => {
      const p = this.palette.current;
      this.polarityChoice = choosePolarity({
        kit: this.plan?.styleKit, swatches: p && p.source !== 'fallback' ? p.swatches : null, mood, seed: this.seed,
        songColours: this.songColours,
        // debug `&polarity=` wins; else the style profile (light needs a paper scene in the pool)
        force: this.overrides.polarity ?? profilePolarity(this.style.profile.polarity, this.scenePool),
      });
      visualInfo.polarity = `polarity ${this.polarityChoice.polarity} (${this.polarityChoice.reason}, score ${this.polarityChoice.score.toFixed(2)})`;
      return this.polarityChoice.polarity;
    };
  }

  /** the idle picture is on (TrackContext.idle) */
  private idle = false;

  onTrackChange(track: TrackContext | null): void {
    const now = wallNow();
    this.active = !!track;
    this.idle = !!track?.idle;
    this.seed = track?.seed ?? 0;
    this.track = track ? { title: track.title, artist: track.artist, album: track.album } : null;
    this.scenes.reset(this.seed);
    this.palette.reset(track ? this.seed : null, now);
    this.script = null;
    visualInfo.colours = '';
    this.trackAt = now;
    this.polarityChoice = null;
    visualInfo.polarity = '';
    // a forced polarity shows from the first frame (debug / style profile), like a forced scene
    const forcedPol = this.overrides.polarity ?? (this.style.profile.polarity !== 'auto' ? profilePolarity(this.style.profile.polarity, this.scenePool) : undefined);
    if (track && forcedPol) this.palette.setPolarity(forcedPol, now, true);
    this.cutState.clear();
    this.env.reset();
    this.travel = 0;
    this.rise = 0;
    this.moodAtLock = null;
    this.textBox.reset();
    this.lineBox.reset();
    this.sectionBox.reset();
    const token = ++this.artworkToken;
    const url = track?.artworkDataUrl;
    if (url && typeof Image !== 'undefined') {
      artworkSwatches(url)
        .then((sw) => { if (token === this.artworkToken) this.palette.setArtwork(sw, wallNow()); })
        .catch((e) => console.warn('[background] artwork palette failed:', e));
    }
  }

  /**
   * Package 6A: the style profile's scene pool, polarity and palette. After the mood lock a change
   * re-selects the scene now (1 s crossfade from the one on screen); a polarity change fades the
   * palette onto / off paper; fixed colours fade in like any palette change.
   */
  setStyle(style: EngineStyle): void {
    this.style = style;
    const p = style.profile;
    const pool = narrowPool(p.scenes, SCENE_IDS);
    this.scenePool = pool && pool.length ? pool : null;
    const now = wallNow();
    this.palette.setProfileColors(Array.isArray(p.palette) ? p.palette : null, now);
    // back to / away from the song's own colours: chosen again on the next frame
    if (!this.songColours) { this.script = null; visualInfo.colours = ''; this.palette.setSongPalette(null, now); }
    if (this.scenes.setProfile(this.scenePool, now / 1000)) this.palette.setPolarity(this.scenes.currentPolarity, now, false);
    // a profile polarity before the lock shows from the first frame, like the debug force
    if (!this.overrides.polarity && this.active && p.polarity !== 'auto' && !this.polarityChoice) {
      this.palette.setPolarity(profilePolarity(p.polarity, this.scenePool) ?? 'dark', now, false);
    }
  }

  setPlan(plan: Plan | null, _opts?: { live?: boolean }): void {
    this.plan = plan;
    const force = getMotionOverrides().arc;
    this.blocks = sectionBlocks(plan, plan ? songArc(plan, { force: isArcStage(force) ? force : null }) : null);
    this.story = buildStory(plan);
    this.scenes.setLyricStats(plan ? countConcepts(plan.lyrics.lines) : null, lyricWordRate(plan));
    this.scenes.setKit(plan?.styleKit ?? null);
    // scenes that draw from the lyrics (type-wall) start their texture now (drawn across frames,
    // cached), so a scene created at the mood lock costs nothing; live ones rebuild for the plan
    for (const def of Object.values(SCENES)) def.prepareTexture?.({ plan, seed: this.seed, track: this.track });
    for (const inst of this.instances.values()) this.buildTexture(inst);
  }

  /** colours come from the song's mood (the profile may ask for the cover or fixed colours) */
  private get songColours(): boolean {
    return this.style.profile.palette === 'auto' && (!this.overrides.palette || this.forcedScript !== null);
  }

  /** `&palette=<script id>` */
  private readonly forcedScript: ColorScript | null = COLOR_SCRIPTS.find((c) => c.id === this.overrides.palette) ?? null;
  private script: ColorScript | null = null;
  private trackAt = 0;

  /**
   * The song's colour script (shared/songColor.ts): proposed as soon as the plan is there (genre +
   * lyrics + title; EARLY_COLOURS_MS without lyrics), checked once more at the mood lock.
   */
  private pickColours(mood: SongMood | null, locked: boolean, now: number): void {
    if (!this.active || !mood || !this.songColours) return;
    if (!locked && (this.script || (!this.plan && now - this.trackAt < EARLY_COLOURS_MS))) return;
    const named = namedColours(this.track?.title ?? '', this.plan?.lyrics.lines ?? []);
    const input = {
      seed: this.seed, mood, kit: this.plan?.styleKit, named, titleConcept: this.plan ? planTitleConcept(this.plan) : null,
      cover: this.palette.artworkColours,
    };
    this.script = this.forcedScript ?? chooseScript(input, this.script?.id ?? null);
    this.palette.setSongPalette(scriptPalette(this.script, input), now);
    visualInfo.colours = this.script.id;
  }

  resize(vp: Viewport): void {
    if (this.ctx) this.ctx.viewport = vp;
    for (const inst of this.instances.values()) this.sizeInstance(inst);
  }

  update(frame: DirectorFrame): void {
    const ctx = this.ctx;
    const field = this.field;
    if (!ctx || !field) return;
    const now = wallNow();
    const wallDt = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0;
    this.lastNow = now;
    // package 5: the quality governor changed RT scale / particle share
    if (this.qualityVersion !== liveQuality.version) {
      this.qualityVersion = liveQuality.version;
      for (const inst of this.instances.values()) this.sizeInstance(inst);
    }

    // ---- identity: scene + palette (the debug panel may force a scene live)
    if ((debugControls.scene ?? undefined) !== this.scenes.forced) this.scenes.setForce(debugControls.scene);
    const sf = this.scenes.update(frame.time, frame.mood ?? null, frame.jumped, now / 1000);
    const moodNow = this.moodAtLock ?? frame.mood ?? null;
    if (!this.script) this.pickColours(moodNow, !!this.moodAtLock, now);
    if (sf.justLocked) {
      this.moodAtLock = frame.mood;
      this.pickColours(frame.mood, true, now);
      this.palette.lock(frame.mood, now);
      this.palette.setPolarity(sf.polarity, now, frame.jumped);
    }
    // package 2B: build / silence / drop ride on the section target (level + warmth)
    // package 6A: the drop / payoff jumps follow the flash governor's decision for the same hit
    // (an attenuated flash takes its background jump down with it); calm mode softens them
    const mu = frame.music;
    const calmK = 1 - 0.6 * liveComfort.calm;
    const gains = {
      drop: (mu?.dropAt != null ? liveFlash.scaleOf(`drop:${mu.dropAt}`) : 1) * calmK,
      payoff: (mu?.payoff ? liveFlash.scaleOf(`payoff:${mu.payoff.at}`) : 1) * calmK,
    };
    const target = applyMusic(this.idle ? IDLE_TARGET : sectionAt(this.blocks, frame.time), frame.music, frame.time, gains);
    // package 22: what is being sung is what is seen (light rises on "light", falls on "night" …)
    const mean = meaningAt(this.idle ? null : this.story, frame.time);
    const meanK = 1 - 0.5 * liveComfort.calm;
    const section = {
      ...target,
      level: Math.max(0.12, Math.min(1, target.level + mean.level * meanK)),
      warm: Math.max(0, Math.min(1, target.warm + mean.warm * meanK)),
    };
    // roles: backgrounds in dark semantics (the scenes draw them; the composite maps to paper),
    // text / hero final. The store gets what is SEEN (paper-mapped backgrounds) for text / decor.
    // the song arc washes the background out in the break, narrows it in the open (text untouched)
    const roles = scaleBackgroundChroma(this.palette.update(now, this.active ? section.warm : 0), this.active ? section.sat ?? 1 : 1);
    const paper = this.palette.paper;
    const shownRoles = paperDisplay(roles, paper, this.display);
    this.store?.set(shownRoles, section.warm, this.palette.source, paper);
    if (this.store) this.store.polarity = this.palette.currentPolarity;
    // package 2A: the cover layer reads the scene (no ghosted hook words over the type-wall)
    getCoverStore(ctx.scene).sceneId = sf.choice?.id ?? null;
    // text materials: the lyric takes on the material of the scene it stands in (crossfaded with it)
    const link = getSceneLink(ctx.scene);
    link.neutralId = sf.from?.id ?? sf.neutral.id;
    link.id = sf.choice?.id ?? null;
    link.fade = sf.choice ? sf.fade : 0;
    link.ditherCell = 0;

    // ---- drive
    this.env.step(frame, wallDt);
    const energy = (this.moodAtLock ? frame.mood?.energy : null) ?? 0.4;
    // package 6A calm mode: the scenes' own jitter / hops / beat breaths step back like for a big moment
    this.env.calm = Math.max(this.env.calm, liveComfort.calm);
    if (!frame.jumped && frame.dt > 0) {
      this.travel += frame.dt * travelSpeed(section.level, this.env.rms, this.env.calm) * (1 + mean.wind);
      this.rise += frame.dt * section.warm;
    }
    const d = computeDrive(frame, section, this.env, this.travel, energy, this.drive);
    // the lyric's real box on screen (camera of the last drawn frame = the view the RT uses)
    const vpt = ctx.viewport;
    const cam = ctx.camera;
    this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // keep-out: the words shown (+ the next); layout decisions: the whole line, latched per section
    const raw = this.focus ? lineScreenBoxes(this.focus.all(), this.viewProj.elements, vpt.aspect) : { shown: null, line: null };
    const tb = this.textBox.update(raw.shown, wallDt, frame.jumped);
    this.lineBox.update(raw.line, wallDt, frame.jumped);
    const si = sectionIndexAt(this.blocks, frame.time);
    let lineKey = -1;
    for (const l of this.focus?.all() ?? []) if (l.onScreen) lineKey = Math.max(lineKey, l.lineIndex);
    const sb = this.sectionBox.update(frame.jumped ? -2 - si : si, this.lineBox, lineKey);
    for (let i = 0; i < 4; i++) { d.textBox[i] = tb[i]; d.textBoxSection[i] = sb[i]; }
    d.aspect = vpt.aspect;
    if (this.idle) Object.assign(d.story, IDLE_STORY);
    else storyAt(this.story, frame.time, d.story);
    // what the music does live: a drop / payoff breaks the scene's event loose, silence stops it
    d.story.tide = Math.max(0, Math.min(1, (d.story.tide + mean.tide * meanK + 0.35 * Math.max(0, section.level - 0.8) * 5 * (mu?.payoff || mu?.dropAt != null ? 1 : 0)) * (1 - (mu?.silence ?? 0))));
    this.words.update(frame, this.focus, this.viewProj.elements, vpt.aspect, wallDt, this.env.calm);

    // ---- instances: neutral (until faded out) + chosen
    const wanted: { key: string; id: SceneId; variation: SceneVariation; motif: ParticleSpec | null; weight: number }[] = [];
    const neutralKey = `n:${sf.neutral.id}`;
    if (sf.fade < 1) {
      // package 6A: a live re-selection fades from the previous choice (its instance is reused)
      if (sf.from) wanted.push({ key: `c:${sf.from.id}:${this.seed}`, id: sf.from.id, variation: sf.from.variation, motif: sf.from.motif, weight: 1 - sf.fade });
      else wanted.push({ key: neutralKey, id: sf.neutral.id, variation: sf.neutral.variation, motif: null, weight: 1 - sf.fade });
    }
    if (sf.choice) {
      wanted.push({ key: `c:${sf.choice.id}:${this.seed}`, id: sf.choice.id, variation: sf.choice.variation, motif: sf.choice.motif, weight: sf.fade });
    }
    for (const [key, inst] of this.instances) {
      if (!wanted.some((w) => w.key === key)) this.disposeInstance(key, inst);
    }
    const shown: { inst: Instance; weight: number }[] = [];
    for (const w of wanted) {
      let inst = this.instances.get(w.key);
      if (!inst) inst = this.createInstance(w.key, w.id, w.variation, w.motif);
      shown.push({ inst, weight: w.weight });
    }

    // ---- draw prep
    const cm = getCameraMotion(ctx.camera);
    const vp = ctx.viewport;
    for (const { inst, weight } of shown) {
      const r = rotateBackground(roles, inst.variation.hue);
      const def = SCENES[inst.id];
      const params = def.params(d, inst.variation);
      // package 6A: a hard state change of a graphic scene is reported to the flash governor
      // (committed: it cannot be softened, the attenuable flashes yield to it)
      const cut = def.meta.cut;
      if (cut && weight > 0.5) {
        const k = cut.key(params);
        const prev = this.cutState.get(inst.key);
        if (prev !== undefined && prev !== k && !frame.jumped) liveFlash.commit(`scene:${inst.key}:${k}:${frame.time.toFixed(2)}`, frame.time, cut.delta);
        this.cutState.set(inst.key, k);
      }
      this.uniforms = baseUniforms(r, d, params, inst.seed, this.uniforms ?? undefined);
      this.uniforms.paper = paper;
      this.uniforms.words = this.words.at;
      this.uniforms.wordHalf = this.words.half;
      inst.base.set(this.uniforms);
      const lv = layerView(this.view, BASE_PARALLAX);
      link.view.x = lv.x; link.view.y = lv.y; link.view.zoom = lv.zoom; link.view.roll = lv.roll;
      // package 22: one light for everything in the frame — the scene's source, or the object on stage
      if (inst === shown[shown.length - 1]?.inst) {
        const [lx, ly, lk] = def.meta.light?.(d, params) ?? [DEFAULT_LIGHT.x, DEFAULT_LIGHT.y, DEFAULT_LIGHT.k];
        const o = link.object, L = link.light, on = Math.min(1, o.k);
        const c = toLinear(r.glow);
        link.sceneLightX = lx;
        L.x = lx + (o.x - lx) * on; L.y = ly + (o.y - ly) * on;
        L.k = (lk + (o.k - lk) * on) * (1 - paper) * (0.85 + 0.3 * d.bass);
        for (let i = 0; i < 3; i++) L.rgb[i] = c[i] + (o.rgb[i] - c[i]) * on;
        link.wet = inst.id === 'rain-glass' ? weight * d.story.tide * (1 - d.story.turn) : 0;
      }
      if (inst.id === 'dither') link.ditherCell = params.a[0];
      // light scenes: stars / motes drift around the lyric instead of crossing it
      inst.base.setView(lv.x, lv.y, lv.zoom, lv.roll);
      worldTurn(cm?.worldYaw ?? 0, cm?.worldPitch ?? 0, vpt.aspect, this.turn);
      if (def.meta.upright) uprightTurn(lv.roll, this.turn);
      Object.assign(inst.turn, this.turn);
      inst.base.setTurn(inst.turn);
      // package 11D: live data of the scene (spectrum history, plan schedule, title letters)
      if (inst.live) {
        inst.live.update({ frame, drive: d, plan: this.plan, seed: this.seed, variation: inst.variation, track: this.track, cover: getCoverStore(ctx.scene).texture }, inst.base.live);
        inst.base.setDyn(inst.live.texture);
      }
      field.renderInstance(ctx.renderer, inst.base);
      const px = 1 / Math.max(1, vp.pxHeight * vp.pixelRatio);
      const common = {
        travel: d.travel, kick: d.pulse, rise: this.rise, time: d.time, aspect: vp.aspect, px, spark: d.spark, treble: d.treble, level: d.level,
        // an upright scene's sprites step to the new up in the dark of the dissolve
        fade: def.meta.upright && inst.turn.up !== inst.turn.upB && inst.turn.mix > 0 ? weight * Math.abs(2 * inst.turn.mix - 1) : weight, 
      };
      inst.particles.update({
        ...common, density: Math.min(1, inst.variation.density * (0.75 + 0.25 * d.level)) * tideShare(inst.particles.spec, d), opacity: 1,
        c0: toLinear(r[inst.particles.spec.colors[0]]), c1: toLinear(r[inst.particles.spec.colors[1]]), paper,
      });
      inst.motifs.update({
        ...common, density: tideShare(inst.motifs.spec, d), opacity: 0.8 + 0.4 * d.level,
        c0: toLinear(r[inst.motifs.spec.colors[0]]), c1: toLinear(r[inst.motifs.spec.colors[1]]), paper,
      });
    }
    const [a, b] = shown;
    if (a) {
      // older instance underneath, newer on top
      if (b) field.setSources(a.inst.base, b.inst.base, b.weight, vp.aspect);
      else field.setSources(a.inst.base, null, 0, vp.aspect);
      field.setPaper(paper);
      field.show();
    }
    // per-scene fog: weighted by the crossfade
    let fogK = 0;
    for (const { inst, weight } of shown) {
      fogK += weight * (SCENES[inst.id].meta.fog ?? 1);
    }
    if (!shown.length) fogK = 1;
    field.setFog(toLinear(shownRoles.deep), (FOG_BASE + 0.05 * (1 - d.level)) * fogK, vp.aspect, frame.time);

    if (import.meta.env?.DEV) this.report(sf.choice?.id ?? null, sf.fade, shownRoles);
  }

  dispose(): void {
    for (const [key, inst] of this.instances) this.disposeInstance(key, inst);
    this.field?.dispose();
    this.field = null;
    this.store?.reset();
    this.ctx = null;
  }

  // ---- internals -------------------------------------------------------------------------

  private followCamera(): void {
    const ctx = this.ctx;
    if (!ctx || !this.field) return;
    cameraView(ctx.camera, this.baseFov, this.restDist, this.view);
    this.field.setCurrentView(this.view, BASE_PARALLAX);
    for (const inst of this.instances.values()) {
      inst.particles.setView(this.worldView(inst.particles.spec, inst.turn));
      inst.motifs.setView(this.worldView(inst.motifs.spec, inst.turn));
    }
  }

  /**
   * The sprites' view with the turning world (package 12C): the wrapped kinds pan with the
   * backdrop (a lap is a whole number of their boxes), stars streaming at the lens and shooting
   * stars have no box and stay.
   */
  private worldView(spec: ParticleSpec, t: WorldTurn): BgView {
    const up = t.mix > 0.5 ? t.upB : t.up;
    const still = t.amount === 0 || spec.mode === 'flow' || spec.mode === 'shoot';
    if (still && up === 0) return this.view;
    const v = Object.assign(this.spriteView, this.view);
    if (up !== 0) {
      const c = Math.cos(up), s = Math.sin(up);
      v.rotX = c * this.view.rotX + s * this.view.rotY;
      v.rotY = c * this.view.rotY - s * this.view.rotX;
      v.transX = c * this.view.transX + s * this.view.transY;
      v.transY = c * this.view.transY - s * this.view.transX;
      v.roll -= up;
    }
    if (still) return v;
    // bokeh wraps in a box one disc wider on each side (ParticleField): its lap is as much longer
    const aspect = this.ctx?.viewport.aspect ?? 1;
    v.rotX += t.pan * (spec.mode === 'bokeh' ? 1 + (2 * spec.size[1]) / (WRAP_BOX * aspect) : 1);
    v.rotY += t.sink;
    v.roll += t.spin;
    return v;
  }

  private createInstance(key: string, id: SceneId, variation: SceneVariation, motif: ParticleSpec | null): Instance {
    const ctx = this.ctx!;
    const def = SCENES[id];
    const s = (k: number) => ((Math.imul(this.seed ^ (k * 0x9e3779b1), 0x85ebca6b) >>> 0) % 10007) / 10007;
    const order = this.instances.size;
    const inst: Instance = {
      key, id, variation,
      base: new BaseInstance(def),
      particles: new ParticleField(def.particles(variation), (this.seed ^ 0x51a7) >>> 0, -900 + order),
      motifs: new ParticleField(motif ?? def.motifs(variation), (this.seed ^ 0x3071f) >>> 0, -850 + order),
      seed: [s(1), s(2), s(3), s(4)],
      textureToken: 0,
      live: def.live?.() ?? null,
      turn: { ...NO_TURN },
    };
    ctx.scene.add(inst.particles.mesh);
    ctx.scene.add(inst.motifs.mesh);
    inst.particles.setView(this.view);
    inst.motifs.setView(this.view);
    this.sizeInstance(inst);
    this.instances.set(key, inst);
    this.buildTexture(inst);
    return inst;
  }

  /** (Re)build the scene texture of an instance from the current plan; again when it says it can do better. */
  private buildTexture(inst: Instance): void {
    const def = SCENES[inst.id];
    if (!def.texture) return;
    const token = ++inst.textureToken;
    let tex = null;
    try {
      tex = def.texture({ plan: this.plan, seed: this.seed, track: this.track });
    } catch (e) {
      console.warn('[background] scene texture failed:', e);
    }
    inst.base.setTexture(tex);
    tex?.ready?.then(() => {
      if (token === inst.textureToken && this.instances.get(inst.key) === inst) this.buildTexture(inst);
    }).catch(() => undefined);
  }

  private sizeInstance(inst: Instance): void {
    const vp = this.ctx?.viewport;
    if (!vp) return;
    const q = liveQuality.settings;
    inst.base.resize(vp.pxWidth * vp.pixelRatio, vp.pxHeight * vp.pixelRatio, vp.aspect, q.bgScale);
    inst.particles.setShare(q.particles);
    inst.motifs.setShare(q.particles);
  }

  private disposeInstance(key: string, inst: Instance): void {
    inst.textureToken++;
    inst.live?.dispose();
    inst.base.dispose();
    inst.particles.dispose();
    inst.motifs.dispose();
    this.instances.delete(key);
  }

  private report(sceneId: SceneId | null, fade: number, roles: PaletteRoles): void {
    const c = this.scenes.current;
    const sc = c?.scores;
    const scores = sc && Object.values(sc).some((v) => v > 0)
      ? ' · ' + Object.entries(sc).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' / ')
      : '';
    visualInfo.scene = `scene ${sceneId ? SCENES[sceneId].meta.label : 'nötr (mood not settled)'}`
      + (sceneId && fade < 1 ? ` · fading ${(fade * 100).toFixed(0)}%` : '')
      + (c?.override ? ` · motif override "${c.override}"` : '')
      + (c?.motifConcept ? ` · objects "${c.motifConcept}"` : '')
      + ` · palette ${this.palette.source}${this.script ? ` ${this.script.id}` : ''} · warm ${this.drive.warm.toFixed(2)} lvl ${this.drive.level.toFixed(2)}`
      + ` · text box ${this.textBox.box.map((v) => v.toFixed(2)).join(',')} (section ${this.sectionBox.box.map((v) => v.toFixed(2)).join(',')})`
      + scores;
    visualInfo.palette = [roles.deep, roles.mid, roles.accent, roles.glow, roles.text, roles.hero].map(toHex);
  }
}

/** package 22: how many of a layer's particles are out at this point of the story */
export function tideShare(spec: ParticleSpec, d: Pick<SceneDrive, 'story'>): number {
  return spec.tide ? spec.tide[0] + (spec.tide[1] - spec.tide[0]) * d.story.tide : 1;
}

/** Shader uniform values of a scene for the roles of this frame (pure). */
export function baseUniforms(
  r: PaletteRoles, d: SceneDrive, params: { a: BaseUniformValues['a']; b: BaseUniformValues['b'] },
  seed: BaseUniformValues['seed'], out?: BaseUniformValues,
): BaseUniformValues {
  const lin = (c: RGB) => toLinear(c) as [number, number, number];
  const lab = (c: RGB) => srgbToOklab(c) as [number, number, number];
  const u = out ?? ({} as BaseUniformValues);
  u.deep = lin(r.deep); u.mid = lin(r.mid); u.accent = lin(r.accent); u.glow = lin(r.glow);
  u.deepLab = lab(r.deep); u.midLab = lab(r.mid); u.accentLab = lab(r.accent); u.glowLab = lab(r.glow);
  u.time = d.time; u.travel = d.travel; u.energy = d.energy; u.level = d.level; u.warm = d.warm;
  u.bass = d.bass; u.pulse = d.pulse; u.spark = d.spark; u.treble = d.treble; u.calm = d.calm;
  u.text = d.text; u.beat = d.beat; u.beatLocked = d.beatLocked;
  u.textBox = d.textBox;
  u.snare = d.snare;
  u.story = [d.story.tide, d.story.age, d.story.turn, d.story.hush];
  u.words ??= NO_WORDS.at;
  u.wordHalf ??= NO_WORDS.half;
  u.a = params.a; u.b = params.b; u.seed = seed;
  return u;
}
