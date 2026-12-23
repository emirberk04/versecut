// Kömür palimpsest — one sheet for the whole song. The line's concept is drawn on it in
// charcoal, large, stroke by stroke as the line is sung; when the next drawing starts the
// previous one is rubbed out — but never completely: its trace stays, and as the song goes on the
// sheet fills with layer upon layer of ghosts, eraser smears and finger marks.
// Reference: William Kentridge's Drawings for Projection (1989–): films animated by drawing,
// erasing and redrawing on ONE sheet, so every frame carries the residue of the ones before it.
// The subject here is hand and time, not print: nothing is flat, nothing is clean.
// What is drawn: the same Tabler outlines the decor layer redraws by hand (roughIcon), chosen
// from the lyrics' concepts (./palimpsestPlan.ts — ≤ 6 per section, ≥ 5 s apart); a song without
// concept drawings gets abstract hand marks. The sheet at any moment is a pure function of the
// plan and song time (seek-safe): the newest drawing by its progress, older ones by their rank.
// Dark polarity: a sheet rubbed solid with charcoal, the drawing made with the ERASER (light
// lines lifted out of the dark — Kentridge's own subtractive technique), ghosts as paler lifts.
// Light paper (native): off-white stock, black charcoal, grey ghosts.
// The drawing never slides (it is on paper): it simply stays faint where the lyric is.
import type { SceneDef, SceneLive, SceneLiveInput } from './types';
import {
  GHOST_DECAY, GHOST_LEFT, LAYERS, buildPalimpsestTexture, palimpsestLayers, palimpsestSchedule, preparePalimpsest, type PalimpsestLayer,
} from './palimpsestPlan';

const fragment = /* glsl */ `
// u_a: x tooth (grain) scale, y smear amount, z stick pressure, w ghost strength
// u_b: x/y seeds, z rub direction (rad), w sheet unevenness
// u_live: 6 × (cell, draw 0..1, left 0..1 (what the rubbing left), cx, cy, size); [36] layers
// u_texInfo: x atlas columns, y atlas rows
vec2 pal(vec2 p, int i, float tooth) {
  int o = i * 6;
  float cell = u_live[o];
  float size = max(u_live[o + 5], 1e-3);
  vec2 q = (p - vec2(u_live[o + 3], u_live[o + 4])) / size + 0.5;
  float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0) * step(float(i) + 0.5, u_live[36]);
  vec2 cxy = vec2(mod(cell, u_texInfo.x), floor(cell / u_texInfo.x));
  vec2 uv = (cxy + vec2(clamp(q.x, 0.01, 0.99), 1.0 - clamp(q.y, 0.01, 0.99))) / u_texInfo.xy;
  uv.y = 1.0 - uv.y;
  vec4 tx = texture2D(u_tex, uv);
  vec4 soft = texture2D(u_tex, uv, 3.5);
  // the hand: only what the stick has passed so far
  float prog = u_live[o + 1] * 1.03;
  float shown = 1.0 - smoothstep(prog - 0.035, prog, tx.g);
  float shownSoft = 1.0 - smoothstep(prog - 0.1, prog + 0.02, soft.g);
  // charcoal catches on the paper's tooth: dense strokes cover, light ones break up
  float c = smoothstep(tooth * 0.55, tooth * 0.55 + 0.42, tx.r * u_a.z) * shown;
  float dust = soft.r * shownSoft;
  return vec2(c, dust) * inside;
}

vec3 sceneColor(vec2 p) {
  float top = ceilLab().x;
  // paper tooth and the sheet's own unevenness (pinned to the sheet)
  float tooth = 0.5 + 0.5 * gnoise(p * u_a.x) * 0.9 + 0.25 * gnoise(p * u_a.x * 2.7 + 4.0);
  vec2 rd = vec2(cos(u_b.z), sin(u_b.z));
  float rub = gnoise(vec2(dot(p, rd) * 1.6, dot(p, vec2(-rd.y, rd.x)) * 11.0) + u_b.xy * 9.0);
  float cloud = fbm3(p * 1.3 + u_b.yx * 5.0);

  float mark = 0.0;    // line work
  float smear = 0.0;   // charcoal dust / smudge around it
  for (int i = 0; i < ${LAYERS}; i++) {
    vec2 m = pal(p, i, tooth);
    float left = u_live[i * 6 + 2];
    // a rubbing is uneven: swipes of the cloth take more here, less there
    float swipe = 0.55 + 0.45 * smoothstep(-0.25, 0.35, gnoise(vec2(dot(p, rd) * 2.2 + float(i) * 3.1, dot(p, vec2(-rd.y, rd.x)) * 14.0)));
    float keep = mix(left * swipe, 1.0, step(0.999, left));
    mark = max(mark, m.x * keep);
    // what the cloth took from the line it spread around it
    smear = max(smear, m.y * mix(u_a.y, u_a.y * 0.35, step(0.999, left)) * (0.4 + 0.6 * keep));
  }
  // package 22, story: the hand presses harder as the song rises, the cloth wipes the sheet at its
  // end; a hero word smudges the charcoal where it was said (dust pressed into the paper's tooth)
  mark *= (0.7 + 0.3 * smoothstep(0.0, 0.6, TIDE)) * (1.0 - 0.65 * TURN);
  smear = max(smear, (0.55 * wordWake(p, 0.22, 1.8) + 0.25 * wordGlow(p, 0.16)) * tooth * (0.6 + 0.8 * abs(rub)));

  // dark: charcoal ground, eraser lines.  paper: stock, charcoal lines.
  float gL = groundFor(top * 0.62, 0.22, 1.0);
  vec3 dGround = vec3(gL + u_b.w * (0.035 * cloud + 0.02 * rub) - 0.02 * (1.0 - tooth), mix(u_deepLab.yz, u_midLab.yz, 0.5) * 0.35);
  vec3 dLine = vec3(topAt(p, 0.97), u_glowLab.yz * 0.2);
  vec3 dLab = mix(dGround, dLine, mark);
  dLab.x += (dLine.x - dGround.x) * 0.42 * smear * (1.0 - mark);
  vec3 pGround = vec3(0.925 + u_b.w * (0.022 * cloud + 0.012 * rub) - 0.018 * (1.0 - tooth), ceilLab().yz * 0.08 + vec2(0.002, 0.014));
  vec3 pLine = vec3(0.17, u_deepLab.yz * 0.25);
  vec3 pLab = mix(pGround, pLine, mark * 0.94);
  pLab.x -= 0.16 * smear * (1.0 - mark);
  vec3 lab = mix(dLab, paperGuard(pLab, p), u_paper);
  // a lit sheet: a very soft fall-off to the corners
  lab.x *= 0.95 + 0.05 * (1.0 - smoothstep(0.3, 1.1, length(screenPos() * vec2(0.6, 1.0))));
  return oklabToLinear(lab);
}
`;

