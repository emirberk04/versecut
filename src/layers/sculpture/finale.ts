// The finale (user, 22 Dec 2026: "şaşırt beni"): when the last word has been sung, every word of
// the song comes back at once and writes itself, in the order it was sung, into the shape of the
// song's own object — a poster made of the whole lyric, signed with the title and the artist.
// After Apollinaire's calligrammes and the "whole script on one sheet" film posters.
//
// Pure layout (which word, where, how big) + one texture + one quad:
//   R ink · G when the word is written (0 … 1 through the song) · B a word of the hook
// so the shader writes the poster at any song time (seek-safe) without touching the canvas again.
import {
  CanvasTexture, CustomBlending, LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3, type Matrix4,
} from 'three';
import type { Plan } from '../../core/types';
import { isRtlLine } from '../../core/text/script';
import { lineSungEnd } from '../../plan/PlanBuilder';
import { wordKey } from '../text/typeSystem';
import type { RGB } from '../shared/color';

export const FINALE = {
  /** after the last word's end: the line has left by then */
  clear: 1.25,
  /** seconds the poster needs to be worth it */
  min: 3.6,
  /** it is gone this long before the song is over */
  tail: 0.35,
  /** writing takes this share of the window, at most writeMax seconds */
  write: 0.55,
  writeMax: 7,
  fade: 0.6,
  /** the poster: the shape's square is this tall (texture height = 1), its centre above the middle */
  shape: 0.8,
  /** smallest word height, × the shape */
  minSize: 1 / 62,
};

export interface FinaleWindow { start: number; written: number; end: number }

export function finaleWindow(plan: Plan | null): FinaleWindow | null {
  if (!plan) return null;
  let last = null;
  let songEnd = 0;
  let words = 0;
  for (const l of plan.lyrics.lines) { if (l.words.length) last = l; words += l.words.length; songEnd = Math.max(songEnd, l.end); }
  if (!last || words < 40) return null;
  const start = lineSungEnd(last) + FINALE.clear;
  const end = songEnd - FINALE.tail;
  if (end - start < FINALE.min) return null;
  return { start, written: start + Math.min(FINALE.writeMax, (end - start) * FINALE.write), end };
}

export interface PosterWord { text: string; x: number; y: number; size: number; order: number; hook: boolean }

/** inside(x, y): is this point (0..1, y up) of the shape's square in the shape? */
export type Inside = (x: number, y: number) => boolean;

/**
 * Set `words` into the shape row by row at the largest size at which all of them fit once; what is
 * left of the shape is filled by starting over. Widths are measured at size 1.
 */
export function setPoster(words: readonly { text: string; width: number; order: number; hook: boolean }[], inside: Inside, minSize = FINALE.minSize, rtl = false): PosterWord[] {
  if (!words.length) return [];
  const lead = 0.98, space = 0.24;
  const run = (size: number, wrap: boolean): { out: PosterWord[]; all: boolean } => {
    const out: PosterWord[] = [];
    let k = 0, laps = 0;
    const step = size * 0.2;
    for (let y = 1 - size; y > 0; y -= size * lead) {
      // free spans of this row: the letters' whole height must be inside
      let x = 0;
      while (x < 1) {
        const ok = (u: number) => inside(u, y + 0.08 * size) && inside(u, y + 0.38 * size) && inside(u, y + 0.68 * size);
        while (x < 1 && !ok(x)) x += step;
        const from = x;
        while (x < 1 && ok(x)) x += step;
        const to = x - step;
        let at = from;
        const row: PosterWord[] = [];
        while (to - at > 0) {
          const w = words[k];
          const width = w.width * size;
          if (at + width > to) break;
          row.push({ text: w.text, x: at, y, size, order: w.order, hook: w.hook });
          at += width + space * size;
          if (++k === words.length) { k = 0; laps++; if (!wrap) return { out, all: true }; }
        }
        // justified: the row's words share the air that is left, so the silhouette stays sharp
        if (row.length) {
          const air = to - (at - space * size);
          row.forEach((r, i) => { r.x += row.length > 1 ? (air * i) / (row.length - 1) : air / 2; });
          if (rtl) for (const r of row) r.x = from + to - r.x - (words.find((w) => w.text === r.text)?.width ?? 0) * size;
          out.push(...row);
        }
      }
    }
    return { out, all: laps > 0 };
  };
  let lo = minSize, hi = 0.2;
  if (!run(lo, false).all) return run(lo, true).out;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (run(m, false).all) lo = m; else hi = m; }
  return run(lo, true).out;
}

