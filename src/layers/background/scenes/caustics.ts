// Su altı ışığı — under the surface of an empty pool at night: the net of light the waves throw
// on the tiled floor, slow and sharp; above, the silver underside of the surface; in between,
// water that swallows the distance. The words hang in that water.
// Reference: underwater cinematography as its own craft (the SWIM clip credits a separate
// underwater DOP, Akın Bağcılar — docs/genisletme-motive.md M9) and the pool as a lit room: David
// Hockney's pool paintings, the night pool of Jonathan Glazer's / Barry Jenkins' water scenes.
// How: not a noise trick. A sum of WAVES gravity waves is the surface; light falls straight
// through it, is bent by its slope and lands on the floor. Where the map from surface to floor
// folds, the light piles up: brightness = 1 / |det(I − D·Hessian)|, which draws the real
// caustic — thin bright folds that meet in cusps. Three depths for three wavelengths give the
// hair of colour at the folds. Floor and surface are two planes in perspective.
// Reaction: the section level sharpens and lifts the net (more light in the water), bass deepens
// the swell slightly; nothing flashes, nothing happens on the beat.
// Colour: water between the cover's deep and mid, light in its glow — never an invented blue.
// Story (package 22): a dive. Deep and dim in the first verse, a storm of light in the chorus, still water in
// the bridge; after the last chorus we come up towards the surface. A hero word drops into the
// water: a ring of light runs over the floor and the bubbles rise.
import type { SceneDef } from './types';

export const CAUSTIC_WAVES = 9;

