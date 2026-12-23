// Tek ışık — a black void and ONE light. Almost nothing on screen: a near-black ground, a single
// volumetric shaft falling from above the frame, the soft pool it throws on the floor, slow dust
// inside the shaft and nowhere else. The lyric stands in the light or right beside it.
// Reference: the Donda listening events (Mercedes-Benz Stadium, 2021) — one figure and one light
// in an empty stadium; in cinema Roger Deakins' single-source shafts. The craft is in what is
// left out: no colour (the light keeps 30 % of the cover's chroma), no ornament, one source.
// Reaction: nothing beats. The shaft's width follows the section level (it narrows while a
// payoff is being anticipated, opens once on the hit — the drive already carries both), bass
// only breathes the haze a little. The shaft stands on the lyric's column (the section's lyric
// box, so it moves only at a section cut — a hard re-light, reported to the flash governor).
// Behind the lyric the light is capped at the ceiling (topAt), so the words keep their contrast;
// clear of it the shaft is free to be a real light.
// Story (package 22): one day of one window. The shaft leans from one side to the other as the hours pass; it
// is a blade in the first verse, wide open in the chorus, a thread in the bridge, and after the
// last chorus it fills the room. The voice lights the haze round the words.
import type { SceneDef } from './types';

/** shaft half-width at the floor, screen heights: rest … fully open */
export const VOID_WIDTH = [0.17, 0.36] as const;

const fragment = /* glsl */ `
// u_a: x shaft centre x (scene plane), y half width at the floor, z haze amount, w light strength
// u_b: x/y seeds, z lean (x drift of the apex), w floor y
float voidDust(vec2 p, float scale, float t, vec2 seed) {
  // motes: one per cell, drifting slowly down the shaft; a tiny soft point each
  vec2 q = p * scale + vec2(0.0, t * 0.035 * scale);
  vec2 i = floor(q);
  vec2 h = hash22(i + seed);
  vec2 c = (h - 0.5) * 0.7;
  float d = length(fract(q) - 0.5 - c);
  float tw = 0.55 + 0.45 * sin(t * (0.6 + h.x) + h.y * 6.2831853);
  float r = 0.035 + 0.05 * h.y;
  return (1.0 - smoothstep(r * 0.4, r, d)) * tw * step(0.55, h.x);
}

vec3 sceneColor(vec2 p) {
  float fy = u_b.w;                       // floor line
  vec2 apex = vec2(u_a.x + u_b.z * 0.4 + mix(-0.55, 0.55, AGE) * (u_b.x < 0.5 ? 1.0 : -1.0), 0.95);
  float t = (apex.y - p.y) / (apex.y - fy);   // 0 at the source, 1 on the floor
  // the shaft's axis leans from the apex to the pool centre
  float axis = mix(apex.x, u_a.x, clamp(t, 0.0, 1.3));
  float open = u_a.y * (0.7 + 0.45 * TIDE - 0.25 * HUSH + 2.2 * TURN);
  float w = mix(0.035 + 0.3 * TURN, open, clamp(t, 0.0, 1.2));
  float dx = (p.x - axis) / max(w, 1e-3);
  // lateral profile: a soft Gaussian body with a slightly firmer edge (a cut beam, not a glow)
  float body = exp(-dx * dx * 1.15);
  float edge = 1.0 - smoothstep(0.75, 1.55, abs(dx));
  float beam = mix(body, edge, 0.35) * smoothstep(-0.02, 0.1, t);
  // haze: streaks that fan out from the source (constant along a ray), slowly turning
  float ray = gnoise(vec2(dx * 2.6 + u_b.x * 9.0, u_time * 0.045)) * 0.5
            + gnoise(vec2(dx * 7.0 - u_b.y * 5.0, u_time * 0.07 + 3.0)) * 0.25;
  float cloud = fbm3(vec2(p.x * 1.6, p.y * 1.1 - u_time * 0.02) + u_b.xy * 7.0);
  float haze = clamp(0.8 + ray * 0.9 + 0.6 * cloud * u_a.z, 0.15, 1.3);
  // the air thins towards the floor; above the floor only
  float fall = mix(1.0, 0.42, pow(clamp(t, 0.0, 1.0), 0.7));
  float above = smoothstep(fy - 0.012, fy + 0.03, p.y);
  float light = beam * haze * fall * above * 0.95;

  // the pool on the floor: a flat ellipse, brightest where the shaft lands
  vec2 e = (p - vec2(u_a.x, fy)) / vec2(u_a.y * 1.35, 0.045 + 0.05 * u_a.y);
  float pool = exp(-dot(e, e) * 1.2);
  // a breath of bounce light on the floor around it
  float floorGlow = exp(-pow(abs(p.x - u_a.x) / (u_a.y * 3.2), 2.0)) * smoothstep(fy + 0.02, fy - 0.2, p.y) * 0.09;
  light = max(light, pool * 0.95) + floorGlow;

  // dust: only where the light is (two depths)
  float dust = voidDust(p, 26.0, u_time, u_b.xy * 31.0) + 0.6 * voidDust(p + 3.7, 47.0, u_time * 1.3, u_b.yx * 17.0);
  light += dust * beam * above * (0.4 + 0.5 * wordGlow(p, 0.3));
  // the voice in the haze
  light += (0.1 * wordGlow(p, 0.28) + 0.16 * wordWake(p, 0.45, 1.0)) * (0.5 + 0.8 * haze);
  light += 0.3 * pool * wordHit();
  // perceptual lift: haze in a dark room is seen long before it is bright
  light = pow(clamp(light * u_a.w, 0.0, 1.0), 0.62);

  // one source: its colour is the cover's glow with most of the chroma taken out
  float top = topAt(p, 0.86);
  vec3 ground = vec3(max(0.015, u_deepLab.x * 0.2), u_deepLab.yz * 0.25);
  vec3 lit = vec3(top, u_glowLab.yz * 0.3);
  vec3 lab = mix(ground, lit, clamp(light, 0.0, 1.0));
  // the words stand IN the light: topAt() already keeps it under the ceiling behind them
  return oklabToLinear(lab);
}
`;

