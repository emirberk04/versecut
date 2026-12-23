// The song's object on stage (plan.ts: which one and how the song lights it; models.ts, solid.ts:
// its form; mesh.ts: its material and the studio). It hangs in camera space, so it stays composed
// whatever the camera does. Rules (user, 22 Dec 2026):
//   · always whole: no part of it is ever outside the frame;
//   · it has a few scenes of its own (plan.ts castWindows) and stays put through each: it does not come
//     and go with the lines, the words pass over it;
//   · it shares the camera's space: a pan carries it along a little, a push brings it nearer;
//   · while somebody sings it is lit for reading over: a deeper body, softened reflections, the same
//     for the whole section, never switched by a word. Alone (solo, finale) it gets the full studio;
//   · the word being sung is its lamp.
import { Euler, Matrix4, Object3D, Vector3, type PerspectiveCamera, type Scene } from 'three';
import type { DirectorFrame, DirectorLine, Plan } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { visualInfo } from '../../debug/visualInfo';
import { payoffImpact } from '../../plan/payoff';
import { isArcStage, songArc } from '../../plan/arc';
import { mixSeed } from '../../plan/PlanBuilder';
import { planStyle } from '../../plan/profile';
import { liveComfort } from '../../stage/comfort';
import { projectToScreen } from '../background/textBox';
import { frameDark, lightRoom } from '../decor/frameRules';
import { hueDelta, lchToSrgb, mixSrgb, srgbToLch, toLinear } from '../shared/color';
import { getCoverStore, type CoverStore } from '../shared/coverStore';
import { getFocusRegistry, type FocusRegistry } from '../shared/focus';
import type { PaletteRoles } from '../shared/palette';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import { getSceneLink, type SceneLink } from '../shared/sceneLink';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { FLOCK, chooseSolos, soloPose, type SoloKind } from './solo';
import { SculptureMesh, type SculptureLook } from './mesh';
import { SUBJECT_SCENES, buildSculpturePlan, castAt, sculptureAt, type SculpturePlan } from './plan';
import { FINALE, FinalePoster, finaleWindow, type FinaleWindow } from './finale';
import { applyCase } from '../text/fonts';
import { buildSolid, outline, type Solid } from './solid';
import type { ModelId } from './models';

const ORDER = 37;
/** distance in front of the camera it hangs at, stage units (only its perspective depends on it) */
const HANG = 1500;
const LAMP_RATE = 9;

/**
 * Its colours, from the palette on screen: the body is the role that stands out most from the ground,
 * carried to a clean mid-light tone (a dark ochre from the palette would be mud on a solid); the
 * second colour is the role furthest from it. `behind` 1: words stand on it, so it keeps away from
 * the tone of the letters (dark on a dark picture, pale on paper).
 */
export function sculptureLook(r: PaletteRoles, paper: number, behind = 0): SculptureLook {
  const ground = srgbToLch(r.deep), mid = srgbToLch(r.mid);
  const roles = [r.accent, r.glow, r.hero, r.text].map((c) => srgbToLch(c));
  const far = (a: number[], b: number[]) => Math.min(a[1], b[1]) * Math.abs(hueDelta(a[2], b[2])) + 0.6 * Math.abs(a[0] - b[0]);
  const body = [...roles.slice(0, 3)].sort((a, b) => b[1] * 1.2 + far(b, mid) - (a[1] * 1.2 + far(a, mid)))[0];
  const second = [...roles].sort((a, b) => far(b, body) - far(a, body))[0];
  const C = body[1] < 0.03 ? body[1] : Math.max(0.13, Math.min(0.22, body[1] * 1.15));
  const to = (v: number, dark: number, pale: number) => v + ((paper > 0.5 ? pale : dark) - v) * behind;
  // a hero word in the body's own hue would drown in it: the body steps further away
  const hero = srgbToLch(r.hero), same = Math.abs(hueDelta(hero[2], body[2])) < 0.6;
  const clean = lchToSrgb([to(Math.max(0.58, Math.min(0.72, body[0])), same ? 0.37 : 0.44, 0.76), to(C, C * 0.82, C * 0.7), body[2]]);
  const other = lchToSrgb([to(Math.max(0.8, Math.min(0.92, second[0])), same ? 0.5 : 0.58, 0.88), Math.min(0.13, second[1]), second[2]]);
  return {
    body: toLinear(clean), second: toLinear(other),
    ink: toLinear(lchToSrgb([0.16, Math.min(0.04, ground[1]), ground[2]])),
    air: toLinear(paper > 0.5 ? mixSrgb(r.deep, [1, 1, 1], 0.3) : r.deep),
    key: toLinear(mixSrgb([1, 1, 1], r.glow, 0.12)), lamp: toLinear(r.hero),
  };
}

