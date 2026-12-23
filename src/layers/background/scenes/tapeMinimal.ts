// Bant — a calm flat ground and ONE strip of adhesive tape, off to the side, running out of the
// frame. A second strip joins in the chorus, a third only at the song's height; never more.
// Reference: the Yeezus sleeve (Virgil Abloh + Joe Perez, 2013): a clear jewel case, no artwork,
// one strip of red tape — Dieter Rams' "less, but better" as an album cover. One object and the
// space around it; the tape takes the cover's accent, and a colourless cover gets a plain cream
// masking tape (no colour is invented).
// Tape craft: a dispenser's saw-tooth cut at both ends, 80 % translucency (two strips crossing
// read denser), length-wise fibre, one thin gloss band, a hair of thickness shadow, and a faint
// diagonal sheen across the ground (the case's reflection).
// Motion: none while a section plays. At a section cut the strips are re-laid — hard (the state
// key is the section's lyric box + the chorus flag + the strip count; reported to the flash
// governor). Each strip slides just clear of the lyric's box (pushOutOfText).
// Story (package 22): a roll of tape. The strip is pulled out longer as the section goes on and torn off
// short again at the end of the song. A hero word runs along it as a glint.
import type { SceneDef } from './types';

/** strips on screen for a section level: verse 1, chorus 2, last chorus / payoff 3 */
export function tapeCount(level: number): number {
  return level >= 0.93 ? 3 : level >= 0.72 ? 2 : 1;
}

