// LED sahne — the empty stage of an arena: one curved LED wall, storeys high, showing a single
// slow object in the dark; the black gloss floor in front of it carries the wall's light towards
// us, a little haze hangs in between. The words stand on that stage.
// Reference: the stage as one architectural object — Es Devlin's monolith for The Formation
// World Tour (2016) and the screens of her Watch the Throne cubes; the real-time 3D content that
// Turkish arena rap credits by name (docs/genisletme-motive.md M4: Motive's ECLIPSE show, "3D
// sahne görselleri"). What is taken is the craft: a wall is made of diodes and modules, its
// picture is huge and simple, most of it is black, and the room is lit by it.
// How: the picture is evaluated once per diode (cell centre, pinned to the scene plane, so it
// never swims or moirés), the diode is a round dot whose glass glows past its edge; the floor
// repeats the wall upside down, stretched and broken by the boards.
// Reaction: the object changes with a HARD cut every 4 bars in the chorus, 8 elsewhere (reported
// to the flash governor), it turns with song time; bass swells the diodes a little. Two hazy
// beams cross above the wall and swap on the bar of a locked grid — a slow cross-over, no strobe.
// Behind the lyric the wall is dimmed to the ceiling, never cut out.
// Story (package 22): a show. A dark wall with a low wash in the verse, the object at full light in the
// chorus, darkness in the bridge; at the end the wall goes off module by module. The voice plays on
// the wall: a wave of lit diodes runs out from every hero word.
import type { SceneDef } from './types';

/** diodes per screen height */
export const LED_PITCH = 92;
export const LED_FORMS = 4;

