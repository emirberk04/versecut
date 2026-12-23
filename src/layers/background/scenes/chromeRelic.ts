// Krom nesne — one polished object in an empty studio, turning very slowly; the album cover is
// the room it reflects. You never see the cover, only its colours and shapes running over the
// metal. At a section change the camera has simply moved: another side of the same thing.
// Reference: the object world of Ces XC (creative director of Motive's 10 MG, RANDEVU, EXORCIST
// films: chrome, glass, daylight, "still but uneasy" — docs/genisletme-motive.md M5), Jeff
// Koons' polished steel, and how a product photographer lights metal: chrome has no colour of
// its own, it is only its surroundings, so it needs a big soft light AND black flags beside it.
// How: a signed-distance object (ring, liquid drops, four-armed star — one per song), traced once;
// the reflected ray looks up a small studio: softbox, strip light, black flag, floor, horizon, and
// the cover (or the palette without artwork) on the walls between them.
// Reaction: the turn runs on song time; the section cuts to another angle (hard, reported);
// bass swells the strip light a little. No beat.
// It stands clear of the lyric (beside it, or above / below a wide line, cropped by the frame).
// Paper (native): pale seamless paper, darker metal, the same soft contact shadow.
// Story (package 22): a photo shoot. Only the strip light in the verse, the big softbox comes up in the
// chorus and goes off in the bridge. The words are in the room with the object: the one being sung
// is a lamp that runs over the metal.
import type { SceneDef, SceneLive, SceneLiveInput } from './types';

export const RELIC_FORMS = 3;