const fragment = /* glsl */ `
// u_a: x wave time, y focus depth D, z light 0..1, w floor scale
// u_b: x/y seeds, z lane offset, w horizon y
// slope (xy) and curvature (xx, yy, xy) of the surface at x; far = drop the short waves
void swell(vec2 x, float far, out vec2 g, out vec3 H) {
  g = vec2(0.0);
  H = vec3(0.0);
  for (int i = 0; i < ${CAUSTIC_WAVES}; i++) {
    float fi = float(i);
    float a = fi * 2.399963 + u_b.x * 6.2831853;
    float k = 1.7 * pow(1.29, fi);
    vec2 d = vec2(cos(a), sin(a)) * k;
    float ph = dot(d, x) - sqrt(k) * 1.15 * u_a.x + fi * fi * 1.7 + u_b.y * 30.0;
    float amp = 0.17 / pow(k, 1.62) * exp(-far * k * 0.1);
    float c = cos(ph), s = sin(ph);
    g += amp * d * c;
    H -= amp * s * vec3(d.x * d.x, d.y * d.y, d.x * d.y);
  }
}
// light on the floor at q, per wavelength
vec3 causticAt(vec2 q, float far) {
  vec2 g; vec3 H;
  vec2 x = q;
  for (int i = 0; i < 3; i++) { swell(x, far, g, H); x = q + u_a.y * g; }
  swell(x, far, g, H);
  vec3 D = u_a.y * vec3(0.93, 1.0, 1.07);
  vec3 det = (1.0 - D * H.x) * (1.0 - D * H.y) - D * D * H.z * H.z;
  float soft = 0.1 + 0.22 * far;
  return 1.0 / sqrt(det * det + soft * soft);
}

vec3 sceneColor(vec2 p) {
  float hz = u_b.w - 0.42 * TURN;
  float top = topAt(p, 0.86);
  vec3 far = vec3(max(0.06, mix(u_deepLab.x, u_midLab.x, 0.45) * 0.85), mix(u_deepLab.yz, u_midLab.yz, 0.6) * 1.1);
  vec3 near = vec3(max(0.05, u_deepLab.x * 0.75), u_deepLab.yz * 1.15);
  vec3 light = vec3(top, u_glowLab.yz * 0.65);
  float dy = p.y - hz;
  float z = 0.5 / max(abs(dy), 0.012);             // distance along either plane
  vec2 F = vec2(p.x * z, z) * u_a.w;
  float fog = exp(-max(z - 0.9, 0.0) * 0.34);
  float farK = clamp((z - 1.0) * 0.2, 0.0, 1.0);

  vec3 lab = far;
  vec3 L = vec3(0.0);
  if (dy < 0.0) {
    // the floor: pale tiles, thin grout, one dark lane line running away from us
    vec2 tq = F * 1.5 + vec2(0.0, u_b.y * 9.0);
    vec2 tf = abs(fract(tq) - 0.5);
    vec2 tw = fwidth(tq);
    vec2 gl = smoothstep(vec2(0.5) - 0.018 - tw, vec2(0.5) - 0.012, tf) * (1.0 - smoothstep(0.15, 0.5, tw));
    float grout = max(gl.x, gl.y);
    float tone = (hash12(floor(tq)) - 0.5) * 0.035 * (1.0 - smoothstep(0.3, 1.0, max(tw.x, tw.y)));
    float lane = smoothstep(0.2, 0.2 - 0.02 * max(1.0, z * 0.4), abs(F.x - u_b.z));
    vec3 floorLab = mix(near, vec3(u_midLab.x * 0.82, u_midLab.yz * 0.9), 0.55);
    floorLab.x += tone;
    floorLab = mix(floorLab, near * vec3(0.55, 0.9, 0.9), lane * 0.85);
    floorLab.x -= 0.05 * grout;
    L = causticAt(F * 1.35, farK);
    // the light film: dark between the folds, sharp on them
    vec3 net = clamp((L - 0.75) * 0.42, 0.0, 1.0);
    net = net * net * (3.0 - 2.0 * net);
    float m = net.g * u_a.z * (1.0 - 0.45 * lane);
    m = clamp(m * (1.0 + 0.8 * wordWake(p, 0.35, 1.0)) + (0.25 + 0.75 * net.g) * 0.75 * wordRings(p, 0.38, 0.05), 0.0, 1.0);
    lab = mix(floorLab, light, m);
    // the hair of colour at a fold: warm on one side, cool on the other
    lab.yz += (net.r - net.b) * u_a.z * vec2(0.035, 0.05) * textKeepOut(p, 0.0, 0.2);
    lab = mix(far, lab, fog);
  } else {
    // the underside of the surface: long silver ripples, brighter overhead
    vec2 g; vec3 H;
    swell(F * vec2(1.1, 1.5) + 5.0, farK, g, H);
    float up = smoothstep(0.08, 0.5, dy);
    float glint = smoothstep(0.18, 0.5, g.y * 1.6 + g.x * 0.5 + 0.06);
    float skin = 0.25 * up + glint * (0.15 + 0.85 * up);
    lab = mix(far, light, clamp(skin * (0.35 + 0.5 * u_a.z) * fog * 1.25, 0.0, 0.85));
  }
  // light standing in the water: a few broad shafts, slanting, very faint
  float sl = p.x + (p.y - 0.5) * 0.35;
  float shaft = smoothstep(0.05, 0.5, gnoise(vec2(sl * 2.6 + u_b.x * 11.0, u_a.x * 0.11)) + 0.4 * gnoise(vec2(sl * 7.0, u_a.x * 0.17 + 4.0)));
  lab = lightUp(lab, 0.16 * wordGlow(p, 0.25));
  lab.x += shaft * 0.085 * u_a.z * smoothstep(-0.5, 0.45, p.y) * (1.0 - 0.6 * textHold());
  lab.x = min(lab.x, top);
  return oklabToLinear(lab);
}
`;

export const causticsScene: SceneDef = {
  meta: {
    id: 'caustics', label: 'Su altı ışığı', mood: 'rüya, su, derinlik; sakin R&B, dream pop, melodik rap', resolution: 0.55, rtMax: 1900, fog: 0.35,
    upright: true, families: ['dreamy', 'cinematic'],
    light: (d) => [0, 0.5, 0.35 + 0.35 * d.story.tide],
  },
  fragment,
  params(d, v) {
    return {
      a: [d.time * 0.62 * (0.8 + 0.3 * v.speed) + 40 * v.r[0], 1.2 + 0.25 * d.level + 0.12 * d.bass, 0.22 + 0.4 * d.level + 0.38 * d.story.tide, 1.05 + 0.3 * v.warp],
      b: [v.r[0], v.r[1], (v.r[2] < 0.5 ? -1 : 1) * (0.75 + 0.5 * v.r[3]), 0.09],
    };
  },
  // air: a few bubbles on their way up (rising dust), slow; more of them where the song is warm
  particles: (v) => ({
    mode: 'dust', count: 60, size: [0.0015, 0.005], opacity: 0.16, colors: ['glow', 'text'], speed: 0.4 * v.speed, lift: 1, tide: [0.4, 1],
  }),
  motifs: () => ({
    mode: 'twinkle', count: 4, size: [0.002, 0.004], opacity: 0.05, colors: ['glow', 'text'], speed: 0.5,
  }),
};
