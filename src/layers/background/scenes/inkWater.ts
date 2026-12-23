// Mürekkep suda — ink opening in black water, seen very close: slow clouds with dense cores
// and thin luminous veils, threads drawn out and folded by the current, a few metallic grains
// carried along. Macro scale: one layer sharp, one out of focus in front of it.
// Reference: the "space" of Darren Aronofsky's The Fountain (2006) — not CGI but Peter Parks'
// macro photography of chemical reactions in a petri dish; the black liquid of Jonathan
// Glazer's Under the Skin. A real material filmed, not a noise field: what you see has been
// STRETCHED by a flow, which is what makes ink look like ink.
// How: no simulation state (seek-safe, nothing to pre-roll). Every pixel is traced BACK through
// a divergence-free current (the curl of a slowly changing stream function) for INK_STEPS steps
// and takes the dye that was there — the folding of that map is what draws the filaments.
// Reaction: bass feeds dye in (more of the field is inked), the section level thickens it and
// speeds the current a little; nothing happens on the beat.
// Story (package 22): ink let into water. A single thread in the first verse, the whole tank in the chorus,
// clear water in the bridge; at the end it settles. The voice itself lets the ink in: every hero
// word releases a cloud that the current draws out into threads.
import type { SceneDef } from './types';

export const INK_STEPS = 7;

const fragment = /* glsl */ `
// u_a: x flow time, y flow scale, z advection step, w dye amount (bass / level)
// u_b: x/y seeds, z grain amount, w second-ink share
// stream function: two octaves of gradient noise, drifting
float inkPsi(vec2 q, float t) {
  float s = gnoise(q * u_a.y + vec2(0.0, t * 0.21) + u_b.xy * 17.0)
          + 0.5 * gnoise(q * u_a.y * 2.13 + vec2(t * 0.17, -t * 0.11) + u_b.yx * 9.0);
  return s;
}
vec2 inkVel(vec2 q, float t) {
  const float e = 0.012;
  float a = inkPsi(q + vec2(0.0, e), t) - inkPsi(q - vec2(0.0, e), t);
  float b = inkPsi(q + vec2(e, 0.0), t) - inkPsi(q - vec2(e, 0.0), t);
  return vec2(a, -b) / (2.0 * e);
}
// dye as it was released: soft plumes with a dense heart
float inkSource(vec2 q, vec2 seed) {
  float n = gnoise(q * 1.25 + seed) + 0.55 * gnoise(q * 2.9 - seed * 1.7 + 2.3);
  return n;
}

vec3 sceneColor(vec2 p) {
  float t = u_a.x;
  vec2 q = p;
  vec2 qSoft = p;
  // backward advection; the out-of-focus layer stops early (less folding = softer)
  for (int i = 0; i < ${INK_STEPS}; i++) {
    q -= inkVel(q, t - float(i) * 0.35) * u_a.z;
    if (i == 2) qSoft = q;
  }
  float thr = 0.34 - 0.3 * u_a.w;
  float n1 = inkSource(q, u_b.xy * 31.0);
  thr += 0.06 * TURN;
  n1 += 1.15 * wordWake(q, 0.15, 1.7) + 0.3 * wordGlow(q, 0.1);
  float d1 = smoothstep(thr, thr + 0.5, n1);
  float n2 = inkSource(qSoft * 0.8 + 3.7, u_b.yx * 23.0);
  float d2 = smoothstep(thr + 0.12, thr + 0.75, n2);

  float top = topAt(p, 0.7);
  vec3 ground = vec3(max(0.012, u_deepLab.x * 0.28), u_deepLab.yz * 0.5);
  vec3 inkA = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.15), top * 0.98, 0.06);
  vec3 inkB = inkAt(u_glowLab, top * 0.9, 0.04);
  vec3 core = vec3(mix(u_midLab.x, top, 0.25), u_midLab.yz * 1.1);
  // thin ink is luminous (light passes through a veil), a dense heart turns dark and saturated
  float veil = d1 * (1.0 - 0.62 * d1) * 2.4;
  vec3 lab = mix(ground, inkA, clamp(veil, 0.0, 1.0));
  lab = mix(lab, core, smoothstep(0.55, 1.0, d1) * 0.8);
  // the near, soft layer: a paler second ink over it
  float veil2 = d2 * (1.0 - 0.5 * d2) * 1.6 * u_b.w;
  lab = mix(lab, inkB, clamp(veil2, 0.0, 1.0) * 0.55);
  // behind the words the water is clear
  float kout = mix(1.0, 0.5 + 0.5 * textKeepOut(p, 0.02, 0.2), u_text);
  lab = mix(ground, lab, kout);

  // metallic grains, carried by the same current (positions live in dye space)
  vec2 gq = q * 34.0;
  vec2 gi = floor(gq);
  vec2 gh = hash22(gi + u_b.xy * 5.0);
  float gd = length(fract(gq) - 0.5 - (gh - 0.5) * 0.6);
  float grain = (1.0 - smoothstep(0.03, 0.09, gd)) * step(0.86, gh.x) * (0.5 + 0.5 * sin(t * 1.3 + gh.y * 40.0));
  vec3 col = oklabToLinear(lab);
  col += oklabToLinear(vec3(min(0.92, top + 0.2), u_glowLab.yz * 0.6)) * grain * u_b.z * d1 * textKeepOut(p, 0.03, 0.1);
  return col;
}
`;

export const inkWaterScene: SceneDef = {
  meta: {
    id: 'ink-water', label: 'Mürekkep suda', mood: 'ambient, R&B, trip-hop, yavaş elektronik; rüya, su, uzay, makro', resolution: 0.55,
    fog: 0.45, families: ['dreamy', 'cinematic'],
  },
  fragment,
  params(d, v) {
    return {
      a: [d.travel * 0.11 * v.speed, 1.15 * v.warp, 0.055 + 0.012 * d.level, Math.min(1, 0.05 + 0.85 * d.story.tide + 0.25 * d.bass)],
      b: [v.r[0], v.r[1], 0.5 + 0.5 * d.treble, 0.5 + 0.5 * v.r[2]],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 90, size: [0.0012, 0.003], opacity: 0.1, colors: ['glow', 'accent'], speed: 0.25 * v.speed,
  }),
  motifs: (v) => ({
    mode: 'twinkle', count: 6, size: [0.0015, 0.003], opacity: 0.08, colors: ['glow', 'accent'], speed: 0.4 * v.speed,
  }),
};
