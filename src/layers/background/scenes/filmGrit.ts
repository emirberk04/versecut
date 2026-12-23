// Film kiri — Kyle Cooper's "Se7en" titles lineage: a stark near-black frame of damaged film.
// Hand-scratched vertical scratches that live for a few frames, dust and hair, etched stains in
// the emulsion, gate weave, a little flicker and a soft vertical light smear — all stepped at
// 12 fps ("on twos"), like a physical print. Dark, aggressive, industrial, metal, horror /
// anxious / obsessive lyrics; negative valence + high energy.
// Reaction: onsets → scratch bursts; back-beats (2 and 4, locked grid only) → a small frame
// jitter and a very short, dim flash (capped, decays within ~0.1 beat: never a strobe). Only
// the background is damaged — the lyric layer stays perfectly stable.
// Story (package 22): a print wearing out. Clean-ish stock at first, more scratches with the song; heat eats
// in from the edges with age and after the last chorus the film burns through. A hero word is
// scratched into the emulsion: it lights up round it. The gate jumps on the snare.
import type { SceneDef } from './types';

const fragment = /* glsl */ `
// u_a: x scratch density 0..1, y flash (OKLab L, capped), z gate weave (screen heights), w stain amount
// u_b: x/y seeds, z flicker amount, w back-beat jitter (screen heights)
vec3 sceneColor(vec2 p) {
  float fr = floor(u_time * 12.0);               // film frame (12 fps)
  // gate weave + back-beat jitter: the whole frame shifts a little per frame
  vec2 weave = (hash22(vec2(fr, 3.7) + u_b.xy) - 0.5) * u_a.z
             + (hash22(vec2(floor(u_beat), 8.1)) - 0.5) * u_b.w;
  vec2 s = screenPos() + weave;                  // on the film (scratches, dust)
  vec2 q = p + weave;                            // in the picture (stains)
  float hold = textHold();

  // ground: near black, lifted by etched stains and the scratched emulsion grain
  // (OKLab L: 0.12 ≈ near black, the stains lift it to ≈ 0.3 — visible but still a dark frame)
  float gL = groundFor(max(u_deepLab.x * 0.6, 0.12), 0.22, 0.9);
  vec3 lab = vec3(gL, u_deepLab.yz * 0.55);
  float stain = fbm3(q * 2.6 + u_b.xy * 30.0);
  float etch = smoothstep(-0.2, 0.35, stain) * (0.55 + 0.45 * smoothstep(-0.3, 0.3, fbm3(q * 7.0 + 4.0)));
  lab.x += u_a.w * 0.17 * etch;
  // tinted the cover's mid in the stains (a print, not pure black)
  lab.yz = mix(lab.yz, u_midLab.yz * 1.1, 0.7 * clamp(etch, 0.0, 1.0) * u_a.w);
  // fine vertical emulsion streaks (static in the picture)
  lab.x += 0.028 * gnoise(vec2(q.x * 170.0, q.y * 1.5 + u_b.x * 9.0)) + 0.02 * gnoise(vec2(q.x * 46.0, q.y * 0.8 - u_b.y * 5.0));

  // scratches: up to 9 per frame; each lives ~6 frames at a fixed x with a per-frame wobble
  float bright = 0.0;
  float darkS = 0.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float life = floor((fr + fi * 2.3) / 6.0);
    vec2 h = hash22(vec2(life * 1.37 + fi, fi * 9.1) + u_b.xy * 17.0);
    if (h.y > u_a.x) continue;
    float x = (h.x - 0.5) * 2.0 * u_halfSize.x + 0.0015 * sin(fr * 1.7 + fi);
    float y0 = (hash12(vec2(life, fi + 3.0)) - 0.5) * 1.4;
    float len = 0.25 + 0.9 * hash12(vec2(fi, life + 5.0));
    float inY = smoothstep(len * 0.5, len * 0.5 - 0.06, abs(s.y - y0));
    float w = 0.0014 + 0.0022 * hash12(vec2(fi * 3.0, life));
    float d = abs(s.x - x - 0.004 * sin(s.y * 9.0 + fi));
    float line = (1.0 - aastep(w, d)) * inY;
    if (hash12(vec2(fi, life * 2.0)) < 0.7) bright = max(bright, line * (0.75 + 0.25 * h.y));
    else darkS = max(darkS, line);
  }
  // dust and hair: per frame, sparse specks on the film
  vec2 dc = s * 38.0;
  vec2 did = floor(dc);
  vec2 dh = hash22(did + fr * 0.731);
  float speck = 0.0;
  if (dh.x < 0.05 + 0.07 * u_a.x) {
    vec2 o = fract(dc) - 0.25 - 0.5 * hash22(did * 1.3 + fr);
    float r = 0.06 + 0.16 * dh.y;
    speck = 1.0 - aastep(r, length(o * vec2(1.0, 0.6 + dh.y)));
  }
  float speckLight = speck * step(0.6, hash12(did + fr * 1.1));
  float speckDark = speck - speckLight;

  float keep = 1.0 - 0.7 * hold;
  vec3 scratchCol = inkAt(u_glowLab, ceilLab().x * 1.1, 0.0);
  scratchCol.yz *= 0.35;
  lab = mix(lab, scratchCol, clamp(bright + speckLight * 0.8, 0.0, 1.0) * keep);
  lab.x *= 1.0 - 0.6 * clamp(darkS + speckDark, 0.0, 1.0);

  lab = lightUp(lab, (0.5 + 0.5 * etch) * (0.5 * wordWake(p, 0.3, 0.6) + 0.25 * wordGlow(p, 0.2)));
  // heat: the edge of the frame browns with age and finally melts
  float edge = max(abs(s.x) / u_halfSize.x, abs(s.y) / u_halfSize.y) + 0.22 * fbm3(s * 3.0 + u_b.xy * 9.0) + 0.05 * gnoise(s * 14.0 + fr * 0.03);
  float line0 = 1.12 - 0.12 * AGE - 0.45 * TURN;
  float burnt = smoothstep(line0 - 0.18, line0, edge);
  float ember = exp(-pow((edge - line0) / 0.035, 2.0)) * smoothstep(0.15, 0.6, AGE);
  lab = mix(lab, vec3(max(lab.x, ceilLab().x * 0.55), u_accentLab.yz * 0.7), burnt * 0.7 * smoothstep(0.1, 0.5, AGE));
  lab = mix(lab, vec3(ceilLab().x, u_accentLab.yz * 1.2), ember * 0.9);
  // flicker + soft vertical light smear (a leak drifting across the gate, stepped)
  float smearX = (hash12(vec2(floor(fr / 9.0), 2.0) + u_b.yx) - 0.5) * 2.0 * u_halfSize.x;
  lab.x += 0.05 * exp(-pow((s.x - smearX) / 0.18, 2.0)) * (1.0 - 0.5 * hold) * (0.3 + 0.7 * textKeepOut(p, 0.04, 0.15));
  lab.x *= 1.0 + u_b.z * (hash12(vec2(fr, 1.3)) - 0.5);
  lab.x += u_a.y;
  // heavy vignette (the gate)
  lab.x *= 0.78 + 0.22 * (1.0 - smoothstep(0.3, 1.0, length(screenPos() * vec2(0.62, 1.0))));
  return oklabToLinear(lab);
}
`;