const fragment = /* glsl */ `
// u_a: x turn (rad), y form 0..${LED_FORMS - 1}, z level 0..1, w beam cross-over phase 0..1
// u_b: x/y seeds, z object scale, w haze
float ledRing(vec3 q, float tw) {
  // a band bent into a ring and twisted on its way round
  float a = atan(q.y, q.x);
  vec2 k = vec2(length(q.xy) - 0.62, q.z);
  k = rot2(k, a * 1.5 + tw);
  vec2 d = abs(k) - vec2(0.2, 0.035);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.02;
}
float ledMap(vec3 q) {
  if (u_a.y < 0.5) return ledRing(q, 0.0) * 0.8;
  if (u_a.y < 1.5) {
    // a pillar of slabs, each turned a little further than the one below
    float i = clamp(floor(q.y / 0.24 + 0.5), -3.0, 3.0);
    vec3 r = q - vec3(0.0, i * 0.24, 0.0);
    r.xz = rot2(r.xz, i * 0.42 + 0.35 * sin(u_a.x + i * 0.5));
    vec3 d = abs(r) - vec3(0.46 - 0.05 * abs(i), 0.07, 0.46 - 0.05 * abs(i));
    return (length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0) - 0.012) * 0.7;
  }
  // two links of one chain
  vec3 a = q + vec3(0.3, 0.0, 0.0);
  a.x -= clamp(a.x, -0.2, 0.2);
  float l1 = length(vec2(length(a.xy) - 0.36, a.z)) - 0.095;
  vec3 b = q - vec3(0.42, 0.0, 0.0);
  b.x -= clamp(b.x, -0.2, 0.2);
  float l2 = length(vec2(length(b.xz) - 0.36, b.y)) - 0.095;
  return min(l1, l2);
}
// the wall's picture at wall point w: x key light, y rim / edge light
vec2 ledPicture(vec2 w) {
  if (u_a.y > 2.5) {
    // portal: square frames receding, the light runs along them towards us
    vec2 q = rot2(w, 0.22 * sin(u_a.x * 0.5));
    float m = max(abs(q.x) * 0.72, abs(q.y)) + 1e-3;
    float z = 0.42 / m + u_a.x * 1.1;
    float f = abs(fract(z) - 0.5);
    float run = 0.35 + 0.65 * pow(0.5 + 0.5 * cos(6.2831853 * (z * 0.2)), 3.0);
    float line = smoothstep(0.26, 0.42, f) * run;
    return vec2(line * smoothstep(0.02, 0.22, m), 0.35 * line);
  }
  vec3 ro = vec3(w / u_b.z, 2.6);
  vec3 rd = normalize(vec3(w * 0.22, -1.0));
  float t = 1.2;
  float hit = 0.0;
  mat2 ry = mat2(cos(u_a.x), sin(u_a.x), -sin(u_a.x), cos(u_a.x));
  const float tip = 0.42;
  mat2 rx = mat2(cos(tip), sin(tip), -sin(tip), cos(tip));
  vec3 q = vec3(0.0);
  for (int i = 0; i < 34; i++) {
    q = ro + rd * t;
    q.yz = rx * q.yz;
    q.xz = ry * q.xz;
    float d = ledMap(q);
    if (d < 0.004) { hit = 1.0; break; }
    t += d;
    if (t > 4.2) break;
  }
  if (hit < 0.5) return vec2(0.0);
  vec2 e = vec2(0.01, 0.0);
  float d0 = ledMap(q);
  vec3 n = normalize(vec3(ledMap(q + e.xyy), ledMap(q + e.yxy), ledMap(q + e.yyx)) - d0);
  // the lights stay with the room, not with the object
  n.xz = n.xz * ry;
  n.yz = n.yz * rx;
  float key = pow(max(0.0, dot(n, normalize(vec3(-0.65, 0.6, 0.45)))), 1.6);
  float strip = smoothstep(0.1, 0.02, abs(n.y - 0.18 + 0.2 * n.x)) * 0.55;
  float rim = pow(1.0 - max(0.0, n.z), 3.0);
  return vec2(key + strip, rim);
}

vec3 sceneColor(vec2 p) {
  float stageY = -0.31;
  bool onFloor = p.y < stageY;
  vec2 w = p;
  float spread = 0.0;
  if (onFloor) {
    // the gloss floor: the wall upside down, drawn out towards us, broken across the boards
    float dy = stageY - p.y;
    w.y = stageY + dy * 2.1;
    w.x += gnoise(vec2(p.x * 3.0, p.y * 70.0)) * 0.02 * (0.4 + dy * 8.0);
    spread = dy;
  }
  float S = ${LED_PITCH.toFixed(1)};
  vec2 cell = floor(w * S);
  vec2 cc = (cell + 0.5) / S;
  // the picture stays with the camera in steps of whole diodes (it moves ON the wall)
  vec2 at = floor((vec2(0.0, 0.07) + followView(0.85)) * S) / S;
  vec2 pic = ledPicture(cc - at);
  // the wall is never off: a slow wash behind the object, strongest low down
  vec2 wq = cc - at;
  float wash = 0.3 * exp(-pow((wq.y + 0.34) / 0.3, 2.0)) * (0.65 + 0.35 * sin(wq.x * 1.7 + u_time * 0.21 + u_b.x * 6.0))
             + 0.13 * smoothstep(0.35, 1.0, sin(wq.y * 9.0 - u_time * 0.5 + 1.5 * sin(wq.x * 1.3)));
  wash *= 0.55 + 0.45 * u_a.z;
  pic *= (0.45 + 0.6 * smoothstep(0.0, 0.6, TIDE)) * (1.0 - 0.6 * HUSH);
  wash += 0.6 * wordRings(cc, 0.75, 0.05) + 0.22 * wordGlow(cc, 0.16);
  pic.y = max(pic.y, wash * (1.0 - smoothstep(0.0, 0.25, pic.x + pic.y)));
  // modules of 16 × 16 diodes: no two are calibrated quite alike, a hairline seam between them
  vec2 mod16 = floor(cell / 16.0);
  float cal = (0.93 + 0.14 * hash12(mod16 + 3.0)) * mix(1.0, 0.08, smoothstep(-0.03, 0.03, TURN * 0.78 - hash12(mod16 + 9.0)));
  vec2 ms = abs(fract(cell / 16.0 + 0.5 / 16.0) - 0.5);
  float seam = 1.0 - 0.35 * step(0.46, max(ms.x, ms.y));
  float bright = clamp((pic.x * (1.1 + 0.3 * u_a.z) + pic.y) * cal, 0.0, 1.0);

  // the diode: a round dot; where the RT cannot resolve it any more it is its own average
  vec2 f = fract(w * S) - 0.5;
  float r = 0.4 + 0.05 * u_bass;
  float px = max(fwidth(p.x), fwidth(p.y)) * S;
  float dot1 = 1.0 - smoothstep(r - 0.7 * px, r + 0.7 * px, length(f));
  float diode = mix(dot1, 0.45, smoothstep(0.55, 1.0, px));
  if (onFloor) diode = 0.55;

  float top = topAt(p, 0.86) * 1.04;   // dots with black between them: the mean stays under the ceiling
  vec3 off = vec3(0.028, u_deepLab.yz * 0.2);
  // two inks of the cover: the key in its glow, the rim in its accent
  vec3 inkK = inkAt(u_glowLab, top, 0.03);
  vec3 inkR = inkAt(vec3(u_accentLab.x, u_accentLab.yz * 1.35), top * 0.92, 0.11);
  float keyShare = clamp(pic.x / max(pic.x + pic.y * 0.9, 1e-3), 0.0, 1.0);
  vec3 ink = mix(inkR, inkK, keyShare * smoothstep(0.1, 0.75, bright));
  // dark parts of the picture keep the ink's colour (a dim diode is dim, not grey)
  float lum = pow(bright, 0.42);
  vec3 lit = vec3(mix(off.x, ink.x, lum), ink.yz * smoothstep(0.0, 0.5, lum));
  // an unlit diode still shows: a grey bead on black
  vec3 bead = vec3(0.075, u_midLab.yz * 0.3);
  vec3 lab = mix(off, max(lit, bead), diode * seam);
  // glass glow between the dots
  lab = mix(lab, lit, 0.55 * lum);

  if (onFloor) {
    float fall = exp(-spread * 7.0) * (0.75 + 0.25 * gnoise(vec2(p.x * 1.4, p.y * 30.0)));
    lab = mix(vec3(0.02, u_deepLab.yz * 0.2), lit, lum * 0.8 * fall);
    // the stage lip
    lab.x += 0.1 * smoothstep(0.006, 0.0, spread) * (0.5 + 0.5 * lum);
  }
  vec3 col = oklabToLinear(lab);

  // haze, lit by the wall, and two beams that cross over once a bar
  float h = (0.5 + fbm3(p * vec2(1.3, 2.2) + vec2(u_time * 0.02, 0.0) + u_b.xy * 5.0)) * u_b.w;
  float beams = 0.0;
  for (int i = 0; i < 2; i++) {
    float sg = i == 0 ? -1.0 : 1.0;
    vec2 src = vec2(sg * 0.62 * u_halfSize.x, 0.62);
    float swing = mix(0.15, 0.95, 0.5 + 0.5 * cos(6.2831853 * (u_a.w + (i == 0 ? 0.0 : 0.5))));
    vec2 dir = normalize(vec2(-sg * swing, -1.0));
    vec2 q = p - src;
    float al = dot(q, dir);
    float ac = abs(dot(q, vec2(-dir.y, dir.x))) / (0.012 + 0.055 * max(al, 0.0));
    beams += exp(-ac * ac * 2.0) * smoothstep(0.0, 0.1, al) * exp(-al * 1.9);
  }
  float quiet = 1.0 - 0.6 * textHold();
  vec3 air = oklabToLinear(vec3(min(top, 0.7), u_glowLab.yz * 0.5));
  col += air * (beams * (0.12 + 0.2 * u_a.z) * (0.5 + h) + 0.018 * h) * quiet * (onFloor ? 0.25 : 1.0);
  return col;
}
`;

