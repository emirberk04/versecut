// Band pilot — the four members, built procedurally from primitives (no assets).
// Art direction: chunky toon figures, big heads, ink outlines; every member is told apart by
// silhouette first (hair / hat / build), colour second, so they read the same in every song.
// Wardrobe takes the song's palette; skin, hair and silhouettes never change.
//   drums  — "Bo":   stocky, cloud of hair + headband, sleeveless
//   bass   — "Lune": tall and thin, wide-brim hat, long coat
//   keys   — "Pip":  small and round, bob cut, big round glasses
//   guitar — "Rook": broad shoulders, swept-back spikes, scarf
import {
  BoxGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, Object3D, SphereGeometry, TorusGeometry, Vector3,
  type Mesh,
} from 'three';
import type { ArmPose, MemberId, Pose } from './poses';
import { inked } from './toon';

export interface Wardrobe {
  /** top (jacket / shirt / coat) */
  top: Color;
  /** trousers */
  bottom: Color;
  /** small accessory (headband, scarf, hat band, glasses) */
  accent: Color;
  /** instrument finish */
  finish: Color;
}

const C = (hex: number) => new Color(hex).convertSRGBToLinear();

/** fixed identity colours (skin, hair, metal, wood) — the same in every song */
export const IDENTITY = {
  drums: { skin: C(0x8d5a3b), hair: C(0x1c1416) },
  bass: { skin: C(0xe9c4a6), hair: C(0xd9d2c4) },
  keys: { skin: C(0xf2cfae), hair: C(0x2b2440) },
  guitar: { skin: C(0xc68b62), hair: C(0x9a2f2a) },
  ink: C(0x15131a),
  metal: C(0xb8b9c2),
  shoe: C(0x24212b),
  wood: C(0x6e4a32),
  white: C(0xeeeae2),
};

interface Build {
  scale: number;
  legLen: number;
  hipW: number;
  torsoH: number;
  torsoW: number;
  torsoD: number;
  shoulderW: number;
  armUpper: number;
  armFore: number;
  limbR: number;
  headR: number;
}

const BUILDS: Record<MemberId, Build> = {
  drums: { scale: 1, legLen: 0.72, hipW: 0.13, torsoH: 0.5, torsoW: 0.27, torsoD: 0.2, shoulderW: 0.27, armUpper: 0.27, armFore: 0.26, limbR: 0.065, headR: 0.2 },
  bass: { scale: 1.12, legLen: 0.92, hipW: 0.1, torsoH: 0.56, torsoW: 0.18, torsoD: 0.14, shoulderW: 0.2, armUpper: 0.31, armFore: 0.3, limbR: 0.045, headR: 0.17 },
  keys: { scale: 0.9, legLen: 0.62, hipW: 0.12, torsoH: 0.44, torsoW: 0.25, torsoD: 0.22, shoulderW: 0.23, armUpper: 0.24, armFore: 0.23, limbR: 0.055, headR: 0.215 },
  guitar: { scale: 1.04, legLen: 0.86, hipW: 0.12, torsoH: 0.52, torsoW: 0.24, torsoD: 0.16, shoulderW: 0.28, armUpper: 0.29, armFore: 0.28, limbR: 0.055, headR: 0.18 },
};

interface ArmRig { shoulder: Object3D; elbow: Object3D; wrist: Object3D; mirror: number }
interface LegRig { hip: Object3D; knee: Object3D }

export class Character {
  readonly root = new Group();
  readonly hips = new Group();
  readonly chest = new Group();
  readonly head = new Group();
  readonly armL: ArmRig;
  readonly armR: ArmRig;
  readonly legL: LegRig;
  readonly legR: LegRig;
  readonly build: Build;
  /** where an instrument slung on the body attaches (front of the torso) */
  readonly sling = new Group();
  private readonly spine = new Group();
  /** wardrobe colour slots — Color objects shared with the materials (mutated in place) */
  readonly colors: Wardrobe;
  private readonly restHipY: number;

