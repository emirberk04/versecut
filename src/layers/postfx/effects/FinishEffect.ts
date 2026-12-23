// The "finish" of a look in one cheap per-pixel effect: colour grade (lift / gamma / gain,
// log contrast, saturation, split toning), vignette, hero white flash, film grain and cinema
// bars. Every part is a no-op at its neutral value, so all looks share this shader.
// Stage 6 adds light leak (Rüya), halftone dot screen + paper fibre (Kâğıt) and VHS scanlines
// with a slow tape tracking band — all per-pixel, all 0 = off.
import { BlendFunction, Effect } from 'postprocessing';
import { Uniform, Vector3 } from 'three';
import type { LookParams, RGB } from '../looks';

const fragment = /* glsl */ `
uniform vec3 lift;
uniform vec3 gamma;
uniform vec3 gain;
uniform float saturation;
uniform float contrast;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float toneAmount;
uniform float vignette;
uniform float flash;
uniform float grain;
uniform float grainSize;
uniform float grainTime;
uniform float bars;
uniform float scanlines;
uniform float scanlineSize;
uniform float leak;
uniform vec3 leakColor;
uniform float leakAngle;
uniform float halftone;
uniform float halftoneSize;
uniform float paper;
uniform float inkPaper;
uniform float threshold;
uniform float wear;
uniform float infra;

float finishLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float finishHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float finishVNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = finishHash(vec3(i, 1.0)), b = finishHash(vec3(i + vec2(1.0, 0.0), 1.0));
  float c = finishHash(vec3(i + vec2(0.0, 1.0), 1.0)), d = finishHash(vec3(i + vec2(1.0, 1.0), 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, 0.0);
  // infrared film: foliage reflects infrared, so what is green on the cover comes out magenta —
  // hues between yellow-green and teal only, the lightness of the pixel is kept
  if (infra > 0.0) {
    float mx = max(c.r, max(c.g, c.b));
    float green = smoothstep(0.02, 0.3, (c.g - c.r) / max(mx, 1e-4)) * smoothstep(-0.25, 0.1, (c.g - c.b) / max(mx, 1e-4));
    vec3 ir = vec3(c.g * 1.1 + 0.1 * c.r, 0.12 * c.g + 0.5 * c.r, 0.5 * c.g + 0.45 * c.b);
    ir *= finishLuma(c) / max(finishLuma(ir), 1e-4);
    c = mix(c, min(ir, vec3(1.5)), infra * green);
  }
  // lift / gamma / gain
  // printed on light paper there is nothing above the paper: the brightening part of a grade would
  // only bleach the inks (and the waiting words) away, so it is held back there
  vec3 g = gain / mix(1.0, max(1.0, max(gain.r, max(gain.g, gain.b))), inkPaper);
  c = c * g + lift * (1.0 - min(c, 1.0));
  c = pow(max(c, 0.0), 1.0 / max(gamma, vec3(0.01)));
  // log contrast around linear mid grey (0.18)
  vec3 pivot = vec3(mix(0.18, 0.8, inkPaper));
  c = pivot * pow(c / pivot + 1e-5, vec3(contrast));
  float l = finishLuma(c);
  c = mix(vec3(l), c, saturation);
  // split toning, normalised so the tint keeps luminance
  vec3 tint = mix(shadowTint, highlightTint, smoothstep(0.02, 0.5, l));
  c *= mix(vec3(1.0), tint / max(finishLuma(tint), 1e-3), toneAmount);
  // light leak: a warm band of light bleeding in from one edge, slowly breathing; never the centre
  if (leak > 0.0) {
    vec2 dir = vec2(cos(leakAngle), sin(leakAngle));
    vec2 q = (uv - 0.5) * vec2(aspect, 1.0);
    float eMax = 0.5 * (abs(dir.x) * aspect + abs(dir.y));
    float x = eMax - dot(q, dir);
    float perp = dot(q, vec2(-dir.y, dir.x));
    float breathe = 0.8 + 0.2 * sin(grainTime * 0.37) ;
    float streak = 0.6 + 0.4 * sin(perp * 2.7 + grainTime * 0.21);
    float g = exp(-(x * x) / 0.11) * breathe * streak;
    c += leak * g * leakColor * (1.0 - min(c, vec3(1.0))) * 0.95;
  }
  // photocopy: a soft threshold placed ABOVE the palette's background ceiling, so the lyric (and
  // only what is as bright as it) goes to paper white and everything behind it to toner black;
  // the mid tones survive as toner dust. Dust, drum streaks and specks grow with wear (song arc)
  if (threshold > 0.0) {
    vec2 px = uv * resolution / max(grainSize, 1.0);
    float x = pow(clamp(finishLuma(c), 0.0, 1.0), 1.0 / 2.2);
    float n1 = finishHash(vec3(floor(px), 3.0));
    float n2 = finishVNoise(px * 0.35);
    float big = finishVNoise(px * 0.012 + 7.0);
    float edge = mix(0.56, 0.5, inkPaper);
    float lit = smoothstep(edge - 0.045, edge + 0.045, x + (n2 - 0.5) * 0.12 + (n1 - 0.5) * 0.05);
    float streak = smoothstep(0.88, 1.0, finishVNoise(vec2(px.x * 0.11, 2.0))) * (0.5 + 0.5 * finishVNoise(vec2(px.x * 0.4, px.y * 0.01)));
    float dirt = step(1.0 - 0.012 * wear * smoothstep(0.35, 0.8, big), finishHash(vec3(floor(px / 1.7), 9.0)));
    // dark side: toner that did not quite cover; light side: paper with stray toner
    // (package 12C: the waiting words sit in the mid tones — their dust is denser and lighter)
    float cover = step(n1 * 0.7 + n2 * 0.4, x * 1.5);
    float dk = 0.012 + cover * (0.03 + 1.25 * x * x) + (0.03 * streak + 0.2 * dirt) * wear;
    float lt = 0.9 - (0.10 * streak + 0.5 * dirt) * wear - 0.12 * step(0.93, n1) * (1.0 - x)
      - 0.5 * inkPaper * step(n1 * 0.75 + n2 * 0.5, (0.96 - x) * 1.5);
    float y = mix(mix(dk, 0.012, inkPaper), lt, lit);
    vec3 chroma = c / max(finishLuma(c), 1e-3);
    c = mix(c, y * mix(vec3(1.0), min(chroma, vec3(2.0)), 0.45 * (1.0 - inkPaper * 0.5)), threshold);
  }
  // halftone dot screen (45°), only in shadows / mid tones: the light lyric stays solid
  if (halftone > 0.0) {
    float ld = pow(clamp(finishLuma(c), 0.0, 1.0), 1.0 / 2.2);
    vec2 px = uv * resolution;
    vec2 q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * px / max(halftoneSize, 1.0);
    float d = length(fract(q) - 0.5);
    float r = sqrt(clamp(1.0 - ld, 0.0, 1.0)) * 0.62;
    float aa = 0.75 / max(halftoneSize, 1.0);
    float dotInk = 1.0 - smoothstep(r - aa, r + aa, d);
    // Stage 6D light paper: the words are the darkest ink — screen the mid tones only, never the
    // ink (text stays solid) nor the paper (stays clean)
    float wDark = 1.0 - smoothstep(0.5, 0.8, ld);
    float wPaper = smoothstep(0.28, 0.45, ld) * (1.0 - smoothstep(0.86, 0.97, ld));
    float w = halftone * mix(wDark, wPaper, inkPaper);
    c = mix(c, c * mix(1.12, 0.42, dotInk), w);
  }
  // paper fibre: a static two-scale fibre texture (print is not animated) + a warm paper floor
  if (paper > 0.0) {
    vec2 px = uv * resolution;
    float n = finishVNoise(px / 2.2) * 0.6 + finishVNoise(px * vec2(0.04, 0.18)) * 0.4;
    c *= 1.0 - paper * (0.09 * n - 0.03);
    c = max(c, paper * 0.022 * vec3(1.0, 0.9, 0.74));
  }
  // vignette (aspect-aware, 0 in the centre, 1 at the corners)
  vec2 d = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(d) / length(vec2(aspect, 1.0) * 0.5);
  c *= 1.0 - vignette * smoothstep(0.3, 1.05, r);
  // hero flash: over-exposure, not a white veil. A plain mix towards white turns dark pictures flat
  // grey while it decays; here the picture burns (gain) and the veil dies first, so contrast comes
  // back at once. Never brighter than the plain mix, which is what the flash governor budgets for.
  if (flash > 0.0) {
    vec3 burnt = mix(min(c * (1.0 + 1.6 * flash), vec3(1.0)), vec3(1.0), 0.45 * flash * flash);
    c = min(burnt, mix(c, vec3(1.0), flash));
  }
  // VHS scanlines + a slow tape tracking band of noise rolling down the frame
  if (scanlines > 0.0) {
    float y = uv.y * resolution.y / max(scanlineSize, 1.0);
    c *= 1.0 - scanlines * (0.5 + 0.5 * cos(6.2831853 * y));
    float band = smoothstep(0.035, 0.0, abs(uv.y - (1.0 - fract(grainTime * 0.045))));
    float bn = finishHash(vec3(floor(uv * resolution / vec2(3.0, 1.0)), floor(grainTime * 24.0) + 7.0)) - 0.5;
    c = max(c + band * scanlines * bn * 0.9, 0.0);
  }
  // film grain: per grain-cell hash, 24 fps, strongest in the mid tones
  if (grain > 0.0) {
    vec2 cell = floor(uv * resolution / max(grainSize, 1.0));
    float n = finishHash(vec3(cell, floor(grainTime * 24.0))) - 0.5;
    float mids = 0.35 + 0.65 * (1.0 - abs(clamp(l, 0.0, 1.0) * 2.0 - 1.0));
    c = max(c + n * grain * mids * (0.06 + c), 0.0);
  }
  // cinema bars
  float b = step(uv.y, bars) + step(1.0 - bars, uv.y);
  c *= 1.0 - min(b, 1.0);
  outputColor = vec4(c, inputColor.a);
}
`;

