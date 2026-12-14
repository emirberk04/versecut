// Post-processing layer: owns the pmndrs EffectComposer (RenderPass + ONE EffectPass that
// merges Lens → Bloom → Finish into a single shader). The Stage renders through it.
// Package 11C: an optics pass in between (barrel, split diopter, single light, blackout —
// effects/OpticsEffect.ts), enabled only while one of them is on.
// Look: chosen once per song (LookTimeline); per frame only intensities move (drive.ts).
import { wallNow } from '../../core/clock';
import { BlendFunction, BloomEffect, EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import { HalfFloatType, Matrix4, type WebGLRenderTarget } from 'three';
import { setBlurLevels } from './blurLevels';
import type { DirectorFrame, Plan } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { perf } from '../../debug/perf';
import { visualInfo } from '../../debug/visualInfo';
import { getCameraMotion } from '../camera/motion';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { computeFx, emptyFx } from './drive';
import { FinishEffect } from './effects/FinishEffect';
import { LensEffect } from './effects/LensEffect';
import { OpticsEffect, emptyOptics, opticsActive } from './effects/OpticsEffect';
import { emptySpot, spotAt } from './spot';
import { getFocusRegistry } from '../shared/focus';
import { LookTimeline } from './lookState';
import { LOOKS } from './looks';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import { liveQuality } from '../../stage/qualityState';
import { liveComfort } from '../../stage/comfort';
import { liveFlash } from '../../director/flashGovernor';
import type { EngineStyle } from '../../plan/profile';
import { songArc, type ArcStage } from '../../plan/arc';
import { surface } from '../shared/surface';

/** bloom works on a picture about this tall at full quality (a blur does not need Retina pixels) */
const BLOOM_BASE_HEIGHT = 1000;
/** the smallest bloom mip is about this tall: the widest radius the looks were tuned with (6 levels of a 1964 px buffer) */
const BLOOM_TOP_MIP = 30.7;

/** package 11D, Fotokopi: how many copies of copies the print is by this stage of the song */
const WEAR: Record<ArcStage, number> = { open: 0.2, build: 0.55, peak: 1, break: 0.4, resolve: 0.15 };

export class PostFX implements Layer {
  readonly id = 'postfx';
  private composer: EffectComposer | null = null;
  private lens = new LensEffect();
  private finish = new FinishEffect();
  private optics = new OpticsEffect();
  private opticsPass: EffectPass | null = null;
  private opticsValues = emptyOptics();
  private spot = emptySpot();
  private readonly viewProj = new Matrix4();
  private bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.6, intensity: 0, radius: 0.72, levels: 6 });
  private bloomOn = true;
  private readonly bloomBlend = this.bloom.blendMode.blendFunction;
  private timeline = new LookTimeline(getMotionOverrides().look);
  private fx = emptyFx();
  private ctx: LayerContext | null = null;
  private lastNow = 0;
  private store: PaletteStore | null = null;
  private qualityVersion = -1;
  private bufferW = 1;
  private bufferH = 1;
  /** set by the Stage: wraps the scene draw (`draw(first)` renders the scene; first = clear) */
  drawScene: ((draw: (first: boolean) => void) => void) | null = null;

  init(ctx: LayerContext): void {
    this.ctx = ctx;
    this.store = getPaletteStore(ctx.scene);
    const r = ctx.renderer;
    const composer = new EffectComposer(r, {
      frameBufferType: HalfFloatType,
      multisampling: Math.min(liveQuality.settings.msaa, r.capabilities.maxSamples || 0),
    });
    // package 5: the bloom chain runs at a reduced resolution (quality.ts bloomScale); the effect
    // pass sizes it with the full buffer, so its setSize is scaled here
    const bloomSetSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => { const k = this.bloomScale(h); bloomSetSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))); };
    // the scene draw goes through the Stage's hook (profiler: one draw per layer when it is on)
    const scenePass = new RenderPass(ctx.scene, ctx.camera);
    const renderScene = scenePass.render.bind(scenePass);
    scenePass.render = (renderer, input, output, dt, stencil) => {
      const draw = (first: boolean) => {
        scenePass.clearPass.enabled = first;
        renderScene(renderer, input, output, dt, stencil);
      };
      if (this.drawScene) this.drawScene(draw); else draw(true);
      scenePass.clearPass.enabled = true;
      perf.drawBegin('postfx');
    };
    composer.addPass(scenePass);
    this.opticsPass = new EffectPass(ctx.camera, this.optics);
    this.opticsPass.enabled = false;
    composer.addPass(this.opticsPass);
    // order matters: the convolution effect (Lens) samples the raw input, so it goes first
    composer.addPass(new EffectPass(ctx.camera, this.lens, this.bloom, this.finish));
    this.composer = composer;
    // no mip-chain blur work while the look has no bloom (EffectPass updates every effect)
    const bloomUpdate = this.bloom.update.bind(this.bloom);
    this.bloom.update = (renderer, input, dt) => { if (this.bloomOn) bloomUpdate(renderer, input, dt); };
    this.resize(ctx.viewport);
    this.timeline.reset(0);
    this.setBloomEnabled(false);
  }

  onTrackChange(track: TrackContext | null): void {
    this.timeline.reset(track?.seed ?? 0);
  }

  /** package 6A: the style profile's look pool (null = all looks) */
  private pool: string[] | null = null;

  /** package 6A: the active style (kept across tracks; a change after the lock crossfades the look) */
  setStyle(style: EngineStyle): void {
    const looks = style.profile.looks;
    this.pool = looks === 'auto' ? null : [...looks];
  }

  private plan: Plan | null = null;

  setPlan(plan: Plan | null): void {
    // Stage 6: the look leans towards the song's edit family (fixed per song)
    this.timeline.setKit(plan?.styleKit ?? null);
    this.plan = plan;
  }

  resize(vp: Viewport): void {
    this.bufferW = Math.round(vp.pxWidth * vp.pixelRatio);
    this.bufferH = Math.round(vp.pxHeight * vp.pixelRatio);
    this.applyBloomLevels();
    this.composer?.setSize(vp.pxWidth, vp.pxHeight, false);
  }

  /** bloom chain scale for a buffer `h` pixels tall: the setting, but a small buffer (1080p, DPR 1) is not halved at full quality */
  private bloomScale(h: number): number {
    const q = liveQuality.settings.bloomScale;
    return Math.min(1, Math.max(q, (q / 0.5) * BLOOM_BASE_HEIGHT / Math.max(1, h)));
  }

  /** mip levels follow the chain's size, so the widest bloom radius stays where the looks were tuned */
  private applyBloomLevels(): void {
    const base = this.bufferH * this.bloomScale(this.bufferH);
    const levels = Math.max(3, Math.min(7, Math.round(Math.log2(base / BLOOM_TOP_MIP))));
    setBlurLevels(this.bloom.mipmapBlurPass, levels);
  }

  /** package 5: the quality governor changed the settings (sample counts / resolutions only). */
  private applyQuality(): void {
    const composer = this.composer;
    const ctx = this.ctx;
    if (!composer || !ctx) return;
    const q = liveQuality.settings;
    const samples = Math.min(q.msaa, ctx.renderer.capabilities.maxSamples || 0);
    if (composer.multisampling !== samples) composer.multisampling = samples;
    this.lens.setTaps(q.lensTaps);
    this.applyBloomLevels();
    this.bloom.setSize(this.bufferW, this.bufferH);
  }

  update(frame: DirectorFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.qualityVersion !== liveQuality.version) {
      this.qualityVersion = liveQuality.version;
      this.applyQuality();
    }
    // Stage 6D: light paper (decided by the background at the same lock) steers the look choice
    const store = this.store;
    // package 6A: the profile's look pool (+ polarity) — a change after the lock crossfades now
    this.timeline.setProfile(this.pool, store?.polarity ?? 'dark');
    const look = this.timeline.update(frame.time, frame.mood ?? null, frame.jumped, wallNow() / 1000);
    const p = look.params;
    this.setBloomEnabled(p.bloom > 0 || p.bloomPulse > 0);
    const fx = computeFx(frame, p, getCameraMotion(ctx.camera), ctx.viewport.aspect, this.fx, { calm: liveComfort.calm, spike: liveFlash.frameScale });
    // on paper bloom must not blow the paper out: only the very brightest, much weaker
    const paper = store?.paper ?? 0;
    this.bloom.intensity = fx.bloomIntensity * (1 - 0.85 * paper);
    this.bloom.luminanceMaterial.threshold = fx.bloomThreshold + (0.985 - fx.bloomThreshold) * paper;
    this.finish.setInkPaper(paper);
    this.lens.set(fx.rgbShift, fx.smearX, fx.smearY, fx.smearZoom, fx.glitch, fx.glitchSeed);
    this.lens.setSoft(fx.defocus, fx.mist);
    this.lens.setEdgeLight(fx.halation * (1 - paper), fx.corona * (1 - paper), wallNow() / 1000);
    this.finish.setStock(fx.threshold, fx.threshold > 0 ? WEAR[songArc(this.plan).atTime(frame.time).stage] : 0, fx.infra);
    this.finish.setGrade(p);
    this.updateOptics(frame, ctx);
    const pr = ctx.viewport.pixelRatio;
    this.finish.setTexture({
      scanlines: fx.scanlines, scanlineSize: fx.scanlineSize * pr, leak: fx.leak, leakColor: fx.leakColor, leakAngle: fx.leakAngle,
      halftone: fx.halftone, halftoneSize: fx.halftoneSize * pr, paper: fx.paper,
    });
    // grain keeps moving in wall-clock time (also while paused: film never freezes).
    // No cinema bars on the desktop: the top one hides under the menu bar and the bottom one
    // reads as a black strip across the wallpaper.
    const bars = surface.onDesktop ? 0 : fx.bars;
    this.finish.setFinish(fx.vignette, fx.flash, fx.grain, fx.grainSize * ctx.viewport.pixelRatio, wallNow() / 1000, bars);
    if (import.meta.env?.DEV) {
      const c = this.timeline.current;
      visualInfo.look = `look ${look.locked ? LOOKS[look.id].label : 'nötr (mood not settled)'}`
        + (look.locked && look.fade < 1 ? ` · fading ${(look.fade * 100).toFixed(0)}%` : '')
        + (c && Object.values(c.scores).some((v) => v > 0)
          ? ` · scores ${Object.entries(c.scores).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' / ')}`
          : '')
        + (frame.mood ? ` · mood e ${frame.mood.energy.toFixed(2)} v ${frame.mood.valence.toFixed(2)} conf ${frame.mood.confidence.toFixed(2)}` : ' · mood –');
    }
  }

  /** package 11C: the camera's lens (barrel, diopter) and the Director's dark (blackout, single light) */
  private updateOptics(frame: DirectorFrame, ctx: LayerContext): void {
    const v = this.opticsValues;
    const motion = getCameraMotion(ctx.camera);
    v.barrel = motion?.barrel ?? 0;
    v.diopter = motion?.diopter?.amount ?? 0;
    v.diopterAngle = motion?.diopter?.angle ?? 0;
    v.diopterOffset = motion?.diopter?.offset ?? 0;
    v.dim = Math.min(1, Math.max(0, frame.blackout ?? 0));
    if (frame.light) {
      ctx.camera.updateMatrixWorld();
      this.viewProj.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
    }
    const aspect = ctx.viewport.aspect;
    const s = spotAt(frame.light, frame.time, getFocusRegistry(ctx.scene), this.viewProj.elements, aspect, this.spot);
    v.spot = s.amount;
    v.ambient = s.ambient;
    v.pool = s.pool;
    v.spotX = 0.5 + s.x / aspect;
    v.spotY = 0.5 + s.y;
    v.spotRx = s.rx;
    v.spotRy = s.ry;
    v.softness = s.soft;
    if (this.opticsPass) this.opticsPass.enabled = opticsActive(v);
    this.optics.set(v);
  }

  /** the buffer the main scene is drawn into (program warm-up compiles against it) */
  get sceneTarget(): WebGLRenderTarget | null {
    return this.composer?.inputBuffer ?? null;
  }

  /**
   * package 5: compile the other variant of the merged effect shader (with / without bloom) now,
   * so the look that locks mid-song does not compile it then. Draws one extra, identical frame.
   * `between` runs after the variant was drawn (the Stage pins the new programs there).
   */
  warmVariants(between: () => void): void {
    if (!this.composer) return;
    const on = this.bloomOn;
    const intensity = this.bloom.intensity;
    this.setBloomEnabled(!on);
    this.bloom.intensity = 0;
    // package 11C: the optics pass is off until the first moment needs it — compile it here too
    const optics = this.opticsPass!.enabled;
    this.opticsPass!.enabled = true;
    this.composer.render(0);
    between();
    this.opticsPass!.enabled = optics;
    this.setBloomEnabled(on);
    this.bloom.intensity = intensity;
  }

  /** Draw the scene through the effect chain. */
  render(): void {
    const now = wallNow();
    const dt = this.lastNow ? (now - this.lastNow) / 1000 : 0;
    this.lastNow = now;
    this.composer?.render(dt);
  }

  dispose(): void {
    this.composer?.dispose();
    this.composer = null;
    this.ctx = null;
  }

  private setBloomEnabled(on: boolean): void {
    if (on === this.bloomOn) return;
    this.bloomOn = on;
    // SKIP removes bloom from the merged shader (one recompile when the look locks)
    this.bloom.blendMode.blendFunction = on ? this.bloomBlend : BlendFunction.SKIP;
  }
}
