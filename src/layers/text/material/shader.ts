// GLSL of the text materials (./choose.ts) and the deliberate imperfections that live in the
// shader (wobble, write-on mask, plate overprint). Installed on troika's text material by
// ./MaterialText.ts: troika upgrades MeshBasicMaterial into its SDF text material; the hook it
// offers after that upgrade (`material.onBeforeCompile = fn`, called with the upgraded shaders)
// lets us add code that runs AFTER troika's SDF colour transform — so gl_FragColor already has
// the glyph's coverage, and troika's distance helpers (troikaGetFragDistValue …) are in scope.
//
// Vertex: right after troika's glyph transform we keep the text-local position (vMatLocal: font
// units at size 100, origin = the word's left baseline) and apply the letter wobble around each
// glyph's baseline centre. Fragment: one material, or two crossfading (uMatA → uMatB by uMatT),
// mixed in by uMatStrength (0 = plain). Legibility: every material either varies ink density
// toward the ground by ≤ 18 %, erodes the edge by < 1 unit (1 % of the em) or adds light.
//
// Outline pass: troika draws outlines / halos as a first pass with the same program (its own
// material object, so uMatPass is set per pass); materials use it for the
// neon / light halation, the cut-paper shadow and the riso plate (set by ./TextMaterials.ts).

/** Uniform values shared by every text material (set per mesh in MaterialText.onBeforeRender, globals once per frame). */
export function createMaterialUniforms() {
  return {
    uMatA: { value: 0 },
    uMatB: { value: 0 },
    uMatT: { value: 0 },
    uMatStrength: { value: 0 },
    uMatHero: { value: 0 },
    uMatSeed: { value: 0 },
    uMatTime: { value: 0 },
    uMatOrigin: { value: [0, 0] as [number, number] },
    /** x write-on progress, y erase progress, z / w word x range (local units) */
    uMatWrite: { value: [1, 0, 0, 1] as [number, number, number, number] },
    /** xy plate offset (local units), z amount */
    uMatMisreg: { value: [0, 0, 0] as [number, number, number] },
    uMatPlate: { value: [1, 0.3, 0.5] as [number, number, number] },
    uMatGround: { value: [0, 0, 0] as [number, number, number] },
    uMatGlow: { value: [1, 1, 1] as [number, number, number] },
    /** x scratch position (local units), y strength */
    uMatScratch: { value: [0, 0] as [number, number] },
    uMatUnlit: { value: 0 },
    /** x max rotation (rad), y max baseline shift (local units) */
    uMatWobble: { value: [0, 0] as [number, number] },
    /** x, y scene-plane offset, zoom, roll */
    uMatView: { value: [0, 0, 1, 0] as [number, number, number, number] },
    /** drawing buffer width, height (px), dither cell (screen heights) */
    uMatRes: { value: [1920, 1080, 0.008] as [number, number, number] },
    /** package 22, the light of the frame: x, y (screen heights), strength, wetness; linear colour */
    uMatKey: { value: [0, 0, 0, 0] as [number, number, number, number] },
    uMatKeyCol: { value: [1, 1, 1] as [number, number, number] },
    /** 1 while troika draws the outline / halo pass (set per pass in onBeforeRender) */
    uMatPass: { value: 0 },
    /** Paket 11A entrance masks (local units): spotlight / iris [x, y, r, on], pen [x, strength, band, –], fx [bleed, corona, –, –] */
    uMatLight: { value: [0, 0, 0, 0] as [number, number, number, number] },
    uMatIris: { value: [0, 0, 0, 0] as [number, number, number, number] },
    uMatPen: { value: [0, 0, 1, 0] as [number, number, number, number] },
    uMatFx: { value: [0, 0, 0, 0] as [number, number, number, number] },
  };
}

export type MaterialUniforms = ReturnType<typeof createMaterialUniforms>;

const COMMON = /* glsl */ `
uniform float uMatSeed;
uniform vec2 uMatOrigin;
uniform vec2 uMatWobble;
varying vec2 vMatLocal;
float matHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
`;

export const MAT_VERTEX_DEFS = COMMON;

