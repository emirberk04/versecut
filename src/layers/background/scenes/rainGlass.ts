// Yağmurlu cam — a night street seen through a wet window: out-of-focus city lights (bokeh in the
// cover's colours) behind fogged glass; static droplets slowly evaporate and re-form, a few
// drops run down in stop-and-go paths leaving trails. Every drop is a tiny inverted lens: the
// street is sampled through it (sharper and flipped). Sadness, longing, R&B, late-night songs.
// Reference spirit: the rain-on-glass shots of Wong Kar-wai / Drive-era title cards — the light
// does the emotion, the glass keeps it at a distance. Own implementation.
// Story (package 22): one rainy night. A drizzle on the pane, a downpour in the chorus, it stops in the
// bridge; the lit windows of the city go out one by one as the hours pass, and after the last
// chorus the pane dries and the light comes up behind it. A hero word is warm breath on the glass:
// the fog clears round it, and drops run down from its letters.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x droplet density, y running speed, z city-light density, w lens strength
// u_b: x light drift, y street height, z/w seeds
vec3 bokehLayer(vec2 p, float scale, float seed, float sharp) {
  vec2 g = p * scale + vec2(seed * 13.0 + u_travel * 0.015 * u_b.x, seed * 7.0);
  vec2 id = floor(g);
  vec3 acc = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = id + vec2(float(x), float(y));
      vec2 h = hash22(c + seed);
      // windows: more of them awake in the chorus, fewer as the night goes on
      float awake = smoothstep(0.0, 0.05, u_a.z * (0.75 + 0.45 * TIDE) * (1.12 - 0.5 * AGE) - h.x);
      if (awake <= 0.0) continue;
      vec2 pos = c + 0.15 + 0.7 * hash22(c * 1.7 + 3.1 + seed);
      float r = 0.2 + 0.22 * h.y;
      float d = length(g - pos);
      float disc = smoothstep(r, r * sharp, d);
      float rim = smoothstep(r * 0.6, r, d) * disc * 0.4;
      float tone = hash12(c * 2.3 + seed);
      vec3 lab = tone < 0.55 ? u_accentLab : (tone < 0.8 ? u_glowLab : u_midLab);
      lab.x *= 0.62;
      float flick = 0.88 + 0.12 * sin(u_time * (0.4 + h.y * 1.7) + h.x * 21.0);
      acc += oklabToLinear(lab) * (disc * 0.5 + rim) * flick * awake;
    }
  }
  return acc;
}

vec3 street(vec2 p, float sharp) {
  float low = smoothstep(u_b.y + 0.55, u_b.y - 0.3, p.y);
  vec3 col = oklabToLinear(mix(u_deepLab, u_midLab, clamp(0.25 + 0.5 * low, 0.0, 1.0)));
  col += bokehLayer(p, 3.0, 0.0, sharp) * (0.2 + 0.8 * low) * 0.55;
  col += bokehLayer(p, 5.2, 1.7, sharp) * (0.15 + 0.85 * low) * 0.3;
  col += oklabToLinear(vec3(ceilLab().x, u_accentLab.yz)) * TURN * 0.55 * smoothstep(0.35, -0.55, p.y);
  return col * (1.0 + 0.12 * u_bass);
}

