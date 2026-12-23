// Tutulma — one sky for the whole song: the moon creeps across the sun. In the verse a thin blade
// of sun is left; as the chorus starts the last bead goes out (the diamond ring) and the corona
// stands around a black disc, streamers drawn out along the sun's equator. After the chorus the
// moon moves on and the blade comes back. The lyric sits on the black disc.
// Reference: totality as it is really photographed — Miloslav Druckmüller's composite plates of
// the corona (fine radial plumes at the poles, long helmet streamers at the equator, a few
// prominences on the limb) — and the alignment that opens Kubrick's 2001. The idea comes from
// Motive's ECLIPSE show (docs/genisletme-motive.md M12): a hit staged as light CLOSING, then
// opening — Chion's few, strong sync points — instead of one more white flash.
// Choreography is the section drive itself (warm 0 → 1 over the chorus entry, anticipation and
// payoff already move the level), so it is seek-safe and needs no state; which side the moon
// comes from follows the plan (it crosses, it does not bounce back: ./EclipseLive).
// Reaction: bass breathes the inner corona, nothing beats. The bead is a small point of light,
// not a full-frame flash.
// Behind the lyric every light stays under the ceiling; the disc itself is the calm ground.
// Story (package 22): one eclipse. The blade thins as the song goes on, totality is the chorus; after the last
// one the moon leaves and the whole sun stands there. A hero word blows the corona outwards.
import type { SceneDef, SceneLive, SceneLiveInput } from './types';

/** disc radius, screen heights */
export const ECLIPSE_R = [0.3, 0.37] as const;

const fragment = /* glsl */ `
// u_a: x/y disc centre, z disc radius, w warm (0 blade … 1 totality)
// u_b: x/y seeds, z corona strength, w corona axis (rad)
// u_live: 0 side the moon stands on (−1 / +1)
vec3 sceneColor(vec2 p) {
  float top = topAt(p, 0.93);
  float R = u_a.z;
  vec2 c = u_a.xy + followView(0.7);
  vec2 q = p - c;
  float r = length(q) / R;
  float tot = smoothstep(0.0, 1.0, u_a.w);
  // the moon: a touch larger than the sun; off centre along a shallow path while partial
  float side = u_live[0] < 0.0 ? -1.0 : 1.0;
  vec2 path = normalize(vec2(side, 0.34 * side));
  float off = (1.0 - tot) * mix(0.26, 0.13, smoothstep(0.0, 0.5, AGE)) + 1.7 * TURN;
  vec2 qm = q / R - path * off;
  float dm = length(qm) - 1.018;
  float px = max(fwidth(p.x), 1e-4) / R;
  float moon = 1.0 - smoothstep(-px, px, dm);

  // sky: the cover's deep, darker in totality, a thin all-round dusk low down
  float dusk = smoothstep(0.12, -0.55, p.y + 0.03 * gnoise(vec2(p.x * 1.2, 3.0)));
  vec3 skyLab = vec3(mix(max(0.07, u_deepLab.x * 0.75), max(0.03, u_deepLab.x * 0.35), tot), u_deepLab.yz * mix(1.1, 0.8, tot));
  vec3 duskLab = vec3(min(ceilLab().x * 0.8, u_accentLab.x * 0.62), u_accentLab.yz * 0.85);
  vec3 lab = mix(skyLab, duskLab, dusk * dusk * mix(0.45, 0.75, tot));

  // corona, polar: streamers follow the magnetic field — they fan out from the poles and are
  // swept towards the equator further out
  float ax = u_b.w;
  vec2 m = rot2(q / R, -ax);
  float th = atan(m.y, m.x);
  float rr = max(r, 1.0);
  float bend = sin(2.0 * th) * 0.22 * (1.0 - 1.0 / rr);
  float ang = th - bend;
  vec2 dir = vec2(cos(ang), sin(ang));
  float eq = dir.x * dir.x;
  float drift = u_time * 0.012;
  // streamers of three widths, constant along a ray (noise on the circle: no seam)
  float s1 = gnoise(dir * 2.3 + u_b.xy * 13.0 + drift);
  float s2 = gnoise(dir * 6.5 + u_b.yx * 9.0 - drift * 1.4);
  float s3 = gnoise(dir * 24.0 + vec2(rr * 0.35, 0.0) + u_b.xy * 5.0);
  float s4 = gnoise(dir * 70.0 + vec2(0.0, rr * 0.6));
  float reach = 0.62 + 1.15 * eq * (0.65 + 0.9 * s1) + 0.35 * s2;   // how far this ray carries
  float gust = wordHit();
  float x = (rr - 1.0) / max(0.18, reach * (0.75 + 0.3 * TIDE + 0.45 * gust));
  float fall = exp(-x * 2.5) * 0.75 + 0.55 * exp(-(rr - 1.0) * 13.0);
  float fil = 1.0 + (0.55 * s3 + 0.4 * s4) * smoothstep(0.02, 0.5, rr - 1.0) + 0.45 * s2;
  float cor = clamp(fall * fil, 0.0, 1.0);
  float outside = smoothstep(-px, px * 2.0, dm);
  cor *= outside * u_b.z * mix(0.1 + 0.25 * gust, 1.0, tot * tot);
  vec3 corLab = vec3(mix(skyLab.x, top, pow(cor, 0.72)), u_glowLab.yz * 0.38);
  lab = mix(lab, corLab, smoothstep(0.0, 0.35, cor));

  // prominences: two or three small flames of the accent on the limb, only in totality
  float pa = gnoise(dir * 4.1 + u_b.yx * 21.0);
  float prom = smoothstep(0.3, 0.5, pa) * smoothstep(0.055 * (0.5 + pa), 0.0, abs(dm - 0.012)) * tot;
  prom *= 0.6 + 0.4 * gnoise(vec2(dm * 60.0, th * 30.0 + u_time * 0.1));
  lab = mix(lab, inkAt(u_accentLab, min(top, 0.7), 0.14), clamp(prom, 0.0, 1.0) * outside);

  // the sun that is left: a blade, hot in the middle, limb-darkened at its edge
  float sun = 1.0 - smoothstep(1.0 - px, 1.0 + px, r);
  float blade = sun * outside;
  vec3 sunLab = vec3(top * (0.94 + 0.06 * smoothstep(1.0, 0.8, r)), mix(u_glowLab.yz, u_accentLab.yz, 0.35) * 0.55);
  lab = mix(lab, sunLab, blade);
  // its light in the thin air round it
  float bladeSide = max(0.0, dot(normalize(q + 1e-5), -path));
  float aura = exp(-max(r - 1.0, 0.0) * 5.5) * pow(bladeSide, 1.5) * (1.0 - tot) * outside;
  lab = mix(lab, vec3(min(top, 0.75), mix(u_glowLab.yz, u_accentLab.yz, 0.5) * 0.8), aura * 0.6 * (1.0 - blade));

  // the bead: the last point of sun just before (and first after) totality
  float bead = smoothstep(0.7, 0.93, u_a.w) * (1.0 - smoothstep(0.965, 1.0, u_a.w));
  vec2 bq = q / R + path * 1.005;
  float bd = length(bq);
  float star = exp(-bd * bd * 180.0) + 0.35 * exp(-bd * 9.0) + 0.3 * exp(-abs(bq.y) * 90.0) * exp(-abs(bq.x) * 3.0);
  lab = mix(lab, vec3(top, u_glowLab.yz * 0.25), clamp(star * bead, 0.0, 1.0) * mix(outside, 1.0, 0.6));

  // the moon: black, with the faintest earthshine so it is a body, not a hole
  float relief = 0.5 + 0.5 * fbm3(qm * 2.2 + u_b.xy * 7.0);
  vec3 moonLab = vec3(0.022 + 0.028 * relief * tot, u_deepLab.yz * 0.3);
  lab = mix(lab, moonLab, moon * (1.0 - 0.9 * clamp(star * bead, 0.0, 1.0)));

  // a few stars, only when it is dark enough
  vec2 sg = p * 26.0;
  vec2 si = floor(sg);
  vec2 sh = hash22(si + u_b.xy * 17.0);
  float sd = length(fract(sg) - 0.5 - (sh - 0.5) * 0.7);
  float st = (1.0 - smoothstep(0.02, 0.05 + 0.03 * sh.y, sd)) * step(0.82, sh.x) * tot * smoothstep(1.5, 2.1, r) * (1.0 - dusk);
  lab.x = max(lab.x, st * 0.62 * top * (0.7 + 0.3 * sin(u_time * (0.7 + sh.y) + sh.x * 40.0)));
  return oklabToLinear(lab);
}
`;

