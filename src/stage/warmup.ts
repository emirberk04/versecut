// Shader programs without mid-song hitches (package 5).
//
// three.js compiles a program the first time a material with it is drawn — synchronously, tens
// of milliseconds each in WebKit — and deletes it when its last material is disposed. The
// lyric visualizer creates and disposes materials all the time (every decor item, every scene
// instance), so the same shaders were compiled over and over, in the middle of songs.
//   pinPrograms    every program ever linked stays alive for the session (one extra reference),
//                  so a shader compiles at most once per app run. A few dozen programs in all.
//   keepShaders    three.js also forgets a custom shader's stage ids when its last material is
//                  disposed; the next material with the same source then gets new ids, a new
//                  cache key and a NEW program (the pinned one is orphaned: a leak of ~10
//                  programs per song change, and the compile is paid again). So the first
//                  compiled ShaderMaterial of every distinct shader (source + defines) is never
//                  handed back to the renderer: its dispose() is swallowed, it stays as the
//                  keeper of that shader. Bounded by the number of distinct shaders.
//   warmPrograms   compiles the shaders a song will need later — every background scene, the
//                  particle modes, the decor and cover meshes — right after start-up, in small
//                  batches, instead of at the mood lock or the first doodle. Each batch is
//                  linked asynchronously (KHR_parallel_shader_compile where available) and then
//                  DRAWN once into a target of the real format: on Metal (ANGLE) the pipeline
//                  state is only built at the first draw with a given target format and blend
//                  state, and that is where most of the stall is. The draw is never seen: the
//                  scene buffer is cleared by the next frame.
import {
  Material, Mesh, OrthographicCamera, PlaneGeometry, Scene, Texture, DataTexture, type Camera, type Object3D, type ShaderMaterial, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { BaseInstance } from '../layers/background/gpu/BaseField';
import { ParticleField } from '../layers/background/gpu/ParticleField';
import { SCENES, SCENE_IDS, type ParticleMode } from '../layers/background/scenes';
import { SculptureMesh } from '../layers/sculpture/mesh';
import { CoverPiece } from '../layers/cover/pieceMesh';
import { EmojiParticles, Highlighter, ScreenSprite, StrokeMesh, SymbolField, WorldSprite } from '../layers/decor/meshes';

/** fragment source → vertex source → defines: shaders that already have a keeper */
const kept = new Map<string, Map<string, Set<string>>>();
let keepInstalled = false;

/** Install once (see the header). `renderer` only tells whether a material was ever compiled. */
export function keepShaders(renderer: WebGLRenderer): void {
  if (keepInstalled) return;
  keepInstalled = true;
  const dispose = Material.prototype.dispose;
  Material.prototype.dispose = function (this: Material): void {
    const m = this as ShaderMaterial;
    if (m.isShaderMaterial && typeof m.fragmentShader === 'string') {
      const compiled = !!(renderer.properties.get(m) as { currentProgram?: unknown }).currentProgram;
      if (compiled) {
        let byVertex = kept.get(m.fragmentShader);
        if (!byVertex) kept.set(m.fragmentShader, (byVertex = new Map()));
        let byDefines = byVertex.get(m.vertexShader);
        if (!byDefines) byVertex.set(m.vertexShader, (byDefines = new Set()));
        const defines = m.defines ? JSON.stringify(m.defines) : '';
        if (!byDefines.has(defines)) {
          byDefines.add(defines);
          // the keeper: stays registered with the renderer; it lets go of what its uniforms held
          m.uniforms = {};
          return;
        }
      }
    }
    dispose.call(this);
  };
}

/** distinct shaders kept (overlay) */
export function keptShaders(): number {
  let n = 0;
  for (const v of kept.values()) for (const d of v.values()) n += d.size;
  return n;
}

interface PinnedProgram { usedTimes: number; __pinned?: boolean }

/** Keep every linked program for the session. Cheap: one length compare per frame. */
export function pinPrograms(renderer: WebGLRenderer, state: { seen: number }): void {
  const programs = renderer.info.programs as unknown as PinnedProgram[] | null;
  if (!programs || programs.length === state.seen) return;
  for (const p of programs) {
    if (!p.__pinned) { p.__pinned = true; p.usedTimes++; }
  }
  state.seen = programs.length;
}

const PARTICLE_MODES: ParticleMode[] = ['dust', 'flow', 'rain', 'snow', 'bokeh', 'twinkle', 'shoot'];
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Compile `root`'s materials as they will be compiled when drawn into `target`, then draw them into it once. */
async function compileInto(renderer: WebGLRenderer, root: Object3D, camera: Camera, target: WebGLRenderTarget | null): Promise<void> {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  // program parameters (output colour space…) are read from the bound target at this call
  const done = renderer.compileAsync(root, camera);
  renderer.setRenderTarget(prev);
  await done;
  // without a target the draw would land on the visible canvas: link only
  if (!target) return;
  const again = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(root, camera);
  renderer.setRenderTarget(again);
}

/**
 * Compile what later moments of a song need. `sceneTarget` = the buffer the main scene is drawn
 * into (the composer's input buffer; null without post-processing). Resolves when done; safe to
 * ignore. Everything built here is disposed again — the programs stay (pinPrograms).
 */
export async function warmPrograms(renderer: WebGLRenderer, camera: Camera, sceneTarget: WebGLRenderTarget | null, pin: { seen: number }): Promise<number> {
  const before = renderer.info.programs?.length ?? 0;
  const dispose: (() => void)[] = [];
  try {
    // ---- background scenes: each base shader, into a target like its own
    const quad = new PlaneGeometry(1, 1);
    const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    dispose.push(() => quad.dispose());
    for (const id of SCENE_IDS) {
      const inst = new BaseInstance(SCENES[id]);
      const scene = new Scene();
      const mesh = new Mesh(quad, inst.material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      await compileInto(renderer, scene, ortho, inst.target);
      pinPrograms(renderer, pin);
      inst.dispose();
      await nextFrame();
    }

    // ---- main-scene meshes: particles, decor, cover
    const map: Texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    map.needsUpdate = true;
    dispose.push(() => map.dispose());
    const batches: (() => { object: Object3D; dispose(): void }[])[] = [
      () => PARTICLE_MODES.map((mode) => {
        const f = new ParticleField({ mode, count: 1, size: [0.01, 0.02], opacity: 1, colors: ['glow', 'accent'], speed: 1 }, 1, 0);
        return { object: f.mesh, dispose: () => f.dispose() };
      }),
      () => {
        const stroke = new StrokeMesh([[[[0, 0], [10, 0], [10, 10]]]], { halo: true });
        const world = new WorldSprite(map);
        const screen = new ScreenSprite(map, 0);
        const symbols = new SymbolField(2);
        symbols.set([{ x: 0, y: 0, z: 0, size: 1, kind: 0, alpha: 0 }], [1, 1, 1], [1, 1, 1]);
        const hl = new Highlighter(1);
        return [
          { object: stroke.group, dispose: () => stroke.dispose() }, { object: world.mesh, dispose: () => world.dispose() },
          { object: screen.mesh, dispose: () => screen.dispose() }, { object: symbols.mesh, dispose: () => symbols.dispose() },
          { object: hl.mesh, dispose: () => hl.dispose() },
        ];
      },
      () => (['burst', 'rain', 'rise'] as const).map((mode) => {
        const p = new EmojiParticles(map, mode, 1, () => 0.5);
        return { object: p.mesh, dispose: () => p.dispose() };
      }),
      () => {
        const object = new SculptureMesh({ position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), extra: new Float32Array(6), index: new Uint32Array([0, 1, 2]) });
        object.mesh.visible = true;
        const piece = new CoverPiece(map);
        return [{ object: piece.mesh, dispose: () => piece.dispose() }, { object: object.mesh, dispose: () => object.dispose() }];
      },
    ];
    for (const make of batches) {
      const scene = new Scene();
      let items: { object: Object3D; dispose(): void }[] = [];
      try {
        items = make();
        for (const it of items) scene.add(it.object);
        await compileInto(renderer, scene, camera, sceneTarget);
        pinPrograms(renderer, pin);
      } catch (e) {
        console.warn('[warmup] batch failed:', e);
      }
      for (const it of items) { it.object.removeFromParent(); it.dispose(); }
      await nextFrame();
    }
  } catch (e) {
    console.warn('[warmup] failed:', e);
  }
  for (const d of dispose) d();
  return (renderer.info.programs?.length ?? 0) - before;
}
