// Cel gökyüzü — a daytime sky painted on cels: the air in four flat bands of colour, cumulus
// clouds with flat bases and round tops in two tones and a firm outline, sliding sideways at
// their own speeds; now and then a four-point sparkle. No gradients, no texture, no depth cues
// but overlap: superflat.
// Reference: the world of Kanye West's Graduation (2007) as drawn by Takashi Murakami — flat
// colour, contour, no perspective — and behind it the cloud painting of anime background art
// (Kazuo Oga's skies for Studio Ghibli). Only the principle is taken: none of Murakami's own
// motifs (the flowers, the bear) appear.
// Reaction: clouds do NOT bounce (that is the metaball scene's language). The chorus re-paints
// the sky in one hard cut — day bands → the warm set — and the clouds change places with it
// (state = warmth threshold; reported to the flash governor). A cloud never covers the lyric:
// each slides clear of the lyric's box.
// Story (package 22): a day drawn on cels. The sun climbs an arc across the sky, the clouds gather for the
// chorus, and after the last one it sinks into the evening bands. A hero word pops a handful of
// four-point sparkles round itself.
import type { SceneDef } from './types';

export const CEL_CLOUDS = 7;

const fragment = /* glsl */ `
// u_a: x drift (travel), y paint state 0 | 1 (chorus), z outline width, w sparkle clock
// u_b: x/y seeds, z cloud scale, w band wobble
// signed distance of a cumulus at the origin: a flat base, puffs on top (unit ≈ its half width)
float cloudSd(vec2 q, float seed) {
  float d = length(q - vec2(0.0, 0.16)) - 0.3;
  for (int j = 0; j < 5; j++) {
    float fj = float(j);
    vec2 h = hash22(vec2(fj * 3.1 + 0.7, seed));
    vec2 c = vec2((fj - 2.0) * 0.36 + (h.x - 0.5) * 0.16, 0.06 + 0.2 * h.y * (1.0 - abs(fj - 2.0) * 0.28));
    float r = 0.2 + 0.14 * h.y - abs(fj - 2.0) * 0.03;
    d = smin(d, length(q - c) - r, 0.05);
  }
  // the flat base
  return max(d, -q.y - 0.02);
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  float top = ceilLab().x;
  float st = u_a.y;
  // the air: four flat bands, boundaries a slow wave (cut with a knife, not blended)
  float wob = u_b.w * (gnoise(vec2(p.x * 0.9 + u_b.x * 7.0, st * 3.0)) * 0.05 + gnoise(vec2(p.x * 2.3, 4.0 + st)) * 0.015);
  float yy = p.y + wob;
  float band = aastep(-0.2, yy) + aastep(0.06, yy) + aastep(0.28, yy);     // 0 (low) … 3 (high)
  // day: deep above → mid → pale at the horizon; chorus: the warm set (accent low in the sky)
  vec3 hi = vec3(mix(u_deepLab.x, u_midLab.x, 0.5), u_midLab.yz * 1.1);
  vec3 lo = inkAt(mix(u_midLab, u_glowLab, 0.6), min(top * 0.94, max(u_midLab.x + 0.14, 0.3)), 0.035);
  vec3 hot = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.2), min(top * 0.96, max(u_accentLab.x, 0.32)), 0.08);
  vec3 lowTone = mix(lo, hot, st);
  vec3 highTone = mix(hi, vec3(mix(u_deepLab.x, u_midLab.x, 0.35), mix(u_midLab.yz, u_accentLab.yz, 0.35)), st);
  vec3 lab = mix(lowTone, highTone, band / 3.0);
  // Stage 6D light paper: the same sky printed pale, clouds left as paper
  vec3 pLab = vec3(mix(0.955, 0.86, band / 3.0), mix(lowTone.yz, highTone.yz, band / 3.0) * 0.55);

  vec3 line = vec3(max(0.04, u_deepLab.x * 0.6), u_deepLab.yz);
  float ow = u_a.z;
  // the sun: a flat disc on its way across the frame
  float arc = clamp(AGE * 1.05, 0.0, 1.0);
  vec2 sunC = vec2(mix(-0.78, 0.78, arc) * halfS.x, 0.4 * sin(3.14159 * arc) - 0.08 - 0.45 * TURN) + followView(0.8);
  float sunD = length(p - sunC) - 0.12;
  vec3 sunLab = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.3), min(top, max(u_accentLab.x, u_glowLab.x)), 0.1);
  float ray = 1.0 - aastep(0.0, sunD - 0.035 - 0.012 * u_bass);
  lab = mix(lab, mix(lab, sunLab, 0.4), ray);
  lab = mix(lab, sunLab, 1.0 - aastep(0.0, sunD));
  lab = mix(lab, line, 1.0 - aastep(ow, abs(sunD)));
  pLab = mix(pLab, inkAt(sunLab, 0.82, 0.12), 1.0 - aastep(0.0, sunD));
  pLab = mix(pLab, vec3(0.3, line.yz), 1.0 - aastep(ow, abs(sunD)));
  for (int ii = 0; ii < ${CEL_CLOUDS}; ii++) {
    float i = float(ii);
    vec2 h = hash22(vec2(i * 5.3 + 1.1, st * 7.0 + 0.3) + u_b.xy * 19.0);
    // the first three are the cumulus bank along the foot of the frame, the rest drift above
    float bank = step(i, 2.5);
    float come = i < 1.5 || i > 5.5 ? 1.0 : smoothstep(0.05 * i, 0.05 * i + 0.2, TIDE + 0.15 * AGE);
    if (come <= 0.02) continue;
    float sc = u_b.z * (0.4 + 0.6 * come) * mix(0.16 + 0.15 * h.y, 0.42 + 0.2 * h.y, bank);
    // layers slide at their own speed and wrap around the frame (+ a cloud's width)
    float span = halfS.x * 2.0 + sc * mix(4.0, 1.6, bank);
    float x = mod((mix(h.x + i * 0.23, (i + 0.5 * h.x) / 3.0, bank)) * span + u_a.x * (0.006 + 0.004 * i) * (0.6 + h.y), span) - span * 0.5;
    float y = mix(-0.16 + 0.54 * fract(h.y * 3.7 + i * 0.37), -0.5 - 0.06 * h.x, bank);
    vec2 c = pushOutOfText(vec2(x, y), vec2(1.1, 0.62) * sc, 0.03);
    float cl = topPushed(p, 0.88);
    vec3 cloudLit = vec3(cl, u_glowLab.yz * 0.2);
    vec3 cloudShade = vec3(cl * 0.8, mix(u_midLab.yz, u_accentLab.yz, 0.3 + 0.4 * st) * 0.7);
    vec2 q = (p - c) / sc;
    float d = cloudSd(q, i + st * 9.0 + u_b.x * 50.0) * sc;
    float inC = 1.0 - aastep(0.0, d);
    // the shadow tone: the same shape slid up-left, so the lower right of every puff is in shade
    float dS = cloudSd(q + vec2(0.09, -0.13), i + st * 9.0 + u_b.x * 50.0) * sc;
    float lit = 1.0 - aastep(0.0, dS);
    vec3 cc = mix(cloudShade, cloudLit, lit);
    float edge = (1.0 - aastep(ow, abs(d))) ;
    lab = mix(lab, cc, inC);
    lab = mix(lab, line, edge);
    pLab = mix(pLab, vec3(mix(0.9, 0.975, lit), cc.yz * 0.4), inC);
    pLab = mix(pLab, vec3(0.3, line.yz), edge);
  }
  // sparkles: four-point stars, a few, switching places on a slow clock (hard)
  vec2 gq = p * 3.2 + u_b.yx * 9.0;
  vec2 gi = floor(gq);
  vec2 gh = hash22(gi + floor(u_a.w) * 3.7);
  vec2 sp = fract(gq) - 0.5 - (gh - 0.5) * 0.6;
  float star = (1.0 - aastep(0.0, abs(sp.x) * abs(sp.y) * 260.0 + length(sp) * 3.2 - 0.22)) * step(0.82, gh.x) * step(length(sp), 0.1);
  star = max(star, wordStars(p));
  lab = mix(lab, vec3(min(0.95, top + 0.16), u_glowLab.yz * 0.5), star);
  pLab = mix(pLab, vec3(0.99, 0.0, 0.01), star);
  lab = mix(lab, paperGuard(pLab, p), u_paper);
  return oklabToLinear(lab);
}
`;

export const celSkyScene: SceneDef = {
  meta: {
    id: 'cel-sky', label: 'Cel gökyüzü', mood: 'pop, k-pop, hyperpop, iyimser rap; gündüz, düz renk, kontur', resolution: 0.55, rtMax: 2048,
    fog: 0.2, paperNative: true, upright: true, families: ['kinetic', 'dreamy'],
    light: (d) => { const k = Math.min(1, d.story.age * 1.05); return [(k * 2 - 1) * 0.72 * d.aspect * 0.5, 0.4 * Math.sin(Math.PI * k) - 0.08, 0.5]; },
    cut: { key: (p) => p.a[1], delta: 0.1 },
  },
  fragment,
  params(d, v) {
    return {
      a: [d.travel * v.speed, d.warm > 0.5 ? 1 : 0, 0.0045, Math.floor(d.time / 2.4)],
      b: [v.r[0], v.r[1], 0.85 + 0.4 * v.r[2], 1 - 0.6 * d.calm],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.0012, 0.003], opacity: 0.05, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 6, size: [0.003, 0.006], opacity: 0.12, colors: ['text', 'glow'], speed: 0.8,
  }),
};
