// Runtime of the text materials + deliberate imperfections, owned by the TextLayer.
//
// Per frame: which material(s) the lyric is made of (the scene's, crossfading with it — ./choose.ts),
// which imperfections the song has (./imperfect.ts), the frame-global shader values (ground / glow
// colours, scene plane, dither cell, film frame). Per word: the material state the shader reads
// (MaterialText.matWord) and troika's outline pass, which a material may own when the word's pose
// does not need it (entrance blur halo, outline-only stroke and the cover fill own it first):
//   neon / light   halation: a soft blur in the glow colour
//   glass          the fog ridge: a faint pale blur where the wipe meets the condensation
//   cutpaper       paper fibre only (no drop shadow)
//   misreg         the second ink plate, 1–3 px out of register (screen / riso / ink / cut paper)
// plus the glass drip, the film gate weave and scratch, and the hand-lettered heroes' face.
import { Color, SRGBColorSpace } from 'three';
import type { DirectorFrame, Plan } from '../../../core/types';
import { getMotionOverrides } from '../../../debug/overrides';
import { visualInfo } from '../../../debug/visualInfo';
import { calmTarget } from '../../background/drive';
import type { PaletteStore } from '../../shared/paletteStore';
import type { SceneLink } from '../../shared/sceneLink';
import type { Viewport } from '../../types';
import { FONTS, isFontAvailable, type FontEntry } from '../fonts';
import { rng } from '../../../plan/seed';
import { mixSeed } from '../../../plan/PlanBuilder';
import type { TypeRole } from '../typeSystem';
import {
  DRIP, IGNITE, UNLIT_OPACITY, describeMix, dripFor, gateWeave, igniteFlicker, materialIndex, materialMix, materialWeight, scratchAt,
  type MaterialMix, type TextMaterialId,
} from './choose';
import {
  LINEAR_ENTRANCES, WOBBLE, describeProfile, humanOffset, imperfectionProfile, misregOffset, onTwos, payoffWords, planHandHeroes, plateInk,
  shiftProgress, type ImperfectProfile, type HandPlan,
} from './imperfect';
import { MAT_GLOBALS, createWordMat, type MaterialText, type WordMat } from './MaterialText';
import { liveQuality } from '../../../stage/qualityState';

/** outline-pass looks, per material (troika percentages of the font size; opacity normal / hero) */
const HALO: Partial<Record<TextMaterialId, { blur: [string, string]; opacity: [number, number] }>> = {
  neon: { blur: ['9%', '15%'], opacity: [0.3, 0.46] },
  light: { blur: ['20%', '30%'], opacity: [0.03, 0.045] },
  // the ridge of fog the finger pushed up around the wiped letters
  glass: { blur: ['5%', '7%'], opacity: [0.1, 0.16] },
};
/** materials that print (the misregistered plate belongs to them) */
const PRINT: readonly TextMaterialId[] = ['ink', 'screen', 'riso', 'cutpaper'];

const toLin = (c: readonly number[], out: Color): Color => out.setRGB(c[0], c[1], c[2], SRGBColorSpace);

export interface WordStyle {
  mat: WordMat;
  isHero: boolean;
  /** the word is cover-filled (its own look): no material */
  cover: boolean;
  /** pose blur / stroke this frame (they own troika's outline pass) */
  blur: number;
  stroke: number;
  /** final opacity of the mesh */
  opacity: number;
  /** local units per screen pixel at the word (misregistration), 0 = unknown */
  pxLocal: number;
  /** word advance width (local units) */
  width: number;
  /** seed of the word (line variant seed ⊕ word index) */
  seed: number;
  time: number;
}

export class TextMaterials {
  mix: MaterialMix = { a: 'plain', b: 'plain', t: 0 };
  profile: ImperfectProfile = { twos: false, misreg: false, hand: false, wobble: false, timing: false };
  hand: HandPlan = { font: null, lines: new Set() };
  private plan: Plan | null = null;
  private payoffs = new Map<number, Set<number>>();
  private beat = { index: 0, locked: false };
  private calm = 0;
  private readonly glow = new Color(1, 1, 1);
  private readonly plate = new Color(1, 0.3, 0.5);
  private readonly ground = new Color(0, 0, 0);
  private info = '';