/** back-beat envelope at a scene beat clock (even numbers = the snare, ../drive.ts): 1 on the beat, gone in ~0.1 beat */
export function backBeat(beat: number, locked: number): number {
  if (locked < 0.5) return 0;
  const idx = Math.floor(beat);
  if (idx % 2 !== 0) return 0;
  return Math.exp(-(beat - idx) * 30);
}

/** dim flash cap (OKLab L added on a back-beat) */
export const FILM_FLASH_MAX = 0.05;

export const filmGritScene: SceneDef = {
  meta: { id: 'film-grit', label: 'Film kiri', mood: 'karanlık, agresif, endüstriyel, metal, korku, takıntı', resolution: 0.6, rtMax: 2048, fog: 0.4, families: ['raw', 'cinematic'] },
  fragment,
  params(d, v) {
    const bb = backBeat(d.beat, d.beatLocked) * (1 - 0.75 * d.calm);
    return {
      a: [
        Math.min(1, 0.12 + 0.55 * d.story.tide + 0.2 * d.story.age + 0.4 * d.spark),
        FILM_FLASH_MAX * bb * (0.6 + 0.4 * d.level),
        0.0018 * (0.6 + 0.4 * v.warp),
        0.6 + 0.4 * v.r[2],
      ],
      b: [v.r[0], v.r[1], 0.06, 0.004 * bb],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 120, size: [0.0015, 0.003], opacity: 0.08, colors: ['glow', 'text'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 8, size: [0.003, 0.005], opacity: 0.1, colors: ['text', 'glow'], speed: 1,
  }),
};