export const stageLedScene: SceneDef = {
  meta: {
    id: 'stage-led', label: 'LED sahne', mood: 'rap, trap, elektronik, arena pop; büyük, canlı, gece', resolution: 0.75, rtMax: 2400, fog: 0.2,
    upright: true, families: ['neon', 'raw'],
    light: (d) => [0, 0.05, 0.3 + 0.5 * d.story.tide],
    cut: { key: (p) => p.a[1], delta: 0.08 },
  },
  fragment,
  params(d, v) {
    const beat = d.beatLocked > 0.5 ? d.beat : d.time * 2;
    const bars = d.warm > 0.5 ? 4 : 8;
    const state = Math.floor(beat / (4 * bars)) + Math.floor(v.r[0] * 4) + (d.warm > 0.5 ? 2 : 0);
    return {
      a: [d.time * 0.32 * (0.8 + 0.4 * v.speed) + v.r[1] * 6.28, ((state % LED_FORMS) + LED_FORMS) % LED_FORMS, d.level, (beat / 8) % 1],
      b: [v.r[2], v.r[3], 0.5 + 0.1 * v.warp, 0.5 + 0.5 * d.level],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 50, size: [0.0012, 0.003], opacity: 0.08, colors: ['glow', 'accent'], speed: 0.4 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['glow', 'text'], speed: 0.5,
  }),
};