  setPlan(plan: Plan | null): void {
    this.plan = plan;
    this.payoffs = payoffWords(plan);
    this.hand = { font: null, lines: new Set() };
  }

  /** Once the cmap lock is known: the song's hand-lettered heroes (and their face). */
  planHand(plan: Plan, lyricsText: string, fonts: readonly FontEntry[] = FONTS): FontEntry | null {
    const forced = getMotionOverrides().imperfect;
    const prof = imperfectionProfile({ kit: plan.styleKit, forced });
    this.hand = planHandHeroes({
      plan, kit: plan.styleKit, enabled: prof.hand, forceAll: forced === 'hand' || forced === 'all', fonts,
      available: (f) => isFontAvailable(f, lyricsText, ['none']), random: rng(mixSeed(plan.seed, 0x4a4d)),
    });
    return this.hand.font;
  }

  /** The type role of a hand-lettered hero on this line, or null. */
  handRole(lineIndex: number): TypeRole | null {
    const font = this.hand.font;
    if (!font || !this.hand.lines.has(lineIndex)) return null;
    return { role: 'accent', font, transform: 'none', tracking: 0, scale: 1 };
  }

  /** Per frame, before any word is styled. */
  frame(frame: DirectorFrame, link: SceneLink | null, palette: PaletteStore | null, vp: Viewport | null): void {
    const ov = getMotionOverrides();
    const paper = palette?.paper ?? 0;
    const kit = this.plan?.styleKit ?? null;
    this.mix = materialMix(
      { neutralId: link?.neutralId ?? null, id: link?.id ?? null, fade: link?.fade ?? 0 },
      { paper, kit: kit?.primary ?? null }, ov.textmat,
    );
    this.profile = imperfectionProfile({ kit, sceneId: ov.textmat && ov.textmat !== 'off' ? ov.textmat : link?.id ?? null, paper, forced: ov.imperfect });
    // package 22: the type moves with the voice only, so the print's slip is not nudged by the beat
    this.beat = { index: 0, locked: false };
    this.calm = calmTarget(frame);
    const g = MAT_GLOBALS;
    g.a = materialIndex(this.mix.a);
    g.b = materialIndex(this.mix.b);
    g.t = this.mix.t;
    g.time = Math.floor(frame.time * 12) % 997;
    const roles = palette?.roles;
    if (roles) {
      toLin(roles.deep, this.ground);
      toLin(roles.glow, this.glow);
      // the second plate: a spot ink from the cover, far in hue from the type
      toLin(plateInk(roles), this.plate);
    }
    g.ground[0] = this.ground.r; g.ground[1] = this.ground.g; g.ground[2] = this.ground.b;
    g.glow[0] = this.glow.r; g.glow[1] = this.glow.g; g.glow[2] = this.glow.b;
    if (link) {
      g.view[0] = link.view.x; g.view[1] = link.view.y; g.view[2] = link.view.zoom; g.view[3] = link.view.roll;
      g.res[2] = link.ditherCell;
      const l = link.light;
      g.key[0] = l.x; g.key[1] = l.y; g.key[2] = Math.min(1, l.k) * (1 - paper); g.key[3] = link.wet;
      g.keyCol[0] = l.rgb[0]; g.keyCol[1] = l.rgb[1]; g.keyCol[2] = l.rgb[2];
    }
    if (vp) { g.res[0] = vp.pxWidth * vp.pixelRatio; g.res[1] = vp.pxHeight * vp.pixelRatio; }
    if (g.res[2] <= 0 && materialWeight(this.mix, 'dither') > 0) g.res[2] = 1 / 125;
    if (import.meta.env?.DEV) this.report();
  }

  weight(id: TextMaterialId): number {
    return materialWeight(this.mix, id);
  }