const v3 = (c: RGB) => new Vector3(c[0], c[1], c[2]);

export class FinishEffect extends Effect {
  constructor() {
    super('FinishEffect', fragment, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, Uniform>([
        ['lift', new Uniform(v3([0, 0, 0]))],
        ['gamma', new Uniform(v3([1, 1, 1]))],
        ['gain', new Uniform(v3([1, 1, 1]))],
        ['saturation', new Uniform(1)],
        ['contrast', new Uniform(1)],
        ['shadowTint', new Uniform(v3([1, 1, 1]))],
        ['highlightTint', new Uniform(v3([1, 1, 1]))],
        ['toneAmount', new Uniform(0)],
        ['vignette', new Uniform(0)],
        ['flash', new Uniform(0)],
        ['grain', new Uniform(0)],
        ['grainSize', new Uniform(1)],
        ['grainTime', new Uniform(0)],
        ['bars', new Uniform(0)],
        ['scanlines', new Uniform(0)],
        ['scanlineSize', new Uniform(3)],
        ['leak', new Uniform(0)],
        ['leakColor', new Uniform(v3([1, 0.6, 0.35]))],
        ['leakAngle', new Uniform(0)],
        ['halftone', new Uniform(0)],
        ['halftoneSize', new Uniform(5)],
        ['paper', new Uniform(0)],
        ['inkPaper', new Uniform(0)],
        ['threshold', new Uniform(0)],
        ['wear', new Uniform(0.4)],
        ['infra', new Uniform(0)],
      ]),
    });
  }

  setGrade(p: LookParams): void {
    const u = this.uniforms;
    (u.get('lift')!.value as Vector3).fromArray(p.lift);
    (u.get('gamma')!.value as Vector3).fromArray(p.gamma);
    (u.get('gain')!.value as Vector3).fromArray(p.gain);
    u.get('saturation')!.value = p.saturation;
    u.get('contrast')!.value = p.contrast;
    (u.get('shadowTint')!.value as Vector3).fromArray(p.shadowTint);
    (u.get('highlightTint')!.value as Vector3).fromArray(p.highlightTint);
    u.get('toneAmount')!.value = p.toneAmount;
  }

  setFinish(vignette: number, flash: number, grain: number, grainSize: number, grainTime: number, bars: number): void {
    const u = this.uniforms;
    u.get('vignette')!.value = vignette;
    u.get('flash')!.value = flash;
    u.get('grain')!.value = grain;
    u.get('grainSize')!.value = grainSize;
    u.get('grainTime')!.value = grainTime % 1000;
    u.get('bars')!.value = bars;
  }

  /** Stage 6 texture filters; sizes in device px */
  setTexture(f: {
    scanlines: number; scanlineSize: number; leak: number; leakColor: RGB; leakAngle: number;
    halftone: number; halftoneSize: number; paper: number;
  }): void {
    const u = this.uniforms;
    u.get('scanlines')!.value = f.scanlines;
    u.get('scanlineSize')!.value = f.scanlineSize;
    u.get('leak')!.value = f.leak;
    (u.get('leakColor')!.value as Vector3).fromArray(f.leakColor);
    u.get('leakAngle')!.value = f.leakAngle;
    u.get('halftone')!.value = f.halftone;
    u.get('halftoneSize')!.value = f.halftoneSize;
    u.get('paper')!.value = f.paper;
  }

  /** package 11D: photocopy threshold 0..1 with its wear 0..1 (generation loss along the song), infrared 0..1 */
  setStock(threshold: number, wear: number, infra: number): void {
    const u = this.uniforms;
    u.get('threshold')!.value = threshold;
    u.get('wear')!.value = wear;
    u.get('infra')!.value = infra;
  }

  /** Stage 6D: 0..1 the song is printed on light paper (halftone spares the dark ink) */
  setInkPaper(v: number): void {
    this.uniforms.get('inkPaper')!.value = v;
  }
}