  readonly id: MemberId;

  constructor(id: MemberId) {
    this.id = id;
    const b = (this.build = BUILDS[id]);
    const idc = IDENTITY[id];
    this.colors = { top: new Color(0.4, 0.3, 0.5), bottom: new Color(0.1, 0.1, 0.14), accent: new Color(0.9, 0.5, 0.2), finish: new Color(0.7, 0.2, 0.2) };
    const W = this.colors;
    this.root.scale.setScalar(b.scale);
    this.root.add(this.hips);
    // the drummer sits on the stool: hips at stool height
    this.restHipY = id === 'drums' ? 0.5 : b.legLen + 0.05;
    this.hips.position.y = this.restHipY;

    // pelvis
    const pelvis = inked(new CapsuleGeometry(b.hipW + 0.02, 0.06, 4, 12), W.bottom);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(1, 1, b.torsoD / (b.hipW + 0.02));
    this.hips.add(pelvis);

    // spine + torso (a squashed capsule: rounded, readable from every side)
    this.spine.position.y = 0.04;
    this.hips.add(this.spine);
    const torso = inked(new CapsuleGeometry(0.5, Math.max(0.01, b.torsoH / b.torsoW - 1), 6, 16), W.top);
    torso.scale.set(b.torsoW, b.torsoW * 0.98, b.torsoD);
    torso.position.y = b.torsoH * 0.5;
    this.spine.add(torso);
    this.chest.position.y = b.torsoH * 0.88;
    this.spine.add(this.chest);
    this.sling.position.set(0, -b.torsoH * 0.45, b.torsoD * 0.6);
    this.chest.add(this.sling);

    // neck + head
    const neck = inked(new CylinderGeometry(0.045, 0.055, 0.12, 10), idc.skin, { outline: 0.8 });
    neck.position.y = 0.06;
    this.chest.add(neck);
    this.head.position.y = 0.1;
    this.chest.add(this.head);
    const skull = inked(new SphereGeometry(b.headR, 24, 18), idc.skin);
    skull.scale.set(1, 1.06, 0.98);
    skull.position.y = b.headR * 0.95;
    this.head.add(skull);
    this.addFace(b, idc);

    // arms
    this.armL = this.makeArm(+1, b, W, idc.skin);
    this.armR = this.makeArm(-1, b, W, idc.skin);
    // legs
    this.legL = this.makeLeg(+1, b, W);
    this.legR = this.makeLeg(-1, b, W);

    this.addSilhouette(b, idc, W);
  }

  private makeArm(side: number, b: Build, W: Wardrobe, skin: Color): ArmRig {
    const shoulder = new Group();
    shoulder.position.set(side * b.shoulderW, -0.02, 0);
    this.chest.add(shoulder);
    const sleeveless = this.id === 'drums';
    const upper = inked(new CapsuleGeometry(b.limbR, b.armUpper - b.limbR, 4, 10), sleeveless ? skin : W.top);
    upper.position.y = -b.armUpper / 2;
    shoulder.add(upper);
    const cap = inked(new SphereGeometry(b.limbR * 1.35, 14, 10), W.top);
    shoulder.add(cap);
    const elbow = new Group();
    elbow.position.y = -b.armUpper;
    shoulder.add(elbow);
    const fore = inked(new CapsuleGeometry(b.limbR * 0.9, b.armFore - b.limbR, 4, 10), this.id === 'bass' ? W.top : skin);
    fore.position.y = -b.armFore / 2;
    elbow.add(fore);
    const wrist = new Group();
    wrist.position.y = -b.armFore;
    elbow.add(wrist);
    const hand = inked(new SphereGeometry(b.limbR * 1.25, 12, 10), skin);
    hand.scale.set(0.9, 1.15, 0.8);
    hand.position.y = -b.limbR * 0.9;
    wrist.add(hand);
    return { shoulder, elbow, wrist, mirror: side };
  }

