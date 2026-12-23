// Söz duvarı — the song's own words as the background: a dim wall of its lyric tokens (hero
// words and hooks weighted more, see ./typeWallText.ts) in rows that scroll slowly at
// different speeds, some reversed; a few rows switch to the accent ink on the beat (hard
// flip, not a fade). Electronic, trip-hop, hip-hop / rap, alternative, wordy / political /
// abstract lyrics — dense songs (many words per second) favour it.
// Reference spirit: UVA's word wall for Massive Attack's 100th Window tour, Ryoji Ikeda's
// test pattern, the per-song symbol systems of Bon Iver's 22, A Million — type as texture,
// read only when you look for it. The lyric in front stays full brightness: the wall is
// ≈ 10–20 % luminance and sinks further behind the text.
// Story (package 22): the wall remembers. It starts with a few lit rows and fills with the song's words as
// they are sung; at the end the rows go out again. The rows the voice crosses light up round the
// word, accent rows change on the snare.
import type { SceneDef } from './types';
import { buildTypeWallTexture, prepareTypeWall } from './typeWallText';

const fragment = /* glsl */ `
// u_a: x row height (screen heights), y scroll speed, z wall brightness, w accent row share
// u_b: x/y seeds, z outline row share, w flip clock (beats / 2 or seconds)
// u_texInfo: x atlas rows, y row aspect (atlas row width / height)
vec3 sceneColor(vec2 p) {
  float H = u_a.x;
  float rows = max(1.0, u_texInfo.x);
  float jy = p.y / H;
  float j = floor(jy);
  float fy = fract(jy);
  vec2 rh = hash22(vec2(j, 3.1) + u_b.xy * 40.0);
  float row = floor(rh.x * rows);
  float dir = rh.y < 0.42 ? -1.0 : 1.0;
  float sp = (0.35 + 0.9 * hash12(vec2(j, 9.7) + u_b.yx)) * u_a.y * dir;
  float x = p.x / (H * u_texInfo.y) + u_travel * sp * 0.012 + rh.y * 5.0;
  // glyphs sit in the middle ~80 % of a row; keep the sample inside the atlas row
  // (the canvas is uploaded flipped: v = 1 is the atlas top, a screen row's bottom maps lower in v)
  float v = 1.0 - (row + 0.5 - (fy - 0.5) * 0.96) / rows;
  vec4 tx = texture2D(u_tex, vec2(x, v));
  bool outline = hash12(vec2(j, 21.3) + u_b.xy) < u_b.z;

  // a few rows flip to the accent ink on the beat (state = flip clock, hard)
  float k = floor(u_b.w);
  bool flip = hash12(vec2(j * 1.7, k) + u_b.xy * 13.0) < u_a.w;
  float glyph = (outline && !flip) ? tx.g : tx.r;

  vec3 ground = vec3(u_deepLab.x * 0.9, u_deepLab.yz);
  // 10-song test (HUMBLE.): at 0.3 of the way to the ceiling the wall vanished on dark / grey
  // covers; round 3: still too faint — 0.7 of the way, always ≥ 0.16 L above the ground
  // (never above the ceiling, which is what the lyric's contrast is measured against)
  float inkL = min(ceilLab().x, max(mix(u_deepLab.x, ceilLab().x, 0.7), ground.x + 0.16));
  vec3 ink = vec3(inkL, mix(u_deepLab.yz, u_midLab.yz, 0.7));
  vec3 hot = capL(vec3(u_accentLab.x, u_accentLab.yz * 1.1), 0.78);
  // round 3 (user): the lyric must not cast a dark patch on the wall — the wall stays even
  // behind it; the ink ceiling keeps the lyric's contrast (meta.textScrim keeps a light scrim)
  // rows come on one by one with the song, the chorus lights them all
  float lit = smoothstep(-0.05, 0.12, max(0.22 + 0.55 * AGE, 1.3 * TIDE) * (1.0 - 0.75 * TURN) - hash12(vec2(j, 55.0) + u_b.xy));
  float bright = u_a.z * (0.22 + 0.78 * lit);
  float voice = clamp(0.8 * wordGlow(p, 0.16) + 0.9 * wordRings(p, 0.6, 0.08), 0.0, 1.0);
  vec3 lab = mix(ground, flip ? hot : ink, glyph * (flip ? 0.75 : 1.0) * bright);
  lab = mix(lab, hot, glyph * voice * 0.85);
  // hairline rules between some rows (test-pattern feel)
  float rule = (1.0 - aastep(0.012, fy)) * step(0.72, hash12(vec2(j, 41.0) + u_b.yx));
  lab.x = mix(lab.x, ink.x, rule * 0.5 * bright);
  return oklabToLinear(lab);
}
`;

export const typeWallScene: SceneDef = {
  meta: { id: 'type-wall', label: 'Söz duvarı', mood: 'elektronik, trip-hop, rap, alternatif, yoğun / soyut sözler', resolution: 0.6, rtMax: 2048, families: ['raw', 'editorial'] },
  fragment,
  params(d, v) {
    const locked = d.beatLocked > 0.5;
    return {
      a: [
        0.058 + 0.02 * v.r[0],
        v.speed * (0.6 + 0.5 * d.level),
        0.84 + 0.06 * d.level + 0.05 * d.bass,
        0.05 + 0.1 * d.level * (1 - 0.6 * d.calm),
      ],
      b: [v.r[1], v.r[2], 0.2 + 0.25 * v.r[3], locked ? d.beat / 2 : d.time / 1.1],
    };
  },
  particles: (v) => ({
    mode: 'dust', count: 80, size: [0.0015, 0.003], opacity: 0.07, colors: ['glow', 'text'], speed: 0.4 * v.speed,
  }),
  motifs: () => ({
    mode: 'twinkle', count: 10, size: [0.003, 0.006], opacity: 0.15, colors: ['text', 'glow'], speed: 1,
  }),
  texture: buildTypeWallTexture,
  prepareTexture: (input) => { prepareTypeWall(input); },
};
