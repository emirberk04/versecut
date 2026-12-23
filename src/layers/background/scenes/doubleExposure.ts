// Çift pozlama — Patrick Clair / Elastic's "True Detective" titles: one large silhouette
// (a head in profile, a hand, a tree, or a mountain massif — drawn procedurally as SDFs) filled
// with a duotone landscape, set off-centre on a flat ground so the lyric sits in the negative
// space beside it. Country, americana, folk; brooding introspection; place / memory / home /
// road lyrics.
// Inside the mask the landscape drifts slowly (layered ridges under a cloudy sky); the section
// changes what the mask reveals with a wipe: the chorus fill (open sky, brighter) rises
// through the silhouette as the palette warms and sinks back in the verse — the wipe follows
// the section warmth, so it is a pure function of song time (seek-safe).
// Placement: beside the lyric, never behind it. The side and size come from the lyric's box as
// of the section (../textBox.ts: changes only at section cuts — no drift): the silhouette sits on
// the side away from the text and shrinks to fit the free space; with no room it stands at the edge.
// The live box also carves it (interior + rim) out of the lyric box + pad, so a camera move or a
// line wider than the section's first can never put the silhouette behind words.
// Shape: seeded, or picked by the song's motif concept (selectScene.varyScene: mind / dream /
// heart → head, words / break → hand, fall / light → tree, cold / sky / run → mountain).
// Story (package 22): a person and a place. The land inside the silhouette moves through the hours of a day;
// after the last chorus the outline opens and the land fills the frame. A hero word is sunlight on
// that land.
import { placeBeside, sideAwayFrom } from '../textBox';
import type { SceneDef } from './types';

/** half widths of the silhouettes at scale 1 (head, hand, tree, mountain — its wide foot may bleed) */
export const SILHOUETTE_HALF_W = [0.47, 0.4, 0.42, 0.7];

