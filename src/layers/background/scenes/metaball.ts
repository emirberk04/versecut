// Görsel müzik (metaball) — the kinetic family's scene (Stage 6). Flat discs of the cover's
// inks hop on the beat, squash when they land, stretch in flight, and FUSE like drops of ink
// when they pass close (metaballs), on one flat ground. Bright pop, k-pop, latin, kids, funk:
// joyful, bouncy, major songs.
// Reference spirit: Oskar Fischinger's visual music (An Optical Poem 1938, Allegretto 1936) and
// Norman McLaren's Begone Dull Care — shapes that dance to the music, flat colour, no texture
// pretending to be 3D; the bounce follows Disney's squash-and-stretch principle, not a preset.
// Motion: a pure function of the beat clock (or of song time without a locked grid). Each disc
// hops every beat in the chorus, every second beat elsewhere (alternating discs, so the frame
// keeps a groove instead of moving all at once). The arrangement is re-dealt with a HARD cut
// every 4 bars (chorus) / 8 bars (elsewhere), the ink plates swap at the verse ↔ chorus cut.
// Discs never enter the lyric's box (centres slide out of it, coverage is cut by the keep-out).
// Story (package 22): a dance floor. Three discs at first, seven in the chorus; in the bridge they lie still
// on the floor, at the end they flow together into one. A hero word lands among them and they jump
// aside.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x beat clock, y hop height (screen heights), z bass swell 0..1, w layout state (integer)
// u_b: x/y layout seeds, z beats per hop (1 / 2), w ink plate shift (0 / 1)
const int MB_N = 7;

// disc i: centre xy, radius z, squash w (−1 landing … 0 … +1 stretched in flight)
vec4 mbDisc(float i, vec2 halfS) {
  vec2 h = hash22(vec2(i * 3.17 + u_b.x * 41.0, u_a.w * 1.93 + u_b.y * 23.0));
  vec2 h2 = hash22(vec2(u_a.w * 7.31 + i, i * 11.7 + u_b.x * 5.0));
  // home: around a ring that leaves the centre band to the lyric
  float a = (i + 0.35 * h.x) / float(MB_N) * 6.2831853 + u_b.y * 6.2831853;
  vec2 home = vec2(cos(a) * halfS.x * (0.55 + 0.3 * h.y), sin(a) * (0.26 + 0.12 * h2.x));
  home = mix(home, vec2(home.x * 0.9, -0.4), HUSH);
  home *= 1.0 - 0.72 * TURN;
  float come = i < 2.5 ? 1.0 : smoothstep(0.08 * (i - 3.0), 0.08 * (i - 3.0) + 0.14, TIDE + 0.4 * TURN);
  float r = (0.05 + 0.055 * h2.y) * max(come, 0.02) * (1.0 + 0.12 * u_a.z);
  // hop: every u_b.z beats, alternating discs half a period apart
  float every = u_b.z;
  float t = u_a.x / every + (every > 1.5 ? 0.5 * mod(i, 2.0) : 0.0) + 0.13 * h.x * step(every, 1.5);
  float f = fract(t);
  float air = 4.0 * f * (1.0 - f);
  float hop = u_a.y * (0.7 + 0.6 * h2.x) * (1.0 - HUSH);
  vec2 c = home + vec2(0.025 * sin(floor(t) * 2.4 + i) * air, hop * air);
  c = pushOutOfText(c, vec2(r * 1.25, r * 1.25 + hop), 0.05);
  c += normalize(c + 1e-4) * 0.045 * wordHit() * (0.6 + 0.8 * h.y);
  // contact squash near f = 0 / 1, stretch at speed in between
  float contact = max(smoothstep(0.14, 0.0, f), smoothstep(0.88, 1.0, f));
  float squash = -contact + 0.6 * abs(1.0 - 2.0 * f) * (1.0 - contact);
  return vec4(c, r, squash * min(1.0, hop / 0.05));
}