export interface Place { x: number; y: number; size: number }
/** air to the frame's edge, screen heights */
export const EDGE = 0.04;
/** how much of the frame one unit of size takes while it sways */
const REACH = 1.08;

/** a seat (-1..1) as a place in the frame; `drift` moves it with the camera; always whole */
export function placeAt(seat: number, size: number, aspect: number, drift: readonly [number, number] = [0, 0]): Place {
  const s = Math.min(size, (1 - 2 * EDGE) / REACH, (aspect - 2 * EDGE) / REACH);
  const W = aspect / 2 - EDGE - (s * REACH) / 2, H = 0.5 - EDGE - (s * REACH) / 2;
  const wide = aspect >= 1;
  const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  // not out at the frame's edge in a very wide picture
  return { x: lim((wide ? seat * Math.min(W, 0.62) : 0) + drift[0], W), y: lim((wide ? 0 : seat * H) + drift[1], H), size: s };
}

export class SculptureLayer implements Layer {
  readonly id = 'sculpture';
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private store: PaletteStore | null = null;
  private focus: FocusRegistry | null = null;
  private link: SceneLink | null = null;
  private cover: CoverStore | null = null;
  private aspect = 16 / 9;
  private plan: Plan | null = null;
  private sculpture: SculpturePlan | null = null;
  private planKey = '';
  private mesh: SculptureMesh | null = null;
  private meshKey = '';
  private window: FinaleWindow | null = null;
  private poster: FinalePoster | null = null;
  private posterKey = 0;
  private posterAsked = false;
  private track: TrackContext | null = null;
  private solid: Solid | null = null;
  private worker: Worker | null | undefined;
  private readonly vp = new Matrix4();
  private readonly m = new Matrix4();
  private readonly pm = new Matrix4();
  private readonly o = new Object3D();
  private readonly v = new Vector3();
  private lamp: [number, number, number] | null = null;
  private lampAmt = 0;
  private presence = 0;
  private solos: Map<number, SoloKind> | null = null;
  private solosKey = '';
  private readonly flock = FLOCK.map(() => new Matrix4());

  init(ctx: LayerContext): void {
    this.scene = ctx.scene;
    this.camera = ctx.camera;
    this.store = getPaletteStore(ctx.scene);
    this.focus = getFocusRegistry(ctx.scene);
    this.link = getSceneLink(ctx.scene);
    this.cover = getCoverStore(ctx.scene);
    this.resize(ctx.viewport);
  }

  resize(vp: Viewport): void {
    this.aspect = vp.aspect;
  }

  onTrackChange(t: TrackContext | null): void {
    this.track = t;
    this.plan = null;
    this.drop();
    this.presence = 0;
  }

  setPlan(plan: Plan | null): void {
    this.plan = plan;
    this.window = getMotionOverrides().finale === 'off' ? null : finaleWindow(plan);
    this.dropPoster();
    this.planKey = '';
  }

  private drop(): void {
    this.mesh?.dispose();
    this.mesh = null;
    this.meshKey = '';
    this.sculpture = null;
    this.solid = null;
    this.window = null;
    this.dropPoster();
    if (this.link) { this.link.sculpture = false; this.link.object.k = 0; }
    this.planKey = '';
    this.lamp = null;
  }