/** Live helper: the plan's schedule → the layers on the sheet at this song time. */
export class PalimpsestLive implements SceneLive {
  private readonly layers: PalimpsestLayer[] = [];

  update(input: Pick<SceneLiveInput, 'frame' | 'plan' | 'seed' | 'drive'>, out: Float32Array): void {
    const s = palimpsestSchedule(input.plan, input.seed);
    const layers = palimpsestLayers(s, input.frame.time, input.drive.aspect, this.layers);
    out.fill(0, 0, LAYERS * 6 + 1);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      const o = i * 6;
      out[o] = l.cell;
      out[o + 1] = l.draw;
      // 1 = untouched; a rubbed-out drawing keeps GHOST_LEFT, less with every later rubbing
      out[o + 2] = l.rank === 0 ? 1 : (1 + (GHOST_LEFT - 1) * l.erase) * GHOST_DECAY ** Math.max(0, l.rank - 1);
      out[o + 3] = l.x;
      out[o + 4] = l.y;
      out[o + 5] = l.size;
    }
    out[36] = layers.length;
  }

  dispose(): void { /* nothing owned */ }
}

export const charcoalPalimpsestScene: SceneDef = {
  meta: {
    id: 'charcoal-palimpsest', label: 'Kömür palimpsest', mood: 'folk, akustik, singer-songwriter, anı / özlem; el ve zaman',
    resolution: 0.5, rtMax: 1800, fog: 0.15, paperNative: true, families: ['editorial', 'dreamy', 'raw'],
  },
  fragment,
  params(d, v) {
    return {
      a: [150 + 60 * v.warp, 0.5 + 0.2 * v.r[0], 1.15 + 0.25 * d.level, 1],
      b: [v.r[1], v.r[2], 0.4 + 1.2 * v.r[3], 1],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 50, size: [0.0012, 0.003], opacity: 0.06, colors: ['text', 'glow'], speed: 0.3 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 3, size: [0.002, 0.004], opacity: 0.04, colors: ['text', 'glow'], speed: 0.5,
  }),
  texture: buildPalimpsestTexture,
  prepareTexture: (input) => { preparePalimpsest(input); },
  live: () => new PalimpsestLive(),
};