/** Code run right after troika's glyph transform; `P` is troika's transformed position variable. */
export function matVertexCode(P: string): string {
  return /* glsl */ `
  vMatLocal = ${P}.xy;
  if (uMatWobble.x > 0.0 || uMatWobble.y > 0.0) {
    // ink / edge character: every letter a hair off its baseline and angle, fixed per word
    float gcx = 0.5 * (aTroikaGlyphBounds.x + aTroikaGlyphBounds.z);
    vec2 key = vec2(floor(gcx + uMatOrigin.x + 0.5), uMatSeed);
    float ang = (matHash(key) * 2.0 - 1.0) * uMatWobble.x;
    float dy = (matHash(key + 17.31) * 2.0 - 1.0) * uMatWobble.y;
    vec2 q = ${P}.xy - vec2(gcx, 0.0);
    float c = cos(ang), s = sin(ang);
    ${P}.xy = vec2(gcx, dy) + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  }
`;
}

export const MAT_FRAGMENT_DEFS = /* glsl */ `
${COMMON}
uniform float uMatA, uMatB, uMatT, uMatStrength, uMatHero, uMatTime, uMatUnlit;
uniform vec4 uMatWrite;
uniform vec3 uMatMisreg;
uniform vec3 uMatPlate;
uniform vec3 uMatGround;
uniform vec3 uMatGlow;
uniform vec2 uMatScratch;
uniform vec4 uMatView;
uniform vec3 uMatRes;
uniform float uMatPass;
uniform vec4 uMatLight, uMatIris, uMatPen, uMatFx;
uniform vec4 uMatKey;
uniform vec3 uMatKeyCol;

float matNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(matHash(i), matHash(i + vec2(1.0, 0.0)), u.x), mix(matHash(i + vec2(0.0, 1.0)), matHash(i + 1.0), u.x), u.y);
}
float matFbm(vec2 p) { return 0.55 * matNoise(p) + 0.3 * matNoise(p * 2.13 + 7.1) + 0.15 * matNoise(p * 4.37 + 3.3); }
float matBayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float matBayer4(vec2 a) { return matBayer2(0.5 * a) * 0.25 + matBayer2(a); }
float matBayer8(vec2 a) { return matBayer4(0.5 * a) * 0.25 + matBayer2(a); }

// signed distance (local units) of the glyph at another glyph uv (clamped + extrapolated like troika's)
float matDistAt(vec2 uv) {
  vec2 cuv = clamp(uv, 0.5 / uTroikaSDFGlyphSize, 1.0 - 0.5 / uTroikaSDFGlyphSize);
  return troikaGlyphUvToDistance(cuv) + length((uv - cuv) * vTroikaGlyphDimensions);
}

// ink density: 1 = the full fill colour, lower = the ground shows through (polarity-proof)
vec3 matInk(vec3 fill, float rho) { return mix(uMatGround, fill, clamp(rho, 0.0, 1.0)); }

// erode the edge by e (local units, ≥ 0): the letter only ever gets thinner, never bolder
float matErode(float a, float d, float aa, float e) {
  float e0 = smoothstep(aa, -aa, d);
  float e1 = smoothstep(aa, -aa, d + e);
  return e0 > 0.001 ? a * min(1.0, e1 / e0) : 0.0;
}

vec4 matGlass(vec4 c, vec2 L, float d, float aa, float k) {
  // the cleared letter is lit by the city behind it: soft horizontal wipe streaks (the finger's
  // direction), a cooler, brighter top
  float streak = matNoise(vec2(L.x * 0.018 + uMatSeed * 3.1, L.y * 0.42));
  vec3 col = c.rgb * (1.0 + 0.07 * k * (streak - 0.5) + 0.05 * k * smoothstep(5.0, 75.0, L.y));
  // condensation left along the wiped border: a few beads of fog in a thin band inside the edge
  float band = 0.9 + 1.1 * k;
  float edge = smoothstep(-band, -0.1, d);
  float bead = smoothstep(0.62, 0.8, matNoise(L * 0.32 + uMatSeed * 13.0));
  col = mix(col, min(col * 1.15 + 0.03, vec3(1.0)), edge * (1.0 - bead) * 0.18 * k);
  // package 22: in the downpour the letter itself is wet — beads sit on it, each with a light
  // upper edge and a denser lower one
  if (uMatKey.w > 0.01) {
    vec2 g = L * 0.085 + uMatSeed * 3.0;
    float h0 = matNoise(g), h1 = matNoise(g + vec2(-0.12, 0.16));
    float in0 = smoothstep(0.66, 0.7, h0) * uMatKey.w * smoothstep(-0.3, -1.2, d);
    col = mix(col, clamp(col * (1.0 + 3.2 * (h0 - h1)) + 0.05 * step(0.0, h0 - h1), 0.0, 1.0), in0 * 0.75);
  }
  return vec4(col, c.a * (1.0 - 0.4 * k * edge * bead));
}

vec4 matNeon(vec4 c, float d, float k) {
  // a bent glass tube: tinted glass at the edge, the hot gas core inside
  float core = smoothstep(-0.7, -3.0 - 2.0 * k, d);
  vec3 tube = mix(uMatGlow, c.rgb, 0.3);
  vec3 hot = mix(c.rgb, vec3(1.0), 0.55 + 0.2 * k);
  vec3 col = mix(tube, hot, core);
  // unlit: dark glass with a faint tint of the colour it will burn
  col = mix(col, mix(uMatGround, uMatGlow, 0.3), uMatUnlit);
  return vec4(col, c.a);
}

float matGrain(vec2 L) { return matFbm(L * 0.16 + uMatSeed * 5.0); }

vec4 matInkPrint(vec4 c, vec2 L, float d, float aa, float k, float grainK) {
  // density grain + paper fibre, a fuller rim where the ink pools, a slightly eaten edge
  float fibre = matNoise(vec2(L.x * 0.9, L.y * 0.07) + uMatSeed * 2.0);
  float rho = 1.0 - k * (grainK * matGrain(L) + 0.04 * fibre);
  rho = mix(rho, 1.0, 0.8 * smoothstep(-2.4, -0.6, d));
  float a = matErode(c.a, d, aa, 0.85 * k * matNoise(L * 0.7 + uMatSeed * 3.0));
  return vec4(matInk(c.rgb, rho), a);
}

vec4 matScreen(vec4 c, vec2 L, float d, float aa, float k) {
  vec4 r = matInkPrint(c, L, d, aa, k, 0.06);
  // a fine 45° dot screen: full ink in the dots, a lighter tone between them
  float period = 7.5 - 1.5 * k;
  vec2 q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * L / period;
  float rr = length(fract(q) - 0.5);
  float fw = max(fwidth(rr), 1e-4);
  float dotm = 1.0 - smoothstep(0.43 - fw, 0.43 + fw, rr);
  float resolve = 1.0 - smoothstep(0.18, 0.4, fwidth(q.x)); // too fine to resolve → plain tone
  float gap = (1.0 - dotm) * mix(0.07, 0.15, k) * resolve;
  return vec4(matInk(r.rgb, 1.0 - gap), r.a);
}

vec4 matFilm(vec4 c, vec2 L, float d, float aa, float k) {
  // grain of the film, re-exposed every film frame (12 fps), and a faint frame flicker
  float g = matHash(floor(gl_FragCoord.xy / 1.6) + vec2(uMatTime * 37.0, uMatTime * 11.0)) - 0.5;
  float flick = (matHash(vec2(uMatTime, 4.1)) - 0.5) * 0.04;
  vec3 col = c.rgb * (1.0 + 0.24 * k * g + flick);
  float rho = 1.0;
  if (uMatScratch.y > 0.0) {
    float sx = abs(L.x - uMatScratch.x + 1.2 * sin(L.y * 0.06 + uMatSeed));
    rho -= 0.6 * uMatScratch.y * (1.0 - smoothstep(0.35, 1.3, sx));
  }
  return vec4(matInk(col, rho), c.a);
}

vec4 matDither(vec4 c, vec2 L, float d, float k) {
  // the letter edge dithered on the scene's own Bayer grid (cells pinned to the scene plane)
  // package 22: only the hero goes to pixels; a thin small word would fall apart
  if (uMatRes.z <= 0.0 || uMatHero < 0.5) return c;
  vec2 s = (gl_FragCoord.xy - 0.5 * uMatRes.xy) / uMatRes.y;
  float cr = cos(uMatView.w), sr = sin(uMatView.w);
  vec2 p = mat2(cr, sr, -sr, cr) * s / uMatView.z + uMatView.xy;
  vec2 id = floor(p / uMatRes.z);
  float perUnit = length(fwidth(p)) / max(length(fwidth(L)), 1e-5);
  float inCells = -d * perUnit / uMatRes.z;
  // never wider than a hairline of the letter (words are laid out at 100 units per em): a small or
  // thin word keeps its strokes and only its very edge goes to pixels
  float emCells = 100.0 * perUnit / uMatRes.z;
  float band = min(0.7 + 1.3 * k, 0.0055 * emCells);
  float ramp = clamp(inCells / max(band, 0.02), 0.0, 1.0);
  float keep = ramp >= 1.0 ? 1.0 : step(matBayer8(id), ramp);
  return vec4(c.rgb, c.a * keep);
}

vec4 matApply(float id, vec4 c, vec2 L, float d, float aa, float k, bool outline) {
  if (id < 0.5) return c;
  if (outline) {
    // outline pass: halos (neon / light) and the paper shadow stay as troika draws them; the
    // riso plate carries the riso grain
    if (id > 4.5 && id < 5.5) return vec4(matInk(c.rgb, 1.0 - 0.2 * matGrain(L)), c.a);
    return c;
  }
  if (id < 1.5) return matGlass(c, L, d, aa, k);
  if (id < 2.5) return matNeon(c, d, k);
  if (id < 3.5) return matInkPrint(c, L, d, aa, k, 0.08);
  if (id < 4.5) return matScreen(c, L, d, aa, k);
  if (id < 5.5) {
    // riso: coarse grain; where the offset plate overprints, the inks multiply a little
    vec4 r = matInkPrint(c, L, d, aa, k, 0.12);
    float speck = step(0.86, matHash(floor(L * 0.85) + uMatSeed));
    r.rgb = matInk(r.rgb, 1.0 - 0.1 * k * speck);
    if (uMatMisreg.z > 0.0) {
      float dp = matDistAt(vTroikaGlyphUV - uMatMisreg.xy / vTroikaGlyphDimensions);
      float over = smoothstep(aa, -aa, dp) * uMatMisreg.z;
      r.rgb = mix(r.rgb, r.rgb * (0.7 + 0.45 * uMatPlate), 0.3 * over);
    }
    return r;
  }
  if (id < 6.5) {
    // cut paper: a sheet with its fibre, crisp knife edge (no erosion)
    float fibre = matNoise(vec2(L.x * 0.6, L.y * 0.05) + uMatSeed) * 0.6 + matNoise(L * 0.25) * 0.4;
    return vec4(matInk(c.rgb, 1.0 - 0.06 * k * fibre), c.a);
  }
  if (id < 7.5) return matFilm(c, L, d, aa, k);
  if (id < 8.5) return vec4(c.rgb * (1.0 + 0.1 * k * smoothstep(-1.0, -6.0, d)), c.a);
  return matDither(c, L, d, k);
}
`;

