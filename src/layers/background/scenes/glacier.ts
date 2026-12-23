// Buzul — a painted ice range: four ranks of sharp peaks, lit faces and blue-black shadow faces
// laid on with a palette knife (scrapes that run down the slopes), a hard sky that burns towards
// the horizon in the cover's warmest tone, scraped sideways; thin snow. The ranks slide past
// each other very slowly.
// Reference: Stanley Donwood's paintings for Radiohead's Kid A (2000) — made in the studio while
// the record was, from a newspaper photograph of the Kosovo war: mountains of ice under a red
// and black sky, knife and roller, no brush detail. A painter's hand and a landscape; cold.
// Colour: ice = the cover's glow (capped at the ceiling), shadow = its deep, sky from deep to the
// accent — no red is invented when the cover has none (the warmest tone it has is used).
// Reaction: the chorus heats the sky (warmth), the section level lifts the far light; bass only
// thickens the snow haze at the foot. Behind the lyric the painting is not cut: its tones stay
// under the ceiling and move closer together (never a hole in the range).
// Story (package 22): a polar day. Dark ice at first; the snow comes in with the chorus and stops in the
// bridge, the ice gives way a little all song long, and after the last chorus the sun stands behind
// the range. A hero word catches the peaks like light through a gap in the clouds.
import type { SceneDef } from './types';

export const GLACIER_RANKS = 4;