  private makeLeg(side: number, b: Build, W: Wardrobe): LegRig {
    const hip = new Group();
    hip.position.set(side * b.hipW * 0.85, -0.02, 0);
    this.hips.add(hip);
    const half = b.legLen / 2;
    const r = b.limbR * 1.25;
    const thigh = inked(new CapsuleGeometry(r, half - r, 4, 10), W.bottom);
    thigh.position.y = -half / 2;
    hip.add(thigh);
    const knee = new Group();
    knee.position.y = -half;
    hip.add(knee);
    const shin = inked(new CapsuleGeometry(r * 0.88, half - r, 4, 10), W.bottom);
    shin.position.y = -half / 2;
    knee.add(shin);
    const shoe = inked(new CapsuleGeometry(r * 1.05, r * 1.6, 4, 10), IDENTITY.shoe);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -half - r * 0.2, r * 0.8);
    knee.add(shoe);
    return { hip, knee };
  }

  private addFace(b: Build, idc: { skin: Color; hair: Color }): void {
    const eyeGeo = new SphereGeometry(b.headR * 0.11, 10, 8);
    for (const s of [-1, 1]) {
      const eye = inked(eyeGeo, IDENTITY.ink, { outline: 0 });
      eye.scale.set(0.8, 1.35, 0.5);
      eye.position.set(s * b.headR * 0.36, b.headR * 1.0, b.headR * 0.9);
      this.head.add(eye);
    }
    void idc;
  }

  /** the member's identity: hair / hat / glasses / scarf / coat */
  private addSilhouette(b: Build, idc: { skin: Color; hair: Color }, W: Wardrobe): void {
    const R = b.headR;
    const top = R * 0.95;
    switch (this.id) {
      case 'drums': {
        // cloud of hair: overlapping puffs, wider than the head
        const puffs: [number, number, number, number][] = [
          [0, 1.55, -0.15, 0.62], [-0.62, 1.3, -0.1, 0.5], [0.62, 1.3, -0.1, 0.5], [-0.35, 1.25, -0.6, 0.55],
          [0.35, 1.25, -0.6, 0.55], [0, 1.0, -0.75, 0.55], [-0.75, 0.95, -0.45, 0.42], [0.75, 0.95, -0.45, 0.42],
        ];
        for (const [x, y, z, r] of puffs) {
          const p = inked(new SphereGeometry(R * r, 14, 12), idc.hair);
          p.position.set(x * R, top - R + y * R + R * 0.25, z * R);
          this.head.add(p);
        }
        const band = inked(new TorusGeometry(R * 1.0, R * 0.13, 8, 28), W.accent);
        band.rotation.x = Math.PI / 2 - 0.25;
        band.position.set(0, top + R * 0.42, -R * 0.05);
        this.head.add(band);
        break;
      }
      case 'bass': {
        // wide flat brim + low crown: the tallest silhouette on stage
        const brim = inked(new CylinderGeometry(R * 2.15, R * 2.2, R * 0.1, 32), W.accent);
        brim.position.set(0, top + R * 0.72, 0);
        brim.rotation.x = -0.12;
        this.head.add(brim);
        const crown = inked(new CylinderGeometry(R * 0.95, R * 1.1, R * 0.9, 24), W.accent);
        crown.position.set(0, top + R * 1.15, -R * 0.06);
        crown.rotation.x = -0.12;
        this.head.add(crown);
        const hatBand = inked(new CylinderGeometry(R * 1.105, R * 1.12, R * 0.22, 24), IDENTITY.ink, { outline: 0 });
        hatBand.position.set(0, top + R * 0.86, -R * 0.04);
        hatBand.rotation.x = -0.12;
        this.head.add(hatBand);
        // long pale hair down the back
        const hair = inked(new CapsuleGeometry(R * 0.75, R * 1.6, 4, 12), idc.hair);
        hair.scale.set(1.25, 1, 0.55);
        hair.position.set(0, top - R * 0.6, -R * 0.62);
        this.head.add(hair);
        // long coat: an open cone from the waist to below the knees
        const coat = inked(new CylinderGeometry(b.torsoW * 1.05, b.torsoW * 1.9, b.legLen * 0.8, 20, 1, true), W.top);
        coat.position.set(0, -b.legLen * 0.38, -0.01);
        this.hips.add(coat);
        break;
      }
      case 'keys': {
        // bob cut: a helmet of hair, straight bangs, ends flicked out at the jaw
        const bob = inked(new SphereGeometry(R * 1.12, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), idc.hair);
        bob.position.set(0, top + R * 0.05, -R * 0.1);
        bob.rotation.x = -0.85; // tipped back: the open side frames the face
        this.head.add(bob);
        const back = inked(new CylinderGeometry(R * 1.12, R * 1.24, R * 0.9, 24, 1, true, Math.PI * 0.6, Math.PI * 0.8), idc.hair);
        back.position.set(0, top - R * 0.35, -R * 0.02);
        back.rotation.y = Math.PI;
        this.head.add(back);
        const bangs = inked(new BoxGeometry(R * 1.5, R * 0.34, R * 0.3), idc.hair);
        bangs.position.set(0, top + R * 0.62, R * 0.8);
        bangs.rotation.x = -0.35;
        this.head.add(bangs);
        // big round glasses
        for (const s of [-1, 1]) {
          const ring = inked(new TorusGeometry(R * 0.3, R * 0.05, 8, 24), W.accent, { outline: 0.6 });
          ring.position.set(s * R * 0.38, R * 1.0, R * 0.98);
          this.head.add(ring);
        }
        const bridge = inked(new BoxGeometry(R * 0.2, R * 0.05, R * 0.05), W.accent, { outline: 0 });
        bridge.position.set(0, R * 1.05, R * 1.0);
        this.head.add(bridge);
        break;
      }
      case 'guitar': {
        // swept-back spikes: the only sharp shape in the band
        const spikes: [number, number, number, number, number][] = [
          [0, 1.75, 0.3, -0.45, 0], [-0.5, 1.6, 0.15, -0.6, 0.45], [0.5, 1.6, 0.15, -0.6, -0.45],
          [0, 1.6, -0.4, -0.95, 0], [-0.62, 1.35, -0.4, -1.1, 0.7], [0.62, 1.35, -0.4, -1.1, -0.7],
        ];
        for (const [x, y, z, rx, rz] of spikes) {
          const s = inked(new ConeGeometry(R * 0.36, R * 1.5, 10), idc.hair);
          s.position.set(x * R, top - R + (y + 0.45) * R, z * R);
          s.rotation.set(rx, 0, rz);
          this.head.add(s);
        }
        const cap = inked(new SphereGeometry(R * 1.04, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), idc.hair);
        cap.position.set(0, top + R * 0.08, -R * 0.05);
        cap.rotation.x = -0.35;
        this.head.add(cap);
        // scarf: a thick ring and a tail that hangs off the shoulder
        const ring = inked(new TorusGeometry(0.09, 0.045, 10, 20), W.accent);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.04;
        this.chest.add(ring);
        const tail = inked(new BoxGeometry(0.1, 0.36, 0.035), W.accent);
        tail.position.set(0.12, -0.13, -0.1);
        tail.rotation.set(0.25, 0, 0.18);
        this.chest.add(tail);
        break;
      }
    }
  }

  /** Apply a pose (pure data from poses.ts). */
  apply(p: Pose): void {
    this.hips.position.y = this.restHipY + p.bob / this.build.scale;
    this.hips.rotation.set(0, p.yaw, p.roll * 0.5);
    this.spine.rotation.set(p.lean, 0, p.roll * 0.5);
    this.head.rotation.set(p.nod, p.headYaw, p.headTilt);
    applyArm(this.armL, p.armL);
    applyArm(this.armR, p.armR);
    this.legL.hip.rotation.x = p.legL.hip;
    this.legL.knee.rotation.x = p.legL.knee;
    this.legR.hip.rotation.x = p.legR.hip;
    this.legR.knee.rotation.x = p.legR.knee;
  }
}