export const MAT_FRAGMENT_CODE = /* glsl */ `
{
  bool matOutline = uMatPass > 0.5;
  vec2 matL = vMatLocal + uMatOrigin;
  if (uMatStrength > 0.0 && gl_FragColor.a > 0.0) {
    float matD = troikaGetFragDistValue();
    float matAa = troikaGetAADist();
    float matK = mix(0.55, 1.0, uMatHero);
    vec4 matC = gl_FragColor;
    vec4 matR = matApply(uMatA, matC, matL, matD, matAa, matK, matOutline);
    if (uMatT > 0.0) matR = mix(matR, matApply(uMatB, matC, matL, matD, matAa, matK, matOutline), uMatT);
    gl_FragColor = mix(matC, matR, uMatStrength);
  }
  // package 22: the letters stand in the light of the frame (the lamp in the scene, or the song's
  // object): a rim on the edge that faces it, its colour near it, a hair of shade on the far edge
  if (!matOutline && uMatKey.z > 0.01 && gl_FragColor.a > 0.0) {
    vec2 kS = (gl_FragCoord.xy - 0.5 * uMatRes.xy) / uMatRes.y;
    vec2 kD = uMatKey.xy - kS;
    float kR = length(kD);
    float kd = troikaGetFragDistValue();
    vec2 kn = vec2(dFdx(kd), dFdy(kd));
    float kf = dot(kn / max(length(kn), 1e-5), kD / max(kR, 1e-4));
    float near = uMatKey.z * exp(-kR * kR * 1.1);
    float lum = max(dot(uMatKeyCol, vec3(0.2126, 0.7152, 0.0722)), 0.02);
    vec3 tint = clamp(uMatKeyCol / lum, 0.0, 2.2);
    float rimBand = smoothstep(-3.4, -0.4, kd);
    gl_FragColor.rgb = min(gl_FragColor.rgb * mix(vec3(1.0), tint, 0.16 * near), vec3(1.0));
    gl_FragColor.rgb *= 1.0 - 0.2 * uMatKey.z * rimBand * smoothstep(0.1, 0.9, -kf);
    vec3 hot = clamp(uMatKeyCol / max(max(uMatKeyCol.r, uMatKeyCol.g), max(uMatKeyCol.b, 1e-3)), 0.0, 1.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb, mix(hot, vec3(1.0), 0.45)), 0.75 * (0.35 * uMatKey.z + 0.65 * near) * rimBand * smoothstep(0.0, 0.8, kf));
  }
  // hand-lettered hero: written on left → right behind a slanted pen front, erased the same way
  if (uMatWrite.x < 0.999 || uMatWrite.y > 0.001) {
    float span = max(uMatWrite.w - uMatWrite.z, 1.0);
    float soft = 3.0 + 0.03 * span;
    float lean = 0.3;
    float x = matL.x - (matL.y - 35.0) * lean + 1.5 * sin(matL.y * 0.21 + uMatSeed);
    float ext = soft + 45.0 * lean;
    float front = mix(uMatWrite.z - ext, uMatWrite.w + ext, uMatWrite.x);
    float back = mix(uMatWrite.z - ext, uMatWrite.w + ext, uMatWrite.y);
    float shown = (1.0 - smoothstep(front - soft, front + soft, x)) * smoothstep(back - soft, back + soft, x);
    // the wet tip of the pen, only while writing
    float tip = exp(-pow((x - front) / 5.0, 2.0)) * (1.0 - uMatWrite.x) * step(0.001, uMatWrite.x);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb * 1.3 + 0.06, vec3(1.0)), matOutline ? 0.0 : 0.7 * tip);
    gl_FragColor.a *= shown;
  }
  // ---- Paket 11A: entrance masks and light (both passes, so a halo never leaks past a mask) ----
  if (uMatIris.w > 0.5) {
    // hard iris, anti-aliased over a pixel
    float di = length(matL - uMatIris.xy) - uMatIris.z;
    float ai = max(fwidth(di), 0.35);
    gl_FragColor.a *= 1.0 - smoothstep(-ai, ai, di);
  }
  if (uMatLight.w > 0.5) {
    // soft pool of light: full inside 55 % of the radius (entrances/readable.ts LIGHT_FULL)
    float dl = length(matL - uMatLight.xy);
    gl_FragColor.a *= 1.0 - smoothstep(0.55 * uMatLight.z, uMatLight.z, dl);
  }
  if (uMatFx.x > 0.001 || uMatFx.y > 0.001) {
    float fxD = troikaGetFragDistValue();
    float fxAa = troikaGetAADist();
    if (!matOutline && uMatFx.x > 0.001) {
      // ink not gathered yet: the edge eaten by a noisy threshold (thinner only, never bolder)
      float n = matFbm(matL * 0.05 + uMatSeed * 7.3);
      // the hairlines of a high-contrast face are thinner than the ink's reach: they come up
      // through the paper instead of breaking off (a letter never stands there in pieces)
      float eroded = matErode(gl_FragColor.a, fxD, fxAa, uMatFx.x * (1.5 + 16.0 * n));
      gl_FragColor.a = mix(gl_FragColor.a, eroded, smoothstep(0.04, 0.5, uMatFx.x));
    }
    if (uMatFx.y > 0.001) {
      float fl = matNoise(matL * 0.07 + vec2(uMatTime * 3.7, uMatTime * 1.3) + uMatSeed);
      vec3 arc = mix(uMatGlow, vec3(1.0), 0.55);
      if (matOutline) {
        // the corona: a discharge that flickers along the contour
        gl_FragColor.a *= mix(1.0, 0.2 + 1.6 * fl * fl, uMatFx.y);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, arc, 0.6 * uMatFx.y);
      } else {
        // a few crack lines across the letter while the discharge is strong
        float cn = matNoise(matL * 0.03 + vec2(uMatTime * 5.1, uMatSeed));
        float crack = (1.0 - smoothstep(0.0, 0.03, abs(cn - 0.5))) * smoothstep(0.5, 1.0, uMatFx.y);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, arc, crack);
      }
    }
  }
  if (!matOutline && uMatPen.y > 0.001) {
    // the light pen's fresh exposure: just-written letters glow and cool behind the point
    float behind = uMatPen.x - matL.x;
    float hot = behind >= 0.0 ? exp(-behind / max(uMatPen.z, 1.0)) : 0.0;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb * 1.5 + 0.3, vec3(1.0)), hot * uMatPen.y);
  }
}
`;