vec3 sceneColor(vec2 p) {
  vec2 halfS = u_halfSize / 1.08;
  vec3 ground = capL(vec3(mix(u_deepLab.x, u_midLab.x, 0.7), u_midLab.yz * 1.1), 0.9);
  ground.x = groundFor(max(ground.x, min(0.26, ceilLab().x * 0.85)), 0.14, 0.98);
  vec3 inks[3];
  inks[0] = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.2), clamp(max(u_accentLab.x, ground.x + 0.14), 0.0, ceilLab().x * 1.02), 0.08);
  inks[1] = inkAt(vec3(u_glowLab.x, u_glowLab.yz * 1.15), clamp(max(u_glowLab.x, ground.x + 0.2), 0.0, ceilLab().x * 1.05), 0.06);
  inks[2] = inkAt(vec3(u_deepLab.x, u_deepLab.yz * 1.2), max(0.03, ground.x - 0.16), 0.05);
  if (hueDist(inks[0], ground) < 0.4) inks[0].yz = hueRot(inks[0].yz, 0.9);
  if (hueDist(inks[1], inks[0]) < 0.35) inks[1].yz = hueRot(inks[1].yz, -0.8);
  // Stage 6D, light paper: Fischinger / McLaren on white — full-strength cover inks and one
  // near-black, real (darker) shadows; not the dark frame inverted
  if (u_paper > 0.0) {
    vec3 pg = vec3(0.945, ceilLab().yz * 0.1 + vec2(0.004, 0.016));
    vec3 p0 = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.3), 0.64, 0.13);
    vec3 p1 = inkAt(vec3(u_glowLab.x, u_glowLab.yz * 1.25), 0.78, 0.1);
    vec3 p2 = inkAt(u_deepLab, 0.27, 0.03);
    if (hueDist(p1, p0) < 0.35) p1.yz = hueRot(p1.yz, -0.8);
    ground = mix(ground, pg, u_paper);
    inks[0] = mix(inks[0], p0, u_paper);
    inks[1] = mix(inks[1], p1, u_paper);
    inks[2] = mix(inks[2], p2, u_paper);
  }

  float field = 0.0;
  float bestK = 0.0;
  float ink = 0.0;
  float shadowF = 0.0;
  for (int ii = 0; ii < MB_N; ii++) {
    float i = float(ii);
    vec4 d = mbDisc(i, halfS);
    vec2 sc = vec2(1.0 + 0.22 * max(0.0, -d.w) - 0.1 * max(0.0, d.w), 1.0 - 0.26 * max(0.0, -d.w) + 0.16 * max(0.0, d.w));
    vec2 q = (p - d.xy) / sc;
    float k = d.z * d.z / max(dot(q, q), 1e-6);
    field += k;
    vec2 qs = (p - d.xy - vec2(0.006, -0.01)) / sc;
    shadowF += d.z * d.z / max(dot(qs, qs), 1e-6);
    if (k > bestK) { bestK = k; ink = mod(i + u_b.w, 3.0); }
  }
  // metaball iso-line at 1, antialiased on the field's own gradient
  // clamp the field before differentiating: it is singular at each centre (r² / 0), where an
  // unclamped fwidth would punch an antialiasing hole into the disc
  float fc = min(field, 3.0);
  float e = fc - 1.0;
  float w = clamp(fwidth(fc), 1e-4, 0.25);
  float keep = textKeepOut(p, 0.03, 0.05);
  float cov = smoothstep(-w, w, e) * keep;
  float sh = smoothstep(-0.5, 0.4, shadowF - 1.0) * (1.0 - cov) * keep;
  vec3 col = ink < 0.5 ? inks[0] : (ink < 1.5 ? inks[1] : inks[2]);
  // a faint darker rim where the drop thins (rubbery, still flat)
  col.x *= 0.93 + 0.07 * smoothstep(0.0, 0.8, e);

  vec3 lab = ground;
  lab.x *= 0.93 + 0.07 * (1.0 - smoothstep(0.25, 1.1, length(screenPos() * vec2(0.6, 1.0))));
  lab.x *= 1.0 - (0.22 - 0.1 * u_paper) * sh;
  lab = mix(lab, col, cov);
  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  // print grain, re-seeded on twos (12 fps)
  lab.x += (hash12(floor(p * 420.0) + stepTime() * 37.0) - 0.5) * 0.012;
  return oklabToLinear(lab);
}
`;

/** beats per layout state: 4 bars in the chorus, 8 elsewhere */
export const METABALL_STATE_BEATS = { chorus: 16, other: 32 } as const;

export const metaballScene: SceneDef = {
  meta: {
    id: 'metaball', label: 'Görsel müzik (metaball)', mood: 'neşeli pop, k-pop, latin, çocuk, funk, zıplayan, majör',
    resolution: 0.5, rtMax: 1800, fog: 0.3, paperNative: true, families: ['kinetic'], cut: { key: (p) => p.a[3] * 2 + p.b[3], delta: 0.1 } },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    const chorus = d.level > 0.75;
    // without a grid: pseudo beats at ~120 BPM (the hop still reads as a groove)
    const clock = locked ? d.beat : d.time * 2;
    const every = chorus ? 1 : 2;
    const state = Math.floor(clock / (chorus ? METABALL_STATE_BEATS.chorus : METABALL_STATE_BEATS.other));
    const hop = Math.min(0.12, (0.035 + 0.06 * d.level) * (0.7 + 0.6 * d.energy) * (1 - 0.6 * d.calm));
    return {
      a: [clock, hop, d.bass, state],
      b: [v.r[0], v.r[1], every, d.warm > 0.5 ? 1 : 0],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 50, size: [0.0015, 0.0035], opacity: 0.07, colors: ['glow', 'text'], speed: 0.4 * v.speed,
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 3, size: [0.07, 0.12], opacity: 0.025, colors: ['accent', 'glow'], speed: 0.3 * v.speed,
  }),
};