  // ---- motion (pose pass) -------------------------------------------------------------

  /**
   * The entrance progress a word is posed with: the human offset (hand-made kits, never payoff
   * words) and the drawings on twos (not linear entrances).
   */
  enterProgress(p: number, durSec: number, entranceId: string, lineIndex: number, wordIndex: number, seed: number): number {
    let q = p;
    if (this.profile.timing) {
      const pay = this.payoffs.get(lineIndex)?.has(wordIndex) ?? false;
      // early only: the entrance is timed to be readable on the sung onset (director/readLead.ts),
      // a late human offset would make the word read late
      q = shiftProgress(q, -Math.abs(humanOffset(seed, lineIndex, wordIndex, pay)), durSec);
    }
    if (this.profile.twos && !LINEAR_ENTRANCES.has(entranceId)) q = onTwos(q, durSec);
    return q;
  }

  /** The line's exit progress, on twos when the song animates on twos (exit length ≈ ½ beat). */
  exitProgress(p: number, beatSec: number, entranceId: string): number {
    if (!this.profile.twos || LINEAR_ENTRANCES.has(entranceId)) return p;
    return onTwos(p, Math.max(0.12, Math.min(0.45, 0.5 * beatSec)));
  }

  /** Neon: brightness of a word just lit (tube ignition), 1 elsewhere. */
  ignite(sinceAppear: number, seed: number): number {
    const w = this.weight('neon');
    if (w <= 0 || sinceAppear >= IGNITE.sec) return 1;
    return 1 - w + w * igniteFlicker(sinceAppear, seed);
  }

  /** Neon: opacity of the unlit glass of a word not lit yet (0 = hidden as usual). */
  unlitOpacity(): number {
    return UNLIT_OPACITY * this.weight('neon');
  }

  /** Film: the gate weave of the lyric this frame (stage units). */
  weave(time: number): { x: number; y: number } {
    const w = this.weight('film');
    if (w <= 0) return { x: 0, y: 0 };
    const v = gateWeave(time, this.plan?.seed ?? 0);
    return { x: v.x * w, y: v.y * w };
  }

  /** Glass: does this hero line drip (and how far is it grown / faded at `t` after landing)? */
  dripState(lineIndex: number, sinceLand: number, plan = this.plan): { letter: number; len: number; alpha: number } | null {
    if (this.weight('glass') <= 0.5 || !plan) return null;
    const d = dripForLine(plan.seed, lineIndex);
    if (!d) return null;
    const t = sinceLand - d.delay;
    if (t <= 0) return null;
    const grow = Math.min(1, t / DRIP.growSec);
    const eased = 1 - (1 - grow) ** 2;
    const fade = t > DRIP.growSec + DRIP.holdSec ? Math.max(0, 1 - (t - DRIP.growSec - DRIP.holdSec) / 0.8) : 1;
    return { letter: d.letter, len: eased * DRIP.lengthEm * 100, alpha: 0.6 * fade * this.weight('glass') };
  }

  // ---- styling (write pass) -----------------------------------------------------------

