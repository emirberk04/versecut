// Full-screen WebGL host: one Three.js renderer + scene + perspective camera shared by all
// layers. It owns no clock — main's requestAnimationFrame loop calls render(frame).
// Stage 3: drawing goes through the PostFX layer (pmndrs EffectComposer, one merged
// EffectPass). PostFX is owned here and always updates after every other layer (it reads the
// camera's motion blur of the same frame). `?nofx` renders directly.
import { Color, PerspectiveCamera, Scene, WebGLRenderer, type Object3D } from 'three';
import type { DirectorFrame, Plan } from '../core/types';
import type { EngineStyle } from '../plan/profile';
import { InsetTween, applyViewWindow, liveView, viewWindow } from './viewInset';
import { getMotionOverrides } from '../debug/overrides';
import { getPerfFlags, perf } from '../debug/perf';
import { PostFX } from '../layers/postfx/PostFX';
import { STAGE_HEIGHT, type Layer, type LayerContext, type TrackContext, type Viewport } from '../layers/types';
import { QualityController } from './QualityController';
import { liveQuality } from './qualityState';
import { keepShaders, pinPrograms, warmPrograms } from './warmup';
import './stage.css';

const FOV = 40;
const MAX_PIXEL_RATIO = 2;

const PROBE_PIXEL = new Uint8Array(4);
/** a frame for the quality controller when a held level must apply before the next real frame */
const HOLD_FRAME = { jumped: true, section: null, lines: [] } as unknown as DirectorFrame;

/** program warm-up starts this long after start-up (the first frames have their own compiles) */
const WARM_DELAY_MS = 600;

/** profiler: scene objects are drawn in these groups, in this order (= the layers' renderOrder bands) */
const DRAW_GROUPS = ['background', 'band', 'cover', 'decor', 'text'] as const;