  private dropPoster(): void {
    this.poster?.dispose();
    this.poster = null;
    this.posterAsked = false;
    this.posterKey++;
    if (this.link) this.link.finale = false;
  }

  /** the word poster: asked for once the object and the song's face are known, drawn in slices */
  private preparePoster(t: number): void {
    const w = this.window, r = this.solid, plan = this.plan;
    if (!w || !r || !plan || !this.sculpture) return;
    if (!this.posterAsked && t > w.start - 40) {
      const face = this.cover?.face;
      if (!face) return;
      this.posterAsked = true;
      const key = this.posterKey;
      const info = this.track;
      void FinalePoster.make(
        plan, outline(posed(r)), { url: face.font.url, case: (s) => applyCase(s, face.transform) },
        { title: info?.title ?? '', artist: info?.artist ?? '' },
      ).then((p) => {
        if (key !== this.posterKey || !p) { p?.dispose(); return; }
        this.poster = p;
        this.scene!.add(p.mesh);
      }).catch(() => {});
    }
    this.poster?.work();
    this.link!.finale = !!this.poster?.ready;
  }

  private ensure(): void {
    const ov = getMotionOverrides();
    const off = planStyle(this.plan).profile.decor === 'off' && !ov.sculpture;
    const key = `${ov.sculpture ?? ''}|${ov.arc ?? ''}|${off}`;
    if (key !== this.planKey) {
      this.planKey = key;
      const arc = this.plan ? songArc(this.plan, { force: isArcStage(ov.arc ?? '') ? (ov.arc as never) : null }) : null;
      this.sculpture = off ? null : buildSculpturePlan(this.plan, arc, ov.sculpture);
    }
    const s = this.sculpture;
    if (!s) { if (this.mesh) { this.mesh.dispose(); this.mesh = null; this.meshKey = ''; } return; }
    if (s.model === this.meshKey) return;
    this.meshKey = s.model;
    this.mesh?.dispose();
    this.mesh = this.solid = null;
    this.model(s.model);
  }