const fragment = /* glsl */ `
// u_a: x shape 0..3, y centre x (screen heights; its sign = side), z wipe 0..1 (section warmth), w scale
// u_b: x/y seeds, z drift speed, w rim light
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
float capsule(vec2 p, vec2 a, vec2 b, float r) { return sdSeg(p, a, b) - r; }

float silhouette(vec2 q, float shape, float face) {
  if (shape < 0.5) {
    // head in profile, facing the centre (face = ±1), with neck and shoulders
    vec2 h = vec2(q.x * face, q.y);
    float d = length(h - vec2(-0.03, 0.17)) - 0.25;
    d = smin(d, sdEll(h - vec2(0.1, 0.02), vec2(0.17, 0.23)), 0.06);
    d = smin(d, length(h - vec2(0.27, 0.04)) - 0.035, 0.05);          // nose
    d = smin(d, length(h - vec2(0.2, -0.13)) - 0.05, 0.05);           // chin
    d = smin(d, sdBox2(h - vec2(0.0, -0.3), vec2(0.1, 0.14)), 0.05);  // neck
    d = smin(d, sdEll(h - vec2(-0.05, -0.56), vec2(0.42, 0.2)), 0.08);// shoulders
    return d;
  } else if (shape < 1.5) {
    // open hand, fingers up
    float d = sdBox2(q - vec2(0.0, -0.12), vec2(0.15, 0.17)) - 0.04;
    d = smin(d, capsule(q, vec2(-0.12, 0.05), vec2(-0.16, 0.33), 0.04), 0.03);
    d = smin(d, capsule(q, vec2(-0.04, 0.07), vec2(-0.05, 0.43), 0.042), 0.03);
    d = smin(d, capsule(q, vec2(0.05, 0.07), vec2(0.06, 0.41), 0.041), 0.03);
    d = smin(d, capsule(q, vec2(0.13, 0.05), vec2(0.16, 0.31), 0.038), 0.03);
    d = smin(d, capsule(q, vec2(0.16 * -1.0 - 0.02, -0.12), vec2(-0.34, 0.03), 0.045), 0.04);
    d = smin(d, sdBox2(q - vec2(0.0, -0.42), vec2(0.12, 0.2)), 0.05); // wrist
    return d;
  } else if (shape < 2.5) {
    // tree: trunk + ragged crown
    float crown = length((q - vec2(0.0, 0.12)) * vec2(1.0, 1.15)) - 0.34 + 0.07 * fbm3(q * 5.0 + u_b.xy * 10.0);
    float trunk = sdBox2(q - vec2(0.0, -0.36), vec2(0.035 + 0.03 * smoothstep(-0.2, -0.6, q.y), 0.26));
    return smin(crown, trunk, 0.04);
  }
  // mountain massif with a ragged ridge, bounded at the sides
  float ridge = 0.3 - 0.85 * abs(q.x) + 0.08 * fbm3(vec2(q.x * 4.0, 0.0) + u_b.xy * 7.0);
  return max(q.y - ridge, -0.6 - q.y);
}

// duotone landscape: layered ridges under a cloudy sky (variant 0) or open sky with sun (1)
float landscape(vec2 c, float variant) {
  float drift = u_travel * 0.01 * u_b.z;
  float sky = smoothstep(-0.2, 0.6, c.y) * 0.55 + 0.2;
  float cloud = smoothstep(0.0, 0.5, fbm3(c * vec2(1.6, 3.0) + vec2(drift, 0.0) + u_b.xy * 9.0));
  float v = sky + 0.25 * cloud;
  if (variant < 0.5) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float hgt = -0.05 - 0.16 * fi + 0.09 * fbm3(vec2(c.x * (1.5 + fi) + drift * (0.5 + fi), fi * 4.0) + u_b.yx * 5.0);
      float t = 0.2 + 0.14 * fi;
      v = c.y < hgt ? t : v;
    }
  } else {
    v = 0.35 + 0.55 * smoothstep(-0.5, 0.5, c.y) + 0.2 * cloud;
    v += 0.4 * exp(-length(c - vec2(0.0, 0.1)) * 6.0);
  }
  return clamp(v, 0.0, 1.0);
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float side = u_a.y < 0.0 ? -1.0 : 1.0;
  vec2 centre = vec2(u_a.y, -0.04);
  float sc = u_a.w;
  vec2 q = (p - centre) / sc;
  float d = silhouette(q, u_a.x, -side) * sc - 2.4 * TURN * TURN;
  float keep = textKeepOut(p, 0.05, 0.04);
  float inside = (1.0 - aastep(0.0, d)) * keep;

  // flat ground outside: the palette's deep, faintly lifted
  float gL = groundFor(mix(u_deepLab.x, u_midLab.x, 0.25), 0.25, 0.95);
  vec3 ground = vec3(gL, u_deepLab.yz);

  // fill: wipe from the verse landscape to the chorus sky (bottom → top as it warms)
  vec2 lc = (p - centre) / 0.9;
  float wipeY = mix(-0.75, 0.75, max(u_a.z, TURN));
  float vVerse = landscape(lc, 0.0);
  float vChorus = landscape(lc, 1.0);
  float v = mix(vVerse, vChorus, 1.0 - aastep(wipeY, lc.y));
  // the hours: the light on the land leans from low left to low right as the song goes on
  v *= (0.62 + 0.5 * smoothstep(-0.9, 0.7, lc.x * cos(3.14159 * AGE) + lc.y * 0.5)) * (0.75 + 0.3 * TIDE);
  v = clamp(v + 0.35 * wordGlow(p, 0.25) + 0.45 * wordWake(p, 0.4, 1.2), 0.0, 1.0);
  // duotone: deep shadow ink → light ink (glow, or accent in the chorus)
  vec3 darkInk = vec3(max(0.03, gL - 0.08), u_deepLab.yz * 1.2);
  vec3 lightSrc = mix(u_glowLab, u_accentLab, 0.4 * u_warm);
  vec3 lightInk = inkAt(lightSrc, clamp(max(lightSrc.x, gL + 0.26), gL + 0.26, ceilLab().x * 1.02), 0.04);
  vec3 fill = mix(darkInk, lightInk, 0.12 + 0.88 * v);
  // behind the lyric (if the silhouette reaches it) the fill flattens
  fill = mix(fill, mix(darkInk, lightInk, 0.3), 0.6 * textHold());

  vec3 lab = mix(ground, fill, inside);
  // rim light on the silhouette edge (thin) + faint paper grain
  float rim = (1.0 - aastep(0.004, abs(d))) * u_b.w * keep;
  lab = mix(lab, lightInk, rim * 0.5);
  lab.x *= 0.98 + 0.02 * hash12(floor(p * 400.0));
  return oklabToLinear(lab);
}
`;

export const doubleExposureScene: SceneDef = {
  meta: { id: 'double-exposure', label: 'Çift pozlama', mood: 'country, americana, folk, içe dönük, yer / anı / yol / ev', resolution: 0.5, rtMax: 1800, fog: 0.4, upright: true, families: ['cinematic', 'editorial'] },
  fragment,
  params(d, v) {
    const shape = Math.floor(v.r[3] * 4) % 4;
    const side = sideAwayFrom(d.textBoxSection, v.r[0] < 0.5 ? -1 : 1);
    const place = placeBeside(d.textBoxSection, side, d.aspect, SILHOUETTE_HALF_W[shape], 0.92 + 0.12 * v.r[1]);
    // a wide line leaves no room beside it: the silhouette then stands at the edge of the frame, half
    // out of the picture, and the words pass over it (its inks stay under the ceiling) — the scene's
    // subject never disappears (it used to fade, which left whole choruses on an empty ground)
    if (place.scale < 0.5) {
      place.scale = 0.92;
      place.x = side * (d.aspect / 2 - SILHOUETTE_HALF_W[shape] * 0.35);
    }
    return {
      a: [shape, place.x, d.warm, place.scale],
      b: [v.r[1], v.r[2], v.speed, 0.6 + 0.3 * d.level],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 160, size: [0.0015, 0.0035], opacity: 0.1, colors: ['glow', 'text'], speed: 0.4 * v.speed,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 3, size: [0.08, 0.14], opacity: 0.025, colors: ['accent', 'glow'], speed: 0.3 * v.speed,
  }),
};