/** the song's words in the order they are sung; a very long lyric drops its repeated lines */
export function posterWords(plan: Plan, max: number): { text: string; order: number; hook: boolean }[] {
  const text = plan.lyrics.lines.filter((l) => l.words.length);
  const hook = new Set((plan.hook?.title ?? '').split(/\s+/).map(wordKey).filter((k) => k.length > 2));
  const count = text.reduce((n, l) => n + l.words.length, 0);
  let lines = text;
  if (count > max) { const seen = new Set<string>(); lines = text.filter((l) => { const k = l.text.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }
  const t0 = text[0].words[0].start, t1 = Math.max(t0 + 1, text[text.length - 1].end);
  return lines.flatMap((l) => l.words.map((w) => ({ text: w.text, order: Math.min(1, Math.max(0, (w.start - t0) / (t1 - t0))), hook: hook.has(wordKey(w.text)) })));
}

export interface PosterFace { url: string; case: (s: string) => string }
export interface PosterText { title: string; artist: string }

const TEX = 1536;

export class FinalePoster {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly tex: CanvasTexture;
  private readonly todo: PosterWord[];
  private readonly family: string;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  ready = false;

  private constructor(words: PosterWord[], family: string, caption: PosterText) {
    this.family = family;
    // the order it is written in is the order it stands in (a second lap would jump to the front)
    this.todo = words.map((w, i) => ({ ...w, order: i / words.length }));
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = TEX;
    const g = (this.g = this.canvas.getContext('2d', { alpha: false })!);
    g.fillStyle = '#000';
    g.fillRect(0, 0, TEX, TEX);
    g.textBaseline = 'alphabetic';
    // the signature under the shape: written last
    g.textAlign = 'center';
    const line = (s: string, size: number, y: number, hook: boolean) => {
      let px = size * TEX;
      g.font = `${px}px ${family}`;
      px *= Math.min(1, (0.9 * TEX) / Math.max(1, g.measureText(s).width));
      g.font = `${px}px ${family}`;
      g.fillStyle = `rgb(255,255,${hook ? 255 : 0})`;
      g.fillText(s, TEX / 2, TEX * y);
    };
    if (caption.title) line(caption.title, 0.075, 0.925, true);
    if (caption.artist) line(caption.artist, 0.03, 0.975, false);
    g.textAlign = 'left';
    this.tex = new CanvasTexture(this.canvas);
    this.tex.generateMipmaps = true;
    this.tex.minFilter = LinearMipmapLinearFilter;
    this.tex.magFilter = LinearFilter;
    this.tex.anisotropy = 4;
    this.material = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { u_map: { value: this.tex }, u_p: { value: 0 }, u_sign: { value: 0 }, u_alpha: { value: 0 }, u_text: { value: new Vector3() }, u_hero: { value: new Vector3() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D u_map; uniform float u_p, u_sign, u_alpha; uniform vec3 u_text, u_hero; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(u_map, vUv).rgb;
          if (c.r < 0.004) discard;
          float sig = 1.0 - step(0.165, vUv.y);
          float order = min(c.g / c.r, 1.0), hook = clamp(c.b / c.r, 0.0, 1.0);
          float age = sig > 0.5 ? u_sign : (u_p - order) * 9.0;
          float on = smoothstep(0.0, 0.35, age);
          // freshly written words glow in the hero's colour, then settle; the hook keeps it
          float hot = max(step(0.5, hook), exp(-2.5 * max(age - 0.2, 0.0)));
          float a = c.r * on * u_alpha * mix(0.86, 1.0, hot);
          gl_FragColor = vec4(mix(u_text, u_hero, hot) * a, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.renderOrder = 102;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** null: the shape cannot carry the text (a thin line drawing) */
  static async make(plan: Plan, inside: Inside, face: PosterFace | null, caption: PosterText): Promise<FinalePoster | null> {
    let family = 'sans-serif';
    if (face) {
      try {
        const f = new FontFace('MV Finale', `url(${face.url})`);
        await f.load();
        document.fonts.add(f);
        family = '"MV Finale", sans-serif';
      } catch { /* the fallback still makes a poster */ }
    }
    const g = document.createElement('canvas').getContext('2d')!;
    g.font = `100px ${family}`;
    const cas = face?.case ?? ((s: string) => s);
    const list = posterWords(plan, 700).map((w) => ({ ...w, text: cas(w.text) })).filter((w) => w.text.trim());
    const words = setPoster(list.map((w) => ({ ...w, width: g.measureText(w.text).width / 100 })), inside, FINALE.minSize, isRtlLine(list.slice(0, 20).map((w) => w.text).join(' ')));
    if (words.length < 30) return null;
    return new FinalePoster(words, family, { title: cas(caption.title), artist: cas(caption.artist) });
  }

  /** draw some more words; the texture goes up once, when all are there */
  work(budgetMs = 3): void {
    if (this.ready) return;
    const g = this.g;
    const t0 = performance.now();
    const S = FINALE.shape * TEX, ox = (TEX - S) / 2, oy = 0;
    while (this.todo.length) {
      const w = this.todo.pop()!;
      g.font = `${w.size * S}px ${this.family}`;
      g.fillStyle = `rgb(255,${Math.round(255 * w.order)},${w.hook ? 255 : 0})`;
      g.fillText(w.text, ox + w.x * S, oy + (1 - w.y) * S);
      if (performance.now() - t0 > budgetMs) return;
    }
    this.tex.needsUpdate = true;
    this.ready = true;
  }

  set(p: { matrix: Matrix4; progress: number; sign: number; alpha: number; text: RGB; hero: RGB }): void {
    const u = this.material.uniforms;
    this.mesh.visible = this.ready && p.alpha > 0.003 && p.progress > 0;
    u.u_p.value = p.progress * 1.12; u.u_sign.value = p.sign; u.u_alpha.value = p.alpha;
    (u.u_text.value as Vector3).set(...p.text);
    (u.u_hero.value as Vector3).set(...p.hero);
    this.mesh.onBeforeRender = (_r, _s, camera) => { this.mesh.matrixWorld.multiplyMatrices(camera.matrixWorld, p.matrix); };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.tex.dispose();
  }
}
