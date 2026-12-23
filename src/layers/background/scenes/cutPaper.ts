// Kesik kâğıt — Saul Bass lineage: one dominant ground colour and a few hard-edged paper
// shapes (bars, a slab, a triangular fragment, a disc) with a hint of torn-fibre edge and a
// soft drop shadow, laid out around the frame so the centre stays empty for the lyric.
// Jazz, soul, funk, swing, blues; confident / witty grooves.
// Reference spirit: Saul Bass' cut-paper titles (Anatomy of a Murder, The Man with the Golden
// Arm) — shapes never drift, they are cut and re-laid: they SNAP to new places.
// Motion: a pure function of the beat index (or of song time without a locked grid): every
// bar (chorus) / two bars (verse) half of the shapes jump to a new slot position in three
// stepped frames (animation "on twos"); between snaps nothing moves. Seek-safe by design.
// Story (package 22): a table filling with paper. Two sheets in the first verse, all six at the song's height;
// at the end they are drawn off again until one is left. A hero word lands like a hand on the table:
// the sheets jump. Sheets change places on the snare.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x state clock (beats or seconds), y units per state, z move share of a state, w snap amplitude
// u_b: x/y layout seeds, z shadow strength, w accent share
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdTri(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}

// pose of shape i in layout state k: xy = centre, z = rotation, w = scale
vec4 pose(float i, float k, vec2 halfS) {
  vec2 h = hash22(vec2(i * 7.13 + u_b.x * 31.0, k * 3.71 + u_b.y * 17.0));
  vec2 h2 = hash22(vec2(k * 1.91 + i, i * 5.3 + u_b.y * 13.0));
  // home slots around the frame edge (centre stays clear)
  vec2 slot;
  if (i < 0.5)      slot = vec2(-halfS.x * 0.78, 0.18);
  else if (i < 1.5) slot = vec2(halfS.x * 0.8, -0.2);
  else if (i < 2.5) slot = vec2(-0.25, 0.42);
  else if (i < 3.5) slot = vec2(0.3, -0.43);
  else if (i < 4.5) slot = vec2(halfS.x * 0.6, 0.36);
  else              slot = vec2(-halfS.x * 0.62, -0.36);
  vec2 off = (h - 0.5) * vec2(0.28, 0.12) * u_a.w;
  float rot = (floor(h2.x * 5.0) - 2.0) * 0.2618 * u_a.w;   // multiples of 15°
  float sc = 0.85 + 0.3 * h2.y;
  return vec4(slot + off, rot, sc);
}

float shapeSd(float i, vec2 q, float sc) {
  if (i < 0.5) return sdBox(q, vec2(0.05, 0.42) * sc);        // tall bar
  if (i < 1.5) return sdBox(q, vec2(0.07, 0.36) * sc);        // second bar
  if (i < 2.5) return sdBox(q, vec2(0.5, 0.045) * sc);        // long horizontal slab
  if (i < 3.5) return sdBox(q, vec2(0.42, 0.06) * sc);        // lower slab
  if (i < 4.5) return sdTri(q, 0.11 * sc);                    // fragment / arrow head
  return length(q) - 0.07 * sc;                               // disc
}

