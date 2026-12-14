// BandLayer — PILOT (opt-in, `&band=on`): a recurring virtual band of four toon members that
// plays the song's live beat on a small stage behind the lyrics.
//   • own Three.js scene + camera, rendered into a half-res render target every frame and
//     composited as one screen quad over the background (renderOrder −810: above the
//     background particles, under the background's depth fog — so the fog's text scrim also
//     covers the band — and under decor / text)
//   • poses, drum hits and the cut list are pure functions of (song time, beat state, plan)
//     → seek-safe (./clock.ts, ./poses.ts, ./shots.ts)
//   • colours from the PaletteStore (the album-art palette) → wardrobe, lights, haze
//   • coexistence: while a lyric line is on screen the band is dimmed and defocused; it comes
//     forward in long breaths, instrumental stretches and with no lyrics at all
import { perf } from '../../debug/perf';
import {
  Color, CustomBlending, HalfFloatType, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, CylinderGeometry, Group,
} from 'three';
import type { DirectorFrame, Plan } from '../../core/types';
import { lchToSrgb, srgbToLch, toLinear, type RGB } from '../shared/color';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { bandClock, bandIntensity, bandSections, sectionIndexAt, type BandSection } from './clock';
import { MEMBERS, drummerPose, memberPose, type MemberId, type PoseInput } from './poses';
import { Character, IDENTITY, buildDrumKit, buildKeyboard, buildStringed, stickTip, type DrumKit, type Keyboard, type Stringed } from './rig';
import { SHOTS, STAGE_POS, shotAt, type ShotId } from './shots';
import { StageSet } from './stageSet';
import { SHARED, disposeOutlines, disposeTree, inked } from './toon';

/** RT scale of the drawing buffer and its long-edge cap */
const RT_SCALE = 0.7;
const RT_MAX = 1700;
/** how visible the band is while a lyric line is on screen (1 = forward) */
const DIM_LYRIC = 0.34;
const DIM_BIG = 0.24;
/** a gap must be at least this long (s) before the band comes forward */
const FORWARD_GAP = 1.6;
/** defocus radius (RT pixels) at full dim */
const BLUR_MAX = 3.2;

const quadVertex = /* glsl */ `
varying vec2 v_uv;
void main() { v_uv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }
`;

const compositeFragment = /* glsl */ `
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_blur;
uniform float u_vis;
varying vec2 v_uv;
const vec2 DISC[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));
void main() {
  vec4 c = texture2D(u_tex, v_uv);
  if (u_blur > 0.05) {
    vec4 acc = c;
    for (int i = 0; i < 12; i++) acc += texture2D(u_tex, v_uv + DISC[i] * u_texel * u_blur);
    c = acc / 13.0;
  }
  // premultiplied: darken the band and let some of the background through
  c.rgb *= u_vis;
  c.a *= mix(0.55, 1.0, u_vis);
  gl_FragColor = c;
}
`;

interface Member {
  id: MemberId;
  char: Character;
}

const easeInOut = (x: number) => x * x * (3 - 2 * x);

export class BandLayer implements Layer {
  readonly id = 'band';
  private ctx: LayerContext | null = null;
  private readonly scene = new Scene();
  private readonly cam = new PerspectiveCamera(36, 16 / 9, 0.1, 80);
  private rt: WebGLRenderTarget | null = null;
  private composite: Mesh | null = null;
  private compositeMat: ShaderMaterial | null = null;
  private readonly members: Member[] = [];
  private readonly set = new StageSet();
  private kit!: DrumKit;
  private guitar!: Stringed;
  private bass!: Stringed;
  private keyboard!: Keyboard;
  private stickL!: Group;
  private stickR!: Group;
  private store: PaletteStore | null = null;
  private plan: Plan | null = null;
  private sections: BandSection[] = [];
  private seed = 0;
  private vis = 1;
  private lastWall = 0;
  private active = false;
  private firstStart = Infinity;
  private lastEnd = -Infinity;
  private readonly tmp = new Vector3();
  private readonly look = new Vector3();
  /** debug readout (window.__vis.stage → layer) */
  info = '';
  /** debug (console): hold this shot instead of the cut list */
  forceShot: ShotId | null = null;
  /** debug (console): keep the band forward even under lyrics */
  forceForward = false;