const fragment = /* glsl */ `
// u_a: x/y object centre, z object scale (screen heights per unit), w form
// u_b: x turn (rad), y tilt (rad), z strip light, w studio seed
// u_live: 0 = 1 with a cover bound as u_dyn
float rcone(vec3 p, vec3 b, float r1, float r2) {
  float h = clamp(dot(p, b) / dot(b, b), 0.0, 1.0);
  return length(p - b * h) - mix(r1, r2, h * h * (3.0 - 2.0 * h));
}
float relicMap(vec3 q) {
  if (u_a.w < 0.5) {
    // a heavy band closed on itself with one twist
    float a = atan(q.z, q.x);
    vec2 k = rot2(vec2(length(q.xz) - 0.66, q.y), a * 0.5 + 0.6);
    vec2 d = abs(k) - vec2(0.24, 0.05);
    return (length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.055) * 0.82;
  }
  if (u_a.w < 1.5) {
    // three drops about to become one
    float d = length(q - vec3(-0.34, -0.1, 0.05)) - 0.46;
    d = smin(d, length(q - vec3(0.42, 0.16, -0.08)) - 0.36, 0.22);
    d = smin(d, length(q - vec3(0.16, -0.52, 0.2)) - 0.23, 0.2);
    return d;
  }
  // a star of four drawn-out arms, melted at the heart
  float d = rcone(q, vec3(0.0, 1.06, 0.0), 0.27, 0.014);
  d = smin(d, rcone(q, vec3(0.0, -1.06, 0.0), 0.27, 0.014), 0.16);
  d = smin(d, rcone(q, vec3(0.86, 0.0, 0.0), 0.27, 0.014), 0.16);
  d = smin(d, rcone(q, vec3(-0.86, 0.0, 0.0), 0.27, 0.014), 0.16);
  d = smin(d, rcone(q, vec3(0.0, 0.0, 0.4), 0.27, 0.05), 0.16);
  return smin(d, rcone(q, vec3(0.0, 0.0, -0.4), 0.27, 0.05), 0.16);
}
// the room in direction r: linear colour (1 = the softbox)
vec3 relicRoom(vec3 r) {
  vec3 wall;
  if (u_live[0] > 0.5) {
    vec2 uv = vec2(atan(r.x, r.z) * 0.31831 , r.y * 0.62) * 0.5 + 0.5;
    wall = texture2D(u_dyn, abs(fract(uv * 0.5) * 2.0 - 1.0), 2.5).rgb * 0.85;
    // a room painted with the cover is still a room: some of its light is everywhere
    wall = mix(wall, oklabToLinear(vec3(0.45, u_midLab.yz)), 0.2);
  } else {
    float k = 0.5 + 0.5 * sin(r.x * 2.6 + r.y * 1.3 + u_b.w * 6.0);
    wall = oklabToLinear(mix(vec3(0.35, u_deepLab.yz * 1.6), vec3(0.62, u_accentLab.yz), k));
  }
  // the floor and the dark line where it meets the wall: what makes metal read as metal
  vec3 flr = oklabToLinear(vec3(0.52, u_midLab.yz * 0.8)) * (0.55 + 0.75 * smoothstep(0.0, -1.0, r.y));
  vec3 c = mix(wall * (0.75 + 0.9 * smoothstep(0.0, 0.7, r.y)), flr, smoothstep(0.03, -0.03, r.y));
  c *= 1.0 - 0.88 * exp(-pow((r.y - 0.015) / 0.075, 2.0));
  // black flag on one side
  c *= 1.0 - 0.85 * smoothstep(0.5, 0.72, r.x) * smoothstep(0.98, 0.9, r.x);
  // softbox overhead, strip light on the other side
  float box = smoothstep(0.3, 0.42, r.y) * smoothstep(0.99, 0.94, r.y) * smoothstep(0.7, 0.56, abs(r.x + 0.1));
  float strip = smoothstep(0.12, 0.08, abs(r.x + 0.74 - 0.12 * r.y)) * smoothstep(-0.35, -0.2, r.y) * smoothstep(0.9, 0.7, r.y);
  c = mix(c, vec3(1.05), box * (0.3 + 0.7 * smoothstep(0.05, 0.6, TIDE)) * (1.0 - 0.6 * HUSH));
  return mix(c, vec3(0.95), strip * u_b.z);
}

vec3 sceneColor(vec2 p) {
  float pxw = max(fwidth(p.x), fwidth(p.y)) / u_a.z;
  float cl = ceilLab().x;
  // seamless paper: one tone, a soft bend where wall becomes floor, light from the upper left
  float gTop = clamp(mix(u_deepLab.x, u_midLab.x, 0.75), 0.2, cl * 0.95);
  float bend = smoothstep(0.1, -0.5, p.y);
  float lightK = exp(-dot(p - vec2(-0.35, 0.3), p - vec2(-0.35, 0.3)) * 0.9);
  vec3 ground = vec3(gTop * (0.74 + 0.2 * lightK + 0.12 * bend), mix(u_midLab.yz, u_deepLab.yz, 0.25));
  ground = mix(ground, vec3(0.9 + 0.045 * lightK - 0.03 * bend, u_midLab.yz * 0.16 + vec2(0.002, 0.01)), u_paper);

  vec2 c = u_a.xy + followView(0.92);
  float S = u_a.z;
  vec2 w = (p - c) / S;
  // a following camera can bring the words right over it: then the WHOLE object steps back into
  // the ground (never a cut-out), and returns when they have passed
  float here = mix(0.22, 1.0, smoothstep(-0.25, 0.35, textBoxSdf(c, 0.0) / S));
  here = mix(1.0, here, u_text);
  // contact shadow: the thing nearly touches the floor
  vec2 sh = (w - vec2(0.22, -1.2)) / vec2(1.25, 0.2);
  ground.x *= 1.0 - 0.5 * here * exp(-dot(sh, sh) * 1.3);
  vec2 sh2 = (w - vec2(0.1, -1.16)) / vec2(0.55, 0.07);
  ground.x *= 1.0 - 0.35 * here * exp(-dot(sh2, sh2));
  vec3 col = oklabToLinear(vec3(min(ground.x, mix(cl, 1.0, u_paper)), ground.yz));
  if (u_paper > 0.0) col = mix(col, oklabToLinear(paperGuard(ground, p)), u_paper);
  if (dot(w, w) > 1.75) return col;

  float ca = cos(u_b.x), sa = sin(u_b.x);
  float cb = cos(u_b.y), sb = sin(u_b.y);
  mat2 ry = mat2(ca, sa, -sa, ca);
  mat2 rx = mat2(cb, sb, -sb, cb);
  vec3 ro = vec3(w, 2.4);
  vec3 rd = normalize(vec3(w * 0.12, -1.0));
  float t = 0.9;
  float near = 1e3;
  float hit = 0.0;
  vec3 q = vec3(0.0);
  vec3 qn = vec3(0.0);   // closest pass: what a half-covered edge pixel shows
  for (int i = 0; i < 56; i++) {
    q = ro + rd * t;
    q.yz = rx * q.yz;
    q.xz = ry * q.xz;
    float d = relicMap(q);
    if (d < near) { near = d; qn = q; }
    if (d < 0.0015) { hit = 1.0; break; }
    t += d * 0.92;
    if (t > 4.2) break;
  }
  float cov = max(hit, 1.0 - smoothstep(0.0, 1.6 * pxw, near));
  if (cov <= 0.0) return col;
  if (hit < 0.5) q = qn;
  vec2 e = vec2(0.004, 0.0);
  float d0 = relicMap(q);
  vec3 n = normalize(vec3(relicMap(q + e.xyy), relicMap(q + e.yxy), relicMap(q + e.yyx)) - d0 + 1e-6);
  n.xz = n.xz * ry;
  n.yz = n.yz * rx;
  vec3 r = reflect(rd, n);
  vec3 m = relicRoom(r);
  // the word being sung is a lamp in front of it
  vec3 toWord = normalize(vec3((wordAt(0) - c) / S, 1.1));
  float lamp = max(0.0, dot(r, toWord));
  m += oklabToLinear(vec3(0.9, u_glowLab.yz)) * u_words[0].w * (0.9 * pow(lamp, 26.0) + 0.16 * pow(lamp, 4.0));
  // the hand-polished skin: the reflection is not perfect glass
  float fres = pow(1.0 - max(0.0, n.z), 4.0);
  m = mix(m * 0.94, m * 1.1 + 0.05, fres);
  // it stands on the paper: its own shade from below
  m *= 0.72 + 0.28 * smoothstep(-1.0, 0.2, n.y);
  vec3 mLab = linearToOklab(m);
  mLab.yz *= 0.85;
  float cap = mix(topAt(p, 0.97), 0.8, u_paper);
  // under the ceiling metal goes dark, not coloured
  mLab = vec3(cap * (1.0 - exp(-1.35 * mLab.x / cap)), mLab.yz * min(1.0, 0.35 + 0.65 * cap / max(mLab.x, 1e-3)));
  if (u_paper > 0.0) {
    // dark metal on pale paper; only where words cross it does it fade to the paper's side
    vec3 pm = vec3(mLab.x * 0.82, mLab.yz);
    mLab = mix(mLab, paperGuard(pm, p), u_paper);
  }
  return mix(col, oklabToLinear(mLab), cov * here);
}
`;