export const voidLightScene: SceneDef = {
  meta: {
    id: 'void-light', label: 'Tek ışık', mood: 'gospel, soul, rap balad, dramatik, yalnız; boşluk ve tek kaynak', resolution: 0.4, fog: 0.15,
    upright: true, families: ['cinematic', 'dreamy'],
    light: (d, p) => [p.a[0], 0.75, 0.5 + 0.4 * d.level],
    // the shaft re-lights on another column at a section cut
    cut: { key: (p) => Math.round(p.a[0] * 12), delta: 0.06 },
  },
  fragment,
  params(d, v) {
    // the lyric's column of this section; a wide line keeps the shaft on its nearer third
    const half = d.aspect * 0.5;
    const cx = Math.max(-half * 0.55, Math.min(half * 0.55, d.textBoxSection[0] + (v.r[0] - 0.5) * 0.5 * d.textBoxSection[2]));
    // level: verse ≈ .55, chorus ≈ .8, last chorus 1; a payoff's anticipation lowers it, its hit lifts it
    const open = Math.max(0, Math.min(1, (d.level - 0.35) / 0.65));
    const width = VOID_WIDTH[0] + (VOID_WIDTH[1] - VOID_WIDTH[0]) * open * open;
    return {
      a: [cx, width, 0.6 + 0.4 * v.warp + 0.25 * d.bass, 0.82 + 0.18 * open],
      b: [v.r[1], v.r[2], (v.r[3] - 0.5) * 0.5, -0.33],
    };
  },
  // the dust lives in the shader (only inside the shaft); the shared layers stay almost empty
  particles: (v) => ({
    mode: 'dust', count: 16, size: [0.001, 0.002], opacity: 0.03, colors: ['glow', 'text'], speed: 0.2 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['glow', 'text'], speed: 0.5,
  }),
};