  init(ctx: LayerContext): void {
    this.ctx = ctx;
    this.store = getPaletteStore(ctx.scene);
    this.buildBand();
    this.scene.add(this.set.group);
    this.rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4, depthBuffer: true });
    this.compositeMat = new ShaderMaterial({
      vertexShader: quadVertex, fragmentShader: compositeFragment,
      uniforms: { u_tex: { value: this.rt.texture }, u_texel: { value: new Vector2(1 / 4, 1 / 4) }, u_blur: { value: 0 }, u_vis: { value: 1 } },
      transparent: true, depthTest: false, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    this.composite = new Mesh(new PlaneGeometry(1, 1), this.compositeMat);
    this.composite.frustumCulled = false;
    this.composite.renderOrder = -810;
    this.composite.name = 'band-composite';
    this.composite.visible = false;
    ctx.scene.add(this.composite);
    this.resize(ctx.viewport);
  }

  private buildBand(): void {
    const facing: Record<MemberId, number> = { drums: 0, guitar: 0.22, bass: -0.3, keys: 0.62 };
    for (const id of MEMBERS) {
      const char = new Character(id);
      const p = STAGE_POS[id];
      char.root.position.set(p[0], p[1], p[2]);
      char.root.rotation.y = facing[id];
      this.scene.add(char.root);
      this.members.push({ id, char });
    }
    const m = (id: MemberId) => this.members.find((x) => x.id === id)!.char;

    // stringed instruments slung on the chest: neck to the player's left, rising
    this.guitar = buildStringed('guitar', m('guitar').colors.finish);
    this.guitar.group.rotation.set(0.1, 0.12, 0.42);
    this.guitar.group.position.set(-0.04, -0.06, 0.04);
    m('guitar').sling.add(this.guitar.group);
    this.bass = buildStringed('bass', m('bass').colors.finish);
    this.bass.group.rotation.set(0.1, 0.1, 0.5);
    this.bass.group.position.set(-0.06, -0.1, 0.03);
    m('bass').sling.add(this.bass.group);

    // keyboard in front of the keys player, turned with them
    this.keyboard = buildKeyboard(m('keys').colors.finish);
    const kp = STAGE_POS.keys;
    const ky = facing.keys;
    this.keyboard.group.position.set(kp[0] + Math.sin(ky) * 0.48, 0, kp[2] + Math.cos(ky) * 0.48);
    this.keyboard.group.rotation.y = ky;
    this.keyboard.group.scale.setScalar(0.9);
    this.scene.add(this.keyboard.group);

    // drums: sticks in the drummer's hands, then the kit placed under the stick tips (FK)
    const drummer = m('drums');
    const stick = () => {
      const g = new Group();
      const s = inked(new CylinderGeometry(0.011, 0.015, 0.44, 8).translate(0, 0.16, 0), IDENTITY.wood, { outline: 0.6 });
      g.add(s);
      return g;
    };
    this.stickL = stick();
    this.stickR = stick();
    drummer.armL.wrist.add(this.stickL);
    drummer.armR.wrist.add(this.stickR);
    this.stickL.position.y = this.stickR.position.y = -drummer.build.limbR * 0.9;
    this.kit = buildDrumKit(drummer.colors.finish);
    this.scene.add(this.kit.group);
    this.placeKit(drummer);
  }

  /** Put snare / hat / crash where the sticks come down (forward kinematics of the pose). */
  private placeKit(drummer: Character): void {
    const dp = STAGE_POS.drums;
    const clock = { b: 1, beatSec: 0.5, locked: true, bar: 0, inBar: 1 };
    const inp: PoseInput = { clock, time: 0, intensity: 0.4, sections: [], seed: 0 };
    const pose = drummerPose(inp);
    drummer.apply(pose);
    this.applySticks(pose.inst.stickL, pose.inst.stickR);
    const tipL = stickTip(this.stickL, 0.36);
    const tipR = stickTip(this.stickR, 0.36);
    this.kit.snare.position.copy(tipL).add(this.tmp.set(0, -0.075, 0));
    this.kit.hat.position.copy(tipR).add(this.tmp.set(0, -0.04, 0));
    // crash: where the right stick lands in the crash pose
    pose.armR = { sx: -1.25, sy: 0.1, sz: 0.67, elbow: 1.0, wrist: 0 }; // = drummerPose at the crash
    drummer.apply(pose);
    this.applySticks(pose.inst.stickL, -0.35);
    const tipC = stickTip(this.stickR, 0.36);
    this.kit.crash.position.copy(tipC).add(this.tmp.set(0, -0.03, 0));
    this.kit.crash.rotation.set(0.25, 0, 0.2);
    this.kit.tom.position.copy(tipL).lerp(tipR, 0.5).add(this.tmp.set(0, 0.16, 0.12));
    this.kit.seat.position.set(dp[0], dp[1], dp[2]);
    this.kit.kick.position.set(dp[0] + 0.02, dp[1] + 0.31, dp[2] + 0.62);
  }

  private applySticks(l: number, r: number): void {
    // sticks continue the forearm, angled down towards the drums; + = tip down
    this.stickL.rotation.set(-2.6 + l, 0.25, 0);
    this.stickR.rotation.set(-2.6 + r, -0.25, 0);
  }

  onTrackChange(track: TrackContext | null): void {
    this.active = !!track;
    this.seed = track?.seed ?? 0;
  }

  setPlan(plan: Plan | null): void {
    this.plan = plan;
    this.sections = bandSections(plan);
    const lines = plan?.lyrics.lines ?? [];
    this.firstStart = lines.length ? lines[0].start : Infinity;
    this.lastEnd = lines.length ? lines[lines.length - 1].end : -Infinity;
  }

  resize(vp: Viewport): void {
    if (!this.rt || !this.compositeMat) return;
    let w = vp.pxWidth * vp.pixelRatio * RT_SCALE;
    let h = vp.pxHeight * vp.pixelRatio * RT_SCALE;
    const k = Math.min(1, RT_MAX / Math.max(w, h));
    w = Math.max(16, Math.round(w * k));
    h = Math.max(16, Math.round(h * k));
    this.rt.setSize(w, h);
    (this.compositeMat.uniforms.u_texel.value as Vector2).set(1 / w, 1 / h);
    this.cam.aspect = vp.aspect;
    this.cam.updateProjectionMatrix();
  }

  update(frame: DirectorFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.rt || !this.composite || !this.compositeMat) return;
    if (!this.active) {
      this.composite.visible = false;
      return;
    }
    const now = performance.now();
    const wallDt = this.lastWall ? Math.min(0.1, (now - this.lastWall) / 1000) : 0;
    this.lastWall = now;
    const t = frame.time;

    // ---- who has the screen -------------------------------------------------------------
    const forward = this.forceForward || this.bandForward(frame);
    const target = forward ? 1 : frame.bigMove.owner && frame.bigMove.owner !== 'band' ? DIM_BIG : DIM_LYRIC;
    if (frame.jumped || !wallDt) this.vis = target;
    else this.vis += (target - this.vis) * (1 - Math.exp(-wallDt * (target > this.vis ? 1.8 : 4)));

    // ---- palette → wardrobe, lights, haze -------------------------------------------------
    this.applyPalette(frame);

    // ---- the music ----------------------------------------------------------------------------
    const clock = bandClock(t, frame.beat);
    const si = sectionIndexAt(this.sections, t);
    const section = si >= 0 ? this.sections[si] : null;
    const intensity = bandIntensity(section, frame.mood?.energy ?? null) * (forward ? 1 : 0.85);
    const inp: PoseInput = { clock, time: t, intensity, sections: this.sections, seed: this.seed };
    let drumPose = null as ReturnType<typeof memberPose> | null;
    let guitarPose = null as ReturnType<typeof memberPose> | null;
    let bassPose = null as ReturnType<typeof memberPose> | null;
    let keysPose = null as ReturnType<typeof memberPose> | null;
    for (const m of this.members) {
      const p = memberPose(m.id, inp);
      m.char.apply(p);
      if (m.id === 'drums') drumPose = p;
      else if (m.id === 'guitar') guitarPose = p;
      else if (m.id === 'bass') bassPose = p;
      else keysPose = p;
    }
    if (drumPose) {
      const d = drumPose.inst;
      this.applySticks(d.stickL, d.stickR);
      this.kit.kick.scale.set(1 + 0.05 * d.kick, 1 + 0.05 * d.kick, 1);
      this.kit.snare.children[1].position.y = 0.062 - 0.012 * d.snare;
      this.kit.hatTop.position.y = 0.012 + 0.018 * (1 - d.hat);
      this.kit.hat.rotation.z = 0.06 * d.hat * Math.sin(t * 40);
      this.kit.crash.rotation.set(0.25 + 0.22 * d.crash * Math.sin(t * 22), 0, 0.2 + 0.15 * d.crash * Math.cos(t * 17));
    }
    if (guitarPose) this.guitar.strings.scale.y = 1 + 0.6 * guitarPose.inst.ring * Math.abs(Math.sin(t * 90));
    if (bassPose) this.bass.strings.scale.y = 1 + 0.8 * bassPose.inst.ring * Math.abs(Math.sin(t * 55));
    if (keysPose) {
      this.keyboard.keysL.position.y = 0.855 - 0.01 * keysPose.inst.keyL;
      this.keyboard.keysR.position.y = 0.855 - 0.01 * keysPose.inst.keyR;
    }

    // ---- light: section level + a soft accent on the kick (envelope, never a strobe) ------------
    const kick = drumPose?.inst.kick ?? 0;
    const level = 0.55 + 0.45 * intensity;
    this.set.lights.forEach((l, i) => {
      const accent = (i === 2 ? kick : kick * 0.5) * (clock.locked ? 1 : 0);
      l.coneMat.uniforms.u_strength.value = (0.16 + 0.1 * accent) * level;
    });
    SHARED.u_rimStrength.value = (0.55 + 0.3 * kick) * level;
    SHARED.u_exposure.value = 0.85 + 0.2 * intensity;

    // ---- camera: the cut list ---------------------------------------------------------------
    const shot = shotAt(clock, t, this.sections, this.seed, (x) => this.lyricFreeAt(x));
    if (this.forceShot && SHOTS[this.forceShot]) shot.shot = SHOTS[this.forceShot];
    const s = shot.shot;
    const k = easeInOut(shot.progress);
    this.cam.position.set(s.from[0] + (s.to[0] - s.from[0]) * k, s.from[1] + (s.to[1] - s.from[1]) * k, s.from[2] + (s.to[2] - s.from[2]) * k);
    // handheld breath: tiny, deterministic of the song time
    this.cam.position.x += 0.025 * Math.sin(t * 0.9) + 0.012 * Math.sin(t * 2.3);
    this.cam.position.y += 0.02 * Math.sin(t * 1.1 + 1);
    this.look.set(s.target[0], s.target[1], s.target[2]);
    this.cam.lookAt(this.look);
    this.cam.rotateZ(frame.worldRoll ?? 0);
    if (this.cam.fov !== s.fov) {
      this.cam.fov = s.fov;
      this.cam.updateProjectionMatrix();
    }
    SHARED.u_haze.value.set(s.id.startsWith('wide') ? 8 : 4, s.id.startsWith('wide') ? 22 : 14, 0.5);

    // ---- draw ---------------------------------------------------------------------------------
    const r = ctx.renderer;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(new Color());
    const prevAlpha = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    perf.drawBegin('band rt');
    r.render(this.scene, this.cam);
    perf.drawEnd();
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    this.compositeMat.uniforms.u_vis.value = this.vis;
    this.compositeMat.uniforms.u_blur.value = (1 - this.vis) / (1 - DIM_BIG) * BLUR_MAX;
    this.composite.visible = true;
    this.info = `band ${forward ? 'forward' : 'behind'} vis ${this.vis.toFixed(2)} · ${shot.shot.id} ${shot.lengthBars}bar ${(shot.progress * 100).toFixed(0)}% · I ${intensity.toFixed(2)} · ${clock.locked ? 'grid' : 'idle'} b ${clock.b.toFixed(2)}`;
  }

  /** planned (seek-safe) version of "the band has the screen" at song time t: no sung line covers t */
  private lyricFreeAt(t: number): boolean {
    const lines = this.plan?.lyrics.lines;
    if (!lines?.length) return true;
    if (t < this.firstStart - 1 || t > this.lastEnd) return true;
    const l = lines.find((x) => x.start - 0.5 <= t && t < x.end);
    return !l || l.section === 'instrumental' || !l.words.length;
  }

  /** the band has the screen: no lyrics at all, or a long gap / instrumental stretch now */
  private bandForward(frame: DirectorFrame): boolean {
    if (!this.plan || !this.plan.lines.length) return true;
    if (frame.music?.instrumental) return true;
    if (frame.lines.length) return false;
    const up = frame.upcoming;
    if (!up) return true;
    const next = this.plan.lyrics.lines[up.lineIndex];
    return !next || next.start - frame.time > FORWARD_GAP;
  }

  private applyPalette(frame: DirectorFrame): void {
    const roles = this.store?.roles;
    if (!roles) return;
    const lch = (c: RGB) => srgbToLch(c);
    const acc = lch(roles.accent);
    const glo = lch(roles.glow);
    const mid = lch(roles.mid);
    const grey = acc[1] < 0.03 && glo[1] < 0.03 && mid[1] < 0.03; // achromatic cover: no invented colour
    const tone = (h: number, L: number, Cmin: number, c: number): Color => {
      const rgb = toLinear(lchToSrgb([L, grey ? 0 : Math.max(Cmin, c), h]));
      return new Color(rgb[0], rgb[1], rgb[2]);
    };
    const set = (dst: Color, src: Color) => dst.copy(src);
    const by = (id: MemberId) => this.members.find((m) => m.id === id)!.char.colors;
    // wardrobe: each member one role of the cover, lifted to a readable costume lightness
    set(by('drums').top, tone(acc[2], 0.6, 0.1, acc[1]));
    set(by('bass').top, tone(mid[2], 0.42, 0.06, mid[1] * 1.3));
    set(by('keys').top, tone(glo[2], 0.72, 0.08, glo[1]));
    set(by('guitar').top, tone(acc[2] + 35, 0.5, 0.1, acc[1]));
    for (const id of MEMBERS) {
      const w = by(id);
      set(w.bottom, tone(mid[2], 0.2 + (id === 'keys' ? 0.06 : 0), 0.02, mid[1] * 0.6));
      set(w.accent, tone(glo[2] + (id === 'guitar' ? -30 : 0), 0.78, 0.1, glo[1] * 1.2));
    }
    set(by('guitar').finish, tone(acc[2] + 180, 0.55, 0.12, Math.max(acc[1], 0.12)));
    set(by('bass').finish, tone(glo[2], 0.45, 0.1, glo[1]));
    set(by('keys').finish, tone(mid[2], 0.3, 0.04, mid[1]));
    set(by('drums').finish, tone(acc[2] - 25, 0.4, 0.1, acc[1]));
    this.set.colors.riser.copy(tone(mid[2], 0.22, 0.02, mid[1] * 0.5));
    this.set.colors.amp.copy(tone(mid[2], 0.16, 0.0, 0));
    this.set.colors.truss.copy(tone(mid[2], 0.3, 0.0, 0));
    // lights alternate the two brightest roles; the rim takes the glow
    this.set.lights.forEach((l, i) => l.color.copy(tone(i % 2 ? glo[2] : acc[2], 0.75, 0.1, (i % 2 ? glo : acc)[1] * 1.3)).multiplyScalar(0.55));
    for (const l of this.set.lights) l.coneMat.uniforms.u_color.value.copy(l.color).multiplyScalar(1.6);
    SHARED.u_rimColor.value.copy(tone(glo[2], 0.85, 0.08, glo[1] * 1.2));
    const deep = toLinear(roles.deep);
    SHARED.u_hazeColor.value.setRGB(deep[0], deep[1], deep[2]);
    SHARED.u_shadowTint.value.copy(tone(mid[2], 0.3, 0.06, mid[1]));
    const fu = this.set.floorMat.uniforms;
    (fu.u_floor.value as Color).copy(tone(mid[2], 0.13, 0.01, mid[1] * 0.4));
    (fu.u_line.value as Color).copy(tone(mid[2], 0.3, 0.02, mid[1] * 0.5));
    void frame;
  }

  dispose(): void {
    this.composite?.removeFromParent();
    this.composite?.geometry.dispose();
    this.compositeMat?.dispose();
    this.rt?.dispose();
    disposeTree(this.scene);
    disposeOutlines();
    this.members.length = 0;
  }
}