/** Live helper: binds the album cover as the studio's walls. */
class RelicLive implements SceneLive {
  texture: SceneLiveInput['cover'] = null;

  update(input: SceneLiveInput, out: Float32Array): void {
    this.texture = input.cover;
    out[0] = input.cover ? 1 : 0;
  }

  dispose(): void { this.texture = null; /* the cover belongs to the CoverLayer */ }
}

/**
 * Where the object stands for this section's lyric box (pure): beside the words when a side has
 * room, else above or below them; partly out of frame is fine, behind the words only in part.
 */
export function relicPlace(box: readonly number[], aspect: number, r: number): [number, number, number] {
  const half = aspect / 2;
  const [cx, cy, hw, hh] = box;
  const left = half + (cx - hw);
  const right = half - (cx + hw);
  const side = Math.abs(left - right) < 0.06 ? (r < 0.5 ? -1 : 1) : left > right ? -1 : 1;
  const room = side < 0 ? left : right;
  if (room > 0.42) {
    const s = Math.min(0.44, Math.max(0.3, room * 0.62));
    return [side * Math.min(half - 0.1, half - room + 0.06 + s * 0.92), 0.02, s];
  }
  // a wide line: up in (or down in) the corner, large and cropped by the frame
  const above = 0.5 - (cy + hh);
  const below = 0.5 + (cy - hh);
  const up = above >= below;
  const free = Math.max(above, below);
  const s = Math.min(0.46, Math.max(0.34, free * 1.2));
  // at least two thirds of it stay in the picture; where it still reaches behind the words the
  // shader keeps the metal under the ceiling (a dark reflection, never a bright one)
  const lim = 0.5 - s * 0.45;
  const y = up ? Math.min(lim, cy + hh + 0.05 + s * 0.95) : Math.max(-lim, cy - hh - 0.05 - s * 0.95);
  return [side * half * 0.58, y, s];
}

export const chromeRelicScene: SceneDef = {
  meta: {
    id: 'chrome-relic', label: 'Krom nesne', mood: 'R&B, melodik rap, alternatif pop; durgun, pahalı, biraz huzursuz', resolution: 0.6, rtMax: 2000, fog: 0.15,
    paperNative: true, upright: true, families: ['cinematic', 'editorial'],
    light: () => [-0.35, 0.45, 0.5],
    cut: { key: (p) => Math.round(p.a[0] * 20) * 100 + Math.round(p.b[1] * 20), delta: 0.07 },
  },
  fragment,
  params(d, v) {
    const [x, y, s] = relicPlace(d.textBoxSection, d.aspect, v.r[0]);
    const state = d.warm > 0.5 ? 1 : 0;
    return {
      a: [x, y, s * (state ? 1.08 : 1), Math.floor(v.r[1] * RELIC_FORMS) % RELIC_FORMS],
      b: [d.time * 0.14 * v.speed + v.r[2] * 6.28 + state * 2.1, 0.32 + state * -0.75 + (v.r[3] - 0.5) * 0.3, 0.8 + 0.2 * d.bass, v.r[3]],
    };
  },
  particles: () => ({
    mode: 'dust', count: 16, size: [0.001, 0.0022], opacity: 0.04, colors: ['text', 'glow'], speed: 0.25,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['text', 'glow'], speed: 0.4,
  }),
  live: () => new RelicLive(),
};