/** Which side the moon is on: it crosses the sun during each chorus, so it leaves on the far side. */
export class EclipseLive implements SceneLive {
  update(input: Pick<SceneLiveInput, 'frame' | 'plan' | 'seed'>, out: Float32Array): void {
    out[0] = eclipseSide(input.plan, input.frame.time, input.seed);
  }

  dispose(): void { /* nothing owned */ }
}

/** Pure: the sign flips at the middle of every chorus block (hidden: the moon is centred then). */
export function eclipseSide(plan: SceneLiveInput['plan'], time: number, seed: number): number {
  let side = seed % 2 === 0 ? 1 : -1;
  if (!plan) return side;
  let block = -1;
  let start = 0;
  let end = 0;
  const close = () => { if (block >= 0 && time > (start + end) / 2) side = -side; };
  for (const pl of plan.lines) {
    if (pl.section !== 'chorus') continue;
    const l = plan.lyrics.lines[pl.lineIndex];
    if (!l) continue;
    if (pl.blockIndex !== block) { close(); block = pl.blockIndex; start = l.start; }
    end = l.end;
  }
  close();
  return side;
}

export const eclipseTotalityScene: SceneDef = {
  meta: {
    id: 'eclipse-totality', label: 'Tutulma', mood: 'dramatik, görkemli, karanlık; sinematik pop, alternatif, trap balad', resolution: 0.6, rtMax: 2000, fog: 0.15,
    upright: true, families: ['cinematic', 'neon'],
    light: (d, p) => [p.a[0], p.a[1], 0.4 + 0.4 * d.warm],
  },
  fragment,
  params(d, v) {
    // the disc stands behind the section's lyric (a little off it, towards the middle)
    const half = d.aspect * 0.5;
    const R = ECLIPSE_R[0] + (ECLIPSE_R[1] - ECLIPSE_R[0]) * v.r[0];
    const cx = Math.max(-half * 0.5, Math.min(half * 0.5, d.textBoxSection[0] * 0.8));
    const cy = Math.max(-0.04, Math.min(0.09, d.textBoxSection[1] * 0.6 + 0.03));
    return {
      a: [cx, cy, R, d.warm],
      b: [v.r[1], v.r[2], 0.62 + 0.38 * d.level + 0.06 * d.bass, (v.r[3] - 0.5) * 0.9],
    };
  },
  particles: () => ({
    mode: 'dust', count: 16, size: [0.001, 0.002], opacity: 0.04, colors: ['glow', 'text'], speed: 0.2,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 4, size: [0.0015, 0.003], opacity: 0.08, colors: ['text', 'glow'], speed: 0.4,
  }),
  live: () => new EclipseLive(),
};
