// One convolution effect for everything that resamples the image (pmndrs allows only one
// convolution effect per EffectPass): RGB split (chromatic aberration), camera motion smear
// (directional for whip pans, radial for crash zooms), block glitch and (Stage 6) a disc blur
// for the camera's rack focus + the Rüya look's Pro-Mist halation. Deterministic:
// the glitch pattern comes from `glitchSeed` (song time), not from a random timer.
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Uniform, Vector2 } from 'three';

const fragment = /* glsl */ `
uniform float rgbShift;
uniform vec2 smear;
uniform float smearZoom;
uniform float glitch;
uniform float glitchSeed;
uniform float defocus;
uniform float mist;
uniform float discTaps;
uniform float halation;
uniform float corona;
uniform float softTime;

float lensHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float lensNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lensHash(i), lensHash(i + vec2(1.0, 0.0)), f.x), mix(lensHash(i + vec2(0.0, 1.0)), lensHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec3 lensSplit(vec2 st, vec2 dir) {
  return vec3(texture2D(inputBuffer, st + dir).r, texture2D(inputBuffer, st).g, texture2D(inputBuffer, st - dir).b);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 st = uv;
  float split = rgbShift;
  if (glitch > 0.001) {
    float rows = 10.0 + floor(lensHash(vec2(glitchSeed, 3.1)) * 22.0);
    float row = floor(uv.y * rows);
    float n = lensHash(vec2(row, glitchSeed));
    float on = step(1.0 - glitch * 0.5, n);
    st.x += on * (lensHash(vec2(row, glitchSeed + 7.0)) - 0.5) * 0.14 * glitch;
    split += on * glitch * 0.012;
  }
  vec2 fromC = st - 0.5;
  // radial split (stronger at the edges) + a small constant part so a centred hero splits too
  vec2 dir = (fromC * 1.6 + vec2(0.35, 0.0)) * split;
  vec2 stepV = smear * 0.1 + fromC * smearZoom * 0.16;
  vec3 col;
  if (dot(stepV, stepV) < 1e-8) {
    // nothing splits or smears (most frames of most looks): one fetch instead of three
    col = dot(dir, dir) < 1e-12 ? texture2D(inputBuffer, st).rgb : lensSplit(st, dir);
  } else {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 9; i++) {
      float t = float(i) / 8.0 - 0.5;
      acc += lensSplit(st + stepV * t, dir);
    }
    col = acc / 9.0;
  }
  if (defocus > 0.001 || mist > 0.001 || halation > 0.001 || corona > 0.001) {
    // golden-angle disc (screen-height units, aspect-corrected); 12 taps, fewer at reduced quality
    float rad = max(max(defocus * 0.012, mist * 0.02), max(halation * 0.026, corona * 0.028));
    vec3 disc = vec3(0.0);
    float near = 0.0;
    vec2 pull = vec2(0.0);   // towards the bright side
    // corona: the tap ring is turned per pixel, so twelve taps read as a spray, not as copies
    float turn = corona > 0.001 ? lensHash(floor(st * resolution * 0.5) + softTime) * 6.2831853 : 0.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      if (fi >= discTaps) break;
      float a = fi * 2.39996323 + turn;
      float r = rad * sqrt((fi + 0.5) / discTaps);
      vec3 tap = texture2D(inputBuffer, st + vec2(cos(a) / aspect, sin(a)) * r).rgb;
      disc += tap;
      float tl = smoothstep(0.3, 0.75, dot(tap, vec3(0.2126, 0.7152, 0.0722)));
      near += tl;
      pull += tl * vec2(cos(a), sin(a));
    }
    disc /= discTaps;
    near /= discTaps;
    col = mix(col, disc, clamp(defocus * 1.25, 0.0, 1.0));
    // Pro-Mist: dark pixels beside bright ones lift towards the blur (halation), edges stay
    col = mix(col, max(col, disc), mist);
    float self = smoothstep(0.3, 0.75, dot(col, vec3(0.2126, 0.7152, 0.0722)));
    // halation: light that went through the emulsion, bounced off the base and came back red —
    // only beside something truly bright, never on it
    col += vec3(0.42, 0.085, 0.03) * halation * near * (1.0 - self);
    // corona: filaments leaving the edge of a bright shape along the field, dying within ~0.03 H.
    // Their pattern re-seeds at 12 fps; the ring's mean light stays the same (no strobe)
    if (corona > 0.001) {
      vec2 q = vec2(st.x * aspect, st.y);
      vec2 n = pull / max(length(pull), 1e-3);
      float across = dot(q, vec2(-n.y, n.x));
      float seed = mod(softTime, 64.0);
      float fil = lensNoise(vec2(across * 150.0 + seed * 17.0, dot(q, n) * 14.0 + seed * 5.0));
      fil = smoothstep(0.42, 0.9, fil) * 1.5 + 0.35;
      float g = near * (1.0 - self);
      vec3 cor = mix(vec3(0.24, 0.07, 0.85), vec3(0.4, 0.72, 1.0), smoothstep(0.12, 0.5, g));
      col += cor * g * fil * corona * 0.9;
    }
  }
  outputColor = vec4(col, inputColor.a);
}
`;

export class LensEffect extends Effect {
  constructor() {
    super('LensEffect', fragment, {
      blendFunction: BlendFunction.SET,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['rgbShift', new Uniform(0)],
        ['smear', new Uniform(new Vector2())],
        ['smearZoom', new Uniform(0)],
        ['glitch', new Uniform(0)],
        ['glitchSeed', new Uniform(0)],
        ['defocus', new Uniform(0)],
        ['mist', new Uniform(0)],
        ['discTaps', new Uniform(12)],
        ['halation', new Uniform(0)],
        ['corona', new Uniform(0)],
        ['softTime', new Uniform(0)],
      ]),
    });
  }

  set(rgbShift: number, smearX: number, smearY: number, smearZoom: number, glitch: number, glitchSeed: number): void {
    const u = this.uniforms;
    u.get('rgbShift')!.value = rgbShift;
    (u.get('smear')!.value as Vector2).set(smearX, smearY);
    u.get('smearZoom')!.value = smearZoom;
    u.get('glitch')!.value = glitch;
    u.get('glitchSeed')!.value = glitchSeed % 1000;
  }

  /** package 5: disc-blur taps (quality governor; 12 = full) */
  setTaps(n: number): void {
    this.uniforms.get('discTaps')!.value = n;
  }

  /** Stage 6: rack-focus defocus 0..1 and Pro-Mist halation 0..1 */
  setSoft(defocus: number, mist: number): void {
    this.uniforms.get('defocus')!.value = defocus;
    this.uniforms.get('mist')!.value = mist;
  }

  /** package 11D: film halation 0..1, corona discharge 0..1 and its clock (seconds; stepped to 12 fps) */
  setEdgeLight(halation: number, corona: number, time: number): void {
    this.uniforms.get('halation')!.value = halation;
    this.uniforms.get('corona')!.value = corona;
    this.uniforms.get('softTime')!.value = Math.floor(time * 12) % 4096;
  }
}
