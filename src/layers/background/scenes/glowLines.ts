// Işık çizgileri — Imaginary Forces' "Stranger Things" titles / R/Greenberg's glowing slit-scan
// lines: mostly black, a few saturated emissive lines and outlines (the cover's accent / glow)
// with wide halation, a slow push-in, a subtle bulb flicker and a glow breath on the downbeat.
// Synthwave, 80s, retro, nostalgic, suspense / night-drive lyrics.
// Layout: one of four arrangements (title frame, horizon + converging road, rule pair with
// ticks, half sun on a horizon) chosen per state; a state lasts 4 bars in the chorus, 8
// elsewhere (song time without a grid) and the cut between states is hard (new layout, push-in
// restarts). The lines keep out of the lyric's box; their halation is held back behind it.
// Story (package 22): tubes being switched on. One line in the first verse, its partner and the wide light
// come with the chorus; at the end they go out to a last ember. A hero word is a surge in the
// mains: the lines flare. The bass is the brightness; arrangements are cut on the snare.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x state clock (states, fractional), y downbeat breath 0..1, z halation width, w push-in amount
// u_b: x/y seeds, z flicker amount, w line width (screen heights)
float layoutD(vec2 p, float tpl, vec2 h, vec2 halfS, out float second) {
  second = 1e3;
  float d = 1e3;
  if (tpl < 0.5) {
    // title frame: an outlined box that encloses the lyric's box with margin (never crosses it)
    vec4 tb = textBoxP(0.12);
    vec2 b = max(vec2(halfS.x * (0.5 + 0.1 * h.x), 0.24 + 0.05 * h.y), tb.zw);
    vec2 c = tb.xy;
    d = abs(sdBox2(p - c, b));
    second = abs(sdBox2(p - c, b + vec2(0.035)));
  } else if (tpl < 1.5) {
    // horizon line + converging road edges (night drive)
    float hy = -0.22 - 0.06 * h.x;
    d = abs(p.y - hy);
    vec2 vp = vec2(0.0, hy);
    second = min(sdSeg(p, vp, vec2(-halfS.x * 1.1, -0.62)), sdSeg(p, vp, vec2(halfS.x * 1.1, -0.62)));
    second = p.y > hy ? 1e3 : second;
  } else if (tpl < 2.5) {
    // a rule pair above and below the lyric with short ticks at the ends
    // (above and below the lyric's box, whatever its height)
    vec4 tb = textBoxP(0.1);
    float yt = max(0.33 + 0.04 * h.y, tb.y + tb.w);
    float yb = min(-0.33 - 0.04 * h.y, tb.y - tb.w);
    float x = max(halfS.x * (0.6 + 0.2 * h.x), tb.z + abs(tb.x));
    d = min(sdSeg(p, vec2(-x, yt), vec2(x, yt)), sdSeg(p, vec2(-x, yb), vec2(x, yb)));
    second = min(min(sdSeg(p, vec2(-x, yt), vec2(-x, yt - 0.06)), sdSeg(p, vec2(x, yb), vec2(x, yb + 0.06))),
                 min(sdSeg(p, vec2(x, yt), vec2(x, yt - 0.06)), sdSeg(p, vec2(-x, yb), vec2(-x, yb + 0.06))));
  } else {
    // half sun outline on a horizon, off-centre
    float hy = -0.3;
    vec2 c = vec2((h.x < 0.5 ? -1.0 : 1.0) * halfS.x * 0.55, hy);
    float r = 0.24 + 0.06 * h.y;
    d = abs(length(p - c) - r);
    d = p.y < hy ? 1e3 : d;
    second = abs(p.y - hy);
  }
  return d;
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float k = floor(u_a.x);
  float fr = fract(u_a.x);
  vec2 h = hash22(vec2(k * 1.37, 4.1) + u_b.xy * 23.0);
  float tpl = floor(hash12(vec2(k, 7.7) + u_b.yx * 11.0) * 4.0);
  // slow push-in within the state (restarts on the cut)
  vec2 q = p / (1.0 + u_a.w * fr);
  float second;
  float d = layoutD(q, tpl, h, halfS, second);

  float gL = groundFor(u_deepLab.x * 0.4, 0.3, 0.9);
  vec3 col = oklabToLinear(vec3(gL, u_deepLab.yz * 0.5));
  vec3 c1 = oklabToLinear(inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.35), clamp(u_accentLab.x, 0.55, 0.78), 0.14));
  vec3 c2Lab = inkAt(vec3(u_glowLab.x, u_glowLab.yz * 1.2), clamp(u_glowLab.x, 0.5, 0.75), 0.1);
  if (hueDist(c2Lab, vec3(0.0, u_accentLab.yz)) < 0.3) c2Lab.yz = hueRot(c2Lab.yz, -0.7);
  vec3 c2 = oklabToLinear(c2Lab);

  // bulb flicker: per frame (12 fps) a line may dip a little
  float fl = floor(u_time * 12.0);
  float f1 = 1.0 - u_b.z * step(0.9, hash12(vec2(fl, 1.0) + u_b.xy));
  float f2 = 1.0 - u_b.z * step(0.9, hash12(vec2(fl, 2.0) + u_b.yx));
  float hold = textHold();
  float surge = wordHit();
  float breath = 1.0 + 0.35 * u_a.y + 0.9 * surge;
  f1 *= (0.62 + 0.38 * smoothstep(0.0, 0.5, TIDE)) * (1.0 - 0.6 * TURN) * (1.0 + 0.2 * surge);
  f2 *= smoothstep(0.08, 0.4, TIDE) * (1.0 - TURN);
  float wd = u_b.w;
  float hw = u_a.z;
  // emission: a crisp core + a tight halo + a wide halation (held back behind the lyric)
  float core1 = 1.0 - aastep(wd, d);
  float core2 = 1.0 - aastep(wd * 0.7, second);
  float halo1 = exp(-d / (hw * 0.25)) * 0.45 + exp(-d / hw) * 0.22 * breath;
  float halo2 = exp(-second / (hw * 0.25)) * 0.3 + exp(-second / hw) * 0.12 * breath;
  float keep = 1.0 - 0.75 * hold;
  // lines and their halation are cut back to nothing inside the lyric's box + pad
  float kout = textKeepOut(p, 0.04, 0.08);
  col += c1 * (core1 * 0.9 + halo1 * keep) * f1 * kout;
  col += c2 * (core2 * 0.7 + halo2 * keep) * f2 * kout;
  // the word being sung lights the smoke in the room
  col += c1 * (0.05 * wordGlow(p, 0.3) + 0.09 * wordWake(p, 0.5, 0.8));
  // faint scan lines in the black (CRT memory), pinned to the picture
  col *= 0.96 + 0.04 * smoothstep(-1.0, 1.0, sin(q.y * 900.0)) * (1.0 - smoothstep(0.3, 0.6, fwidth(q.y * 900.0)));
  return col;
}
`;

export const glowLinesScene: SceneDef = {
  meta: { id: 'glow-lines', label: 'Işık çizgileri', mood: 'synthwave, 80ler, retro, nostaljik, gerilim, gece sürüşü', resolution: 0.6, rtMax: 2048, fog: 0.5, upright: true, families: ['neon'],
    light: (d) => [0, -0.28, 0.45 + 0.5 * d.story.tide], cut: { key: (p) => Math.floor(p.a[0]), delta: 0.12 } },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    const chorus = d.level > 0.75;
    const per = locked ? (chorus ? 16 : 32) : chorus ? 8 : 16;
    const clock = (locked ? d.beat : d.time) / per;
    // the bass breathes the light (one job per instrument, package 22)
    const breath = d.bass * (1 - 0.6 * d.calm);
    return {
      a: [clock, breath, 0.055 + 0.04 * d.story.tide + 0.02 * d.bass, 0.12],
      b: [v.r[0], v.r[1], 0.12, 0.0022],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 120, size: [0.0015, 0.0035], opacity: 0.12, colors: ['accent', 'glow'], speed: 0.4 * v.speed,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 4, size: [0.06, 0.12], opacity: 0.03, colors: ['accent', 'glow'], speed: 0.3 * v.speed,
  }),
};