function applyArm(r: ArmRig, a: ArmPose): void {
  // sx < 0 raises the arm forward; sz > 0 away from the body; sy > 0 turns the forearm inward
  r.shoulder.rotation.set(a.sx, -r.mirror * a.sy, r.mirror * a.sz, 'ZXY');
  r.elbow.rotation.set(-a.elbow, 0, 0);
  r.wrist.rotation.set(a.wrist, 0, 0);
}

// ---- instruments ------------------------------------------------------------------------

export interface Stringed {
  group: Group;
  /** the strings (they shiver when ringing) */
  strings: Mesh;
  neckLen: number;
}

/** guitar (6) or bass (4): double-cut body, neck, headstock — slung on the player's chest */
export function buildStringed(kind: 'guitar' | 'bass', finish: Color): Stringed {
  const g = new Group();
  const neckLen = kind === 'bass' ? 0.78 : 0.58;
  const bodyW = kind === 'bass' ? 0.21 : 0.19;
  const lower = inked(new CylinderGeometry(bodyW, bodyW, 0.06, 28), finish);
  lower.rotation.x = Math.PI / 2;
  lower.scale.set(1.0, 1, 1.15);
  lower.position.set(0, -0.06, 0);
  g.add(lower);
  const upper = inked(new CylinderGeometry(bodyW * 0.78, bodyW * 0.78, 0.06, 24), finish);
  upper.rotation.x = Math.PI / 2;
  upper.position.set(bodyW * 0.25, bodyW * 0.95, 0);
  g.add(upper);
  const guard = inked(new CylinderGeometry(bodyW * 0.55, bodyW * 0.55, 0.012, 20), IDENTITY.white, { outline: 0 });
  guard.rotation.x = Math.PI / 2;
  guard.position.set(-bodyW * 0.25, -0.02, 0.034);
  g.add(guard);
  const neck = inked(new BoxGeometry(neckLen, 0.055, 0.035), IDENTITY.wood);
  neck.position.set(neckLen / 2 + bodyW * 0.6, bodyW * 0.55, 0.01);
  g.add(neck);
  const head = inked(new BoxGeometry(0.13, 0.075, 0.03), finish);
  head.position.set(neckLen + bodyW * 0.6 + 0.07, bodyW * 0.55, 0.0);
  head.rotation.z = 0.15;
  g.add(head);
  const strings = inked(new BoxGeometry(neckLen + bodyW * 1.1, 0.03, 0.006), IDENTITY.metal, { outline: 0, emissive: 0.4 });
  strings.position.set((neckLen + bodyW * 1.1) / 2 - bodyW * 0.45, bodyW * 0.45, 0.04);
  g.add(strings);
  return { group: g, strings, neckLen };
}