// drops on the glass: xy = lens offset, z = inside a drop (0..1), w = rim (0..1)
vec4 drops(vec2 p) {
  vec4 o = vec4(0.0);
  // static droplets that slowly evaporate and re-form: two staggered grids so no rows show
  for (int k = 0; k < 2; k++) {
    float S = k == 0 ? 23.0 : 37.0;
    vec2 g = p * S + (k == 0 ? vec2(0.0) : vec2(0.37, 0.61));
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    vec2 h = hash22(id + u_b.zw * 50.0 + float(k) * 7.1);
    float life = fract(u_time * 0.04 * (0.5 + h.y) + h.x);
    float r = (0.1 + 0.22 * h.y) * smoothstep(1.0, 0.75, life) * smoothstep(0.0, 0.08, life) * step(h.x, u_a.x * 0.55);
    vec2 dp = f - (hash22(id * 1.3 + 2.0 + float(k)) - 0.5) * 0.7;
    dp.y *= 1.0 + 0.25 * h.y;
    float dl = length(dp);
    if (r > 0.0 && dl < r) {
      vec2 n = dp / r;
      o = vec4(-n * r / S, 1.0, pow(length(n), 6.0));
    }
  }
  // running drops, one per column
  float CW = 9.0;
  float colId = floor(p.x * CW);
  vec2 ch = hash22(vec2(colId, 7.0) + u_b.zw * 30.0);
  if (ch.x < u_a.x * 0.8) {
    float sp = (0.05 + 0.08 * ch.y) * u_a.y;
    float tt = u_time * sp + 0.025 * sin(u_time * sp * 11.0 + ch.x * 30.0);
    float y = 0.7 - fract(tt + ch.x) * 1.6;
    float x = fract(p.x * CW) - 0.5 + 0.1 * sin(p.y * 13.0 + ch.y * 20.0);
    vec2 q = vec2(x / CW, (p.y - y) * 0.8);
    float R = 0.02 + 0.01 * ch.y;
    float l = length(q);
    if (l < R) {
      vec2 n = q / R;
      o = vec4(-n * R * 1.3, 1.0, pow(length(n), 5.0));
    }
    // trail of tiny droplets above the running drop
    float above = p.y - y;
    if (above > R && above < 0.32) {
      float ty = above * 38.0;
      float ti = floor(ty);
      float th = hash12(vec2(colId, ti) + 0.37);
      vec2 tq = vec2(x / CW + (th - 0.5) * 0.004, (fract(ty) - 0.5) / 38.0);
      float tr = 0.0065 * step(0.45, th) * (1.0 - above / 0.32);
      float tl = length(tq);
      if (tl < tr) {
        vec2 n = tq / tr;
        o = vec4(-n * tr * 1.6, 1.0, pow(length(n), 5.0));
      }
    }
  }
  // package 22: drops that run off the hero word's letters
  vec2 s = toScreen(p);
  for (int i = 1; i < 4; i++) {
    vec4 w = u_words[i];
    if (w.w <= 0.0 || w.z > 4.5) continue;
    for (int j = 0; j < 3; j++) {
      vec2 h = hash22(vec2(float(j) * 3.7 + 1.0, floor(w.x * 40.0)));
      float age = w.z - 0.12 - 0.55 * h.y;
      if (age < 0.0) continue;
      float x0 = w.x + (h.x - 0.5) * 1.7 * u_wordHalf[i].x;
      float y0 = w.y - u_wordHalf[i].y * 0.75;
      float fall = 0.03 * age + 0.11 * age * age * (0.5 + h.y);
      vec2 q = vec2(s.x - x0 - 0.004 * sin(fall * 40.0 + h.x * 9.0), (s.y - (y0 - fall)) * 0.75);
      float R = (0.012 + 0.008 * h.x) * min(1.0, age * 5.0) * smoothstep(4.5, 3.6, w.z);
      float l = length(q);
      if (l < R) { vec2 n = q / R; o = vec4(-n * R * 1.4, 1.0, pow(length(n), 5.0)); }
      // the wet track it leaves
      float up = s.y - (y0 - fall);
      float tr = 0.0035 * (1.0 - clamp(up / max(fall, 1e-3), 0.0, 1.0));
      if (up > R && up < fall && abs(q.x) < tr) o = vec4(-q.x * 1.2, 0.0, 0.8, 0.2);
    }
  }
  return o;
}

vec3 sceneColor(vec2 p) {
  vec4 d = drops(p);
  vec2 q = p + d.xy * 14.0 * u_a.w;
  // breath: the fog melts round the word that was just sung
  float clear = clamp(max(d.z, max(wordWake(p, 0.2, 1.6), 0.75 * TURN)), 0.0, 1.0);
  float sharp = mix(0.5, 0.88, clear);
  vec3 col = street(q, sharp);
  // fogged glass: a soft veil everywhere except through the drops
  vec3 veil = oklabToLinear(vec3(u_midLab.x * 0.85, u_midLab.yz * 0.7));
  col = mix(col, veil, (0.22 + 0.1 * HUSH) * (1.0 - clear));
  col *= 1.0 + 0.35 * wordGlow(p, 0.22) + 0.3 * wordWake(p, 0.2, 1.2);
  // a drop gathers light (brighter inside), its rim darkens a little, the light it focuses
  // gathers on its lower edge, a faint specular on the upper-left
  col *= 1.0 + 0.35 * d.z * (1.0 - d.w);
  col *= 1.0 - 0.18 * d.w * d.z;
  vec2 n = normalize(-d.xy + 1e-5);
  vec3 glow = oklabToLinear(u_glowLab);
  col += glow * 0.06 * d.z * d.w * smoothstep(0.3, 0.95, dot(n, vec2(0.0, -1.0)));
  col += glow * 0.05 * d.z * d.w * smoothstep(0.5, 0.95, dot(n, vec2(-0.6, 0.8)));
  return col;
}
`;

export const rainGlassScene: SceneDef = {
  meta: { id: 'rain-glass', label: 'Yağmurlu cam', mood: 'hüzün, özlem, R&B, gece yalnızlığı', resolution: 0.5, upright: true, families: ['cinematic', 'dreamy'],
    light: (d) => [0, -0.45, 0.45 + 0.3 * d.story.turn] },
  fragment,
  params(d, v) {
    return {
      a: [
        Math.min(0.95, (0.1 + 0.95 * d.story.tide) * v.density) * (1 - d.story.turn),
        v.speed * (0.9 + 0.3 * d.energy),
        0.38 + 0.25 * v.r[0] + 0.12 * d.level,
        0.4 + 0.4 * v.warp,
      ],
      b: [0.5 + v.r[1], -0.25 + 0.3 * v.r[2], v.r[3], v.r[0]],
    };
  },
  particles: (v) => ({
    mode: 'rain', count: 650, size: [0.0012, 0.0024], opacity: 0.1, colors: ['glow', 'mid'], speed: v.speed, streak: 1, tide: [0, 1],
  }),
  motifs: (v) => ({
    mode: 'bokeh', count: 8, size: [0.1, 0.24], opacity: 0.05, colors: ['accent', 'glow'], speed: 0.5 * v.speed,
  }),
};
