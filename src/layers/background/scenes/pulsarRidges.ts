// Sırt çizgileri — the song's own spectrum, stacked in time: 56 thin horizontal lines, the
// newest at the bottom and older ones above, each the spectrum of one moment (low frequencies
// left, high right); a line hides whatever lies behind it, so the stack reads as a mountain
// range of sound. Black ground, one ink, nothing else.
// Reference: Peter Saville's sleeve for Joy Division's Unknown Pleasures (1979), itself Harold
// Craft's plot of the pulsar CP 1919 — data left unadorned. Ours is not the famous picture
// copied: every line is REAL FFT history of the song that is playing (src/core/audio/
// bandHistory.ts, published by main.ts), so each song draws its own portrait. Without audio
// (demo, silent tap) a stand-in built from song time and the beat clock is plotted instead.
// Composition (Saville's): a portrait block of lines in the middle of a wide empty ground, the
// activity gathered towards the middle of each line, flat tails. Behind the lyric the lines run
// on at the palette ceiling (no hollow cut into the portrait); clear of it they go near white.
// Motion: the stack climbs one line every 1 / RIDGE_RATE s of SONG time (paused → still); a jump
// clears the history and it refills. No beat reaction of its own — the data is the reaction.
// Story (package 22): a heartbeat. The stack grows from a few lines to the full portrait; after the last
// chorus it flattens out. The voice stands out of the lines: they rise and light up where the word
// being sung is.
import { DataTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { BANDS, BandRing, liveSpectrum, syntheticBands } from '../../../core/audio/bandHistory';
import type { SceneDef, SceneLive, SceneLiveInput } from './types';

/** lines drawn, rows kept (power of two ≥ lines + overlap), rows per song second */
export const RIDGE_LINES = 46;
export const RIDGE_ROWS = 64;
export const RIDGE_RATE = 6;

const fragment = /* glsl */ `
// u_a: x amplitude (screen heights), y block half width, z line width, w line spacing
// u_b: x/y seeds, z baseline ripple, w ink brightness 0..1
// u_live: 0 head row, 1 scroll phase 0..1, 2 rows filled, 3 texture rows
float ridgeH(float x, float row, float age) {
  float u = x / u_a.y;                       // −1..1 across the block
  // Saville's window: the pulse in the middle third, flat tails
  float win = (1.0 - smoothstep(0.28, 0.95, abs(u))) * 0.94 + 0.06;
  float band = clamp(u * 0.5 + 0.5, 0.0, 1.0);
  float v = texture2D(u_dyn, vec2(band * (63.0 / 64.0) + 0.5 / 64.0, (row + 0.5) / u_live[3])).r;
  // an unfilled row (after a seek) is flat
  v *= step(age, u_live[2] - 0.5);
  float ripple = gnoise(vec2(x * 150.0, row * 3.7)) * u_b.z;
  float h = u_a.x * win * (v * v * (0.55 + 0.45 * v)) + ripple * win;
  return h;
}

vec3 sceneColor(vec2 p) {
  float sp = u_a.w;
  float y0 = -0.5 * float(${RIDGE_LINES}) * sp;      // baseline of the newest line
  float ph = u_live[1];
  float top = ceilLab().x;
  vec3 ground = vec3(max(0.012, u_deepLab.x * 0.3), u_deepLab.yz * 0.4);
  // under the lyric the lines stay at the ceiling; clear of it they are the sleeve's white
  vec3 ink = vec3(topAt(p, 0.9) * mix(0.92, 1.0, u_b.w), mix(u_midLab.yz, u_glowLab.yz, 0.5) * 0.3);
  // Stage 6D light paper: the sleeve inverted — black lines on white stock
  ground = mix(ground, vec3(0.955, ceilLab().yz * 0.06 + vec2(0.001, 0.008)), u_paper);
  ink = mix(ink, vec3(0.16, u_deepLab.yz * 0.3), u_paper);

  float inBlock = 1.0 - smoothstep(u_a.y, u_a.y + 0.004, abs(p.x));
  // index of the line whose baseline is just below this pixel
  float f = (p.y - y0) / sp - ph;
  float k0 = floor(f);
  float cover = 0.0;   // 1 where a nearer line's body hides what is behind
  float line = 0.0;
  float px = max(length(vec2(dFdx(p.y), dFdy(p.y))), 1e-5);
  float hw = max(u_a.z * 0.5, 0.55 * px);
  float N = floor(mix(16.0, float(${RIDGE_LINES}), smoothstep(0.0, 0.7, max(AGE * 1.6, TIDE))));
  float alive = (0.55 + 0.55 * smoothstep(0.0, 0.7, TIDE)) * (1.0 - 0.9 * TURN);
  vec2 wp = wordAt(0);
  float voiceX = u_words[0].w * exp(-pow((p.x - wp.x) / (u_wordHalf[0].x * 0.8 + 0.06), 2.0));
  // nearest first: a line can reach up to 7 spacings above its baseline, so the lines whose
  // baselines lie from 7 below to 1 above this pixel are the only candidates; the nearest
  // (lowest, newest) is evaluated first and its body hides the ones behind
  for (int j = 0; j < 9; j++) {
    float k = k0 - 7.0 + float(j);        // age in rows (0 = newest, at the bottom)
    float ok = step(0.0, k) * step(k, N - 1.0);
    float baseY = y0 + (k + ph) * sp;
    float row = mod(u_live[0] - k + 2.0 * u_live[3], u_live[3]);
    float vb = voiceX * exp(-pow((baseY - wp.y) / 0.13, 2.0)) * sp * 1.6;
    float h = ridgeH(p.x, row, k) * alive + vb;
    // the newest line grows in, the oldest sink away (no pop at either end)
    float fade = 1.0 - smoothstep(N - 8.0, N - 1.0, k + ph);
    h *= (k < 0.5 ? ph : 1.0) * fade;
    float g = p.y - (baseY + h);     // > 0 above the curve
    // distance to the curve from its own slope (screen derivatives break where the rows step)
    float h2 = (ridgeH(p.x + 0.004, row, k) * alive + vb) * (k < 0.5 ? ph : 1.0) * fade;
    float sl = (h2 - h) / 0.004;
    float gw = px * sqrt(1.0 + sl * sl);
    float dist = abs(g) / sqrt(1.0 + sl * sl);
    float l = (1.0 - smoothstep(hw - 0.6 * px, hw + 0.6 * px, dist)) * fade * ok;
    float body = (1.0 - smoothstep(-gw, gw, g)) * ok;
    line = max(line, l * (1.0 - cover));
    cover = max(cover, body);
  }
  line *= inBlock;
  float said = clamp(0.8 * wordGlow(p, 0.14) + 0.9 * wordRings(p, 0.4, 0.08), 0.0, 1.0);
  ink.yz = mix(ink.yz, u_accentLab.yz * 1.3, said);
  // the portrait runs on behind the words, only held back a little (no hollow box in it)
  float dim = 1.0 - 0.2 * textHold();
  vec3 lab = mix(ground, ink, line * dim);
  if (u_paper > 0.0) lab = mix(lab, paperGuard(lab, p), u_paper);
  return oklabToLinear(lab);
}
`;

/** Live helper: owns the band history and its texture. */
export class RidgeLive implements SceneLive {
  readonly ring = new BandRing(RIDGE_ROWS, RIDGE_RATE);
  texture: DataTexture | null = null;
  private readonly bands = new Float32Array(BANDS);
  private version = -1;
  private lastTime = NaN;
  /** 'live' while real audio is plotted, 'synthetic' for the stand-in (debug / tests) */
  source: 'live' | 'synthetic' = 'synthetic';

  constructor(makeTexture = true) {
    if (makeTexture) {
      const t = new DataTexture(this.ring.data, BANDS, RIDGE_ROWS, RedFormat, UnsignedByteType);
      t.minFilter = LinearFilter;
      t.magFilter = LinearFilter;
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      this.texture = t;
    }
  }

  update(input: Pick<SceneLiveInput, 'frame' | 'drive'>, out: Float32Array, now = typeof performance !== 'undefined' ? performance.now() : 0): void {
    const { frame, drive } = input;
    const t = frame.time;
    // paused: the analyser falls silent, the picture stays what it was
    const held = !frame.playing && !frame.jumped && Number.isFinite(this.lastTime);
    const live = held ? this.source === 'live' : liveSpectrum.fresh(now);
    const back = Number.isFinite(this.lastTime) && (t < this.lastTime - 0.05 || t > this.lastTime + 1.5);
    if (frame.jumped || back || live !== (this.source === 'live')) {
      this.ring.clear();
      this.source = live ? 'live' : 'synthetic';
      // the stand-in is a pure function of song time: the whole history can be rebuilt at once
      if (!live) {
        for (let k = RIDGE_ROWS + 1; k >= 1; k--) {
          const tk = t - k / RIDGE_RATE;
          this.ring.push(syntheticBands(tk, this.beatAt(input, tk), drive.level, this.bands), tk);
        }
      }
    }
    this.lastTime = t;
    if (frame.playing || !live) {
      if (live) this.ring.push(liveSpectrum.bands, t);
      else this.ring.push(syntheticBands(t, this.beatAt(input, t), drive.level, this.bands), t);
    }
    if (this.texture && this.version !== this.ring.version) {
      this.version = this.ring.version;
      this.texture.needsUpdate = true;
    }
    out[0] = this.ring.head;
    out[1] = this.ring.phase(t);
    out[2] = this.ring.filled;
    out[3] = RIDGE_ROWS;
  }

  /** beats at song time tk (the frame's grid extended; 2 beats / s without one) */
  private beatAt(input: Pick<SceneLiveInput, 'frame'>, tk: number): number {
    const b = input.frame.beat;
    const sec = b.beatSec > 0 ? b.beatSec : 0.5;
    return b.index + b.phase + (tk - input.frame.time) / sec;
  }

  dispose(): void {
    this.texture?.dispose();
    this.texture = null;
  }
}

export const pulsarRidgesScene: SceneDef = {
  meta: {
    id: 'pulsar-ridges', label: 'Sırt çizgileri', mood: 'post-punk, alternatif, indie, elektronik; karanlık / nötr, müziğin kendi çizimi',
    resolution: 0.8, rtMax: 2400, fog: 0.1, paperNative: true, families: ['editorial', 'raw', 'cinematic'],
  },
  fragment,
  params(d, v) {
    const sp = 0.84 / RIDGE_LINES;
    return {
      a: [(0.12 + 0.05 * d.level) * (0.85 + 0.3 * v.warp), Math.min(d.aspect * 0.5 * 0.7, 0.46 + 0.1 * v.r[0]), 0.0026, sp],
      b: [v.r[1], v.r[2], 0.006, 0.55 + 0.45 * d.level],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 30, size: [0.001, 0.002], opacity: 0.04, colors: ['text', 'glow'], speed: 0.2 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['text', 'glow'], speed: 0.5,
  }),
  live: () => (typeof document === 'undefined' ? null : new RidgeLive()),
};