const fragment = /* glsl */ `
// u_a: x layout state (integer), y strips 1..3, z tape width (screen heights), w gloss
// u_b: x/y seeds, z translucency, w colourless-cover flag is derived in the shader (unused)
// strip i of state k: xy centre, z angle, w half length
vec4 tapePose(float i, float k, vec2 halfS) {
  vec2 h = hash22(vec2(i * 5.31 + 1.7, k * 2.13) + u_b.xy * 29.0);
  vec2 h2 = hash22(vec2(k * 3.7 + i, i * 9.1) + u_b.yx * 13.0);
  // asymmetric: a strip lives on one side third of the frame and may run off the edge
  float side = (h.x < 0.5 ? -1.0 : 1.0);
  if (i > 0.5 && i < 1.5) side = -(hash12(vec2(k, 3.0) + u_b.xy) < 0.5 ? -1.0 : 1.0);
  vec2 c = vec2(side * halfS.x * (0.62 + 0.3 * h.y), (h2.x - 0.5) * 0.7);
  // angles: mostly a shallow diagonal, sometimes near-vertical; multiples of 7.5°
  float steps = floor(h2.y * 7.0) - 3.0;
  float ang = steps * 0.1309 + (i > 1.5 ? 1.5708 : 0.0);
  float len = 0.28 + 0.3 * h.y + (i < 0.5 ? 0.12 : 0.0);
  return vec4(c, ang, len);
}

// coverage of one strip at p (x: tape, y: soft shadow), q = strip-local coordinates out
vec2 tapeAt(vec2 p, vec4 ps, float hw, out vec2 q) {
  q = rot2(p - ps.xy, -ps.z);
  // saw-tooth cut of a dispenser blade at both ends + a slightly uneven tear
  float teeth = abs(fract(q.y / (hw * 0.22)) - 0.5) * hw * 0.16;
  float tear = gnoise(vec2(q.y * 60.0, ps.z * 9.0 + sign(q.x))) * hw * 0.05;
  float dEnd = abs(q.x) - ps.w - teeth - tear;
  float dSide = abs(q.y) - hw;
  float d = max(dEnd, dSide);
  float cov = 1.0 - aastep(0.0, d);
  vec2 qs = rot2(p - ps.xy - vec2(0.004, -0.006), -ps.z);
  float ds = max(abs(qs.x) - ps.w, abs(qs.y) - hw);
  return vec2(cov, 1.0 - smoothstep(-0.004, 0.016, ds));
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float k = u_a.x;
  float hw = u_a.z * 0.5;
  float top = ceilLab().x;

  // ground: one flat, calm tone of the cover (between deep and mid), a lit sheet
  float gL = groundFor(mix(u_deepLab.x, u_midLab.x, 0.55), 0.2, 1.0);
  vec3 ground = vec3(gL, mix(u_deepLab.yz, u_midLab.yz, 0.6) * 0.8);
  // tape ink: the cover's accent, pushed; a colourless cover → cream masking tape
  float accC = length(u_accentLab.yz);
  vec3 tapeCol = accC > 0.03
    ? inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.35), clamp(max(u_accentLab.x, gL + 0.2), gL + 0.2, top * 1.02), 0.1)
    : vec3(min(top * 1.02, gL + 0.34), 0.004, 0.022);
  // Stage 6D light paper: white stock, the tape at full strength (the sleeve itself)
  vec3 pGround = vec3(0.945, ceilLab().yz * 0.08 + vec2(0.002, 0.01));
  vec3 pTape = accC > 0.03 ? inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.5), 0.6, 0.15) : vec3(0.82, 0.006, 0.035);
  ground = mix(ground, pGround, u_paper);
  tapeCol = mix(tapeCol, pTape, u_paper);

  vec3 lab = ground;
  vec2 s = screenPos();
  lab.x *= 0.94 + 0.06 * (1.0 - smoothstep(0.25, 1.05, length(s * vec2(0.6, 1.0))));
  // the jewel case: one faint diagonal sheen across the sheet
  float sheen = exp(-pow((s.x * 0.5 + s.y - 0.12 + u_b.x * 0.3) / 0.16, 2.0));
  lab.x += 0.012 * sheen * (1.0 - 0.6 * textHold());

  for (int ii = 0; ii < 3; ii++) {
    float i = float(ii);
    if (i >= u_a.y) break;
    vec4 ps = tapePose(i, k, halfS);
    // pulled off the roll with the song, peeled off at its end
    ps.w *= (0.5 + 0.5 * smoothstep(0.0, 0.55, TIDE + 0.25 * AGE)) * (1.0 - 0.55 * TURN);
    // a strip never lies over the lyric: its axis-aligned bound slides out of the lyric's box
    float ca = abs(cos(ps.z)), sa = abs(sin(ps.z));
    vec2 ext = vec2(ca * ps.w + sa * hw, sa * ps.w + ca * hw);
    ps.xy = pushOutOfText(ps.xy, min(ext, vec2(0.5)), 0.05);
    vec2 q;
    vec2 cs = tapeAt(p, ps, hw, q);
    // the shadow of its thickness on the sheet
    lab.x *= 1.0 - 0.16 * cs.y * (1.0 - cs.x) * (1.0 - 0.6 * u_paper);
    // fibre along the length, a thin gloss band, darker edges (the tape's thickness)
    float fibre = gnoise(vec2(q.x * 7.0, q.y * 260.0)) * 0.014 + gnoise(vec2(q.x * 90.0, q.y * 40.0)) * 0.006;
    // pressed on by hand: creases across the strip (a light lip beside a dark one) and a few
    // air pockets where it did not stick
    float cr = 0.0;
    for (int j = 0; j < 3; j++) {
      vec2 hc = hash22(vec2(float(j) * 4.7 + i * 11.0, k) + u_b.xy * 7.0);
      float cx = (hc.x * 2.0 - 1.0) * ps.w * 0.85 + q.y * (hc.y - 0.5) * 1.6 + gnoise(vec2(q.y * 22.0, float(j))) * 0.01;
      float e = (q.x - cx) / 0.0035;
      cr += (exp(-e * e) - 0.8 * exp(-(e - 1.8) * (e - 1.8))) * (0.4 + 0.6 * hc.y);
    }
    float pocket = smoothstep(0.22, 0.34, gnoise(q * vec2(9.0, 15.0) + i * 5.0 + u_b.x * 9.0));
    fibre += cr * 0.05 - pocket * 0.022;
    fibre += 0.13 * wordRings(p, 0.8, 0.05);
    float gloss = exp(-pow((q.y / hw - 0.38) / 0.16, 2.0)) * u_a.w * (0.6 + 0.4 * gnoise(vec2(q.x * 3.0, i)));
    float edgeD = smoothstep(0.75, 1.0, abs(q.y) / hw) * 0.035;
    vec3 t = tapeCol;
    t.x = min(t.x + fibre + gloss * 0.05 - edgeD, top * 1.06 + 0.3 * u_paper);
    // translucent: the sheet (and a strip underneath) shows through
    float a = cs.x * u_b.z;
    lab = mix(lab, t, a);
  }
  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  return oklabToLinear(lab);
}
`;

export const tapeMinimalScene: SceneDef = {
  meta: {
    id: 'tape-minimal', label: 'Bant', mood: 'hip-hop, alternatif, elektronik, minimal pop; tek nesne ve boşluk', resolution: 0.5, rtMax: 1800,
    fog: 0.2, paperNative: true, families: ['raw', 'editorial'],
    cut: { key: (p) => p.a[0] * 4 + p.a[1], delta: 0.05 },
  },
  fragment,
  params(d, v) {
    const n = tapeCount(d.level);
    // one layout per section: the section's lyric box (changes only at a section cut) + chorus flag
    const tb = d.textBoxSection;
    const key = Math.abs(Math.round(tb[0] * 40) * 7 + Math.round(tb[1] * 40) * 13 + Math.round(tb[2] * 40) * 3 + Math.round(tb[3] * 40)) % 97;
    const state = key + (d.warm > 0.5 ? 100 : 0);
    return {
      a: [state, n, 0.105 + 0.04 * v.r[0], 1 - 0.5 * d.calm],
      b: [v.r[1], v.r[2], 0.8, 0],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 40, size: [0.0012, 0.003], opacity: 0.05, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['text', 'glow'], speed: 0.6,
  }),
};
