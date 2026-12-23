// Shared GLSL for the background (own code, no third-party shader source).
//   BASE_HEADER   uniforms + helpers every base scene shader gets in front of its `sceneColor`
//   BASE_MAIN     main(): RT pixel → scene-plane point (camera view of this frame) → colour
// Colours arrive as LINEAR sRGB (u_deep…) and as OKLab (u_deepLab…) for perceptual blends.

export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
vec2 hash22(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453123);
}
// gradient noise, quintic fade, ≈ −0.7..0.7
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a0 = hash12(i) * 6.2831853;
  float a1 = hash12(i + vec2(1.0, 0.0)) * 6.2831853;
  float a2 = hash12(i + vec2(0.0, 1.0)) * 6.2831853;
  float a3 = hash12(i + vec2(1.0, 1.0)) * 6.2831853;
  float n0 = dot(vec2(cos(a0), sin(a0)), f);
  float n1 = dot(vec2(cos(a1), sin(a1)), f - vec2(1.0, 0.0));
  float n2 = dot(vec2(cos(a2), sin(a2)), f - vec2(0.0, 1.0));
  float n3 = dot(vec2(cos(a3), sin(a3)), f - vec2(1.0, 1.0));
  return mix(mix(n0, n1, u.x), mix(n2, n3, u.x), u.y);
}
const mat2 FBM_ROT = mat2(1.6, 1.2, -1.2, 1.6);
float fbm5(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * gnoise(p); p = FBM_ROT * p + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * gnoise(p); p = FBM_ROT * p + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
`;

export const OKLAB = /* glsl */ `
vec3 oklabToLinear(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return max(vec3(0.0), vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s));
}
vec3 linearToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0); m = pow(max(m, 0.0), 1.0 / 3.0); s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
`;

/**
 * Helpers for the graphic (print / paper / line / type) scenes. All patterns are tied to the
 * scene-plane point p (so they move with the camera instead of swimming over it) and are
 * antialiased with fwidth (RT pixels), so nothing shimmers when the camera zooms.
 */
export const GRAPHIC = /* glsl */ `
// package 12C: the world turning behind the lyric (carousel / overhead; gpu/view.ts worldTurn).
// g_pan = the pan of the pass being drawn (BASE_MAIN draws a second pass, one lap behind, while
// the full round closes). viewToWorld: where the scene plane is hit by the ray that would hit v;
// worldToView: its inverse, so the lyric's box stays where it is on screen while the world turns.
// g_up = which quarter turn of the camera counts as upright (scenes with a floor, meta.upright).
float g_pan = 0.0;
float g_up = 0.0;
vec2 rotA(vec2 v, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * v; }
vec2 viewToWorld(vec2 v) {
  v = rotA(v, -g_up);
  float c = cos(u_tip.y), sn = sin(u_tip.y);
  vec2 q = v / max(0.35, 1.0 + u_tip.x * v.y);
  return mat2(c, sn, -sn, c) * q * u_tip.w + vec2(g_pan, u_tip.z);
}
vec2 worldToView(vec2 p) {
  float c = cos(u_tip.y), sn = sin(u_tip.y);
  vec2 q = mat2(c, -sn, sn, c) * (p - vec2(g_pan, u_tip.z)) / u_tip.w;
  return rotA(q / max(0.35, 1.0 - u_tip.x * q.y), g_up);
}
// screen position of this RT pixel (screen-height units, centre 0) — independent of the camera
vec2 screenPos() { return (v_uv - 0.5) * 2.0 * u_halfSize; }
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// screen position of a scene-plane point under this RT's view (inverse of BASE_MAIN's mapping)
vec2 toScreen(vec2 p) {
  float c = cos(u_roll), sn = sin(u_roll);
  return mat2(c, -sn, sn, c) * (worldToView(p) - u_view.xy) * u_view.z;
}
// ---- the lyric's real on-screen box (u_textBox, see textBox.ts): the keep-out of the scenes
// signed distance (screen heights) of a SCREEN point to the lyric box grown by pad
float textBoxSdfS(vec2 s, float pad) { return sdBox2(s - u_textBox.xy, u_textBox.zw + pad); }
// … of a scene-plane point
float textBoxSdf(vec2 p, float pad) { return textBoxSdfS(toScreen(p), pad); }
// NO SHADOW BEHIND THE WORDS (user, 11 Dec 2026): nothing is dimmed, carved or thinned around the
// lyric any more: a panel in the picture, however soft, reads as a dirty shadow. Scenes stay even;
// contrast comes from one uniform ceiling (topAt) and from shapes standing elsewhere
// (pushOutOfText). These three stay as the switch, so every scene follows the rule.
float textKeepOut(vec2 p, float pad, float soft) { return 1.0; }
// the lyric box in the scene plane (axis-aligned bound under the view's roll): centre, half size
vec4 textBoxP(float pad) {
  float c = cos(u_roll), sn = sin(u_roll);
  vec2 h = u_textBox.zw + pad;
  vec2 cp = viewToWorld(mat2(c, sn, -sn, c) * u_textBox.xy / u_view.z + u_view.xy);
  vec2 e = (abs(c) * h + abs(sn) * h.yx) / u_view.z;
  float ct = abs(cos(u_tip.y - g_up)), st = abs(sin(u_tip.y - g_up));
  return vec4(cp, (ct * e + st * e.yx) * u_tip.w);
}
// smallest move that takes an axis-aligned shape (centre c, half extents e, scene plane) out of
// the lyric box + pad (the shape slides as the smoothed box glides; unchanged when clear)
vec2 pushOutOfText(vec2 c, vec2 e, float pad) {
  vec4 b = textBoxP(pad);
  vec2 d = c - b.xy;
  vec2 over = b.zw + e - abs(d);
  if (over.x <= 0.0 || over.y <= 0.0) return c;
  vec2 sg = vec2(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0);
  // while the world turns, shapes pass behind the words one after the other: they lift over the
  // box on a smooth arc instead of flipping from one side of it to the other
  if (u_turn.w > 0.0) {
    float lift = over.y * smoothstep(0.0, max(0.05, min(e.x, 0.3)), over.x);
    vec2 side = over.x < over.y ? vec2(sg.x * over.x, 0.0) : vec2(0.0, sg.y * over.y);
    return c + mix(side, vec2(0.0, sg.y * lift), u_turn.w);
  }
  return over.x < over.y ? c + vec2(sg.x * over.x, 0.0) : c + vec2(0.0, sg.y * over.y);
}
// 1 on the lyric box (where the lyric actually is), falling off over ~0.2 screen heights
float centreMask() {
  float d = max(textBoxSdfS(screenPos(), 0.0), 0.0) / 0.2;
  return exp(-d * d * 1.4);
}
// how much a scene should hold back behind the lyric right now
float textHold() { return 0.0; }
// centre mask evaluated at a scene-plane point (constant per pattern cell)
float centreMaskAt(vec2 p) {
  float d = max(textBoxSdf(p, 0.0), 0.0) / 0.2;
  return exp(-d * d * 1.4);
}
// package 12C: scenes with ONE subject keep it in the picture when the camera follows the words
// (a pan moves the plane by whole screens): add this to the subject's centre. share < 1 leaves
// some parallax, so it still belongs to the room
vec2 followView(float share) { return rotA(u_view.xy, -g_up) * share; }
// a row of things without end: the copy of x (period P) nearest to the middle of the view
float nearCopy(float x, float P) { return x + P * floor((followView(1.0).x + g_pan - x) / P + 0.5); }
// ---- package 22: the sung words in the scene. wordD: distance (screen heights) of a scene-plane
// point to word i's box; wordGlow: the light of the word being sung; wordRings: a wave leaving
// every hero word (outside its box); wordWake: what a hero word stirred up around it, dying away
#define TIDE u_story.x
#define AGE u_story.y
#define TURN u_story.z
#define HUSH u_story.w
float wordD(vec2 p, int i) { return max(0.0, sdBox2(toScreen(p) - u_words[i].xy, max(u_wordHalf[i] * vec2(0.92, 0.6) - 0.02, vec2(0.0))) - 0.02); }
vec2 wordAt(int i) { float c = cos(u_roll), sn = sin(u_roll); return viewToWorld(mat2(c, sn, -sn, c) * u_words[i].xy / u_view.z + u_view.xy); }
// round, never the shape of the box: distance from the word in units of its own size + r
float wordE(vec2 p, int i, float r) { vec2 e = (toScreen(p) - u_words[i].xy) / (u_wordHalf[i] * vec2(0.7, 0.4) + r); return dot(e, e); }
float wordGlow(vec2 p, float r) { return u_words[0].w * exp(-wordE(p, 0, r)); }
// the moment a hero word lands: 1, gone in ~0.4 s
float wordHit() {
  float s = 0.0;
  for (int i = 1; i < 4; i++) s = max(s, u_words[i].w * exp(-u_words[i].z * 5.0) * step(u_words[i].z, 4.5));
  return s;
}
float wordRings(vec2 p, float speed, float width) {
  float s = 0.0;
  for (int i = 1; i < 4; i++) {
    vec4 w = u_words[i];
    if (w.w <= 0.0 || w.z > 4.5) continue;
    float d = (wordD(p, i) - w.z * speed) / (width * (1.0 + 0.8 * w.z));
    s += w.w * exp(-d * d) * exp(-w.z * 1.3);
  }
  return s;
}
float wordWake(vec2 p, float r, float life) {
  float s = 0.0;
  for (int i = 1; i < 4; i++) {
    vec4 w = u_words[i];
    if (w.w <= 0.0 || w.z > 4.5) continue;
    s += w.w * exp(-wordE(p, i, r * (0.35 + 0.65 * (1.0 - exp(-3.0 * w.z))))) * exp(-w.z / life) * smoothstep(0.0, 0.08, w.z);
  }
  return min(1.5, s);
}
// four-point sparkles that pop round a hero word
float wordStars(vec2 p) {
  vec2 s = toScreen(p);
  float o = 0.0;
  for (int i = 1; i < 4; i++) {
    vec4 w = u_words[i];
    if (w.w <= 0.0 || w.z > 1.2) continue;
    for (int j = 0; j < 4; j++) {
      vec2 h = hash22(vec2(float(j) * 5.1 + 2.0, floor(w.x * 50.0) + float(i)));
      float a = 6.2831853 * (float(j) + 0.2 + 0.6 * h.x) / 4.0;
      vec2 c = w.xy + (u_wordHalf[i] + 0.05 + 0.04 * h.y) * vec2(cos(a), sin(a));
      float t = w.z - 0.05 * float(j);
      float R = (0.03 + 0.03 * h.y) * smoothstep(0.0, 0.08, t) * smoothstep(0.9, 0.35, t);
      if (R <= 0.002) continue;
      vec2 q = abs(s - c) / R;
      o = max(o, 1.0 - smoothstep(0.92, 1.08, sqrt(q.x) + sqrt(q.y)));
    }
  }
  return o;
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// antialiased step (one RT pixel wide)
float aastep(float edge, float x) {
  float w = max(fwidth(x), 1e-5) * 0.7;
  return smoothstep(edge - w, edge + w, x);
}
vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * p; }
// the palette's "background ceiling" (mid mixed 30 % towards accent): the text keeps its WCAG
// contrast against anything at or below this lightness
vec3 ceilLab() { return mix(u_midLab, u_accentLab, 0.3); }
// Stage 6D, light paper: the darkest tone allowed on paper (= palette.ts paperCeiling: the dark
// ceiling mapped to paper); the dark text ink keeps its contrast against anything at or above it
float paperFloorL() { return clamp(1.08 - 0.95 * ceilLab().x, 0.04, 0.965); }
// a paper tone lifted towards the floor, the same all over the sheet
vec3 paperGuard(vec3 lab, vec2 p) {
  return vec3(mix(lab.x, max(lab.x, paperFloorL() + 0.01), 0.7), lab.yz);
}
// light added to a tone: up to the ceiling, in the palette's glow (a word shines, it never dims)
vec3 lightUp(vec3 lab, float k) {
  return mix(lab, vec3(max(lab.x, ceilLab().x), mix(lab.yz, u_glowLab.yz, 0.6)), clamp(k, 0.0, 1.0));
}
// cap an OKLab colour's lightness to a share of the ceiling (keeps hue + chroma)
vec3 capL(vec3 lab, float k) { return vec3(min(lab.x, ceilLab().x * k), lab.yz); }
// package 11D: the lightness a shape may reach — the ceiling, opened a little towards "free", the
// same everywhere (large type keeps ≥ 3:1 on it)
float topAt(vec2 p, float free) {
  float c = ceilLab().x;
  return mix(c, max(c, free), 0.3);
}
// the same for a shape that is pushed out of the box (pushOutOfText): a little brighter
float topPushed(vec2 p, float free) {
  float c = ceilLab().x;
  return mix(c, max(c, free), 0.45);
}
// song time stepped to 12 fps ("on twos"): grain / jitter / texture re-seed
float stepTime() { return floor(u_time * 12.0) / 12.0; }
// a ground lightness that leaves room for inks dL above it under k × the ceiling (dark /
// low-contrast covers: the ground gives way, the inks never exceed the ceiling)
float groundFor(float gL, float dL, float k) { return max(0.02, min(gL, ceilLab().x * k - dL)); }
// an ink of the cover colour lab at lightness L with at least minC chroma (hue kept; a grey
// colour borrows the accent's hue, so even a colourless cover prints in a cover-related ink)
vec3 inkAt(vec3 lab, float L, float minC) {
  float c = length(lab.yz);
  vec2 dir = c > 1e-4 ? lab.yz / c : normalize(u_accentLab.yz + vec2(1e-4, 0.0));
  return vec3(L, dir * max(c, minC));
}
// rotate an OKLab colour's hue (radians)
vec2 hueRot(vec2 ab, float a) { return rot2(ab, a); }
// hue distance of two OKLab colours, radians 0..π
float hueDist(vec3 a, vec3 b) {
  float d = atan(a.z, a.y) - atan(b.z, b.y);
  return abs(mod(d + 3.14159265, 6.2831853) - 3.14159265);
}
`;

/** Uniforms of the base field and the scene-plane view (see gpu/BaseField.ts). */
export const BASE_HEADER = /* glsl */ `
uniform vec3 u_deep, u_mid, u_accent, u_glow;
uniform vec3 u_deepLab, u_midLab, u_accentLab, u_glowLab;
uniform float u_time, u_travel, u_energy, u_level, u_warm, u_bass, u_pulse, u_spark, u_treble, u_calm;
uniform float u_text;      // 0..1 lyric on screen (scenes thin out behind it)
uniform float u_beat;      // beats on the song timeline (index + phase), valid when u_beatLocked = 1
uniform float u_beatLocked;
uniform vec4 u_a, u_b;
uniform sampler2D u_tex;   // optional scene texture (SceneDef.texture), 1×1 black otherwise
uniform vec4 u_texInfo;    // scene-defined numbers describing u_tex
uniform sampler2D u_dyn;   // package 11D: a live scene's data texture (SceneDef.live), 1×1 black otherwise
uniform float u_live[40];  // package 11D: a live scene's per-frame numbers (scenes/types.ts LIVE_FLOATS)
uniform vec4 u_textBox;    // lyric on screen (smoothed): centre xy, half size zw, screen heights, +y up
uniform vec4 u_seed;
uniform float u_snare;     // package 22: the snare (cuts); u_pulse is the kick (movement), u_bass the light
uniform vec4 u_story;      // package 22: x tide, y age, z turn, w hush (story.ts)
uniform vec4 u_words[4];   // package 22: x, y (screen heights), seconds since sung, strength; [0] = the word being sung, [1..3] hero words
uniform vec2 u_wordHalf[4];
uniform float u_paper;     // Stage 6D: light-paper amount, paper-native scenes only (meta.paperNative)
uniform vec2 u_halfSize;   // half extent of the RT in screen-height units (aspect × overscan)
uniform vec3 u_view;       // x, y offset (scene plane), zoom
uniform float u_roll;
uniform vec4 u_turn;       // package 12C: x pan now, y pan one lap behind, z weight of that second pass, w turning 0..1
uniform vec2 u_up;         // package 12C: upright quarter turn of pass 1 / pass 2, radians
uniform vec4 u_tip;        // package 12C: x keystone, y floor rotation, z tilt down, w scale
varying vec2 v_uv;
${NOISE}
${OKLAB}
${GRAPHIC}
`;

export const BASE_VERTEX = /* glsl */ `
varying vec2 v_uv;
void main() {
  v_uv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;

export const BASE_MAIN = /* glsl */ `
void main() {
  vec2 s = (v_uv - 0.5) * 2.0 * u_halfSize;
  float c = cos(u_roll), sn = sin(u_roll);
  // the kick pushes the picture towards us (and only the picture: the type stays with the voice)
  s *= 1.0 - 0.014 * u_pulse;
  vec2 p = mat2(c, sn, -sn, c) * s / u_view.z + u_view.xy;
  g_pan = u_turn.x;
  g_up = u_up.x;
  vec3 col = sceneColor(viewToWorld(p));
  if (u_turn.z > 0.0) {
    g_pan = u_turn.y;
    g_up = u_up.y;
    col = mix(col, sceneColor(viewToWorld(p)), u_turn.z);
  }
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;