export interface Keyboard {
  group: Group;
  keysL: Mesh;
  keysR: Mesh;
}

export function buildKeyboard(finish: Color): Keyboard {
  const g = new Group();
  const body = inked(new BoxGeometry(1.15, 0.1, 0.36), finish);
  body.position.y = 0.8;
  g.add(body);
  const keysL = inked(new BoxGeometry(0.5, 0.03, 0.16), IDENTITY.white, { outline: 0.6 });
  keysL.position.set(-0.27, 0.855, 0.08);
  g.add(keysL);
  const keysR = inked(new BoxGeometry(0.5, 0.03, 0.16), IDENTITY.white, { outline: 0.6 });
  keysR.position.set(0.27, 0.855, 0.08);
  g.add(keysR);
  for (let i = 0; i < 14; i++) {
    if (i % 7 === 2 || i % 7 === 6) continue;
    const k = inked(new BoxGeometry(0.035, 0.025, 0.09), IDENTITY.ink, { outline: 0 });
    k.position.set(-0.5 + i * 0.072, 0.875, 0.045);
    g.add(k);
  }
  // knobs: a row of small dots (reads as a synth, not a piano)
  for (let i = 0; i < 6; i++) {
    const kn = inked(new CylinderGeometry(0.018, 0.018, 0.03, 10), IDENTITY.metal, { outline: 0.6 });
    kn.position.set(-0.4 + i * 0.09, 0.865, -0.1);
    g.add(kn);
  }
  // X stand
  for (const s of [-1, 1]) {
    const leg = inked(new BoxGeometry(0.04, 1.0, 0.04), IDENTITY.ink, { outline: 0.6 });
    leg.position.set(0, 0.39, 0);
    leg.rotation.z = s * 0.55;
    g.add(leg);
  }
  return { group: g, keysL, keysR };
}