  /** ask the worker for the solid (without workers: here, at once) */
  private model(id: ModelId): void {
    const take = (got: ModelId, solid: Solid) => {
      if (got !== this.meshKey || !this.scene || this.mesh) return;
      this.solid = solid;
      this.mesh = new SculptureMesh(solid);
      this.scene.add(this.mesh.mesh);
    };
    if (this.worker === undefined) {
      try { this.worker = new Worker(new URL('./solidWorker.ts', import.meta.url), { type: 'module' }); } catch { this.worker = null; }
    }
    if (!this.worker) { take(id, buildSolid(id)); return; }
    this.worker.onmessage = (e: MessageEvent<{ id: ModelId; solid: Solid }>) => take(e.data.id, e.data.solid);
    this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; if (this.meshKey) take(this.meshKey as ModelId, buildSolid(this.meshKey as ModelId)); };
    this.worker.postMessage(id);
  }

  update(frame: DirectorFrame): void {
    if (!this.scene || !this.camera || !this.store || !this.focus) return;
    this.ensure();
    const s = this.sculpture, mesh = this.mesh;
    const subject = SUBJECT_SCENES.has(this.link?.id ?? '') && !getMotionOverrides().sculpture;
    this.link!.sculpture = !!s && !!mesh && !subject;
    if (!s || !mesh) { visualInfo.sculpture = ''; return; }
    const cam = this.camera;
    const jump = frame.jumped;
    const dt = jump ? 0 : Math.min(0.1, Math.max(0, frame.dt));
    const t = frame.time;
    const st = sculptureAt(s, t);
    this.preparePoster(t);
    // the finale: the object comes to the middle, whole, and turns into the words
    const fw = this.poster?.ready ? this.window : null;
    const fin = fw && t > fw.start - 1.1 ? Math.min(1, (t - fw.start + 1.1) / 1.1) : 0;
    const written = fw ? Math.max(0, Math.min(1, (t - fw.start) / (fw.written - fw.start))) : 0;
    if (fin > 0) {
      const k = easeInOut(fin);
      st.lit += (1 - st.lit) * k;
    }
    const roles = this.store.roles;

    // ---- the lyric on screen
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const e = this.vp.elements;
    const project = (p: readonly number[]) => projectToScreen(e, p[0], p[1], p[2], this.aspect);

    // ---- nobody sings: the object's solo
    const am = frame.lines.length === 0 && fin === 0 && !subject ? this.cover?.momentAt(frame) ?? null : null;
    let solo: ReturnType<typeof soloPose> | null = null;
    let soloKind: SoloKind | null = null;
    if (am && am.kind === 'emblem') {
      const ms = this.cover!.plan.moments;
      const key = `${this.planKey}|${ms.length}|${liveComfort.calm > 0.5}`;
      if (!this.solos || key !== this.solosKey) {
        this.solosKey = key;
        this.solos = chooseSolos(s.seed, this.plan?.styleKit, ms.map((m) => ({ key: m.key, intro: m.window.intro })), liveComfort.calm > 0.5, getMotionOverrides().solo);
      }
      soloKind = this.solos.get(am.moment.key) ?? 'turn';
      solo = soloPose(soloKind, mixSeed(s.seed, am.moment.key), { ...am.clock, t: am.clock.t });
    }
    // it leaves its seat for the middle of the frame and is back before the coming line
    const soloIn = solo ? easeInOut((t - am!.start) / 0.9) * easeInOut((am!.end - t) / 0.7) : 0;

    // ---- where it stands
    const cur: DirectorLine | null = frame.lines[frame.lines.length - 1] ?? null;
    const PV = Math.min(0.94, this.aspect * 0.96); // the poster's square, screen heights
    const k3 = easeInOut(fin);
    // the camera's own travel, in the world the line is written in
    const roll = frame.worldRoll ?? 0;
    const cr = Math.cos(-roll), sr = Math.sin(-roll);
    // called only for the solo or the finale it appears in its place; from a scene it travels there
    const cast = castAt(s.on, t);
    const toSolo = solo ? 1 - cast * (1 - soloIn) : 0, toEnd = fin > 0 ? 1 - cast * (1 - k3) : 0;
    const free = 1 - Math.max(toSolo, toEnd);
    const drift: [number, number] = [
      -soft((cam.position.x * cr - cam.position.y * sr) / 1000, 0.7) * 0.2 * free, -soft((cam.position.x * sr + cam.position.y * cr) / 1000, 0.5) * 0.2 * free,
    ];
    const near = Math.max(0.86, Math.min(1.16, (1374 / Math.max(300, Math.abs(cam.position.z))) ** 0.3));
    let at = placeAt(st.seat, st.size * (1 + (near - 1) * free), this.aspect, drift);
    if (solo) at = blend(at, { x: solo.x, y: solo.y, size: solo.size * Math.min(1, this.aspect) }, toSolo);
    if (fin > 0) at = blend(at, { x: 0, y: PV * (0.5 - FINALE.shape / 2), size: PV * FINALE.shape }, toEnd);
    const px = at.x, py = at.y, ps = at.size;

    // ---- hang it: camera space, with a parallax and a lean of its own
    const right = this.v.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const camRoll = Math.atan2(right.y, Math.hypot(right.x, right.z)) * (right.x < 0 && Math.abs(roll) > 1.6 ? -1 : 1);
    const lean = Math.abs(roll) < 0.01 ? camRoll : 0;
    const pay = payoffImpact(frame.music?.payoff, t, 0.35);
    const beat = (1 - liveComfort.calm) * 0.014 * (frame.parts?.kick ?? 0);
    const vh = 2 * HANG * Math.tan((cam.fov * Math.PI) / 360);
    const sizeW = ps * vh * (1 + 0.05 * pay + beat);
    const tt = t;
    this.o.position.set(px * vh, py * vh, -HANG);
    const [yaw0, pitch0, roll0] = this.solid!.pose;
    this.o.rotation.set(pitch0 + 0.08 * Math.sin(tt * 0.31 + s.seed), yaw0 + 0.38 * Math.sin(tt * 0.27 + (s.seed % 7)), roll0 - lean * 0.65 + 0.05 * Math.sin(tt * 0.22));
    if (solo) {
      // a full turn ends where it began: past the half it is counted from the other side, so it never winds back
      const y = solo.yaw > Math.PI ? solo.yaw - 2 * Math.PI : solo.yaw, r = this.o.rotation;
      const s1 = soloKind === 'turn' && soloIn >= 1 ? 1 : toSolo;
      r.x += (pitch0 + solo.pitch - r.x) * s1; r.y += (yaw0 + y - r.y) * s1; r.z += (roll0 + solo.roll - lean - r.z) * s1;
    }
    if (fin > 0) { const k = toEnd, r = this.o.rotation; r.x += (pitch0 - r.x) * k; r.y += (yaw0 - r.y) * k; r.z += (roll0 - lean - r.z) * k; }
    this.o.scale.setScalar(sizeW);
    this.o.updateMatrix();
    this.m.copy(this.o.matrix);
    const flock = solo?.flock ? this.flock : undefined;
    if (flock) {
      // a wall of copies, brick set; every copy turns once per two bars, the wave runs across them
      const cell = this.aspect / 4.9;
      const turnAt = (cx: number, cy: number) => { const w = ((am!.clock.t - am!.start) / (8 * frame.beat.beatSec) + 0.13 * cx + 0.21 * cy) % 1; return Math.PI * 2 * easeInOut(Math.max(0, ((w + 1) % 1) * 2 - 1)); };
      const put = (cx: number, cy: number, m: Matrix4) => {
        this.o.position.set(cx * cell * vh, cy * 0.315 * vh, -HANG);
        this.o.rotation.set(pitch0, yaw0 + turnAt(cx, cy), roll0 - lean);
        // they grow out of the free places once the object has made room, and are gone before it leaves
        this.o.scale.setScalar(sizeW * easeInOut((t - am!.start - 0.7 - 0.06 * (Math.abs(cx) + Math.abs(cy))) / 0.5) * easeInOut((am!.end - 0.6 - t) / 0.4));
        this.o.updateMatrix();
        m.copy(this.o.matrix);
      };
      FLOCK.forEach(([cx, cy], i) => put(cx, cy, flock[i]));
    }

    // ---- the word is the lamp
    const w = cur ? lampWord(cur, t) : null;
    const wb = w && cur ? this.focus.word(cur.lineIndex, w.index) : null;
    const p2 = wb ? project([wb.x, wb.y, wb.z]) : null;
    if (p2) {
      const to: [number, number, number] = [p2[0] * vh, p2[1] * vh, -HANG + 0.55 * sizeW];
      if (!this.lamp || jump) this.lamp = to;
      else for (let i = 0; i < 3; i++) this.lamp[i] += (to[i] - this.lamp[i]) * (1 - Math.exp(-LAMP_RATE * dt));
    }
    const wantLamp = p2 ? w!.power : 0;
    this.lampAmt = jump ? wantLamp : this.lampAmt + (wantLamp - this.lampAmt) * (1 - Math.exp(-(wantLamp > this.lampAmt ? 14 : 3) * dt));

    // ---- who else has the frame
    const plate = (this.cover?.pieces ?? 0) > 0;
    if (this.poster && fw) {
      // the poster hangs exactly over the object; a slow push while it is read
      const push = 1 + 0.035 * Math.max(0, (t - fw.start) / (fw.end - fw.start));
      this.o.position.set(0, 0, -HANG);
      this.o.rotation.set(0, 0, -lean);
      this.o.scale.setScalar(PV * vh * push);
      this.o.updateMatrix();
      this.pm.copy(this.o.matrix);
      this.poster.set({
        matrix: this.pm, progress: written, sign: Math.max(0, t - fw.written + 0.6), text: toLinear(roles.text), hero: toLinear(roles.hero),
        alpha: Math.max(0, Math.min(1, (fw.end - t) / FINALE.fade)) * (t >= fw.start ? 1 : 0),
      });
    }
    const other = plate || subject || frameDark(frame) ? 0 : 1;
    const want = other * lightRoom(frame);
    this.presence = jump || frameDark(frame) ? want : this.presence + (want - this.presence) * (1 - Math.exp(-2.6 * dt));

    const fade = (fw ? 1 - 0.94 * easeInOut(written * 1.1) : 1) * (fw && t > fw.end - FINALE.fade ? Math.max(0, (fw.end - t) / FINALE.fade) : 1);
    const lit = Math.max(st.lit, pay, soloIn) * (solo ? 1 + (solo.light - 1) * soloIn : 1);
    const there = Math.max(cast, soloIn, k3);
    // package 22: on stage the object is the light the words stand in; it takes its own key from the scene
    const glowOf = toLinear(roles.accent), amount = this.presence * there * fade * Math.min(1, lit);
    Object.assign(this.link!.object, { x: at.x, y: at.y, k: 0.9 * amount * (subject ? 0 : 1) });
    for (let i = 0; i < 3; i++) this.link!.object.rgb[i] = glowOf[i];
    const from = Math.max(-0.5, Math.min(0.5, this.link!.sceneLightX - at.x)) * 0.5;
    mesh.set({
      matrix: this.m, order: ORDER, material: s.material, alpha: this.presence * there * fade, lit,
      // the key light wanders a little: a turning object under a fixed lamp looks like a render, not a shoot
      sweep: (solo?.sweep ?? 0) * soloIn + from * (1 - soloIn) + 0.18 * Math.sin(tt * 0.23 + s.seed) * (1 - soloIn), look: sculptureLook(roles, this.store.paper, free), gloss: 1 - 0.62 * free,
      lamp: this.lamp ?? [0, 0, -HANG + sizeW], lampAmt: this.lampAmt, scale: sizeW, copies: flock,
    });
    visualInfo.sculpture = `object ${s.model} (${s.conceptId}, ${s.source}, ${s.material}) · ${st.stage} light ${(lit * 100).toFixed(0)}%${there > 0.01 ? '' : ' · off stage'}${soloKind ? ` · solo ${soloKind}` : ''}${subject ? ' · off: the scene has a subject' : ''}`;
  }

  dispose(): void {
    this.drop();
    this.worker?.terminate();
    this.worker = undefined;
  }
}

const blend = (a: Place, b: Place, k: number): Place => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, size: a.size + (b.size - a.size) * k });
/** follows x, levels off at ±m */
const soft = (x: number, m: number) => m * Math.tanh(x / m);

/** the solid as it stands at rest (for its outline) */
function posed(s: Solid): Solid {
  const m = new Matrix4().makeRotationFromEuler(new Euler(s.pose[1], s.pose[0], s.pose[2]));
  const v = new Vector3(), position = new Float32Array(s.position.length);
  for (let i = 0; i < position.length; i += 3) { v.fromArray(s.position, i).applyMatrix4(m); v.toArray(position, i); }
  return { ...s, position };
}

const easeInOut = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** the word being sung (else the last one, fading) and how strongly it shines */
export function lampWord(l: Pick<DirectorLine, 'words' | 'heroWordIndex' | 'line'>, t: number): { index: number; power: number } | null {
  let i = -1;
  for (const w of l.words) if (w.sung) i = w.index;
  if (i < 0) return null;
  const end = l.line.words[i]?.end ?? t;
  const power = (i === l.heroWordIndex ? 1 : 0.62) * Math.exp(-2.2 * Math.max(0, t - end));
  return { index: i, power };
}