const fragment = /* glsl */ `
// u_a: x drift (travel), y flank steepness, z sky heat 0..1, w far light
// u_b: x/y seeds, z knife strength, w snow haze
// rank i at (x, y): the height of its ridge line there (x), and which face of which peak the
// pixel is on — the peak that stands highest at x owns it (y: signed distance to that peak's
// ridge crease, < 0 = the lit side; z: depth below the summit; w: peak seed)
vec4 rangeAt(vec2 q, float i) {
  float S = 0.62 - 0.1 * i;                     // peak spacing
  float o = i * 17.3 + u_b.x * 40.0;
  float u = q.x / S + o;
  float c0 = floor(u);
  vec4 best = vec4(-1e3, 0.0, 0.0, 0.0);
  for (int j = -1; j <= 1; j++) {
    float c = c0 + float(j);
    vec2 h = hash22(vec2(c, i * 3.1));
    vec2 k = hash22(vec2(c * 1.7 + 9.0, i + 5.0));
    float px = (c + 0.5 + (h.x - 0.5) * 0.7 - o) * S;
    float H = 0.3 + 0.7 * h.y * h.y;
    float dx = q.x - px;
    // two straight flanks of different steepness, broken by shoulders
    float st = (dx < 0.0 ? mix(1.0, 2.3, k.x) : mix(0.9, 2.0, k.y)) * u_a.y;
    float d = abs(dx);
    float y = H - st * d + 0.11 * S * abs(gnoise(vec2(q.x * 9.0 + c, i))) * smoothstep(0.0, 0.1, d);
    if (y > best.x) best = vec4(y, dx, H, h.x * 31.0 + c);
  }
  best.x += (gnoise(vec2(q.x * 26.0 + o, 5.0)) * 0.022 + gnoise(vec2(q.x * 70.0, 9.0 + i)) * 0.009);
  return best;
}

vec3 sceneColor(vec2 p) {
  float top = ceilLab().x;
  float free = topAt(p, 0.82);
  // sky: deep above, the warm tone burning in towards the horizon, scraped sideways
  float horizon = -0.2;
  float sy = clamp((p.y - horizon) / 0.7, 0.0, 1.0);
  float scrape = gnoise(vec2(p.x * 1.3 + u_b.y * 9.0, p.y * 46.0)) * 0.5 + gnoise(vec2(p.x * 4.0, p.y * 150.0 + 3.0)) * 0.25;
  float heat = (1.0 - smoothstep(0.0, 0.75, sy + scrape * 0.14)) * (0.3 + 0.55 * u_a.z + 0.25 * AGE + 0.3 * TURN);
  vec3 skyTop = vec3(max(0.03, u_deepLab.x * 0.55), u_deepLab.yz * 0.9);
  vec3 skyHot = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.25), min(top * 0.9, max(u_accentLab.x, 0.3)), 0.07);
  vec3 lab = mix(skyTop, skyHot, heat);
  // a band of black smoke scraped across the upper sky
  float smoke = smoothstep(0.1, 0.5, gnoise(vec2(p.x * 0.9 - u_a.x * 0.01, p.y * 5.0 + u_b.x * 7.0)) + 0.35 * scrape) * smoothstep(0.1, 0.45, sy);
  lab = mix(lab, vec3(skyTop.x * 0.6, skyTop.yz), smoke * 0.7);

  // northern light: the wave a hero word leaves in the sky
  lab = lightUp(lab, 0.3 * wordRings(p * vec2(1.0, 0.8), 0.35, 0.09) * smoothstep(0.0, 0.3, sy));
  // the sun behind the range
  lab = lightUp(lab, 0.85 * TURN * exp(-dot(p - vec2(0.2, horizon + 0.12), p - vec2(0.2, horizon + 0.12)) * 9.0));
  vec3 ice = vec3(free, u_glowLab.yz * 0.3);
  vec3 shade = vec3(max(0.05, u_deepLab.x * 0.9), u_deepLab.yz * 1.3 + (u_midLab.yz - u_deepLab.yz) * 0.4);
  // far to near
  for (int ii = 0; ii < ${GLACIER_RANKS}; ii++) {
    float i = float(ii);
    float depth = i / float(${GLACIER_RANKS} - 1);          // 0 far … 1 near
    float x = p.x + u_a.x * (0.004 + 0.012 * depth) * (mod(i, 2.0) < 0.5 ? 1.0 : -0.7);
    float base = horizon - 0.02 - 0.085 * i;
    float amp = (0.36 - 0.05 * i) * (1.0 - 0.22 * AGE);
    vec4 R = rangeAt(vec2(x, 0.0), i);
    float hy = base + amp * R.x;
    float in1 = 1.0 - aastep(hy, p.y);
    float below = hy - p.y;
    float deepB = (base + amp * R.z) - p.y;                 // under the summit
    // the crease runs down from the summit in a zigzag, leaning a little: left of it the plane
    // is lit, right of it in shadow — two knife strokes, a hard edge between them
    float crease = R.y - deepB * (0.22 * sin(R.w * 5.0)) - gnoise(vec2(deepB * 13.0, R.w)) * 0.09 * smoothstep(0.0, 0.15, deepB)
                 - gnoise(vec2(deepB * 42.0, R.w + 3.0)) * 0.018;
    float side = 1.0 - aastep(0.0, crease);
    // scrapes run down each plane, away from the crease
    float dir = crease < 0.0 ? 1.0 : -1.0;
    float fall = p.x + dir * p.y * 0.5;
    float knife = gnoise(vec2(fall * 30.0 + i * 9.0, (p.y - dir * p.x * 0.5) * 3.5)) + 0.5 * gnoise(vec2(fall * 95.0, p.y * 9.0 + i));
    // rock breaks through the lit plane, ice is caught in the shadow one
    float lit = mix(smoothstep(0.1, 0.34, knife * u_b.z + 0.04) * 0.6, 1.0 - 0.75 * smoothstep(0.12, 0.4, knife * u_b.z + 0.1 * depth), side);
    lit = min(1.0, lit * (1.0 + 0.9 * wordWake(p, 0.4, 1.3) + 0.35 * wordGlow(p, 0.3)));
    lit *= 1.0 - 0.55 * smoothstep(0.06, 0.34, below + knife * 0.04);
    vec3 body = mix(shade, ice, lit * (0.6 + 0.4 * mix(u_a.w, 1.0, depth)));
    // aerial perspective: far ranks take the sky's tone
    body = mix(mix(lab, body, 0.55), body, depth);
    // snow haze at the foot
    float haze = smoothstep(0.1, 0.42, below) * (0.25 + 0.5 * u_b.w) * (0.6 + 0.4 * depth);
    body = mix(body, vec3(mix(shade.x, ice.x, 0.4), shade.yz * 0.6), haze);
    lab = mix(lab, body, in1);
  }
  // the painting runs on behind the words, its planes drawn closer together there
  float hold = textHold();
  lab.x = min(mix(lab.x, mix(shade.x, top, 0.35), 0.45 * hold), free);
  return oklabToLinear(lab);
}
`;

export const glacierScene: SceneDef = {
  meta: {
    id: 'glacier', label: 'Buzul', mood: 'alternatif, art-rock, IDM, ambient; soğuk, melankolik, yalnız', resolution: 0.5, rtMax: 1800, fog: 0.5,
    upright: true, families: ['dreamy', 'cinematic'],
    light: (d) => [0.2, -0.12, 0.3 + 0.3 * d.warm + 0.4 * d.story.turn],
  },
  fragment,
  params(d, v) {
    return {
      a: [d.travel * v.speed, 1.25 + 0.4 * v.warp, d.warm, 0.35 + 0.65 * d.level],
      b: [v.r[0], v.r[1], 0.55 + 0.3 * v.r[2], Math.min(1, 0.3 + 0.7 * d.bass)],
    };
  },
  particles: (v) => ({
    mode: 'snow', count: 500, size: [0.0015, 0.004], opacity: 0.3, colors: ['glow', 'text'], speed: 0.7 * v.speed, tide: [0.05, 1],
  }),
  motifs: (v) => ({
    mode: 'snow', count: 40, size: [0.005, 0.009], opacity: 0.12, colors: ['glow', 'text'], speed: 0.8 * v.speed,
  }),
};
