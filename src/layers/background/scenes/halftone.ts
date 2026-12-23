// Serigrafi / halftone — a screenprint: two or three flat inks from the cover on the deep
// ground. Large simplified colour shapes (low-frequency noise quantised to flat levels) with
// halftone fall-offs around them; tone is made by a rotated dot screen big enough to read as
// pattern. Pop, indie-pop, k-pop, playful / retro, upbeat major songs.
// Reference spirit: the end titles of Spider-Man: Into the Spider-Verse and Kuntzel + Deygas'
// "Catch Me If You Can" titles — flat inks, visible print screens, hard graphic state changes.
// Reaction: bass swells the dots (the print "breathes"); the chorus SWAPS the colour plates and
// re-cuts the shapes in one hard cut (threshold on warmth — no fade); behind the lyric the
// solid ink breaks up into a light screen so the words stay clean.
// Story (package 22): a print in the making. One ink in the first verse, the second plate comes in with the
// song, the third only at its height; at the end the solids dissolve back into dots. The dots swell
// round the word being sung, and a hero word sends a wave through the screen.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x screen cell (screen heights), y screen angle (rad), z tone gain (bass), w plate swap 0/1
// u_b: x/y layout seeds, z shape drift speed, w accent share
// dot coverage of a halftone screen: tone 0..1 → dot radius; antialiased in RT pixels and
// faded to the flat tone when the cells get too small to resolve (no moiré under zoom-out)
float dotScreen(vec2 p, float cell, float ang, float tone) {
  vec2 q = rot2(p, ang) / cell;
  vec2 f = fract(q) - 0.5;
  float d = length(f);
  float r = sqrt(clamp(tone, 0.0, 1.0)) * 0.72;
  float w = max(fwidth(q.x), 1e-4);
  float dotv = 1.0 - smoothstep(r - w * 0.8, r + w * 0.8, d);
  return mix(dotv, clamp(tone, 0.0, 1.0), smoothstep(0.18, 0.4, w));
}

// flat-shape field: two low-frequency octaves, so the shapes stay big and simple
float shapeField(vec2 p, vec2 seed) {
  return gnoise(p * 1.15 + seed) * 0.95 + gnoise(p * 2.3 + seed * 1.7 + 3.1) * 0.35;
}

vec3 sceneColor(vec2 p) {
  float swap = u_a.w;
  // the chorus re-cuts the layout: another seed (hard cut together with the plate swap)
  vec2 seed = u_b.xy * 40.0 + swap * vec2(17.3, -9.1);
  vec2 drift = vec2(u_travel * 0.006 * u_b.z, 0.0);
  float n1 = shapeField(p + drift, seed);
  float n2 = shapeField(p * 1.35 - drift * 0.7, seed + vec2(5.7, 2.9));

  // inks: the cover's mid + accent (swapped in the chorus), glow as a small third ink
  // guaranteed separation: the ground sits ≥ 0.15 (plate A) / 0.22 (plate B) OKLab L below
  // the inks, all inks stay under the ceiling; on a low-contrast cover the ground gives way
  float top = ceilLab().x;
  float gL = groundFor(u_deepLab.x * 0.92, 0.22, 1.0);
  vec3 ground = vec3(gL, u_deepLab.yz);
  vec3 inkA = inkAt(u_midLab, clamp(max(u_midLab.x, gL + 0.15), gL + 0.15, top * 0.98), 0.045);
  vec3 inkB = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.15), clamp(max(u_accentLab.x, gL + 0.22), gL + 0.22, top * 1.02), 0.08);
  // a cover with little hue variety: plate B turns 0.9 rad away from plate A (still its family)
  if (hueDist(inkA, inkB) < 0.35) inkB.yz = hueRot(inkB.yz, 0.9);
  if (swap > 0.5) { vec3 t = inkA; inkA = inkB; inkB = t; }
  vec3 inkC = inkAt(u_glowLab, min(max(u_glowLab.x, gL + 0.3), top * 1.05), 0.05);

  float hold = textHold();
  float voice = 0.55 * wordGlow(p, 0.2) + 0.8 * wordRings(p, 0.55, 0.07);
  float gain = u_a.z * (0.8 + 0.3 * TIDE);
  float inkTwo = smoothstep(0.1, 0.5, TIDE + 0.3 * AGE);
  float inkThree = smoothstep(0.55, 0.9, TIDE);
  float flat1 = 0.02 + 0.5 * TURN + 0.18 * (1.0 - TIDE);
  float cell = u_a.x;
  float ang = u_a.y;

  // plate A: a solid flat shape + a halftone fall-off around it
  // the flat solids never sit behind the lyric (its real box + pad); the dots only thin out
  float kout = textKeepOut(p, 0.04, 0.1);
  float solidA = aastep(flat1, n1) * (1.0 - 0.85 * hold) * kout;
  float toneA = smoothstep(-0.3, 0.02, n1) * 0.6 * gain * (1.0 + voice) + 0.35 * voice;
  float covA = max(solidA, dotScreen(p, cell, ang, toneA));

  // plate B: smaller accent shapes, screened at another angle (30° apart, like a real print)
  float shareB = u_b.w;
  float solidB = aastep(0.32 - 0.18 * shareB + 0.5 * TURN, n2) * step(0.5, inkTwo) * (1.0 - 0.9 * hold) * kout;
  float toneB = smoothstep(0.0, 0.32 - 0.18 * shareB, n2) * 0.55 * gain * inkTwo * (1.0 + voice);
  float covB = max(solidB, dotScreen(p, cell * 0.92, ang + 0.5236, toneB));

  // plate C: coarse glow dots inside the accent shapes only (the "third ink" detail)
  float covC = dotScreen(p, cell * 1.6, ang - 0.5236, 0.22 * gain * inkThree) * solidB * (1.0 - hold);

  vec3 lab = ground;
  lab = mix(lab, inkA, covA);
  lab = mix(lab, inkB, covB);
  lab = mix(lab, inkC, covC * 0.85);
  // paper: a faint, fixed fibre texture (printed matter, not a screen)
  lab.x *= 0.97 + 0.03 * gnoise(p * 180.0 + seed);
  return oklabToLinear(lab);
}
`;

const ANGLES = [15, 45, 75];

export const halftoneScene: SceneDef = {
  meta: { id: 'halftone', label: 'Serigrafi (halftone)', mood: 'pop, k-pop, eğlenceli, retro, majör, enerjik', resolution: 0.6, rtMax: 2048, fog: 0.6, families: ['kinetic', 'editorial'], cut: { key: (p) => p.a[3], delta: 0.15 } },
  fragment,
  params(d, v) {
    const angle = ANGLES[Math.floor(v.r[2] * ANGLES.length) % ANGLES.length];
    return {
      a: [
        0.024 * (0.85 + 0.3 * (v.warp - 0.8) / 0.5),
        (angle * Math.PI) / 180,
        0.85 + 0.2 * d.level + 0.22 * d.bass,
        d.warm > 0.5 ? 1 : 0,
      ],
      b: [v.r[0], v.r[1], v.speed, v.r[3]],
    };
  },
  particles: (v) => ({
    mode: 'bokeh', count: 6, size: [0.05, 0.12], opacity: 0.035, colors: ['glow', 'accent'], speed: 0.4 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 18, size: [0.003, 0.006], opacity: 0.25, colors: ['text', 'glow'], speed: 1,
  }),
};