/** Layer of a scene root nobody tagged (added from an async callback): by its renderOrder band. */
function groupByOrder(o: Object3D): string {
  const ro = o.renderOrder;
  if (ro === -810) return 'band';
  if (ro < 0) return 'background';
  if (ro < 40) return 'cover';
  if (ro < 99) return 'decor';
  return 'text';
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  private layers: Layer[] = [];
  private ctx: LayerContext;
  private observer: ResizeObserver | null = null;
  /** null with `?nofx` */
  readonly postfx: PostFX | null;
  /** layer whose init / update is running: scene roots added meanwhile belong to it (profiler rows) */
  private current: string | null = null;
  private layeredLast = false;
  private forcedSize: [number, number] | null = getPerfFlags().size;
  /** package 10: device pixel ratio of a forced output size (null = MAX_PIXEL_RATIO, the benchmark's) */
  private forcedRatio: number | null = null;
  /** package 5: programs stay alive for the session and the ones a song needs later are compiled up front (`&warm=off` / `&pin=off`: debug A/B) */
  private readonly pin = { seen: 0 };
  private readonly pinOn: boolean;
  private warmAt = 0;
  /** programs compiled by the warm-up (overlay), -1 = not run yet */
  warmed = -1;
  /** package 5: adaptive quality (`&quality=auto|high|medium|low`) */
  readonly quality = new QualityController(new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('quality'));

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'stage';
    parent.prepend(this.canvas);
    const fx = !getMotionOverrides().nofx;
    // with post-processing the composer multisamples its own buffers; canvas MSAA would be wasted
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: !fx, alpha: false, powerPreference: 'high-performance' });
    this.scene.background = new Color(0x08090c);
    // camera distance chosen so the z = 0 plane is exactly STAGE_HEIGHT units tall
    const dist = STAGE_HEIGHT / 2 / Math.tan((FOV * Math.PI) / 360);
    this.camera = new PerspectiveCamera(FOV, 1, 10, dist * 6);
    this.camera.position.set(0, 0, dist);
    this.ctx = { scene: this.scene, camera: this.camera, renderer: this.renderer, viewport: this.measure() };
    this.applySize();
    // profiler: remember which layer added each scene root (one property write per add)
    const add = this.scene.add.bind(this.scene);
    this.scene.add = (...objects: Object3D[]) => {
      if (this.current) for (const o of objects) o.userData.perfLayer ??= this.current;
      return add(...objects);
    };
    const q = new URLSearchParams(location.search);
    this.pinOn = q.get('pin') !== 'off';
    if (this.pinOn) keepShaders(this.renderer);
    if (q.get('warm') !== 'off' && this.pinOn) this.warmAt = performance.now() + WARM_DELAY_MS;
    perf.attach(this.renderer);
    const pf = getPerfFlags();
    for (const h of pf.hide) perf.hidden.add(h);
    perf.sync = pf.sync;
    perf.layered = pf.on || pf.hide.length > 0;
    if (pf.on || pf.hide.length || pf.sync) perf.setEnabled(true);
    this.postfx = fx ? new PostFX() : null;
    if (this.postfx) this.postfx.drawScene = (draw) => this.drawLayered(draw);
    this.postfx?.init(this.ctx);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.handleResize());
      this.observer.observe(this.canvas);
    }
    window.addEventListener('resize', this.handleResize);
  }

  get viewport(): Viewport {
    return this.ctx.viewport;
  }

  addLayer(layer: Layer): void {
    this.current = layer.id;
    layer.init(this.ctx);
    this.current = null;
    this.layers.push(layer);
    // Stage 3b: the camera reads the word boxes the text layer publishes in the same frame
    // (src/layers/shared/focus.ts), so it always updates after every other layer (stable order otherwise)
    this.layers.sort((a, b) => (a.id === 'camera' ? 1 : 0) - (b.id === 'camera' ? 1 : 0));
  }

  onTrackChange(track: TrackContext | null): void {
    this.quality.pause(3000);
    this.failed.clear();
    for (const l of this.layers) { this.current = l.id; l.onTrackChange(track); }
    this.current = null;
    this.postfx?.onTrackChange(track);
  }

  setPlan(plan: Plan | null, opts?: { live?: boolean }): void {
    this.quality.pause(3000);
    for (const l of this.layers) { this.current = l.id; l.setPlan(plan, opts); }
    this.current = null;
    this.postfx?.setPlan(plan);
  }

  /** package 6A: the active style profile + calm (src/plan/profile.ts) for every layer that reads it */
  setStyle(style: EngineStyle, live = false): void {
    for (const l of this.layers) { this.current = l.id; l.setStyle?.(style, live); }
    this.current = null;
    this.postfx?.setStyle(style);
  }

  /** Update every layer with the frame, then draw. */
  /**
   * Package 6A: the right `right` css px of the window are covered by a UI sheet — the picture is
   * shown scaled into the area left of it (src/stage/viewInset.ts), eased in / out.
   */
  setViewInset(inset: { right: number }): void {
    this.inset.set(Math.max(0, inset.right || 0), performance.now() / 1000);
  }

  private readonly inset = new InsetTween();
  private insetDirty = true;

  private applyInset(): void {
    const changed = this.inset.step(performance.now() / 1000);
    if (!changed && !this.insetDirty) return;
    this.insetDirty = false;
    const vp = this.ctx.viewport;
    liveView.window = viewWindow(vp.pxWidth, vp.pxHeight, this.inset.value);
    liveView.version++;
    applyViewWindow(this.camera, liveView.window);
  }

  render(frame: DirectorFrame): void {
    // quality governor: a new level is applied here, before anything of the frame is sized
    const t0 = performance.now();
    if (this.quality.frame(t0, frame)) this.handleResize();
    this.applyInset();
    for (const l of this.layers) {
      this.current = l.id;
      perf.updateBegin(l.id);
      // one broken layer must not freeze the picture: the others go on, the error is reported
      try { l.update(frame); } catch (e) { this.fail(l.id, e); }
      perf.updateEnd(l.id);
    }
    this.current = null;
    if (this.postfx) {
      perf.updateBegin('postfx');
      try {
        this.postfx.update(frame);
        perf.updateEnd('postfx');
        this.postfx.render();
      } catch (e) {
        // ungraded, but alive
        this.fail('postfx', e);
        const r = this.renderer;
        const autoClear = r.autoClear;
        r.setRenderTarget(null);
        r.autoClear = true;
        r.render(this.scene, this.camera);
        r.autoClear = autoClear;
      }
    } else if (perf.enabled) {
      const r = this.renderer;
      const autoClear = r.autoClear;
      this.drawLayered((first) => { r.autoClear = first; r.render(this.scene, this.camera); });
      r.autoClear = autoClear;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    perf.drawEnd();
    if (this.quality.probing) {
      // cost probe: wait for the GPU, so the governor learns what a frame really costs
      const gl = this.renderer.getContext();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PROBE_PIXEL);
      this.renderer.resetState();
      this.quality.probeSample(performance.now() - t0);
    }
    if (this.pinOn) pinPrograms(this.renderer, this.pin);
    if (this.warmAt && performance.now() >= this.warmAt) {
      this.warmAt = 0;
      this.quality.pause(4000);
      this.postfx?.warmVariants(() => pinPrograms(this.renderer, this.pin));
      void warmPrograms(this.renderer, this.camera, this.postfx?.sceneTarget ?? null, this.pin).then((n) => { this.warmed = n; });
    }
  }

  /** a layer threw while a frame was drawn (main.ts: song log); each distinct error is reported once per track */
  onError: ((layer: string, error: unknown) => void) | null = null;
  private readonly failed = new Set<string>();

  private fail(layer: string, e: unknown): void {
    const key = `${layer}:${e instanceof Error ? e.message : String(e)}`;
    if (this.failed.has(key)) return;
    this.failed.add(key);
    console.error(`[stage] ${layer} failed`, e);
    this.onError?.(layer, e);
  }

  /**
   * Profiler: draw the scene one layer at a time (three.js camera layers as channels) so every
   * layer gets its own CPU / GPU / draw-call row. `draw(first)` renders the scene once; `first`
   * = clear the target. Without `perf.layered` it is a single draw under one "scene" row.
   */
  private drawLayered(draw: (first: boolean) => void): void {
    const layered = perf.enabled && perf.layered;
    if (!layered) {
      if (this.layeredLast) {
        this.scene.traverse((o) => o.layers.set(0));
        this.camera.layers.set(0);
        this.layeredLast = false;
      }
      perf.drawBegin('scene');
      draw(true);
      perf.drawEnd();
      return;
    }
    this.layeredLast = true;
    for (const root of this.scene.children) {
      const id = (root.userData.perfLayer as string | undefined) ?? groupByOrder(root);
      const channel = Math.max(0, DRAW_GROUPS.indexOf(id as (typeof DRAW_GROUPS)[number])) + 1;
      root.traverse((o) => o.layers.set(channel));
    }
    let first = true;
    for (let i = 0; i < DRAW_GROUPS.length; i++) {
      const id = DRAW_GROUPS[i];
      if (perf.hidden.has(id)) continue;
      this.camera.layers.set(i + 1);
      perf.drawBegin(`${id} draw`);
      draw(first);
      perf.drawEnd();
      first = false;
    }
    if (first) { this.camera.layers.set(31); draw(true); } // everything hidden: still clear
    this.camera.layers.set(0);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.observer?.disconnect();
    for (const l of this.layers) l.dispose();
    this.layers = [];
    this.postfx?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /**
   * Package 10 (clip export): the css box the canvas is shown in instead of the whole window —
   * the export frame, letterboxed. The viewport follows the box (the layers lay out for its
   * aspect as for any window size). null = the whole window again.
   */
  setBox(box: { left: number; top: number; width: number; height: number } | null): void {
    const st = this.canvas.style;
    if (box) {
      st.left = `${box.left}px`; st.top = `${box.top}px`; st.width = `${box.width}px`; st.height = `${box.height}px`;
      st.right = 'auto'; st.bottom = 'auto';
    } else {
      st.left = st.top = st.width = st.height = st.right = st.bottom = '';
    }
    this.handleResize();
  }

  /**
   * Package 10: draw into a buffer of exactly `width` × `height` device pixels at `pixelRatio`
   * (the offline clip render), whatever size the canvas is shown at; full quality, the governor
   * rests. null = follow the canvas again.
   */
  setOutput(out: { width: number; height: number; pixelRatio: number } | null): void {
    this.forcedSize = out ? [out.width, out.height] : getPerfFlags().size;
    this.forcedRatio = out ? out.pixelRatio : null;
    this.quality.hold(out ? 0 : null);
    this.quality.frame(performance.now(), HOLD_FRAME);
    this.handleResize(true);
  }

  private measure(): Viewport {
    let pxWidth = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    let pxHeight = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    let pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, liveQuality.settings.pixelRatio);
    // `&perfsize=WxH`: benchmark a drawing buffer of exactly W × H device pixels (as a Retina
    // display would: DPR 2); the canvas is stretched to the window, only the cost matters
    if (this.forcedSize && this.forcedRatio !== null) {
      pixelRatio = this.forcedRatio;
      pxWidth = this.forcedSize[0] / pixelRatio;
      pxHeight = this.forcedSize[1] / pixelRatio;
    } else if (this.forcedSize) {
      pxWidth = this.forcedSize[0] / MAX_PIXEL_RATIO;
      pxHeight = this.forcedSize[1] / MAX_PIXEL_RATIO;
      pixelRatio = Math.min(MAX_PIXEL_RATIO, liveQuality.settings.pixelRatio);
    }
    const aspect = pxWidth / pxHeight;
    return { width: STAGE_HEIGHT * aspect, height: STAGE_HEIGHT, aspect, pxWidth, pxHeight, pixelRatio };
  }

  private applySize(): void {
    const vp = this.ctx.viewport;
    this.renderer.setPixelRatio(vp.pixelRatio);
    this.renderer.setSize(vp.pxWidth, vp.pxHeight, false);
    this.camera.aspect = vp.aspect;
    this.camera.updateProjectionMatrix();
    this.insetDirty = true; // re-apply the view inset for the new size
  }

  private handleResize = (force?: boolean | Event): void => {
    const vp = this.measure();
    const old = this.ctx.viewport;
    if (force !== true && vp.pxWidth === old.pxWidth && vp.pxHeight === old.pxHeight && vp.pixelRatio === old.pixelRatio) return;
    this.quality.pause(1500);
    this.ctx.viewport = vp;
    this.applySize();
    this.postfx?.resize(vp);
    for (const l of this.layers) l.resize?.(vp);
  };
}
