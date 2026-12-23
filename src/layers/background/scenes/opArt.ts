// Op-art — dense two-tone line fields: concentric rings, a logarithmic spiral, a Whitney-style
// "rose" (spirograph rings) or Riley-like wave bands; the seed picks the family. Slow steady
// rotation / morph that pulls the eye in (mild vertigo), never flashing. Psychedelic, hypnotic,
// trance / techno, obsession; lyric motifs spin / dream / fall / mind.
// Reference spirit: Saul Bass + John Whitney's "Vertigo" spirals and Whitney's Catalog /
// Arabesque, Bridget Riley's line paintings — one idea, repeated with absolute precision.
// Lines are antialiased analytically (fwidth of the phase field, seam-safe for the spiral) and
// fade to their average tone before they get too dense to resolve, so a zoom never shimmers.
// Bass advances the phase (the field "breathes" inwards); the chorus raises the contrast a
// little. A dark, calm disc sits behind the lyric (low contrast there).
// Story (package 22): a trance. Low contrast and slow in the verse, full black and white pull in the chorus,
// almost still in the bridge; it lets go at the end. The kick pushes the rings, and every hero word
// is a stone dropped into the lines: they bend as the wave passes.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x family 0..3, y lines per screen height, z motion speed, w contrast
// u_b: x/y centre seeds, z lobes / arms, w duty (line share)
float field(vec2 q, float th, float t) {
  float r = length(q);
  float N = u_a.y;
  float fam = u_a.x;
  float k = u_b.z;
  if (fam < 0.5) {
    // concentric rings, gently pushed by a slow standing wave
    return r * N + 0.55 * sin(k * th + t * 0.7) * smoothstep(0.02, 0.5, r);
  } else if (fam < 1.5) {
    // logarithmic spiral (Vertigo): arms = k
    return log(r + 0.015) * N * 0.16 + th * k / 6.2831853 - t * 0.6;
  } else if (fam < 2.5) {
    // Whitney rose: rings whose radius is modulated by k lobes that slowly turn
    return r * N * (1.0 + 0.1 * sin(k * th - t * 0.5)) + 0.4 * sin((k + 1.0) * th + t * 0.3);
  }
  // Riley bands: horizontal lines bent by a travelling sine, amplitude growing to the edges
  return q.y * N + N * (0.035 + 0.05 * abs(q.x)) * sin(q.x * (2.0 + k * 0.6) + t * 0.5);
}

vec3 sceneColor(vec2 p) {
  float t = u_travel * 0.05 * u_a.z;
  // slow drift of the centre + steady rotation of the whole field
  vec2 c = 0.06 * vec2(sin(t * 0.21 + u_b.x * 6.28), cos(t * 0.17 + u_b.y * 6.28));
  vec2 q = rot2(p - c, t * 0.12);
  float th = atan(q.y, q.x);
  float phase = t * 0.35 + 0.22 * u_pulse - 1.1 * wordRings(p, 0.45, 0.11) - 0.4 * wordGlow(p, 0.2);
  float f = field(q, th, t) - phase;
  // width of one RT pixel in field units; the spiral's atan seam is avoided by taking the
  // smaller derivative of the field and of a copy whose seam is on the other side
  float w = fwidth(f);
  if (u_a.x < 2.5) {
    float th2 = atan(-q.y, -q.x) + 3.14159265;
    w = min(w, fwidth(field(q, th2, t) - phase));
  }
  float tw = abs(fract(f) - 0.5) * 2.0;           // 0 on the line centre … 1 between lines
  float duty = u_b.w;
  float line = 1.0 - smoothstep(duty - w, duty + w, tw);
  // too dense to resolve → its average tone (no moiré)
  line = mix(line, duty, smoothstep(0.22, 0.45, w));

  vec3 A = vec3(u_deepLab.x * 0.82, u_deepLab.yz);
  vec3 B = capL(mix(u_midLab, u_accentLab, 0.2 + 0.35 * u_warm), 1.0);
  // user (8 Dec 2026): no calm patch behind the lyric — the field stays even; the lines are
  // kept under the ceiling, which is what the lyric's contrast is measured against
  float contrast = u_a.w * (0.55 + 0.45 * smoothstep(0.0, 0.6, TIDE)) * (1.0 - 0.45 * TURN) * (1.0 + 0.12 * u_bass);
  vec3 lab = mix(A, mix(A, B, contrast), line);
  // Stage 6D, light paper: Riley's own polarity — near-black (deep-hued) lines on white stock;
  // the calm disc behind the lyric fades the lines to the paper floor
  if (u_paper > 0.0) {
    vec3 P = vec3(0.95, ceilLab().yz * 0.08 + vec2(0.003, 0.012));
    vec3 I = inkAt(u_deepLab, 0.27, 0.025);
    I = mix(I, inkAt(mix(u_midLab, u_accentLab, 0.6), 0.42, 0.08), 0.35 * u_warm);
    vec3 pl = mix(P, mix(P, I, contrast), line);
    // no box: every line is lifted to the paper floor everywhere (dark ink lyric stays ≥ 4.5)
    lab = mix(lab, vec3(max(pl.x, paperFloorL() + 0.01), pl.yz), u_paper);
  }
  // the frame edge falls off a little (keeps the eye on the centre)
  lab.x *= 0.88 + 0.12 * (1.0 - smoothstep(0.35, 1.0, length(screenPos() * vec2(0.6, 1.0)))) + 0.1 * u_paper * smoothstep(0.35, 1.0, length(screenPos() * vec2(0.6, 1.0)));
  return oklabToLinear(lab);
}
`;

export const opArtScene: SceneDef = {
  meta: { id: 'op-art', label: 'Op-art çizgiler', mood: 'psikedelik, hipnotik, trance/techno, takıntı, baş dönmesi', resolution: 0.75, rtMax: 2400, paperNative: true, families: ['neon'] },
  fragment,
  params(d, v) {
    const family = Math.floor(v.r[0] * 4) % 4;
    const lobes = family === 1 ? 2 + Math.floor(v.r[1] * 3) : 3 + Math.floor(v.r[1] * 5);
    return {
      a: [
        family,
        26 + 14 * v.r[2] * v.density,
        v.speed * (0.6 + 0.4 * d.level),
        0.62 + 0.3 * d.level,
      ],
      b: [v.r[3], v.r[1], lobes, 0.42 + 0.12 * v.r[2]],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 90, size: [0.0015, 0.0035], opacity: 0.08, colors: ['glow', 'text'], speed: 0.4 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 12, size: [0.003, 0.006], opacity: 0.18, colors: ['text', 'glow'], speed: 1,
  }),
};