// half extents of shape i (axis-aligned bound under its rotation), for the lyric keep-out
vec2 shapeExt(float i, float sc, float rot) {
  vec2 b;
  if (i < 0.5) b = vec2(0.05, 0.42);
  else if (i < 1.5) b = vec2(0.07, 0.36);
  else if (i < 2.5) b = vec2(0.5, 0.045);
  else if (i < 3.5) b = vec2(0.42, 0.06);
  else if (i < 4.5) b = vec2(0.2);
  else b = vec2(0.07);
  b *= sc;
  float c = abs(cos(rot)), s = abs(sin(rot));
  return vec2(c * b.x + s * b.y, s * b.x + c * b.y) + 0.015;   // + the drop shadow
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float clock = u_a.x / u_a.y;
  float k = floor(clock);
  float fr = fract(clock);
  // three stepped frames over the move share of the state, eased
  float m = floor(clamp(fr / u_a.z, 0.0, 1.0) * 3.0) / 3.0;
  m = m * m * (3.0 - 2.0 * m);

  vec3 ground = capL(vec3(mix(u_deepLab.x, u_midLab.x, 0.8), u_midLab.yz * 1.15), 0.92);
  ground.x = max(ground.x, min(0.3, ceilLab().x * 0.92));
  // solid paper colours: the ground sits mid-way, so the dark paper stays clearly darker than
  // it and the light papers clearly lighter (no grey wash), all under the ceiling
  vec3 dark = inkAt(u_deepLab, max(0.04, ground.x - 0.2), 0.02);
  vec3 acc = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.15), clamp(max(u_accentLab.x, ground.x + 0.1), 0.0, ceilLab().x * 1.02), 0.07);
  if (hueDist(acc, ground) < 0.4) acc.yz = hueRot(acc.yz, 0.8);
  vec3 lite = inkAt(u_glowLab, min(max(u_glowLab.x, ground.x + 0.16), ceilLab().x * 1.05), 0.045);

  // Stage 6D, light paper: cream stock, near-black and full-strength cover-colour sheets (Bass'
  // own palette: paper, black, one loud colour), real shadows — not the dark scene inverted
  vec3 pGround = vec3(0.935, ceilLab().yz * 0.12 + vec2(0.004, 0.018));
  vec3 pDark = inkAt(u_deepLab, 0.24, 0.03);
  vec3 pAcc = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.3), 0.62, 0.13);
  if (hueDist(pAcc, pGround) < 0.4 && length(pGround.yz) > 0.02) pAcc.yz = hueRot(pAcc.yz, 0.8);
  vec3 pLite = inkAt(u_glowLab, 0.8, 0.07);
  float pp = u_paper;
  ground = mix(ground, pGround, pp);
  dark = mix(dark, pDark, pp);
  acc = mix(acc, pAcc, pp);
  lite = mix(lite, pLite, pp);

  vec3 lab = ground;
  // large, very soft vignette of the paper (a lit sheet, not a screen)
  lab.x *= 0.92 + 0.08 * (1.0 - smoothstep(0.2, 1.0, length(screenPos() * vec2(0.6, 1.0))));
  float fibre = gnoise(p * 150.0) * 0.0014 + gnoise(p * 41.0) * 0.0018;
  for (int ii = 0; ii < 6; ii++) {
    float i = float(ii);
    // shapes alternate: half of them move on even states, half on odd
    float par = mod(i, 2.0);
    float ki = floor((k + par) / 2.0);
    bool moving = mod(k + par, 2.0) < 0.5;
    vec4 a = pose(i, ki - 1.0, halfS);
    vec4 b = pose(i, ki, halfS);
    vec4 ps = moving ? mix(a, b, m) : b;
    // the hand lays sheet i down when the story reaches it (in held steps, like everything here)
    float need = i < 1.5 ? -1.0 : 0.08 + 0.12 * (i - 2.0);
    float in1 = floor(smoothstep(need, need + 0.1, TIDE - 0.6 * TURN * step(0.5, i)) * 5.0) / 5.0;
    if (in1 <= 0.0) continue;
    ps.xy += normalize(ps.xy * vec2(1.0, 1.6)) * (1.0 - in1) * 0.75;
    float hit = wordHit();
    ps.xy += normalize(ps.xy) * 0.018 * hit;
    ps.z += (hash12(vec2(i, 3.3)) - 0.5) * 0.16 * hit;
    // a sheet never lies behind the lyric: it slides just clear of the lyric's box
    ps.xy = pushOutOfText(ps.xy, shapeExt(i, ps.w, ps.z), 0.05);
    vec2 q = rot2(p - ps.xy, -ps.z);
    float d = shapeSd(i, q, ps.w) + fibre;
    // drop shadow (offset down-right, soft) under the paper
    vec2 qs = rot2(p - ps.xy - vec2(0.007, -0.011), -ps.z);
    float ds = shapeSd(i, qs, ps.w);
    float shade = (1.0 - smoothstep(-0.004, 0.022, ds)) * u_b.z;
    float cov = 1.0 - aastep(0.0, d);
    float pick = hash12(vec2(i, u_b.x * 9.0));
    vec3 col = pick < 0.45 ? dark : (pick < 0.45 + 0.4 * u_b.w ? acc : lite);
    lab.x *= 1.0 - shade * (0.35 - 0.2 * pp) * (1.0 - cov);
    lab = mix(lab, col, cov);
  }
  if (pp > 0.0) lab = mix(lab, paperGuard(lab, p), pp);
  return oklabToLinear(lab);
}
`;

export const cutPaperScene: SceneDef = {
  meta: { id: 'cut-paper', label: 'Kesik kâğıt', mood: 'caz, soul, funk, swing, kendinden emin, groove', resolution: 0.5, rtMax: 1800, fog: 0.2, paperNative: true, families: ['editorial', 'kinetic'], cut: { key: (p) => Math.floor(p.a[0] / p.a[1]), delta: 0.08 } },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    const chorus = d.level > 0.75;
    // state length: a bar in the chorus, two bars elsewhere (beats); ≈ the same in seconds without a grid
    const per = locked ? (chorus ? 4 : 8) : chorus ? 2.2 : 4.4;
    const clock = locked ? d.beat : d.time;
    // the move takes half a beat (≈ 0.25 s)
    const move = locked ? 0.5 / per : 0.25 / per;
    return {
      a: [clock, per, move, 1 - 0.5 * d.calm],
      b: [v.r[0], v.r[1], 0.55, 0.4 + 0.6 * v.r[2]],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 60, size: [0.0015, 0.0035], opacity: 0.08, colors: ['glow', 'text'], speed: 0.4 * v.speed,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 3, size: [0.08, 0.14], opacity: 0.025, colors: ['accent', 'glow'], speed: 0.3 * v.speed,
  }),
};