export interface DrumKit {
  group: Group;
  kick: Group;
  snare: Group;
  hat: Group;
  hatTop: Mesh;
  crash: Group;
  tom: Group;
  /** stool (placed under the drummer) */
  seat: Group;
}

export function buildDrumKit(finish: Color): DrumKit {
  const g = new Group();
  const shell = (r: number, h: number) => {
    const grp = new Group();
    const s = inked(new CylinderGeometry(r, r, h, 28), finish);
    grp.add(s);
    const skin = inked(new CylinderGeometry(r * 0.94, r * 0.94, 0.012, 28), IDENTITY.white, { outline: 0 });
    skin.position.y = h / 2 + 0.002;
    grp.add(skin);
    const hoop = inked(new TorusGeometry(r, 0.012, 6, 28), IDENTITY.metal, { outline: 0 });
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = h / 2;
    grp.add(hoop);
    return grp;
  };
  const stand = (h: number) => {
    const s = inked(new CylinderGeometry(0.012, 0.012, h, 6), IDENTITY.metal, { outline: 0.5 });
    s.position.y = -h / 2;
    return s;
  };
  // kick: on its side, front head facing the audience with a ring
  const kick = new Group();
  const k = shell(0.3, 0.38);
  k.rotation.x = Math.PI / 2;
  kick.add(k);
  const logo = inked(new TorusGeometry(0.17, 0.025, 8, 28), IDENTITY.ink, { outline: 0 });
  logo.position.z = 0.2;
  kick.add(logo);
  g.add(kick);
  const snare = shell(0.16, 0.12);
  snare.add(stand(0.5));
  g.add(snare);
  const tom = shell(0.14, 0.16);
  tom.rotation.x = 0.35;
  g.add(tom);
  const cym = (r: number) => {
    const c = inked(new ConeGeometry(r, 0.035, 28, 1, true), C(0xd4a74a), { outline: 0.6, emissive: 0.15 });
    return c;
  };
  const hat = new Group();
  const hatBottom = cym(0.17);
  hat.add(hatBottom);
  const hatTop = cym(0.17);
  hatTop.position.y = 0.03;
  hat.add(hatTop);
  hat.add(stand(0.8));
  g.add(hat);
  const crash = new Group();
  const cr = cym(0.24);
  crash.add(cr);
  crash.add(stand(1.2));
  g.add(crash);
  const stool = inked(new CylinderGeometry(0.2, 0.2, 0.08, 20), IDENTITY.ink);
  stool.position.set(0, 0.37, -0.05);
  const seat = new Group();
  seat.add(stool);
  g.add(seat);
  const stoolLeg = inked(new CylinderGeometry(0.03, 0.05, 0.34, 8), IDENTITY.metal, { outline: 0.5 });
  stoolLeg.position.set(0, 0.17, -0.05);
  seat.add(stoolLeg);
  return { group: g, kick, snare, hat, hatTop, crash, tom, seat };
}

/** world position of the tip of a stick held by `hand` (stick along +z of the wrist, length l) */
export function stickTip(stick: Object3D, len: number, out = new Vector3()): Vector3 {
  stick.updateWorldMatrix(true, false);
  return out.set(0, len, 0).applyMatrix4(stick.matrixWorld);
}
