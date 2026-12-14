// Band pilot — the stage set: a round floor that fades into the song's background, a drum
// riser, two amps, a light truss with four cans, haze cones and light pools on the floor.
// No back wall: the band plays in front of the song's own background scene.
import {
  BoxGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ConeGeometry, PlaneGeometry, ShaderMaterial, Vector3, ZeroFactor,
} from 'three';
import { STAGE_POS } from './shots';
import { IDENTITY } from './rig';
import { inked } from './toon';

export const LIGHT_COUNT = 4;

const floorVertex = /* glsl */ `
varying vec3 v_wp;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  v_wp = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const floorFragment = /* glsl */ `
uniform vec3 u_floor;
uniform vec3 u_line;
uniform vec3 u_pool[${LIGHT_COUNT}];
uniform vec3 u_poolColor[${LIGHT_COUNT}];
uniform float u_radius;
varying vec3 v_wp;
void main() {
  vec2 p = v_wp.xz;
  float r = length(p - vec2(-0.3, -0.5));
  float a = 1.0 - smoothstep(u_radius * 0.55, u_radius, r);
  // plank seams across the stage + a painted edge ring
  float fz = fract(v_wp.z * 1.6);
  float seam = min(fz, 1.0 - fz);
  float plank = 1.0 - smoothstep(0.0, fwidth(v_wp.z * 1.6) * 1.5 + 0.015, seam);
  vec3 col = mix(u_floor, u_line, plank * 0.35);
  float ring = abs(r - u_radius * 0.5);
  col = mix(col, u_line, (1.0 - smoothstep(0.0, 0.03 + fwidth(r), ring)) * 0.6);
  // light pools: hard-edged toon pools, soft only at their rim
  vec3 light = vec3(0.0);
  for (int i = 0; i < ${LIGHT_COUNT}; i++) {
    float d = length(p - u_pool[i].xy);
    float pr = u_pool[i].z;
    float pool = 1.0 - smoothstep(pr * 0.82, pr, d);
    light += u_poolColor[i] * (pool * 0.65 + (1.0 - smoothstep(0.0, pr * 1.6, d)) * 0.25);
  }
  col += light;
  gl_FragColor = vec4(col * a, a);
}
`;

const coneVertex = /* glsl */ `
varying vec3 v_n;
varying vec3 v_wp;
varying float v_h;
void main() {
  v_h = uv.y;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  v_wp = wp.xyz;
  v_n = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const coneFragment = /* glsl */ `
uniform vec3 u_color;
uniform float u_strength;
varying vec3 v_n;
varying vec3 v_wp;
varying float v_h;
void main() {
  vec3 v = normalize(cameraPosition - v_wp);
  float facing = abs(dot(normalize(v_n), v));
  // brightest at the lamp, fading to the floor; soft at the silhouette of the cone
  float k = pow(facing, 1.6) * mix(0.15, 1.0, v_h * v_h);
  gl_FragColor = vec4(u_color * k * u_strength, 0.0);
}
`;

export interface StageLight {
  /** lamp position (world) */
  lamp: Vector3;
  /** pool centre on the floor (world xz) */
  aim: Vector3;
  color: Color;
  cone: Mesh;
  coneMat: ShaderMaterial;
}

export class StageSet {
  readonly group = new Group();
  readonly lights: StageLight[] = [];
  readonly floorMat: ShaderMaterial;
  readonly colors = { riser: new Color(0.1, 0.1, 0.12), amp: new Color(0.08, 0.08, 0.1), truss: new Color(0.15, 0.15, 0.18) };

  constructor() {
    const poolU = Array.from({ length: LIGHT_COUNT }, () => new Vector3());
    const poolC = Array.from({ length: LIGHT_COUNT }, () => new Color());
    this.floorMat = new ShaderMaterial({
      vertexShader: floorVertex, fragmentShader: floorFragment,
      uniforms: {
        u_floor: { value: new Color(0.05, 0.05, 0.06) }, u_line: { value: new Color(0.2, 0.2, 0.25) },
        u_pool: { value: poolU }, u_poolColor: { value: poolC }, u_radius: { value: 9 },
      },
      transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    const floor = new Mesh(new PlaneGeometry(20, 20), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -10;
    this.group.add(floor);

    // drum riser
    const riser = inked(new BoxGeometry(2.6, STAGE_POS.drums[1], 1.9), this.colors.riser);
    riser.position.set(STAGE_POS.drums[0], STAGE_POS.drums[1] / 2, STAGE_POS.drums[2] - 0.1);
    this.group.add(riser);
    const lip = inked(new BoxGeometry(2.62, 0.05, 0.05), IDENTITY.metal, { outline: 0.6 });
    lip.position.set(STAGE_POS.drums[0], STAGE_POS.drums[1], STAGE_POS.drums[2] + 0.85);
    this.group.add(lip);

    // amps behind guitar and bass
    for (const [x, z, w, h] of [[STAGE_POS.guitar[0] - 0.5, -1.6, 0.9, 1.1], [STAGE_POS.bass[0] + 0.5, -1.7, 0.85, 1.35]] as const) {
      const amp = inked(new BoxGeometry(w, h, 0.45), this.colors.amp);
      amp.position.set(x, h / 2, z);
      this.group.add(amp);
      const grille = inked(new BoxGeometry(w * 0.82, h * 0.62, 0.02), IDENTITY.ink, { outline: 0 });
      grille.position.set(x, h * 0.42, z + 0.235);
      this.group.add(grille);
      const knobs = inked(new BoxGeometry(w * 0.82, 0.05, 0.02), IDENTITY.metal, { outline: 0 });
      knobs.position.set(x, h * 0.86, z + 0.235);
      this.group.add(knobs);
    }

    // truss + four cans aimed at the members, each with a haze cone
    const trussY = 5.2;
    const truss = inked(new BoxGeometry(10, 0.14, 0.14), this.colors.truss, { outline: 0.6 });
    truss.position.set(-0.6, trussY, -0.4);
    this.group.add(truss);
    const targets = [STAGE_POS.keys, STAGE_POS.guitar, STAGE_POS.drums, STAGE_POS.bass];
    targets.forEach((t, i) => {
      const lamp = new Vector3(t[0] * 0.8 - 0.3, trussY - 0.15, -0.4);
      const aim = new Vector3(t[0], 0, t[2] + 0.25);
      const can = inked(new CylinderGeometry(0.13, 0.17, 0.3, 14), IDENTITY.ink, { outline: 0.6 });
      can.position.copy(lamp);
      can.lookAt(aim);
      can.rotateX(Math.PI / 2);
      this.group.add(can);
      const coneMat = new ShaderMaterial({
        vertexShader: coneVertex, fragmentShader: coneFragment,
        uniforms: { u_color: { value: new Color(1, 1, 1) }, u_strength: { value: 0.25 } },
        transparent: true, depthWrite: false, side: DoubleSide,
        blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      });
      const len = lamp.distanceTo(aim);
      const coneGeo = new ConeGeometry(0.85, len, 28, 1, true);
      coneGeo.translate(0, -len / 2, 0); // apex at the lamp
      const cone = new Mesh(coneGeo, coneMat);
      cone.position.copy(lamp);
      // point the cone's −y axis at the aim
      const dir = aim.clone().sub(lamp).normalize();
      cone.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), dir);
      cone.renderOrder = 10;
      this.group.add(cone);
      poolU[i].set(aim.x, aim.z, 0.95);
      this.lights.push({ lamp, aim, color: poolC[i], cone, coneMat });
    });
  }
}