  /** Material state of one word + the outline pass of its meshes (after the layer's own blur / stroke / cover styling). */
  style(s: WordStyle, meshes: readonly MaterialText[]): void {
    const m = s.mat;
    m.strength = s.cover ? 0 : 1;
    m.hero = s.isHero ? 1 : 0;
    m.wobble[0] = this.profile.wobble ? (WOBBLE.maxDeg * Math.PI) / 180 : 0;
    m.wobble[1] = this.profile.wobble ? WOBBLE.maxEm * 100 : 0;
    // film: a rare scratch through the hero
    const sc = s.isHero && this.weight('film') > 0 ? scratchAt(s.time, s.seed) : null;
    m.scratch[0] = sc ? sc.x * s.width : 0;
    m.scratch[1] = sc ? sc.strength * this.weight('film') : 0;
    // print: the second plate
    let print = 0;
    for (const id of PRINT) print += this.weight(id);
    const misreg = this.profile.misreg && !s.cover && s.pxLocal > 0 ? Math.min(1, print) : 0;
    if (misreg > 0) {
      const o = misregOffset(s.seed, this.beat, this.calm);
      m.misreg[0] = o.x * s.pxLocal;
      m.misreg[1] = o.y * s.pxLocal;
      m.misreg[2] = misreg;
    } else {
      m.misreg[2] = 0;
    }
    m.plate[0] = this.plate.r; m.plate[1] = this.plate.g; m.plate[2] = this.plate.b;

    const ownsOutline = !s.cover && s.blur <= 0.05 && s.stroke <= 0.001;
    if (!ownsOutline) return; // the layer's blur halo / stroke / cover outline is already set
    const hero = s.isHero ? 1 : 0;
    // one outline look: the plate > a halo (never a shadow behind a letter: user, 11 Dec 2026)
    let look: 'none' | 'halo' | 'plate' = 'none';
    let haloId: TextMaterialId | null = null;
    if (misreg > 0.02) look = 'plate';
    else {
      for (const id of ['neon', 'light', 'glass'] as const) if (this.weight(id) > 0.02) { haloId = id; look = 'halo'; break; }
      // package 5, deep in the quality ladder: the soft halo (a second draw per word) only on the hero
      if (look === 'halo' && !s.isHero && !liveQuality.settings.wordHalo) look = 'none';
    }
    for (const mesh of meshes) {
      switch (look) {
        case 'plate':
          mesh.outlineWidth = 0;
          mesh.outlineBlur = 0;
          mesh.outlineOffsetX = m.misreg[0];
          mesh.outlineOffsetY = -m.misreg[1];
          mesh.outlineColor = this.plate;
          mesh.outlineOpacity = s.opacity * 0.9 * misreg;
          break;
        case 'halo': {
          const h = HALO[haloId!]!;
          mesh.outlineWidth = 0;
          mesh.outlineBlur = h.blur[hero];
          mesh.outlineOffsetX = 0;
          mesh.outlineOffsetY = 0;
          mesh.outlineColor = this.glow;
          // an unlit neon tube does not glow (unlit glass before it lights / the next-line ghost)
          mesh.outlineOpacity = s.opacity * h.opacity[hero] * this.weight(haloId!) * (haloId === 'neon' ? 1 - m.unlit : 1);
          break;
        }
        default:
          if (mesh.outlineBlur !== 0) mesh.outlineBlur = 0;
          if (mesh.outlineOffsetX !== 0) mesh.outlineOffsetX = 0;
          if (mesh.outlineOffsetY !== 0) mesh.outlineOffsetY = 0;
      }
    }
  }

  /** A fresh material state for a word (hand-lettered words start unwritten). */
  wordMat(seed: number): WordMat {
    return createWordMat(seed);
  }

  private report(): void {
    const parts = [`yazı malzemesi ${describeMix(this.mix)}`, `kusur ${describeProfile(this.profile)}`];
    if (this.hand.font && this.hand.lines.size) parts.push(`el yazısı ${this.hand.font.id} ×${this.hand.lines.size} [${[...this.hand.lines].map((l) => `L${l}`).join(' ')}]`);
    if (this.profile.misreg) parts.push(`baskı kayması ${this.beat.locked ? 'vuruşta' : 'sabit'}`);
    const info = parts.join(' · ');
    if (info !== this.info) {
      this.info = info;
      visualInfo.textmat = info;
    }
  }
}

// cached pure drip schedule (recursion inside dripFor is cheap, but it runs per frame)
const dripCache = new Map<string, ReturnType<typeof dripFor>>();
function dripForLine(seed: number, lineIndex: number) {
  const key = `${seed}|${lineIndex}`;
  if (!dripCache.has(key)) {
    if (dripCache.size > 512) dripCache.clear();
    dripCache.set(key, dripFor(seed, lineIndex));
  }
  return dripCache.get(key) ?? null;
}
