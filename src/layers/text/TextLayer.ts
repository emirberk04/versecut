// TextLayer — draws the lyric lines the Director puts on screen with troika-three-text.
//
// Scene graph per line (built once per line, a little ahead of time, disposed when it is no
// longer current or upcoming):
//
//   line.group
//     └ word.slot   Group — the LAYOUT's placement: position, in-plane rotation, scale = fontSize / REF_FONT_SIZE
//         └ word.node   Group — the ENTRANCE's pose (offset / rotation / scale around the anchor point)
//             ├ word.mesh           troika Text of the whole word (hidden in glyph mode)
//             └ glyph.node → mesh   one troika Text per letter, only when the entrance meta has perGlyph
//
// Per-glyph decision: troika has no per-glyph transform API (only `glyphBounds` /
// `caretPositions` for reading, and one clipRect / colour per mesh). So the default unit is
// ONE MESH PER WORD — enough for word-level entrances and masks — and an entrance that needs
// letters asks for `perGlyph` in its meta: the word is then additionally split into one mesh
// per letter, positioned from the whole word's caretPositions, so kerning is identical to
// the unsplit word (ligatures would not survive; display fonts rarely have them).
//
// Every word is typeset once at REF_FONT_SIZE; the layout's font size is a scale. Resizing
// the window therefore only re-runs the layout (no re-typesetting) and SDF text stays sharp.
//
// update() is idempotent per DirectorFrame: poses are reset and recomputed from the frame's
// progress values every frame, nothing is tweened or accumulated here (seek-safe).
//
// Stage 3b:
//   • camera modes: the layout is picked for the line's camera mode (src/layers/shared/cameraMode.ts;
//     a planned layout not built for the mode is swapped for FALLBACK_LAYOUT_FOR_MODE) and gets
//     the mode in its input (track / journey layouts may be bigger than the screen);
//   • focus: every frame the rest boxes of every word (and the letter extents from troika's
//     caretPositions) are published to the scene's FocusRegistry (src/layers/shared/focus.ts),
//     BEFORE the CameraLayer reads them (the Stage updates the camera last);
//   • vocal treatments (./vocal): applied on top of the entrance pose for words with a vocal
//     style (DirectorWord.vocal, or `&vocal=` on hero words). Words that need letters are split
//     into glyph meshes at build time when the plan already knows (PlanLine.vocals), otherwise
//     lazily on the first frame (whole-word fallback until the glyphs are typeset). Echo
//     (ghost) copies are extra whole-word meshes under the word node, drawn behind it.
//
// Stage 6:
//   • type system (./typeSystem.ts): the song is set in a curated pairing (primary + optional
//     accent / detail faces) chosen from the plan's style kit. Every word has a role → its own
//     face, case, tracking and metrics. Words are sized so their visual height matches the
//     primary's (roleSizeFactor): the layout sees normalised widths and the primary's metrics,
//     the word's slot scale carries the factor, and each word anchors on its own visual height —
//     mixed faces share one baseline and read equally weighted. Glyph splits, echoes, dupes,
//     held reserve and focus boxes all use the word's own face.
//   • entrance copies (EntranceMeta.copies → WordTarget.copies): whole-word copies an entrance
//     animates (echo trail, slices), separate from the vocal echoes; their clip is honoured.
//   • Pose.stroke: outline-only rendering (troika inner stroke) for outline → fill entrances.
//
// Stage 6D:
//   • line roll: every line sits in a `roll` group turned by DirectorLine.worldRoll (world turns:
//     a line is written on the floor of the world it belongs to; the camera rolls with the world);
//   • transitions (./transitions): in a transition window the Director hands both lines; their
//     words are posed first (entrance / vocal / hero, the out-line NOT reversed), then the
//     transition composes a line transform (around a pivot) and per-word / per-glyph changes, then
//     everything is written to the meshes. The shape-match ring is one shader mesh;
//   • layout repeats (echo grid, giant back word) are extra whole-word meshes in the line group,
//     fading in after their word; the circular layout's orbit turns slots every frame (focus too).
//
// Text materials + deliberate imperfections (./material):
//   • every mesh is a MaterialText: the lyric takes on the material of the background scene it
//     stands in (glass, neon tube, print ink, film, light, dither…), crossfading with the scene;
//     subtle on every word, stronger on the hero; vocal echoes / entrance copies / layout repeats
//     stay plain (the stutter echo look is unchanged);
//   • imperfections of hand-made kits: entrances / exits on twos, a misregistered second plate,
//     letter wobble, a 15–25 ms human offset per word (never payoff words) and rare hand-lettered
//     heroes written on with a pen-tip mask (Caveat / Mr Dafoe, cmap-locked like every face).
import { visualInfo } from '../../debug/visualInfo';
import { Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, ShaderMaterial, Vector3 } from 'three';
import { Text, preloadFont } from 'troika-three-text';
import { MaterialText, type WordMat } from './material/MaterialText';
import { TextMaterials } from './material/TextMaterials';
import { DRIP } from './material/choose';
import { handWriteSec } from './material/imperfect';
import { Drip } from './material/drip';
import { getSceneLink, type SceneLink } from '../shared/sceneLink';
import type { DirectorFrame, DirectorLine, DirectorWord, LyricWord, Plan, PlanLine } from '../../core/types';
import { getMotionOverrides } from '../../debug/overrides';
import { mixSeed, recallScale } from '../../plan/PlanBuilder';
import { rng } from '../../plan/seed';
import { payoffImpact } from '../../plan/payoff';
import { planCameraMode } from '../shared/cameraMode';
import { getPaletteStore, type PaletteStore } from '../shared/paletteStore';
import { getCoverStore, type CoverStore } from '../shared/coverStore';
import { backgroundCeiling } from '../shared/palette';
import { coverTypeReadable } from '../cover/coverStats';
import { CoverFill } from './coverFill';
import { evenLetters, getFocusRegistry, wordBoxFromPlacement, type FocusBox, type FocusRegistry, type WordFocus } from '../shared/focus';
import { forcedVocal, resolveVocal, type VocalState } from '../shared/vocalState';
import type { Layer, LayerContext, TrackContext, Viewport } from '../types';
import { artistSeed } from '../../plan/house';
import { titleContent, titleTokens } from '../../plan/signature';
import { getSignatureLayout, getSignatureLayoutMeta } from './signatures';
import { getTitleCard, pickSongCard, pickTitleCard } from './titleCard/card';
import { TITLE_CARD_FOCUS_LINE, TitleCard, pickRole } from './titleCard/TitleCard';
import { toLocalClip } from './clip';
import { getEase } from './easing';
import {
  GHOST_LOOKS, GHOST_NEON_FALLBACK, GHOST_SETTLE, GHOST, driftVector, ghostEnvelope, ghostMotionWeight, ghostOpacity,
  floorAtGhost, ghostWindow, poseGhost, resolveFromGhost, songWordRate, type GhostLook, type GhostMode, type GhostWindow,
  ghostDriftAt, ghostFloor, ghostStrengthAt, isGhosted, lineGhost, type LineGhost,
} from './ghost';
import { readableAt } from './entrances/readable';
import { SYLLABLE_LEAD_SEC, SYLLABLE_RISE_SEC } from './entrances/syllableStep';
import { FlatRect, PenPoint, labelColors, plateColor, setSrgb } from './flats';
import { adlibWords, adlibText } from '../../plan/adlib';
import type { Rect } from './entrances/types';
import type { WordPlacement } from './layouts/types';
import { instrumentalWindows } from '../../director/musicState';
import { openWindow } from './titleCard/card';
import { getDropLayout } from './titleCard/dropLayout';
import { DOCK_OPACITY, dockPlace, dockViewport } from './dock';
import { MaskPlane } from './overlay';
import { MONTAGE, montageAt, montageWords } from './montage';
import { liveFlash } from '../../director/flashGovernor';
import { lineSungEnd } from '../../plan/PlanBuilder';
import { normalizeWord } from '../../plan/stopwords';
import {
  DEFAULT_ENTRANCE_ID, REF_FONT_SIZE, getEntrance, getEntranceMeta, resetPose, restPose,
  type DupeTarget, type EchoTarget, type Entrance, type EntranceParams, type GlyphTarget, type WordTarget,
} from './entrances';
import { measureFont } from './fontMetrics';
import { planStyle } from '../../plan/profile';
import { liveComfort } from '../../stage/comfort';
import { mirrorLayout, scaleLayout } from './layouts/scale';
import { separateWords } from './layouts/separate';
import { ensureFontCoverage } from './fontCoverage';
import { canSplitLetters, isRtlLine } from '../../core/text/script';
import { applyCase, renderableText, uniqueChars } from './fonts';
import {
  anchorHeight, chooseTypeSystem, describeSystem, hookWords, layoutMetrics, roleOf, roleSizeFactor, systemFonts, wordKey, wordRole,
  type TypeRole, type TypeSystem,
} from './typeSystem';
import { DEFAULT_LAYOUT_ID, FALLBACK_LAYOUT_FOR_MODE, getLayout, getLayoutMeta, type LayoutFontMetrics, type LayoutRepeat } from './layouts';
import {
  getTransition, getTransitionMeta, resetLineTransform, restLineTransform,
  type LineTransform, type TransitionBar, type TransitionFrame, type TransitionLine, type TransitionMask, type TransitionShape, type TransitionWord,
} from './transitions';
import { getVocalMeta, getVocalTreatment } from './vocal';
import {
  HELD_VARIANTS, heldReserveWidth, heldVariantMaxWidth, multiplyCount, multiplyIndex, pickHeldVariant, type HeldVariant,
} from './vocal/heldVariants';

interface GlyphView {
  node: Group;
  mesh: Text;
  /** own colour (glyph whiten differs per letter) */
  color: Color;
  target: GlyphTarget;
  /** node position inside word.node, and the mesh offset inside the glyph node */
  pos: { x: number; y: number };
  off: { x: number; y: number };
}

interface DupeView {
  node: Group;
  mesh: Text;
  color: Color;
  target: DupeTarget;
}

interface WordView {
  slot: Group;
  node: Group;
  mesh: Text;
  /** live colour (mutated every frame) and the colour at rest */
  color: Color;
  baseColor: Color;
  /** package 3: the slot scale carries a payoff punch this frame (reset when it is over) */
  payoffScaled?: boolean;
  /** slot scale from the layout (fontSize / REF_FONT_SIZE) */
  baseScale: number;
  target: WordTarget;
  /** mesh offset inside node so that the layout anchor is the node origin */
  off: { x: number; y: number };
  restOpacity: number;
  entrance: Entrance;
  entranceId: string;
  glyphs: GlyphView[] | null;
  isHero: boolean;
  /** Stage 3b */
  lyric: LyricWord;
  /** letter extents along the advance width, fractions 0..1 (from caretPositions) */
  letters: [number, number][];
  /** glyph meshes are being typeset (lazy split) */
  splitting: boolean;
  echoes: EchoView[] | null;
  /** letter copies of one glyph (held 'multiply') */
  dupes: DupeView[] | null;
  /** layout placement (for the focus box) */
  place: { x: number; y: number; z: number; rotX: number; rotY: number; rotZ: number };
  /** widest the vocal treatment may make the word (× rest width), for the focus box */
  widthFactor: number;
  /** width (× rest width) the layout reserves for the word: > 1 for planned held words */
  reserve: number;
  /** split into glyphs at build time (planned vocal treatment needs letters) */
  wantGlyphs: boolean;
  /** Stage 6: the word's face in the song's type system, its metrics and normalisation */
  role: TypeRole;
  metrics: LayoutFontMetrics;
  /** size relative to a primary word at the same layout font size */
  sizeFactor: number;
  /** anchor height of the face + case at size 1 (layout anchor y = 1 is this high; typeSystem.anchorHeight) */
  anchorH: number;
  /** entrance-owned whole-word copies (echo trail, slices) */
  copies: EchoView[] | null;
  /** Stage 6D: layout repeats of the word (echo grid, giant back word) */
  repeats: RepeatView[];
  /** Stage 6D: slow orbit of the slot (circular layout), and the layout's own placement */
  orbit: { cx: number; cy: number; speed: number } | null;
  layoutPlace: { x: number; y: number; rotZ: number };
  /** Stage 6D: pose of the held copies' source letter before the transition moved it */
  dupeBase: { x: number; y: number; rotZ: number; scale: number; opacity: number } | null;
  /** package 2A: the hero filled with the album cover (cover-in-type), null = normal fill */
  cover: CoverFill | null;
  /** text material state of the word (shared by its meshes) */
  mat: WordMat;
  /** hand-lettered hero (written on instead of its entrance) */
  hand: boolean;
  /** shown as a ghost this frame (next-line / in-line preview): counts as shown for the keep-outs */
  ghostShown: boolean;
  /** glass: the drip under a hero letter (built on first use) */
  drip: Drip | null;
  // ---- Paket 11A ----
  /** the entrance's flat bars (meta.bars), in the slot (rest frame) */
  bars: FlatRect[] | null;
  /** the layout's plate behind the word (kruger-bar) and its rect (slot = rest frame) */
  plate: FlatRect | null;
  plateRect: Rect | null;
  /** light-pen point (built on first use) */
  pen: PenPoint | null;
  /** an ad-lib (parenthesised backing vocal): own small group outside the layout */
  adlib: boolean;
  /** for an ad-lib: the lead word it stands next to (camera stand-in) */
  adlibAnchor: number;
  /** syllable-step: the word's real sung syllables (song seconds) and their first characters */
  syl: { times: number[]; from: number[] } | null;
}

interface RepeatView {
  node: Group;
  mesh: Text;
  color: Color;
  spec: LayoutRepeat;
  /** node-space rest rect of the copy (for the keep-out box) */
  rect: [number, number, number, number];
  scale: number;
}

interface EchoView {
  node: Group;
  mesh: Text;
  color: Color;
  target: EchoTarget;
}

interface LineView {
  lineIndex: number;
  heroIndex: number;
  plan: PlanLine;
  /** Stage 6D: turned by the line's worldRoll; holds `group` */
  roll: Group;
  group: Group;
  /** Stage 6D: the transition's line transform of this frame (rest outside windows) */
  xf: LineTransform;
  /** meshes drawn over the other line this frame (fly-through) */
  front: boolean;
  worldRoll: number;
  words: WordView[];
  /** typeset + laid out, safe to show */
  ready: boolean;
  disposed: boolean;
  /** package 6A: the type system the line was built with (a live style swap keeps it until the line leaves) */
  system: TypeSystem;
  /** next-line preview: the line shows (partly) as a ghost this frame — its ghost words count as shown */
  ghost: boolean;
  /** package 12A: hairline of the title drop (line space) */
  rule: { flat: FlatRect; rect: Rect } | null;
  /** package 12A: set down in the dock column this frame (drawn small and still) */
  docked: boolean;
}

/**
 * Package 12A: entrances that put a whole word on the screen within a frame or two. A big one is
 * a luminance change of a large area: its first moment is drawn at the contrast the flash
 * governor still allows (flashGovernor.gateText), then it comes up to full.
 */
const HARD_ENTRANCES: ReadonlySet<string> = new Set(['cut-on', 'quick-cut-in', 'stamp', 'smear-snap', 'glitch-in', 'zoom-punch', 'title-cut']);
const HARD_INK_FILL = 0.4;
const HARD_CONTRAST = 0.8;
const HARD_EASE_SEC = 0.35;

const WHITE = new Color(0xffffff);
const _v = new Vector3();
const _s = new Vector3();

/** Shape-match ring: an anti-aliased stroke of a circle that draws itself on (sweep). */
const RING_VERT = /* glsl */ `
varying vec2 vP;
uniform float uSize;
void main() {
  vP = (uv * 2.0 - 1.0) * uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const RING_FRAG = /* glsl */ `
varying vec2 vP;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uR;
uniform float uWidth;
uniform float uSweep;
uniform float uAngle;
void main() {
  float d = length(vP);
  float aa = max(fwidth(d), 1e-3);
  float band = abs(d - uR) - uWidth * 0.5;
  float a = 1.0 - smoothstep(-aa, aa, band);
  float f = fract((atan(vP.y, vP.x) - uAngle) / 6.2831853);
  float arcAa = aa / max(uR * 6.2831853, 1.0);
  a *= 1.0 - smoothstep(uSweep - arcAa, uSweep + arcAa, f);
  if (uSweep >= 0.999) a = 1.0 - smoothstep(-aa, aa, band);
  gl_FragColor = vec4(uColor, a * uOpacity);
  #include <colorspace_fragment>
}`;

/**
 * Blur approximation (Pose.blur): troika draws a soft "text-shadow" (outlineBlur, no width)
 * of the word in its own colour, and the sharp fill fades in as the blur shrinks. At
 * BLUR_FULL (word units) the fill is gone and only the halo is left.
 */
const BLUR_FULL = 18;

/** Pose.stroke: inner stroke width of the outline-only state (share of the font size) */
const STROKE_WIDTH = '3.2%';

/** Minimal hero treatment (CLAUDE.md §5): settles from larger; flash + trauma come from the Director. */
const HERO_SETTLE_SCALE = 0.22;
/** package 3: scale punch of the payoff words at strength 1, and its decay (seconds) */
const PAYOFF_PUNCH_SCALE = 0.2;
const PAYOFF_PUNCH_TAU = 0.2;

/** LayoutWord.ink from troika's visible bounds (the mesh sits on its baseline). */
function inkOf(b: readonly number[] | undefined, k: number): { ink?: [number, number]; inkX?: [number, number] } {
  if (!b || !b.every(Number.isFinite) || b[3] <= b[1]) return {};
  return { ink: [b[1] * k, b[3] * k], ...(b[2] > b[0] ? { inkX: [b[0] * k, b[2] * k] as [number, number] } : {}) };
}

export class TextLayer implements Layer {
  readonly id = 'text';
  private ctx: LayerContext | null = null;
  private viewport: Viewport | null = null;
  private root = new Group();
  private material = new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  private plan: Plan | null = null;
  /** held-word variant per word (decided once), and the last one chosen (repetition penalty) */
  private heldChoices = new Map<string, HeldVariant>();
  private lastHeld: HeldVariant[] = [];
  /** Stage 6: the song's type system; lines are built once the metrics of all its faces are known */
  private system: TypeSystem | null = null;
  private metricsByUrl = new Map<string, LayoutFontMetrics>();
  private metricsReady = false;
  /** hook words of the song (accent use) */
  private hooks = new Set<string>();
  private views = new Map<number, LineView>();
  private warned = new Set<string>();
  private focus: FocusRegistry | null = null;
  /** Stage 4: song palette of the frame (written by the BackgroundLayer); text / hero roles */
  private palette: PaletteStore | null = null;
  private readonly colorText = new Color(0xf2f3f7);
  private readonly colorHero = new Color(0xffffff);
  private readonly flashColor = new Color(0xffffff);
  private readonly inkDeep = new Color();
  /** Paket 11A: bars (accent) / Kruger plate / light-pen point colours of the frame */
  private readonly colorAccent = new Color(0x888888);
  private readonly colorPlate = new Color(0x222222);
  /** the layout's plate: a bright label in the hero ink, its words printed in the ground's tone */
  private readonly colorLabel = new Color(0xeeeeee);
  private readonly colorPlateInk = new Color(0x111111);
  private readonly colorGlow = new Color(0xffffff);
  /** Stage 6D: the shape-match ring (built on first use) */
  private ring: Mesh<PlaneGeometry, ShaderMaterial> | null = null;
  private planMix = '';
  /** Package 1B: the track (title card text), the title's content words (accent tie-in), the card */
  private track: TrackContext | null = null;
  private titleKeys = new Set<string>();
  private card: TitleCard | null = null;
  private hookInfo = '';
  /** package 2A: album cover (cover-in-type lines + fill textures, title-return moments) */
  private coverStore: CoverStore | null = null;
  private frameTime = 0;
  /** text materials + imperfections (./material) and the scene they follow */
  private readonly mats = new TextMaterials();
  private sceneLink: SceneLink | null = null;
  /** next-line preview (./ghost.ts): per line the window for the inputs it was computed with */
  private ghostCache = new Map<number, { key: string; win: GhostWindow | null }>();
  private instrCache: { key: string; owned: { start: number; end: number }[] } = { key: '', owned: [] };
  /** text lines of the plan (words + plan line), ascending */
  private textLines: number[] = [];
  private songFast = false;
  /** the ghost-only line of this frame (before its first word), for the camera / decor / panel */
  private ghostOnly: { lineIndex: number; mode: 'static' | 'track' | 'journey' } | null = null;

  init(ctx: LayerContext): void {
    this.ctx = ctx;
    this.viewport = ctx.viewport;
    this.root.name = 'text-layer';
    this.root.renderOrder = 100;
    ctx.scene.add(this.root);
    this.focus = getFocusRegistry(ctx.scene);
    this.palette = getPaletteStore(ctx.scene);
    this.coverStore = getCoverStore(ctx.scene);
    this.sceneLink = getSceneLink(ctx.scene);
  }

  onTrackChange(track: TrackContext | null): void {
    this.track = track;
    this.titleKeys = new Set(titleContent(titleTokens(track?.title)));
    this.setPlan(null);
  }

  setPlan(plan: Plan | null, opts?: { live?: boolean }): void {
    // package 6A: the same song re-planned under another style — keep the line on screen (built
    // with the old system and plan line) until it leaves; the upcoming lines are rebuilt once the
    // new type system is measured. Nothing blinks.
    this.ghostCache.clear();
    this.instrCache = { key: '', owned: [] };
    this.textLines = plan ? plan.lyrics.lines.flatMap((l, i) => (l.words.length > 0 && plan.lines[i] ? [i] : [])) : [];
    this.songFast = plan ? songWordRate(plan.lyrics.lines) >= GHOST.fastSongWps : false;
    if (opts?.live && plan && this.plan && plan.lyrics === this.plan.lyrics && this.system) {
      this.plan = plan;
      this.mats.setPlan(plan);
      this.hookInfo = describeHook(plan);
      visualInfo.signature = this.hookInfo;
      this.planMix = describeMix(plan);
      this.staleViews = true;
      this.prepareSystem(plan, true);
      return;
    }
    this.staleViews = false;
    this.clearViews();
    this.heldChoices.clear();
    this.lastHeld = [];
    this.plan = plan;
    this.mats.setPlan(plan);
    this.system = null;
    this.metricsReady = false;
    this.card?.dispose();
    this.card = null;
    if (this.coverStore) this.coverStore.face = null;
    this.hookInfo = describeHook(plan);
    visualInfo.signature = this.hookInfo;
    visualInfo.type = '';
    this.planMix = describeMix(plan);
    visualInfo.transition = this.planMix;
    if (!plan || plan.lines.length === 0) return;
    this.prepareSystem(plan, false);
  }

  /**
   * The song's type system: picked once the cmap lock is active (first song only waits for the
   * fetch), inside the style profile's pool (package 6A). `live`: the old system stays in use
   * until every face of the new one is measured, then the upcoming lines are rebuilt with it.
   */
  private prepareSystem(plan: Plan, live: boolean): void {
    const allText = plan.lyrics.lines.map((l) => l.text).join('\n');
    void ensureFontCoverage(allText).then(() => {
      if (this.plan !== plan) return;
      const ov = getMotionOverrides();
      const pool = planStyle(plan).profile.typeSystems;
      const { system, warnings } = chooseTypeSystem({
        lyricsText: allText, kit: plan.styleKit, random: rng(mixSeed(plan.seed, 0xf0)),
        forcedPrimary: ov.font, forcedAccent: ov.accent, pool: pool === 'auto' ? null : pool,
        artistSeed: artistSeed(this.track?.artist),
      });
      for (const w of warnings) this.warnOnce(w);
      // (only when its faces are measured: a style change during the first load must not drop the
      // old plan's pending measurement, or the song would stay without any lyric)
      if (live && this.metricsReady && this.system && this.system.id === system.id) {
        // same system: only the plan lines changed (layouts / entrances) — rebuild the upcoming ones
        this.pendingSystem = null;
        this.mats.planHand(plan, allText);
        return;
      }
      if (!live) this.system = system;
      else this.pendingSystem = system;
      if (this.coverStore && !live) this.coverStore.face = system.primary;
      this.hooks = hookWords(plan.lyrics.lines);
      visualInfo.type = describeSystem(system);
      // hand-lettered heroes: their face passes the cmap lock like every face of the system
      const handFont = this.mats.planHand(plan, allText);
      // typeset + SDF every glyph of the song up front (per face, in its case) so no line pops in late
      for (const r of [system.primary, system.accent, system.detail]) {
        if (r) preloadFont({ font: r.font.url, sdfGlyphSize: r.font.sdf, characters: uniqueChars(this.renderText(allText, r)) }, () => {});
      }
      const fonts = systemFonts(system);
      if (handFont && !fonts.includes(handFont)) {
        fonts.push(handFont);
        const heroes = [...this.mats.hand.lines].map((l) => plan.lyrics.lines[l]?.words[plan.lines[l].heroWordIndex]?.text ?? '').join('');
        preloadFont({ font: handFont.url, sdfGlyphSize: handFont.sdf, characters: uniqueChars(heroes) }, () => {});
      }
      void Promise.all(fonts.map((f) => measureFont(f.url, f.script).then((m) => [f.url, m] as const))).then((entries) => {
        if (this.plan !== plan) return;
        if (live ? this.pendingSystem !== system : this.system !== system) return;
        for (const [url, m] of entries) this.metricsByUrl.set(url, m);
        if (live) {
          this.system = system;
          this.pendingSystem = null;
          this.staleViews = true;
          if (this.coverStore) this.coverStore.face = system.primary;
        }
        this.metricsReady = true;
        this.buildCard();
      });
    });
  }

  /** package 6A: a live swap left views built for the old plan / system */
  private staleViews = false;
  /** package 6A: the new type system being measured during a live swap */
  private pendingSystem: TypeSystem | null = null;

  resize(viewport: Viewport): void {
    this.viewport = viewport;
    this.card?.resize(viewport);
    this.inter?.card.resize(viewport);
    for (const v of this.views.values()) if (v.ready) this.layoutLine(v);
  }

  update(frame: DirectorFrame): void {
    this.focus?.beginFrame();
    this.updateLines(frame);
    this.publishFocus(frame);
    this.focus?.endFrame();
  }

  private updateLines(frame: DirectorFrame): void {
    if (!this.plan || !this.system || !this.metricsReady) return;
    this.frameTime = frame.time;
    this.mats.frame(frame, this.sceneLink, this.palette, this.viewport);
    // palette roles of this frame (contrast against the background is enforced by the palette)
    const roles = this.palette?.roles;
    if (roles) {
      this.colorText.setRGB(roles.text[0], roles.text[1], roles.text[2], SRGBColorSpace);
      this.colorHero.setRGB(roles.hero[0], roles.hero[1], roles.hero[2], SRGBColorSpace);
      setSrgb(this.colorAccent, roles.accent);
      setSrgb(this.colorGlow, roles.glow);
      setSrgb(this.colorPlate, plateColor(roles));
      const label = labelColors(roles);
      setSrgb(this.colorLabel, label.plate);
      setSrgb(this.colorPlateInk, label.ink);
    }
    // Stage 6D: on light paper "whiten" (flash, glow of sung letters) deepens the ink instead —
    // the same step up in contrast; lightening dark ink on paper would make the word vanish
    const paper = this.palette?.paper ?? 0;
    this.flashColor.copy(WHITE);
    if (paper > 0) this.flashColor.lerp(this.inkDeep.copy(this.colorHero).multiplyScalar(0.18), paper);

    // keep views only for the lines on screen and the upcoming one (also handles seeks)
    const needed = new Map<number, number>();
    for (const l of frame.lines) needed.set(l.lineIndex, l.heroWordIndex);
    if (frame.upcoming) needed.set(frame.upcoming.lineIndex, frame.upcoming.heroWordIndex);
    // package 12A: lines set down before a chorus keep standing (frame.docked)
    const docked = this.montageNow(frame) ? [] : frame.docked ?? [];
    for (const d of docked) if (!needed.has(d.lineIndex)) needed.set(d.lineIndex, d.heroWordIndex);
    // package 6A: after a live style swap, lines built for the old plan / system are rebuilt as
    // soon as they are not on screen (the line being read keeps its look until it leaves)
    let stale = false;
    for (const [idx, v] of this.views) {
      const old = this.staleViews && (v.system !== this.system || v.plan !== this.plan.lines[idx]);
      const shown = frame.lines.some((l) => l.lineIndex === idx);
      if (old && shown) stale = true;
      if (!needed.has(idx) || needed.get(idx) !== v.heroIndex || (old && !shown)) this.disposeView(v);
    }
    if (this.staleViews && !stale && !this.pendingSystem) this.staleViews = false;
    // package 6A: the comfort text size changed → re-run the layouts (no re-typesetting)
    if (this.textScaleVersion !== liveComfort.version) {
      this.textScaleVersion = liveComfort.version;
      for (const v of this.views.values()) if (v.ready) this.layoutLine(v);
    }
    for (const [idx, hero] of needed) if (!this.views.has(idx)) this.buildLine(idx, hero);

    for (const v of this.views.values()) v.docked = false;
    const onScreen = new Map<number, DirectorLine>();
    const posed: [LineView, DirectorLine][] = [];
    for (const dl of frame.lines) {
      const v = this.views.get(dl.lineIndex);
      if (!v || !v.ready) continue;
      onScreen.set(dl.lineIndex, dl);
      v.roll.visible = true;
      v.worldRoll = dl.worldRoll ?? 0;
      v.roll.rotation.z = v.worldRoll;
      // film: the lyric is on the same film as the scene (gate weave, 12 fps)
      const weave = this.mats.weave(frame.time);
      v.roll.position.set(weave.x, weave.y, 0);
      resetLineTransform(v.xf);
      this.poseLine(v, dl, frame);
      posed.push([v, dl]);
    }
    // Stage 6D: transitions compose onto the posed lines
    let shape: TransitionShape | null = null;
    let shapeView: LineView | null = null;
    let active = '';
    let bars: TransitionBar[] | null = null;
    let mask: TransitionMask | null = null;
    for (const [v, dl] of posed) {
      const tr = dl.transition;
      if (!tr || tr.role !== 'in') continue;
      const impl = getTransition(tr.id);
      if (!impl) { this.warnOnce(`transition "${tr.id}" is not registered`); continue; }
      const outPair = tr.partner >= 0 ? posed.find(([, o]) => o.lineIndex === tr.partner && o.transition?.role === 'out') : undefined;
      // held copies ride along with their letter: remember where it was before the transition
      for (const lv of outPair ? [v, outPair[0]] : [v]) {
        for (const w of lv.words) {
          const src = w.dupes && w.glyphs ? w.glyphs[w.dupes[0].target.source] : null;
          const gp = src?.target.pose;
          w.dupeBase = gp ? { x: gp.x, y: gp.y, rotZ: gp.rotZ, scale: gp.scaleX, opacity: gp.opacity } : null;
        }
      }
      const f: TransitionFrame = {
        out: outPair ? this.transitionLine(outPair[0], outPair[1]) : null,
        in: this.transitionLine(v, dl),
        shape: null,
      };
      impl.apply(f, {
        progress: tr.progress, direction: tr.direction, intensity: tr.intensity, seed: tr.seed,
        viewport: { width: this.viewport?.width ?? 1778, height: this.viewport?.height ?? 1000 }, overlap: tr.overlap,
        match: v.plan.transitionIn?.match, dock: outPair?.[0].plan.dock?.row ?? undefined,
      });
      if (f.bars?.length) { bars = f.bars; shapeView = v; }
      if (f.mask) { mask = f.mask; shapeView = v; }
      if (f.shape) { shape = f.shape; shapeView = v; }
      active = `geçiş ${getTransitionMeta(tr.id)?.label ?? tr.id} / ${tr.id} ${tr.progress.toFixed(2)}${tr.overlap ? '' : ' (nefes)'}`;
    }
    const info = [active, this.planMix].filter(Boolean).join(' · ');
    if (visualInfo.transition !== info) visualInfo.transition = info;
    for (const [v, dl] of posed) this.finishLine(v, dl, frame);
    this.applyRing(shape, shapeView);
    this.applyBars(bars, shapeView);
    // the iris closes to the scene's own dark; the brush carries the plate ink
    this.mask.set(mask, shapeView?.group ?? null, mask?.kind === 'iris' ? this.darkColor(roles) : this.colorPlate, this.viewport?.height ?? 1000);
    for (const d of docked) this.poseDocked(d, frame);
    // Package 1B: the opening / end title card (never while a line is on screen)
    // package 2A: … and its quiet return as an instrumental moment
    const moment = this.coverStore?.momentAt(frame);
    if (this.card) this.card.noEnd = this.sceneLink?.finale ?? false;
    this.card?.update(frame, { title: this.colorHero, text: this.colorText }, moment?.kind === 'title' ? moment : null);
    // next-line preview: the upcoming line, faint, in its final composition (./ghost.ts)
    this.ghostOnly = null;
    this.poseScreen();
    const cardOn = this.updateInterCard(frame);
    const montage = this.updateMontage(frame);
    const up = cardOn || montage ? null : frame.upcoming;
    const gv = up && !onScreen.has(up.lineIndex) ? this.views.get(up.lineIndex) : undefined;
    const gwin = gv?.ready && up ? this.ghostFor(up.lineIndex, up.heroWordIndex, frame) : null;
    if (gv && gwin && frame.time >= gwin.start && frame.time < gwin.full) {
      this.poseGhostLine(gv, gwin, frame);
      this.ghostOnly = { lineIndex: gv.lineIndex, mode: planCameraMode(gv.plan) };
    }
    this.ghostInfo(frame, gwin, up?.lineIndex ?? -1);
    for (const v of this.views.values()) {
      if (montage && onScreen.has(v.lineIndex)) v.roll.visible = false;
      if (onScreen.has(v.lineIndex) || v.docked || this.ghostOnly?.lineIndex === v.lineIndex) continue;
      v.ghost = false;
      for (const w of v.words) w.ghostShown = false;
      v.roll.visible = false;
      // an upcoming line is published (camera anticipation) in the world it will be set in
      if (frame.upcoming?.lineIndex === v.lineIndex) v.worldRoll = frame.upcoming.worldRoll ?? 0;
    }
  }

  dispose(): void {
    this.clearInter();
    this.interPlate?.dispose();
    for (const b of this.bars) b.dispose();
    this.bars = [];
    this.mask.dispose();
    this.card?.dispose();
    this.card = null;
    this.clearViews();
    this.focus?.clear();
    this.ctx?.scene.remove(this.root);
    this.material.dispose();
    if (this.ring) { this.ring.geometry.dispose(); this.ring.material.dispose(); this.ring = null; }
    this.ctx = null;
  }

  // ---- building ------------------------------------------------------------------------

  /** Lyrics text → what troika draws in a role's face (case + characters the face lacks). */
  private renderText(text: string, role: TypeRole): string {
    return renderableText(role.font, applyCase(text, role.transform));
  }

  private metricsOf(role: TypeRole): LayoutFontMetrics {
    return this.metricsByUrl.get(role.font.url)!;
  }

  /** `tracking`: apply the role's letter spacing (whole words; single glyph meshes need none) */
  private makeText(text: string, role: TypeRole, tracking = true): MaterialText {
    const t = new MaterialText();
    t.text = text;
    t.font = role.font.url;
    if (role.font.sdf) t.sdfGlyphSize = role.font.sdf;
    t.letterSpacing = tracking ? role.tracking : 0;
    t.fontSize = REF_FONT_SIZE;
    t.anchorX = 'left';
    t.anchorY = 'bottom-baseline';
    t.whiteSpace = 'nowrap';
    t.material = this.material;
    t.renderOrder = 100;
    t.frustumCulled = false; // poses move glyphs far from the typeset bounds
    return t;
  }

  private textScaleVersion = -1;

  private buildLine(lineIndex: number, heroIndex: number): void {
    const plan = this.plan!;
    const system = this.system!;
    const line = plan.lyrics.lines[lineIndex];
    const pl = plan.lines[lineIndex];
    if (!line || !pl || line.words.length === 0) return;
    const primaryMetrics = this.metricsOf(system.primary);

    const view: LineView = {
      lineIndex, heroIndex, plan: pl, roll: new Group(), group: new Group(), xf: restLineTransform(), front: false, worldRoll: 0,
      words: [], ready: false, disposed: false, system, ghost: false, rule: null, docked: false,
    };
    view.roll.visible = false;
    view.roll.add(view.group);
    this.views.set(lineIndex, view);
    this.root.add(view.roll);

    let pending = line.words.length;
    const done = () => {
      if (--pending > 0 || view.disposed) return;
      this.measureLine(view);
      this.buildGlyphs(view, () => {
        if (view.disposed) return;
        this.layoutLine(view);
        view.ready = true;
      });
    };

    const adlibs = adlibWords(line);
    const kitFam = plan.styleKit?.primary;
    line.words.forEach((w, i) => {
      const isHero = i === heroIndex;
      const ov = getMotionOverrides();
      // Paket 11A (C3): an ad-lib keeps its own soft entrance, independent of the lead's (and of &entrance=)
      const adlib = adlibs.has(i) && !isHero;
      // a hand-lettered hero is written on (its own reveal): no letter entrance, the hand face
      const handRole = isHero ? this.mats.handRole(lineIndex) : null;
      const hand = !!handRole && this.metricsByUrl.has(handRole.font.url);
      const entranceId = hand ? DEFAULT_ENTRANCE_ID : adlib ? (kitFam === 'cinematic' || kitFam === 'dreamy' ? 'expose' : 'blur-in')
        : this.resolveEntranceId(isHero ? ov.hero ?? ov.entrance ?? pl.heroEntrance.id : ov.entrance ?? pl.entrance.id);
      const role = hand ? handRole! : pl.titleDrop ? this.dropRole(system, pl, i, w.text) : roleOf(system, this.roleFor(system, pl, i, isHero, w.text, line.words.length));
      const metrics = this.metricsOf(role);
      const mesh = this.makeText(this.renderText(adlib ? adlibText(w.text) : w.text, role), role);
      // own instance: applyLine copies the palette role of the frame into it
      const baseColor = new Color().copy(isHero ? this.colorHero : this.colorText);
      const color = new Color().copy(baseColor);
      mesh.color = color;
      const mat = this.mats.wordMat(mixSeed(pl.variantSeed, i));
      if (hand) mat.write[0] = 0;
      mesh.matWord = mat;
      // package 2A: cover-in-type (the fill keeps the role colour for its outline / blur halo)
      const cover = isHero && !hand ? this.coverFillFor(lineIndex) : null;
      cover?.attach(mesh);
      const slot = new Group();
      const node = new Group();
      node.add(mesh);
      slot.add(node);
      view.group.add(slot);
      const target: WordTarget = {
        pose: restPose(), bounds: [0, 0, 0, 0], width: 0, height: 0, em: REF_FONT_SIZE,
        text: mesh.text, isHero, index: i, count: line.words.length, glyphs: null, echoes: null, mesh, object: node,
      };
      // vocal style known at plan time (or forced): pre-build glyphs / echoes for it
      const vocal = forcedVocal(isHero) ?? pl.vocals?.[i] ?? null;
      const vmeta = getVocalMeta(vocal?.style);
      const wv: WordView = {
        slot, node, mesh, color, baseColor, baseScale: 1, target, off: { x: 0, y: 0 }, restOpacity: 1,
        entrance: getEntrance(entranceId)!, entranceId, glyphs: null, isHero,
        lyric: w, letters: [], splitting: false, echoes: null, dupes: null,
        place: { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0 },
        widthFactor: vmeta && vocal ? vmeta.maxWidth(vocal.strength) : 1,
        reserve: vocal?.style === 'held' ? heldReserveWidth(mesh.text, vocal.strength, w.end - w.start) : 1,
        wantGlyphs: !!vmeta?.perGlyph,
        role, metrics,
        sizeFactor: roleSizeFactor(system.primary, primaryMetrics, role, metrics),
        anchorH: anchorHeight(metrics, role.transform),
        copies: null,
        repeats: [], orbit: null, layoutPlace: { x: 0, y: 0, rotZ: 0 }, dupeBase: null, cover,
        mat, hand, drip: null, ghostShown: false,
        bars: null, plate: null, plateRect: null, pen: null, adlib, adlibAnchor: -1, syl: null,
      };
      if (entranceId === 'syllable-step') wv.syl = syllableSpans(w, mesh.text);
      const nBars = getEntranceMeta(entranceId)?.bars ?? 0;
      if (nBars > 0) {
        wv.bars = Array.from({ length: Math.min(6, nBars) }, () => {
          const f = new FlatRect(99);
          slot.add(f.mesh);
          return f;
        });
        target.bars = wv.bars.map((_, index) => ({ index, rect: [0, 0, 0, 0] as Rect, opacity: 0 }));
      }
      if (vmeta?.echoes) this.makeEchoes(wv, vmeta.echoes);
      const copies = getEntranceMeta(entranceId)?.copies ?? 0;
      if (copies > 0) {
        pending += copies;
        this.makeCopies(wv, copies, done);
      }
      view.words.push(wv);
      mesh.sync(done);
    });
  }

  /** Read the advance width and the letter extents of every typeset word. */
  private measureLine(view: LineView): void {
    for (const w of view.words) {
      const m = w.metrics;
      const info = w.mesh.textRenderInfo;
      const b = info?.blockBounds;
      // troika's line width ends at the last letter's advance: no trailing letter spacing in it
      const width = b ? Math.max(0, b[2] - b[0]) : 0;
      w.target.width = width;
      w.target.height = (m.ascender - m.descender) * REF_FONT_SIZE;
      const carets = info?.caretPositions;
      const n = w.mesh.text.length;
      w.letters = carets && carets.length >= n * 4 && width > 0 && [...w.mesh.text].length === n
        ? Array.from({ length: n }, (_, i) => [carets[i * 4] / width, carets[i * 4 + 1] / width] as [number, number])
        : evenLetters([...w.mesh.text].length);
    }
  }

  /** Split words whose entrance (or planned vocal treatment) wants letters; `cb` when all are typeset. */
  private buildGlyphs(view: LineView, cb: () => void): void {
    let pending = 1;
    const done = () => { if (--pending === 0) cb(); };
    const forTransition = this.transitionWantsGlyphs(view.lineIndex);
    for (const w of view.words) {
      const want = getEntranceMeta(w.entranceId)?.perGlyph || w.wantGlyphs || forTransition;
      if (!want) continue;
      pending++;
      if (!this.splitWord(w, done)) done();
    }
    done();
  }

  /**
   * Split one word into per-letter meshes. Returns false when it cannot be split (caret data
   * does not line up with the characters). `cb` runs once every glyph is typeset; the glyphs
   * replace the whole-word mesh only then (no frame without the word).
   */
  private splitWord(w: WordView, cb?: () => void): boolean {
    if (w.glyphs || w.splitting || !canSplitLetters(w.mesh.text)) return false;
    const carets = w.mesh.textRenderInfo?.caretPositions;
    const chars = [...w.mesh.text];
    // caretPositions is indexed by UTF-16 unit; skip splitting when that does not line up
    if (!carets || carets.length < w.mesh.text.length * 4 || chars.length !== w.mesh.text.length) return false;
    w.splitting = true;
    const capHalf = (w.metrics.capHeight * REF_FONT_SIZE) / 2;
    let pending = chars.length;
    const glyphs: GlyphView[] = chars.map((char, i) => {
      const x1 = carets[i * 4];
      const x2 = carets[i * 4 + 1];
      const mesh = this.makeText(char, w.role, false);
      const color = new Color().copy(w.color);
      mesh.color = color;
      mesh.matWord = w.mat;
      mesh.matOrigin[0] = x1;
      // package 2A: a cover-filled word's letters each show their slice of the cover
      w.cover?.attachGlyph(mesh, x1, x2);
      const node = new Group();
      node.add(mesh);
      const target: GlyphTarget = { index: i, char, pose: restPose(), bounds: [0, 0, 0, 0], text: mesh };
      // pivot = centre of the letter (x) and of the capitals (y)
      return { node, mesh, color, target, pos: { x: (x1 + x2) / 2, y: capHalf }, off: { x: -(x2 - x1) / 2, y: -capHalf } };
    });
    const ready = () => {
      if (--pending > 0) return;
      w.splitting = false;
      if (!w.node.parent) { for (const g of glyphs) g.mesh.dispose(); cb?.(); return; } // disposed meanwhile
      for (const g of glyphs) w.node.add(g.node);
      w.glyphs = glyphs;
      w.target.glyphs = glyphs.map((g) => g.target);
      w.mesh.visible = false;
      this.placeGlyphs(w);
      cb?.();
    };
    for (const g of glyphs) g.mesh.sync(ready);
    return true;
  }

  /** Ghost copies of the word (vocal echoes), behind it, invisible at rest. */
  private makeEchoes(w: WordView, count: number): void {
    if (w.echoes || count <= 0) return;
    w.echoes = Array.from({ length: count }, (_, i) => {
      const mesh = this.makeText(w.mesh.text, w.role);
      mesh.renderOrder = 99;
      const color = new Color().copy(w.color);
      mesh.color = color;
      mesh.visible = false;
      mesh.position.set(w.off.x, w.off.y, 0);
      const node = new Group();
      node.add(mesh);
      w.node.add(node);
      mesh.sync();
      return { node, mesh, color, target: { index: i, pose: restPose() } };
    });
    w.target.echoes = w.echoes.map((e) => e.target);
  }

  /** Entrance-owned whole-word copies (echo trail, slices), invisible at rest; `cb` once per typeset copy. */
  private makeCopies(w: WordView, count: number, cb: () => void): void {
    w.copies = Array.from({ length: count }, (_, i) => {
      const mesh = this.makeText(w.mesh.text, w.role);
      mesh.renderOrder = 99;
      const color = new Color().copy(w.color);
      mesh.color = color;
      mesh.visible = false;
      const node = new Group();
      node.add(mesh);
      w.node.add(node);
      mesh.sync(cb);
      return { node, mesh, color, target: { index: i, pose: { ...restPose(), opacity: 0 } } };
    });
    w.target.copies = w.copies.map((c) => c.target);
  }

  /**
   * Copies of glyph `source` (held 'multiply': "helllllo"), invisible at rest. Needs the glyph
   * split; rebuilt when asked for another letter or more copies.
   */
  private makeDupes(w: WordView, source: number, count: number): void {
    if (!w.glyphs || count <= 0) return;
    const g = w.glyphs[source];
    if (!g) return;
    if (w.dupes && w.dupes.length >= count && w.dupes[0].target.source === source) return;
    if (w.dupes) for (const d of w.dupes) { d.mesh.dispose(); d.node.removeFromParent(); }
    w.dupes = Array.from({ length: count }, (_, i) => {
      const mesh = this.makeText(g.target.char, w.role, false);
      const color = new Color().copy(w.color);
      mesh.color = color;
      mesh.matWord = w.mat;
      mesh.matOrigin[0] = g.pos.x + g.off.x;
      mesh.visible = false;
      mesh.position.set(g.off.x, g.off.y, 0);
      const node = new Group();
      node.add(mesh);
      w.node.add(node);
      mesh.sync();
      return { node, mesh, color, target: { index: i, source, pose: { ...restPose(), opacity: 0 } } };
    });
    w.target.dupes = w.dupes.map((d) => d.target);
  }

  private placeGlyphs(w: WordView): void {
    const m = w.metrics;
    if (!w.glyphs) return;
    const em = REF_FONT_SIZE;
    for (const g of w.glyphs) {
      const gx = w.off.x + g.pos.x;
      const gy = w.off.y + g.pos.y;
      const half = -g.off.x;
      g.node.userData.rest = { x: gx, y: gy };
      g.mesh.position.set(g.off.x, g.off.y, 0);
      g.target.bounds = [gx - half, w.off.y + m.descender * em, gx + half, w.off.y + m.ascender * em];
    }
  }

  /** Run the layout and place the slots. Cheap: called again on every resize. */
  private layoutLine(view: LineView): void {
    const vp = this.viewport;
    const system = view.system;
    if (!vp || !system) return;
    // the layout works in the primary's metrics; other faces arrive as normalised widths
    const m = layoutMetrics(system.primary, this.metricsOf(system.primary));
    const pl = view.plan;
    const mode = planCameraMode(pl);
    const forcedLayout = getMotionOverrides().layout;
    // Package 1B: the hook's signature composition lives in its own registry
    const wanted = forcedLayout ?? pl.layoutId;
    const sigLayout = getSignatureLayout(wanted);
    let layoutId = sigLayout || pl.titleDrop ? wanted : this.resolveLayoutId(wanted);
    // a layout not built for the line's camera mode is swapped (an explicit &layout= wins)
    const modes = (sigLayout ? getSignatureLayoutMeta(layoutId) : getLayoutMeta(layoutId))?.cameraModes ?? ['static', 'track'];
    if (!forcedLayout && !pl.titleDrop && !modes.includes(mode)) layoutId = FALLBACK_LAYOUT_FOR_MODE[mode];
    // Package 12A: the title drop has the card's composition; a line next to the dock column is
    // laid out in the part of the frame the column leaves free
    const drop = !forcedLayout && pl.titleDrop ? getDropLayout(pl.layoutId) : undefined;
    const layout = drop ?? ((layoutId === wanted && sigLayout) || getLayout(layoutId)!);
    const free = pl.dock ? dockViewport(vp) : null;
    const em = REF_FONT_SIZE;
    // Paket 11A (C3): ad-libs stay out of the lead's layout; they get their own small row
    const lead = view.words.map((w, i) => (w.adlib ? -1 : i)).filter((i) => i >= 0);
    const leadWords = lead.length && lead.length < view.words.length ? lead.map((i) => view.words[i]) : view.words;
    const leadIndex = leadWords === view.words ? null : lead;
    const layoutInput = {
      words: leadWords.map((w, i) => ({
        index: i, text: w.mesh.text, isHero: w.isHero, emWidth: (w.target.width * w.reserve * w.sizeFactor) / em,
        ...(w.role.tracking ? { tracking: w.role.tracking * w.sizeFactor } : {}),
        ...(w.reserve > 1 ? { restEmWidth: (w.target.width * w.sizeFactor) / em } : {}),
        ...inkOf(w.mesh.textRenderInfo?.visibleBounds, w.sizeFactor / em),
      })),
      heroIndex: leadIndex ? Math.max(0, leadIndex.indexOf(view.heroIndex)) : view.heroIndex,
      viewport: free ? { width: free.width, height: free.height } : { width: vp.width, height: vp.height },
      font: m,
      intensity: pl.intensity,
      section: pl.section,
      seed: pl.layoutSeed,
      cameraMode: mode,
      ...(pl.titleDrop ? { keyWords: pl.titleDrop.keyWords } : pl.signature ? { keyWords: pl.signature.keyWords } : {}),
    };
    // package 6A: the comfort text size scales the layout, never past the screen (layouts/scale.ts)
    const placed = scaleLayout(separateWords(layout.place(layoutInput), layoutInput), layoutInput, liveComfort.textScale * recallScale(pl.recall));
    // Arabic and Hebrew read right to left: the same composition, mirrored
    if (isRtlLine(view.words.map((w) => w.mesh.text).join(' '))) mirrorLayout(placed);
    if (free) {
      for (const p of placed.words) {
        p.x += free.shift;
        if (p.orbit) p.orbit = { ...p.orbit, cx: p.orbit.cx + free.shift };
        for (const r of p.repeats ?? []) r.x += free.shift;
      }
    }
    if (placed.rule) {
      if (!view.rule) { view.rule = { flat: new FlatRect(99), rect: placed.rule }; view.group.add(view.rule.flat.mesh); }
      view.rule.rect = placed.rule;
    } else view.rule?.flat.hide();
    const result = leadIndex ? { ...placed, words: this.placeAdlibs(view, leadIndex, placed.words, m, mode) } : placed;
    view.words.forEach((w, i) => {
      const p = result.words[i];
      if (!p) { w.slot.visible = false; return; }
      w.slot.visible = true;
      const ax = p.anchor?.x ?? 0.5;
      const ay = p.anchor?.y ?? 0.5;
      w.slot.position.set(p.x, p.y, p.z ?? 0);
      w.slot.rotation.set(p.rotX ?? 0, p.rotY ?? 0, p.rotation ?? 0);
      w.place = { x: p.x, y: p.y, z: p.z ?? 0, rotX: p.rotX ?? 0, rotY: p.rotY ?? 0, rotZ: p.rotation ?? 0 };
      w.layoutPlace = { x: p.x, y: p.y, rotZ: p.rotation ?? 0 };
      w.orbit = p.orbit ?? null;
      w.baseScale = (p.fontSize / em) * w.sizeFactor;
      w.slot.scale.setScalar(w.baseScale);
      w.restOpacity = p.opacity ?? 1;
      // mesh origin is the left end of the baseline → shift so the anchor point is the node origin
      // a held word sits centred in its reserved (wider) slot and opens into it
      w.off.x = -w.target.width * (ax * w.reserve - (w.reserve - 1) / 2);
      // each face anchors on its own visual height (× sizeFactor = the primary's): one baseline
      w.off.y = -ay * w.anchorH * em;
      w.mesh.position.set(w.off.x, w.off.y, 0);
      w.target.bounds = [w.off.x, w.off.y + w.metrics.descender * em, w.off.x + w.target.width, w.off.y + w.metrics.ascender * em];
      if (w.echoes) for (const e of w.echoes) e.mesh.position.set(w.off.x, w.off.y, 0);
      if (w.copies) for (const c of w.copies) c.mesh.position.set(w.off.x, w.off.y, 0);
      // Paket 11A (kruger-bar): the plate is the word box plus its pads (never cuts a letter)
      if (p.plate) {
        const e = em / Math.max(1e-3, w.sizeFactor);
        w.plateRect = [
          w.off.x - p.plate.padX * e, w.off.y + Math.min(w.metrics.descender * em, 0) - p.plate.padBottom * e * 0.6,
          w.off.x + w.target.width * w.reserve + p.plate.padX * e, w.off.y + w.anchorH * em + p.plate.padTop * e,
        ];
        if (!w.plate) { w.plate = new FlatRect(97); w.slot.add(w.plate.mesh); }
      } else {
        w.plateRect = null;
        w.plate?.hide();
      }
      this.placeGlyphs(w);
      this.placeRepeats(view, w, p.repeats ?? []);
    });
  }

  /**
   * Paket 11A (docs L4 + C3, Apple Music Sing's backing vocals): the line's ad-libs as one small
   * row of their own, at a fixed small share of the lead's size, under the lead block (over it
   * when there is no room), flush right with it; on a camera-led line next to the lead word they
   * answer. Soft (rest opacity .72) and never the hero. Returns placements by view word index.
   */
  private placeAdlibs(view: LineView, lead: number[], placed: (WordPlacement | undefined)[], m: LayoutFontMetrics, mode: string): (WordPlacement | undefined)[] {
    const vp = this.viewport!;
    const em = REF_FONT_SIZE;
    const out: (WordPlacement | undefined)[] = new Array(view.words.length);
    lead.forEach((wi, k) => { out[wi] = placed[k]; });
    const adl = view.words.map((w, i) => (w.adlib ? i : -1)).filter((i) => i >= 0);
    const sizes = lead.map((wi) => out[wi]?.fontSize ?? 0).filter((f) => f > 0).sort((a, b) => a - b);
    if (!sizes.length) return out;
    const cap = Math.max(m.capHeight, 0.01);
    const size = Math.max(sizes[Math.floor(sizes.length / 2)] * 0.42, 26 / cap / 1.6);
    // the lead box 
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z = 0;
    const atEnd = adl[0] > lead[lead.length - 1];
    const anchorWi = atEnd ? lead[lead.length - 1] : lead[0];
    const camLed = mode !== 'static';
    const inks: [number, number, number, number][] = [];
    for (const wi of lead) {
      const p = out[wi];
      if (!p) continue;
      const w = view.words[wi];
      const wEm = (w.target.width * w.reserve * w.sizeFactor) / em;
      const l = p.x - (p.anchor?.x ?? 0.5) * wEm * p.fontSize;
      const b = p.y - (p.anchor?.y ?? 0.5) * cap * p.fontSize;
      // the word's real ink at its own angle: a script "d" dives far below the primary's descender
      const k = w.sizeFactor / em;
      const ink = inkOf(w.mesh.textRenderInfo?.visibleBounds, k);
      const lo = Math.min(m.descender, ink.ink?.[0] ?? 0) * p.fontSize, hi = Math.max(m.ascender, ink.ink?.[1] ?? 0) * p.fontSize;
      const c = Math.cos(p.rotation ?? 0), sn = Math.sin(p.rotation ?? 0);
      const r: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const dx of [l - p.x, l - p.x + wEm * p.fontSize]) for (const dy of [b - p.y + lo, b - p.y + hi]) {
        const x = p.x + dx * c - dy * sn, y = p.y + dx * sn + dy * c;
        r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y);
      }
      inks.push(r);
      if (camLed && wi !== anchorWi) continue;
      x0 = Math.min(x0, l); x1 = Math.max(x1, l + wEm * p.fontSize);
      y0 = Math.min(y0, r[1]); y1 = Math.max(y1, r[3]);
      z = p.z ?? 0;
    }
    for (const wi of adl) view.words[wi].adlibAnchor = anchorWi;
    if (!Number.isFinite(x0)) return out;
    const widths = adl.map((wi) => ((view.words[wi].target.width * view.words[wi].sizeFactor) / em) * size);
    const rowW = widths.reduce((s, x) => s + x, 0) + m.space * size * (adl.length - 1);
    const H = vp.height, W = vp.width, pad = 0.6 * cap * size;
    let base = y0 - pad - cap * size;
    if (base + m.descender * size < -H / 2 + 0.05 * H) base = y1 + pad - m.descender * size;
    let x = Math.min(W / 2 - 0.04 * W - rowW, Math.max(-W / 2 + 0.04 * W, x1 - rowW));
    // on a camera-led line it hangs on one word: keep going down until it clears the others too
    for (let it = 0; it < inks.length; it++) {
      const hit = inks.filter((r) => r[0] < x + rowW && r[2] > x && r[1] < base + (cap + 0.1) * size && r[3] > base + m.descender * size);
      if (!hit.length) break;
      base = Math.min(...hit.map((r) => r[1])) - pad - cap * size;
    }
    adl.forEach((wi, k) => {
      out[wi] = { x, y: base, z, fontSize: size, anchor: { x: 0, y: 0 }, opacity: 0.72 };
      x += widths[k] + m.space * size;
    });
    return out;
  }

  /** Stage 6D: (re)build and place the layout's repeats of a word (count may change on resize). */
  private placeRepeats(view: LineView, w: WordView, specs: LayoutRepeat[]): void {
    const em = REF_FONT_SIZE;
    while (w.repeats.length > specs.length) {
      const r = w.repeats.pop()!;
      r.mesh.dispose();
      r.node.removeFromParent();
    }
    while (w.repeats.length < specs.length) {
      const mesh = this.makeText(w.mesh.text, w.role);
      const color = new Color().copy(w.baseColor);
      mesh.color = color;
      mesh.visible = false;
      const node = new Group();
      node.add(mesh);
      view.group.add(node);
      mesh.sync();
      w.repeats.push({ node, mesh, color, spec: specs[0], rect: [0, 0, 0, 0], scale: 1 });
    }
    specs.forEach((spec, i) => {
      const r = w.repeats[i];
      r.spec = spec;
      const ax = spec.anchor?.x ?? 0.5;
      const ay = spec.anchor?.y ?? 0.5;
      r.scale = (spec.fontSize / em) * w.sizeFactor;
      r.node.position.set(spec.x, spec.y, spec.z ?? 0);
      r.node.rotation.set(0, 0, spec.rotation ?? 0);
      r.node.scale.setScalar(r.scale);
      const ox = -w.target.width * ax;
      const oy = -ay * w.anchorH * em;
      r.mesh.position.set(ox, oy, 0);
      // faint background copies sit behind every word; echo copies just behind theirs
      r.mesh.renderOrder = spec.keepOut ? 99 : 98;
      r.rect = [ox, oy + w.metrics.descender * em, ox + w.target.width, oy + w.metrics.ascender * em];
    });
  }

  // ---- per frame -----------------------------------------------------------------------

  /**
   * Pose pass: entrance (+ vocal + hero) poses of every word, nothing written to the meshes yet.
   * A line leaving through a transition is NOT reversed: the transition takes it off screen.
   */
  private poseLine(view: LineView, dl: DirectorLine, frame: DirectorFrame): void {
    const exiting = dl.phase === 'exit' && !dl.transition;
    // next-line / in-line preview (./ghost.ts): the line's words not sung yet wait as ghosts and
    // each resolves from its ghost as it is sung (no entrance replayed against a visible word)
    const gl = dl.phase === 'in' ? this.lineGhostOf(view, dl, frame) : null;
    const look = gl ? this.ghostLook() : null;
    const gdir = driftVector(view.plan.entrance.direction);
    view.ghost = false;
    // circular layout: the ring of words turns slowly from the line's first appearance
    const t0 = dl.words[0]?.appearTime ?? frame.time;
    for (const w of view.words) {
      if (!w.orbit) continue;
      const a = w.orbit.speed * Math.max(0, frame.time - t0);
      const c = Math.cos(a), s = Math.sin(a);
      const dx = w.layoutPlace.x - w.orbit.cx, dy = w.layoutPlace.y - w.orbit.cy;
      w.place.x = w.orbit.cx + dx * c - dy * s;
      w.place.y = w.orbit.cy + dx * s + dy * c;
      w.place.rotZ = w.layoutPlace.rotZ + a;
      w.slot.position.x = w.place.x;
      w.slot.position.y = w.place.y;
      w.slot.rotation.z = w.place.rotZ;
    }
    for (let i = 0; i < view.words.length; i++) {
      const w = view.words[i];
      const dw = dl.words[i];
      w.ghostShown = false;
      const ghosted = !!look && isGhosted(gl, i);
      if (ghosted && dw && !dw.visible) {
        const s = ghostStrengthAt(gl!, i, frame.time);
        if (s > 0) {
          this.poseGhostWord(w, look!, s, ghostDriftAt(gl!, i, frame.time), gdir);
          w.ghostShown = true;
          view.ghost = true;
          continue;
        }
      }
      if (!dw || !dw.visible) {
        // neon: a word not lit yet is faint unlit glass at its place (the sign is all there)
        const unlit = dw && !w.hand && dl.phase === 'in' && !dl.transition ? this.mats.unlitOpacity() : 0;
        w.mat.unlit = unlit > 0 ? 1 : 0;
        w.node.visible = unlit > 0;
        if (unlit > 0) this.poseUnlit(w, unlit);
        continue;
      }
      w.node.visible = true;
      w.mat.unlit = 0;
      w.baseColor.copy(w.plateRect ? this.colorPlateInk : w.isHero ? this.colorHero : this.colorText);

      // package 12A: the Director may swap the entrance (single-light section: the light is the entrance)
      const lit = dw.entrance.id !== view.plan.entrance.id && dw.entrance.id !== view.plan.heroEntrance.id && !w.adlib && !getMotionOverrides().entrance;
      const entranceId = lit && getEntrance(dw.entrance.id) ? dw.entrance.id : w.entranceId;
      const entrance = entranceId === w.entranceId ? w.entrance : getEntrance(entranceId)!;
      // exit = the same entrance played backwards (its out-ease becomes an in-ease); a hand-made
      // song draws them on twos with a human offset per word (./material/imperfect.ts)
      const seed = mixSeed(view.plan.variantSeed, i);
      const enter = this.mats.enterProgress(dw.enterProgress, dw.entrance.durationSec, entranceId, dl.lineIndex, i, seed);
      const exitP = exiting ? this.mats.exitProgress(dl.exitProgress, frame.beat.beatSec, entranceId) : 0;
      const progress = exiting ? Math.min(enter, 1 - exitP) : enter;
      const params: EntranceParams = {
        durationBeats: dw.entrance.durationBeats,
        durationSec: dw.entrance.durationSec,
        // an ad-lib answers softly (half the lead's intensity)
        intensity: dw.entrance.intensity * (w.adlib ? 0.5 : 1),
        direction: dw.entrance.direction,
        easing: null,
        phase: exiting ? 'out' : 'in',
        seed,
      };
      resetPose(w.target.pose);
      if (w.glyphs) for (const g of w.glyphs) resetPose(g.target.pose);
      if (w.echoes) for (const e of w.echoes) { resetPose(e.target.pose); e.target.pose.opacity = 0; }
      if (w.dupes) for (const d of w.dupes) { resetPose(d.target.pose); d.target.pose.opacity = 0; }
      if (w.copies) for (const c of w.copies) { resetPose(c.target.pose); c.target.pose.opacity = 0; }
      if (w.target.bars) for (const b of w.target.bars) b.opacity = 0;
      // syllable-step: the word builds on its REAL sung syllables (LRCLIB fragments), so its
      // progress runs on the syllable clock, not on the entrance window
      let stepProgress = progress;
      if (w.syl && !lit && !exiting) {
        const t0 = w.syl.times[0] - SYLLABLE_LEAD_SEC;
        const span = w.syl.times[w.syl.times.length - 1] - w.syl.times[0] + SYLLABLE_RISE_SEC + SYLLABLE_LEAD_SEC;
        stepProgress = Math.max(0, Math.min(1, (frame.time - t0) / span));
        params.durationSec = span;
        params.syllables = w.syl.times.map((t, k) => ({ at: (t - SYLLABLE_LEAD_SEC - t0) / span, from: w.syl!.from[k] }));
      }
      const gFloor = ghosted ? ghostFloor(gl!, i) : 0;
      if (ghosted) {
        // resolve from the ghost: a settling entrance (scramble) does not run against a word already read
        entrance.apply(w.target, GHOST_SETTLE.has(entranceId) ? 1 : progress, params);
        resolveFromGhost(w.target, entranceId, progress, readableAt(entranceId, dw.entrance.intensity), look!, gFloor);
        if (w.hand) { w.mat.write[0] = 1; w.mat.write[1] = 0; }
      } else {
        entrance.apply(w.target, w.syl && !lit && !exiting ? stepProgress : progress, params);
        if (w.hand) this.handWrite(w, dw, frame, exiting ? dl.exitProgress : 0);
      }
      // neon: the tube catches with a short flicker (≤ 150 ms)
      w.target.pose.opacity *= this.mats.ignite(frame.time - dw.appearTime, seed);
      this.vocalTreatment(w, dw, frame, view.plan, params.seed);
      if (w.isHero) this.heroTreatment(w, dw, frame, enter, ghosted ? ghostMotionWeight(entranceId, progress) : 1);
      // a ghosted word (and each of its letters) never drops below its ghost: no invisible frame,
      // whatever the neon ignition or a vocal treatment (held fill, spelled letters) does
      if (ghosted) floorAtGhost(w.target, ghostOpacity(look!, w.isHero) * gFloor);
      this.payoffTreatment(w, i, dl.lineIndex, frame);
      if (!exiting && HARD_ENTRANCES.has(entranceId)) this.gateHard(w, dw, dl.lineIndex, frame);
    }
  }

  /** Package 12A: the flash governor's share of a big word cut on (see HARD_ENTRANCES). */
  private gateHard(w: WordView, dw: DirectorWord, lineIndex: number, frame: DirectorFrame): void {
    const since = frame.time - dw.appearTime;
    if (since < 0 || since > HARD_EASE_SEC || (frame.blackout ?? 0) > 0) return;
    const vp = this.viewport;
    if (!vp) return;
    const s = w.baseScale;
    const area = ((w.target.width * s * w.anchorH * REF_FONT_SIZE * s) / (vp.width * vp.height)) * HARD_INK_FILL;
    const k = liveFlash.gateText(`word:${lineIndex}:${w.target.index}`, dw.appearTime, area, HARD_CONTRAST);
    if (k >= 1) return;
    const e = since / HARD_EASE_SEC;
    w.target.pose.opacity *= k + (1 - k) * e * e * (3 - 2 * e);
  }

  // ---- package 12A: bars, docked lines, word cards, montage ------------------------------

  private bars: FlatRect[] = [];
  private readonly mask = new MaskPlane();
  private readonly dark = new Color();
  private readonly barInk = new Color();

  private applyBars(bars: TransitionBar[] | null, view: LineView | null): void {
    const n = bars && view ? bars.length : 0;
    while (this.bars.length < n) this.bars.push(new FlatRect(130));
    this.bars.forEach((b, i) => {
      if (i >= n) { b.hide(); return; }
      if (b.mesh.parent !== view!.group) view!.group.add(b.mesh);
      const tone = bars![i].tone ?? 0;
      b.set(bars![i].rect, tone > 0 ? this.barInk.copy(this.colorPlate).lerp(this.darkColor(this.palette?.roles), tone) : this.colorPlate, bars![i].opacity, 0);
    });
  }

  /** the dark of an iris: the scene's deepest colour, nearly out (also on light paper: a closed shutter) */
  private darkColor(roles: PaletteStore['roles'] | undefined): Color {
    if (roles) setSrgb(this.dark, roles.deep).multiplyScalar((this.palette?.paper ?? 0) > 0.5 ? 0.03 : 0.35);
    else this.dark.set(0x050506);
    return this.dark;
  }

  /** A line standing in the dock column: at rest, small, faint, perfectly still. */
  private poseDocked(d: NonNullable<DirectorFrame['docked']>[number], frame: DirectorFrame): void {
    const v = this.views.get(d.lineIndex);
    const vp = this.viewport;
    if (!v?.ready || !vp || frame.lines.some((l) => l.lineIndex === d.lineIndex)) return;
    v.docked = true;
    v.roll.visible = true;
    v.roll.position.set(0, 0, 0);
    v.worldRoll = frame.worldRoll ?? 0;
    v.roll.rotation.z = v.worldRoll;
    const b = this.restBounds(v);
    const to = dockPlace(b, d.row, vp);
    // a line that flew there is standing at once; after a pause it is set down with a short fade
    const k = d.flown ? 1 : Math.max(0, Math.min(1, (frame.time - d.since) / 0.25));
    v.group.rotation.set(0, 0, 0);
    v.group.scale.setScalar(to.scale);
    v.group.position.set(to.x - ((b[0] + b[2]) / 2) * to.scale, to.y - ((b[1] + b[3]) / 2) * to.scale, 0);
    for (const w of v.words) {
      resetPose(w.target.pose);
      if (w.glyphs) for (const g of w.glyphs) resetPose(g.target.pose);
      if (w.echoes) for (const e of w.echoes) e.target.pose.opacity = 0;
      if (w.dupes) for (const x of w.dupes) x.target.pose.opacity = 0;
      if (w.copies) for (const c of w.copies) c.target.pose.opacity = 0;
      if (w.target.bars) for (const x of w.target.bars) x.opacity = 0;
      w.mat.unlit = 0;
      if (w.hand) { w.mat.write[0] = 1; w.mat.write[1] = 0; }
      w.node.visible = true;
      w.ghostShown = false;
      w.baseColor.copy(w.plateRect ? this.colorPlateInk : w.isHero ? this.colorHero : this.colorText);
      this.applyWord(w, DOCK_OPACITY * k);
      for (const r of w.repeats) r.mesh.visible = false;
    }
  }

  /** line-space rest bounds of a typeset line */
  private restBounds(v: LineView): Rect {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const w of v.words) {
      if (!w.slot.visible) continue;
      const c = Math.cos(w.place.rotZ), sn = Math.sin(w.place.rotZ);
      const b = w.target.bounds;
      for (const [nx, ny] of [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) {
        const x = w.place.x + (nx * c - ny * sn) * w.baseScale, y = w.place.y + (nx * sn + ny * c) * w.baseScale;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return Number.isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 0, 0];
  }

  /** word cards between sections (plan.intertitles): one card, the hook's words */
  private inter: { text: string; card: TitleCard } | null = null;
  private interPlate: FlatRect | null = null;

  private clearInter(): void {
    this.inter?.card.dispose();
    this.inter = null;
    this.interPlate?.hide();
    for (const x of this.montage?.items ?? []) { x.mesh.dispose(); x.mesh.removeFromParent(); }
    this.montage = null;
  }

  /** Shows the card that belongs to this breath. True while it is on. */
  private updateInterCard(frame: DirectorFrame): boolean {
    const plan = this.plan;
    const system = this.system;
    const list = plan?.intertitles;
    this.interPlate?.hide();
    if (!plan || !system || !list?.length) return false;
    if (!this.inter) {
      const ov = getMotionOverrides().titlecard;
      const variant = (ov ? getTitleCard(ov) : undefined) ?? pickTitleCard(plan.styleKit, rng(mixSeed(plan.seed, 0x7c1)));
      const card = new TitleCard({
        variant: { ...variant, trackTo: undefined, cap: { ...variant.cap, title: variant.cap.title * 1.25 } },
        title: list[0].text, artist: '', album: '', system, metricsOf: (r) => this.metricsOf(r), lines: [], seed: plan.seed, material: this.material,
      });
      this.inter = { text: list[0].text, card };
      this.screen.add(card.group);
      if (this.viewport) card.resize(this.viewport);
    }
    const next = frame.upcoming?.lineIndex ?? -1;
    const hit = frame.lines.length === 0 && (frame.blackout ?? 0) < 0.5 ? list.find((c) => c.lineIndex === next) : undefined;
    let win: { start: number; end: number; hard: boolean } | null = null;
    if (hit) {
      const lines = plan.lyrics.lines;
      const pos = this.textLines.indexOf(next);
      const prevEnd = pos > 0 ? lineSungEnd(lines[this.textLines[pos - 1]]) : 0;
      // 1.5 beats, off a third of a second before the first word (the scene is back for it)
      const end = lines[next].words[0].start - 0.34;
      const start = Math.max(prevEnd + 0.5, end - Math.max(0.7, Math.min(1.4, 1.5 * frame.beat.beatSec)));
      if (end - start >= 0.5 && frame.time >= start && frame.time < end) win = { start, end, hard: true };
    }
    const on = this.inter.card.update(frame, { title: this.colorHero, text: this.colorText }, win) && !!win;
    this.inter.card.group.rotation.z = 0; // screen space: already level
    if (on) {
      if (!this.interPlate) { this.interPlate = new FlatRect(99); this.screen.add(this.interPlate.mesh); }
      const ground = this.palette?.roles ? setSrgb(this.dark, this.palette.roles.deep) : this.dark.set(0x0b0b0c);
      this.interPlate.set([-4000, -4000, 4000, 4000], ground, 1, 0);
    }
    return on;
  }

  private montage: { items: { mesh: Text; width: number }[] } | null = null;

  /** hit time of a montage running now, or 0 */
  private montageNow(frame: DirectorFrame): number {
    const p = frame.music?.payoff;
    const plan = this.plan;
    if (!plan || !p || p.phase !== 'anticipate' || p.strength < MONTAGE.strength || frame.cameraLanguage === 'ballad' || planStyle(plan).calm) return 0;
    const forced = getMotionOverrides().transition === 'quick-cut-montage';
    // only on request (user, 22 Dec 2026: no words coming and going while nobody sings)
    if (!forced) return 0;
    if ((frame.blackout ?? 0) > 0) return 0;
    const beat = frame.beat.beatSec;
    // only when everything on screen has been sung: the last line is cut away, not interrupted
    if (frame.lines.some((l) => lineSungEnd(l.line) > p.at - beat * 0.9 || l.transition)) return 0;
    return frame.time >= p.at - beat && frame.time < p.at ? p.at : 0;
  }

  private updateMontage(frame: DirectorFrame): boolean {
    const vp = this.viewport;
    const p = frame.music?.payoff;
    for (const x of this.montage?.items ?? []) x.mesh.visible = false;
    if (!this.plan || !this.system || !vp || p?.phase !== 'anticipate') return false;
    const role = this.system.primary;
    if (!this.montage) {
      // typeset while the music still builds: the cuts are two film frames long
      const avoid = new Set((p.keyWords ?? []).map((i) => normalizeWord(this.plan!.lyrics.lines[p.lineIndex]?.words[i]?.text ?? '')));
      this.montage = {
        items: montageWords(this.plan.lyrics.lines, avoid).map((t) => {
          const mesh = this.makeText(this.renderText(t, role), role);
          const item = { mesh, width: 0 };
          mesh.renderOrder = 100;
          mesh.visible = false;
          this.screen.add(mesh);
          mesh.sync(() => { const b = mesh.textRenderInfo?.blockBounds; if (b) item.width = b[2] - b[0]; });
          return item;
        }),
      };
    }
    const hit = this.montageNow(frame);
    if (!hit) return false;
    const { items } = this.montage;
    const cut = montageAt(frame.time, hit, frame.beat.beatSec, items.length, this.plan.seed);
    if (!cut) return frame.time >= hit - frame.beat.beatSec * 0.5; // the two frames of air
    const { mesh, width } = items[cut.i];
    if (!width) return true;
    const cap = Math.max(0.01, this.metricsOf(role).capHeight) * REF_FONT_SIZE;
    const s = Math.min((vp.height * cut.cap) / cap, (vp.width * 0.8) / width);
    const w = width * s, h = cap * s;
    const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
    mesh.scale.setScalar(s);
    mesh.position.set(clamp(cut.x * vp.width, vp.width * 0.45 - w / 2) - w / 2, clamp(cut.y * vp.height, vp.height * 0.4 - h / 2) - h / 2, 0);
    mesh.color = this.colorText;
    mesh.fillOpacity = liveFlash.gateText(`montage:${hit}:${cut.i}`, cut.at, ((w * h) / (vp.width * vp.height)) * HARD_INK_FILL, HARD_CONTRAST);
    mesh.visible = true;
    return true;
  }

  /** package 12A: cards and montage stand on the screen, not in the world the camera travels in */
  private readonly screen = new Group();
  private poseScreen(): void {
    const cam = this.ctx?.camera;
    const vp = this.viewport;
    if (!cam || !vp) return;
    if (this.screen.parent !== this.root) this.root.add(this.screen);
    const d = vp.height / 2 / Math.tan((cam.fov * Math.PI) / 360);
    this.screen.quaternion.copy(cam.quaternion);
    this.screen.position.set(0, 0, -d).applyQuaternion(cam.quaternion).add(cam.position);
  }

  // ---- next-line preview (./ghost.ts) ----------------------------------------------------

  /** `&ghost=`: off | force | line (only the pre-line ghost, the old behaviour) — else automatic */
  private ghostMode(): GhostMode {
    const g = getMotionOverrides().ghost;
    return g === 'off' || g === 'force' || g === 'line' ? g : 'auto';
  }

  /** The ghost plan of a line on screen (in-line preview, after its pre-line ghost if it had one). */
  private lineGhostOf(view: LineView, dl: DirectorLine, frame: DirectorFrame): LineGhost | null {
    const mode = this.ghostMode();
    if (mode === 'off') return null;
    const exempt: number[] = [];
    view.words.forEach((w, i) => { if (w.hand) exempt.push(i); });
    return lineGhost({
      appear: dl.words.map((w) => w.appearTime),
      pre: this.ghostFor(dl.lineIndex, dl.heroWordIndex, frame),
      mode, journey: planCameraMode(view.plan) === 'journey', exempt,
    });
  }

  /** The look of the song's ghosts: neon material → the unlit sign, else the plan's edit family. */
  private ghostLook(): GhostLook {
    if (this.mats.unlitOpacity() > 0) return GHOST_LOOKS.neon;
    const fam = this.plan?.styleKit?.primary ?? 'cinematic';
    return fam === 'neon' ? GHOST_NEON_FALLBACK : GHOST_LOOKS[fam];
  }

  /** The ghost window of a text line (null: no ghost), memoised on (hero, tempo, mode). */
  private ghostFor(lineIndex: number, hero: number, frame: DirectorFrame): GhostWindow | null {
    const plan = this.plan;
    if (!plan) return null;
    const beatSec = frame.beat.beatSec;
    const mode = this.ghostMode();
    const key = `${hero}|${beatSec.toFixed(4)}|${frame.beat.locked ? 1 : 0}|${mode}`;
    const hit = this.ghostCache.get(lineIndex);
    if (hit && hit.key === key) return hit.win;
    const pos = this.textLines.indexOf(lineIndex);
    const line = plan.lyrics.lines[lineIndex];
    const pl = plan.lines[lineIndex];
    let win: GhostWindow | null = null;
    if (pos >= 0 && line && pl) {
      const prevIdx = pos > 0 ? this.textLines[pos - 1] : -1;
      win = ghostWindow({
        lineIndex, line, pl, hero, beatSec,
        prev: prevIdx >= 0 ? plan.lyrics.lines[prevIdx] : null, prevPlan: prevIdx >= 0 ? plan.lines[prevIdx] : null,
        owned: this.ownedStretches(beatSec, frame.beat.locked), songFast: this.songFast, mode,
      });
    }
    this.ghostCache.set(lineIndex, { key, win });
    return win;
  }

  /** Stretches the ghost never enters: the opening title card (skips the ghost) and instrumental windows (it waits for their end). */
  private ownedStretches(beatSec: number, locked: boolean): { start: number; end: number; skip?: boolean }[] {
    const key = `${locked ? beatSec.toFixed(3) : 'x'}`;
    if (this.instrCache.key !== key) {
      const plan = this.plan;
      const owned: { start: number; end: number; skip?: boolean }[] = instrumentalWindows(plan, this.textLines, locked ? beatSec : null)
        .map((w) => ({ start: w.start, end: w.end }));
      const card = plan && getMotionOverrides().titlecard !== 'off' ? openWindow(plan.lyrics.lines) : null;
      if (card) owned.push({ start: card.start, end: card.end, skip: true });
      this.instrCache = { key, owned };
    }
    return this.instrCache.owned;
  }

  /** A word shown as a ghost (rest pose, faint, the look's styling); `env` fade-in, `drift` 0..1 into place. */
  private poseGhostWord(w: WordView, look: GhostLook, env: number, drift: number, dir: [number, number]): void {
    resetPose(w.target.pose);
    if (w.glyphs) for (const g of w.glyphs) { resetPose(g.target.pose); if (g.mesh.text !== g.target.char) g.mesh.text = g.target.char; }
    if (w.echoes) for (const e of w.echoes) { resetPose(e.target.pose); e.target.pose.opacity = 0; }
    if (w.dupes) for (const d of w.dupes) { resetPose(d.target.pose); d.target.pose.opacity = 0; }
    if (w.copies) for (const c of w.copies) { resetPose(c.target.pose); c.target.pose.opacity = 0; }
    poseGhost(w.target, look, env, drift, dir);
    w.baseColor.copy(w.plateRect ? this.colorPlateInk : w.isHero ? this.colorHero : this.colorText);
    w.mat.unlit = look.unlit ? 1 : 0;
    if (w.hand) { w.mat.write[0] = 1; w.mat.write[1] = 0; }
    if (w.isHero || w.payoffScaled) { w.slot.scale.setScalar(w.baseScale); w.payoffScaled = false; }
    w.node.visible = w.target.pose.opacity > 0.001;
  }

  /** The upcoming line as a ghost (before its first word): posed and written at rest. */
  private poseGhostLine(v: LineView, win: GhostWindow, frame: DirectorFrame): void {
    const look = this.ghostLook();
    v.ghost = true;
    v.roll.visible = true;
    v.worldRoll = frame.upcoming?.worldRoll ?? 0;
    v.roll.rotation.z = v.worldRoll;
    const weave = this.mats.weave(frame.time);
    v.roll.position.set(weave.x, weave.y, 0);
    resetLineTransform(v.xf);
    const g = v.group;
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(1);
    g.position.set(0, 0, 0);
    const gl = lineGhost({ appear: win.appear, pre: win, mode: this.ghostMode(), journey: planCameraMode(v.plan) === 'journey' });
    const dir = driftVector(v.plan.entrance.direction);
    v.words.forEach((w, i) => {
      const s = gl ? ghostStrengthAt(gl, i, frame.time) : 0;
      for (const r of w.repeats) r.mesh.visible = false;
      if (w.drip) w.drip.mesh.visible = false;
      w.ghostShown = s > 0;
      if (s <= 0) { w.node.visible = false; return; }
      this.poseGhostWord(w, look, s, ghostDriftAt(gl!, i, frame.time), dir);
      if (w.node.visible) this.applyWord(w, 1, false);
    });
  }

  private lastGhostInfo = '';
  private ghostInfo(frame: DirectorFrame, upWin: GhostWindow | null, upIndex: number): void {
    const parts: string[] = [];
    const mode = this.ghostMode();
    const fam = this.mats.unlitOpacity() > 0 ? 'neon (unlit)' : this.plan?.styleKit?.primary ?? '?';
    if (this.ghostOnly && upWin) parts.push(`önizleme L${upWin.lineIndex} ${(ghostEnvelope(upWin, frame.time) * 100).toFixed(0)}% → ${upWin.full.toFixed(2)} s`);
    else {
      const shown = frame.lines.find((l) => this.views.get(l.lineIndex)?.ghost);
      if (shown) {
        const v = this.views.get(shown.lineIndex)!;
        parts.push(`satır içi L${shown.lineIndex} ${v.words.filter((w) => w.ghostShown).length}/${v.words.length} kelime önizlemede`);
      }
      else if (upWin && upWin.start > frame.time) parts.push(`sonraki önizleme L${upIndex} @ ${upWin.start.toFixed(2)} s`);
      else if (upIndex >= 0) parts.push(`L${upIndex} önizlemesiz`);
    }
    const info = `önizleme ${mode}${mode === 'off' ? '' : ` · ${fam}`}${this.songFast ? ' · hızlı şarkı' : ''}${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    if (info !== this.lastGhostInfo) { this.lastGhostInfo = info; visualInfo.ghost = info; }
  }

  /** Neon unlit glass: the word at rest, faint, before it lights. */
  private poseUnlit(w: WordView, opacity: number): void {
    resetPose(w.target.pose);
    w.target.pose.opacity = opacity;
    if (w.glyphs) for (const g of w.glyphs) resetPose(g.target.pose);
    if (w.echoes) for (const e of w.echoes) { resetPose(e.target.pose); e.target.pose.opacity = 0; }
    if (w.dupes) for (const d of w.dupes) { resetPose(d.target.pose); d.target.pose.opacity = 0; }
    if (w.copies) for (const c of w.copies) { resetPose(c.target.pose); c.target.pose.opacity = 0; }
    w.baseColor.copy(w.plateRect ? this.colorPlateInk : w.isHero ? this.colorHero : this.colorText);
  }

  /**
   * Hand-lettered hero: the word stays at rest and is written on left → right by the pen mask
   * (its sung length, bounded; out-eased), erased the same way when the line leaves (in-eased).
   */
  private handWrite(w: WordView, dw: DirectorWord, frame: DirectorFrame, exitProgress: number): void {
    resetPose(w.target.pose);
    if (w.glyphs) for (const g of w.glyphs) resetPose(g.target.pose);
    const k = Math.max(0, Math.min(1, (frame.time - dw.appearTime) / handWriteSec(w.lyric.end - w.lyric.start)));
    w.mat.write[0] = getEase('power1.out')(k);
    w.mat.write[1] = exitProgress > 0 ? getEase('power2.in')(exitProgress) : 0;
    w.mat.write[2] = 0;
    w.mat.write[3] = Math.max(1, w.target.width);
  }

  /** Write pass: the line transform, then every word's pose, its repeats and the draw order. */
  private finishLine(view: LineView, dl: DirectorLine, frame: DirectorFrame): void {
    const t = view.xf;
    const g = view.group;
    g.rotation.set(t.rotX, t.rotY, t.rotZ);
    g.scale.setScalar(t.scale);
    // scale / rotate around the pivot: position = T + P − R·S·P
    _v.set(t.pivotX * t.scale, t.pivotY * t.scale, 0).applyEuler(g.rotation);
    g.position.set(t.x + t.pivotX - _v.x, t.y + t.pivotY - _v.y, t.z - _v.z);
    const lineOpacity = Math.max(0, Math.min(1, t.opacity));
    const exitFade = dl.phase === 'exit' && !dl.transition ? 1 - dl.exitProgress : 1;
    for (let i = 0; i < view.words.length; i++) {
      const w = view.words[i];
      const dw = dl.words[i];
      if (!w.node.visible || !dw) { for (const r of w.repeats) r.mesh.visible = false; continue; }
      this.applyWord(w, lineOpacity, !!dl.transition);
      this.applyRepeats(w, dw, frame.time, lineOpacity * exitFade);
      if (w.isHero) this.updateDrip(view, w, dw, frame, w.restOpacity * w.target.pose.opacity * lineOpacity);
    }
    if (view.rule) {
      // the hairline draws itself under the name as it is sung
      const at = dl.words[dl.heroWordIndex]?.appearTime ?? frame.time;
      const k = getEase('expo.out')(Math.max(0, Math.min(1, (frame.time - at) / 0.7)));
      const [x0, y0, x1, y1] = view.rule.rect;
      view.rule.flat.set([x0, y0, x0 + (x1 - x0) * k, y1], this.colorText, 0.8 * lineOpacity * exitFade, 0);
    }
    if (t.front !== view.front || t.front) {
      view.front = t.front;
      const bump = t.front ? 10 : 0;
      view.group.traverse((o) => {
        if (!(o instanceof Text)) return;
        if (o.userData.order === undefined) o.userData.order = o.renderOrder;
        o.renderOrder = (o.userData.order as number) + bump;
      });
    }
  }

  /** Repeats follow their word: faded in after it appears, out with it (never whitened). */
  private applyRepeats(w: WordView, dw: DirectorWord, time: number, lineOpacity: number): void {
    if (w.repeats.length === 0) return;
    const wordOpacity = Math.min(1, w.target.pose.opacity) * lineOpacity;
    for (const r of w.repeats) {
      const k = Math.max(0, Math.min(1, (time - dw.appearTime - (r.spec.delay ?? 0)) / 0.35));
      const o = r.spec.opacity * k * k * (3 - 2 * k) * wordOpacity;
      r.mesh.visible = dw.visible && o > 0.002;
      if (!r.mesh.visible) continue;
      r.color.copy(w.baseColor);
      this.applyBlur(r.mesh, 0, o, r.color, r.spec.stroke ?? 0);
    }
  }

  /** Stage 6D: the line as a transition sees it (line-space rest geometry + the live poses). */
  private transitionLine(view: LineView, dl: DirectorLine): TransitionLine {
    const em = REF_FONT_SIZE;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const words: TransitionWord[] = view.words.map((w, i) => {
      const s = w.baseScale;
      const c = Math.cos(w.place.rotZ), sn = Math.sin(w.place.rotZ);
      const toLine = (nx: number, ny: number): [number, number] => [w.place.x + (nx * c - ny * sn) * s, w.place.y + (nx * sn + ny * c) * s];
      const b = w.target.bounds;
      const [x, y] = toLine((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
      const halfW = ((b[2] - b[0]) / 2) * s;
      const halfH = ((b[3] - b[1]) / 2) * s;
      if (w.slot.visible) {
        const ex = Math.abs(c) * halfW + Math.abs(sn) * halfH;
        const ey = Math.abs(sn) * halfW + Math.abs(c) * halfH;
        x0 = Math.min(x0, x - ex); x1 = Math.max(x1, x + ex);
        y0 = Math.min(y0, y - ey); y1 = Math.max(y1, y + ey);
      }
      // letter centres: capitals at half cap height, lower case at half x-height (the counter of an
      // "o"); measured "o" / "O" ink centres when known — an italic's counter leans right of the
      // advance centre by its slant
      const capHalf = (w.metrics.capHeight * em) / 2;
      const xHalf = (w.metrics.xHeight * em) / 2;
      const lo = w.metrics.oCentre, up = w.metrics.OCentre;
      const chars = [...w.target.text];
      return {
        target: w.target, x, y, scale: s, rotation: w.place.rotZ, halfW, halfH,
        visible: !!dl.words[i]?.visible && w.slot.visible, isHero: w.isHero,
        letters: w.letters.map(([a, e], k) => {
          const ch = chars[k] ?? '';
          const lower = ch !== ch.toUpperCase() && !/[bdfhklt]/.test(ch);
          const m = lower ? lo : up;
          const cx = w.off.x + ((a + e) / 2) * w.target.width + (m ? m[0] * em : 0);
          return toLine(cx, w.off.y + (m ? m[1] * em : lower ? xHalf : capHalf));
        }),
        glyphs: w.glyphs
          ? w.glyphs.map((gv) => {
            const rest = gv.node.userData.rest as { x: number; y: number };
            const [gx, gy] = toLine(rest.x, rest.y);
            return { pose: gv.target.pose, x: gx, y: gy };
          })
          : null,
      };
    });
    if (!Number.isFinite(x0)) { x0 = y0 = x1 = y1 = 0; }
    return { words, bounds: [x0, y0, x1, y1], hero: view.heroIndex, group: view.xf };
  }

  /** Does the transition into this line, or out of it into the next text line, need letters? */
  private transitionWantsGlyphs(lineIndex: number): boolean {
    const plan = this.plan;
    if (!plan) return false;
    const own = plan.lines[lineIndex]?.transitionIn;
    if (own && getTransitionMeta(own.id)?.transition.perGlyph) return true;
    for (let j = lineIndex + 1; j < plan.lines.length; j++) {
      if ((plan.lyrics.lines[j]?.words.length ?? 0) === 0) continue;
      const nx = plan.lines[j].transitionIn;
      return !!nx && !!getTransitionMeta(nx.id)?.transition.perGlyph;
    }
    return false;
  }

  /** The shape-match ring, drawn in the in-line's group (its line space), in the hero colour. */
  private applyRing(shape: TransitionShape | null, view: LineView | null): void {
    if (!shape || !view) { if (this.ring) this.ring.visible = false; return; }
    if (!this.ring) {
      const mat = new ShaderMaterial({
        vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthTest: false, depthWrite: false,
        uniforms: {
          uColor: { value: new Color() }, uOpacity: { value: 1 }, uR: { value: 1 }, uWidth: { value: 1 },
          uSweep: { value: 1 }, uAngle: { value: 0 }, uSize: { value: 1 },
        },
      });
      this.ring = new Mesh(new PlaneGeometry(2, 2), mat);
      this.ring.renderOrder = 99;
      this.ring.frustumCulled = false;
    }
    const ring = this.ring;
    if (ring.parent !== view.group) view.group.add(ring);
    const size = shape.r + shape.width * 2;
    ring.position.set(shape.cx, shape.cy, 0);
    ring.scale.setScalar(size);
    const u = ring.material.uniforms;
    u.uSize.value = size;
    u.uR.value = shape.r;
    u.uWidth.value = shape.width;
    u.uSweep.value = shape.sweep;
    u.uAngle.value = shape.angle;
    u.uOpacity.value = shape.opacity;
    (u.uColor.value as Color).copy(this.colorHero);
    ring.visible = shape.opacity > 0.002 && shape.sweep > 0.001;
  }

  /** Stage 3b: how the word is sung (held / melisma / spelled / stutter / shout) on top of the entrance. */
  private vocalTreatment(w: WordView, dw: DirectorWord, frame: DirectorFrame, pl: PlanLine, seed: number): void {
    const v = resolveVocal(dw, w.lyric, frame.time);
    if (!v) return;
    const meta = getVocalMeta(v.style);
    const treatment = getVocalTreatment(v.style);
    if (!meta || !treatment) return;
    // lazily get what the treatment needs (style only known live)
    if (meta.perGlyph && !w.glyphs) this.splitWord(w);
    if (meta.echoes) this.makeEchoes(w, meta.echoes);
    w.widthFactor = Math.max(w.widthFactor, meta.maxWidth(v.strength));
    let variant: HeldVariant | undefined;
    if (v.style === 'held') {
      variant = this.heldVariant(w, v, frame, seed);
      const letters = [...w.target.text].filter((c) => /\p{L}/u.test(c)).length;
      w.widthFactor = Math.max(w.widthFactor, heldVariantMaxWidth(variant, v.strength, letters, v.end - v.start));
      if (variant === 'multiply' && w.glyphs) {
        this.makeDupes(w, multiplyIndex(w.target.text, v.stretchRange), multiplyCount(v.end - v.start, v.strength));
      }
    }
    treatment.apply(w.target, v, { time: frame.time, seed, intensity: pl.intensity, variant });
  }

  /**
   * Which held variant a word gets (./vocal/heldVariants.ts) — decided once per word and kept
   * for the song (a seek shows the same), avoiding the previous held word's variant.
   */
  private heldVariant(w: WordView, v: VocalState, frame: DirectorFrame, seed: number): HeldVariant {
    const forced = getMotionOverrides().heldfx;
    if (forced && (HELD_VARIANTS as readonly string[]).includes(forced)) return forced as HeldVariant;
    const key = `${w.lyric.start.toFixed(3)}|${w.lyric.text}`;
    const known = this.heldChoices.get(key);
    if (known) return known;
    const choice = pickHeldVariant({
      text: w.target.text, strength: v.strength, durSec: v.end - v.start,
      energy: frame.mood?.energy ?? 0.5, isLastWord: w.target.index === w.target.count - 1,
      seed: mixSeed(seed, 0x4e1d), prev: this.lastHeld,
      early: v.knownAtProgress <= 0.03, kit: this.plan?.styleKit,
    });
    this.heldChoices.set(key, choice);
    this.lastHeld = [choice, ...this.lastHeld].slice(0, 3);
    visualInfo.held = choice;
    return choice;
  }

  /** Minimal §5 hero look: settles from larger, flashes white on the hit. visual-library refines this. */
  private heroTreatment(w: WordView, dw: DirectorWord, frame: DirectorFrame, enter = dw.enterProgress, settleK = 1): void {
    // on the slot, not the pose: the entrance's mask then scales with the word instead of cropping it
    // (a hand-lettered hero is written in place: no settle)
    const ownsScale = w.hand || (getEntranceMeta(w.entranceId)?.ownsScale ?? false);
    const settle = ownsScale ? 1 : 1 + HERO_SETTLE_SCALE * settleK * dw.entrance.intensity * (1 - getEase('expo.out')(enter));
    w.slot.scale.setScalar(w.baseScale * settle);
    w.target.pose.whiten = Math.max(w.target.pose.whiten, frame.flash);
  }

  /**
   * Package 3: the payoff words (the title words of the hook) land BIG and settle — a uniform
   * scale punch on the slot (letterforms untouched, the composition stays) plus the hit's flash.
   */
  private payoffTreatment(w: WordView, index: number, lineIndex: number, frame: DirectorFrame): void {
    const p = frame.music?.payoff;
    const mine = !!p && p.phase !== 'anticipate' && p.lineIndex === lineIndex && (p.keyWords ? p.keyWords.includes(index) : p.wordIndex === index);
    const punch = mine ? PAYOFF_PUNCH_SCALE * payoffImpact(p, frame.time, PAYOFF_PUNCH_TAU) : 0;
    if (punch > 0.0005) {
      // the hero's slot scale was written this frame (heroTreatment); other words rest at baseScale
      w.slot.scale.setScalar((w.isHero ? w.slot.scale.x : w.baseScale) * (1 + punch));
      w.target.pose.whiten = Math.max(w.target.pose.whiten, frame.flash);
      w.payoffScaled = true;
    } else if (w.payoffScaled) {
      w.payoffScaled = false;
      if (!w.isHero) w.slot.scale.setScalar(w.baseScale);
    }
  }

  /**
   * Paket 11A: the entrance's masks and light (Pose.light / circleClip / bleed / corona /
   * glowHead, rest frame) → the word's shader uniforms (mesh-local), its bars, its light-pen
   * point and the layout's plate. Everything off when the pose does not ask for it.
   */
  private applyFlats(w: WordView, lineOpacity: number): void {
    const p = w.target.pose;
    const m = w.mat;
    const sx = Math.max(1e-3, Math.abs(p.scaleX)), sy = Math.max(1e-3, Math.abs(p.scaleY));
    const lx = (x: number) => (x - p.x) / sx - w.off.x;
    const ly = (y: number) => (y - p.y) / sy - w.off.y;
    const sr = Math.sqrt(sx * sy);
    if (p.light) { m.light[0] = lx(p.light.x); m.light[1] = ly(p.light.y); m.light[2] = p.light.r / sr; m.light[3] = 1; } else m.light[3] = 0;
    if (p.circleClip) { m.iris[0] = lx(p.circleClip.x); m.iris[1] = ly(p.circleClip.y); m.iris[2] = p.circleClip.r / sr; m.iris[3] = 1; } else m.iris[3] = 0;
    m.fx[0] = Math.max(0, Math.min(1, p.bleed ?? 0));
    m.fx[1] = Math.max(0, Math.min(1, p.corona ?? 0));
    const o = w.restOpacity * lineOpacity;
    const head = p.glowHead;
    if (head && head.strength > 0.001) {
      m.pen[0] = lx(head.x); m.pen[1] = head.strength; m.pen[2] = 0.7 * w.target.em / sx;
      if (!w.pen) { w.pen = new PenPoint(); w.slot.add(w.pen.mesh); }
      const b = w.target.bounds;
      w.pen.set(head.x, p.y + ((b[1] + b[3]) / 2) * sy, w.target.height * 1.1 * sy, this.colorGlow, head.strength * o * p.opacity);
    } else {
      m.pen[1] = 0;
      if (w.pen) w.pen.mesh.visible = false;
    }
    if (w.bars && w.target.bars) {
      for (const bt of w.target.bars) {
        const f = w.bars[bt.index];
        if (f) f.set(bt.rect, this.colorAccent, bt.opacity * o);
      }
    }
    if (w.plate && w.plateRect) {
      // the plate comes and goes with the word (its own opacity, never ahead of the letters)
      // and it is cut to the letters as they stand: a held word's empty reserve is not plated,
      // the plate opens with the word
      const [r0, r1, r2, r3] = w.plateRect;
      const padL = w.off.x - r0, b = w.target.bounds;
      let x0 = b[0], x1 = b[2];
      if (w.reserve > 1 && Math.abs(p.x) < 1) {
        for (const g of w.glyphs ?? []) { x0 = Math.min(x0, g.target.bounds[0] + g.target.pose.x); x1 = Math.max(x1, g.target.bounds[2] + g.target.pose.x); }
        for (const d of w.dupes ?? []) if (d.target.pose.opacity > 0.05) { const h = w.target.em * 0.3; x0 = Math.min(x0, d.node.position.x - h); x1 = Math.max(x1, d.node.position.x + h); }
      }
      w.plate.set([Math.max(r0 - (r2 - r0), x0 - padL), r1, Math.min(r2 + (r2 - r0), x1 + padL), r3], this.colorLabel, Math.min(1, p.opacity) * o, -1);
    }
  }

  private applyWord(w: WordView, lineOpacity = 1, inTransition = false): void {
    this.applyFlats(w, lineOpacity);
    const p = w.target.pose;
    w.node.position.set(p.x, p.y, p.z);
    w.node.rotation.set(p.rotX, p.rotY, p.rotZ);
    w.node.scale.set(p.scaleX, p.scaleY, 1);
    const opacity = w.restOpacity * p.opacity * lineOpacity;
    // misregistration is sized in screen pixels: local units per pixel at the word
    const px = this.mats.profile.misreg ? this.pxLocal(w) : 0;
    w.color.copy(w.baseColor);
    if (p.whiten > 0) w.color.lerp(this.flashColor, Math.min(1, p.whiten));
    this.applyEchoes(w, opacity);
    // copies stand on their own (slice-in hides the word itself while its strips are in flight)
    this.applyCopies(w, w.restOpacity * lineOpacity);

    if (!w.glyphs) {
      this.applyBlur(w.mesh, p.blur, opacity, w.color, p.stroke);
      if (w.cover) {
        w.cover.update(w.mesh, this.frameTime, this.palette?.paper ?? 0);
        w.cover.styleWord(w.mesh, opacity, p.blur, p.stroke, w.color, p.whiten, this.flashColor);
      }
      this.styleMaterial(w, [w.mesh as MaterialText], p.blur, p.stroke, opacity, px);
      w.mesh.visible = opacity > 0.001;
      w.mesh.clipRect = p.clip ? toLocalClip(p.clip, p.x, p.y, p.scaleX, p.scaleY, w.off.x, w.off.y) : null;
      return;
    }
    if (w.cover) w.cover.update(w.mesh, this.frameTime, this.palette?.paper ?? 0);
    for (const g of w.glyphs) {
      const gp = g.target.pose;
      const rest = g.node.userData.rest as { x: number; y: number };
      g.node.position.set(rest.x + gp.x, rest.y + gp.y, gp.z);
      g.node.rotation.set(gp.rotX, gp.rotY, gp.rotZ);
      g.node.scale.set(gp.scaleX, gp.scaleY, 1);
      const o = opacity * gp.opacity;
      g.color.copy(w.color);
      if (gp.whiten > 0) g.color.lerp(this.flashColor, Math.min(1, gp.whiten));
      this.applyBlur(g.mesh, Math.max(p.blur, gp.blur), o, g.color, Math.max(p.stroke, gp.stroke));
      if (w.cover) w.cover.styleGlyph(g.mesh, o, Math.max(p.blur, gp.blur), Math.max(p.stroke, gp.stroke), g.color, gp.whiten, this.flashColor);
      this.styleMaterial(w, [g.mesh as MaterialText], Math.max(p.blur, gp.blur), Math.max(p.stroke, gp.stroke), o, px);
      g.mesh.visible = o > 0.001;
      // glyph clips are given in the word's rest frame (they move with the word pose, not the glyph
      // pose); a word split only for a vocal treatment keeps its entrance's word-level mask
      const clip = gp.clip ?? p.clip;
      g.mesh.clipRect = clip
        ? toLocalClip(clip, rest.x + gp.x, rest.y + gp.y, gp.scaleX, gp.scaleY, g.off.x, g.off.y)
        : null;
    }
    if (w.dupes) {
      for (const d of w.dupes) {
        const dp = d.target.pose;
        const src = w.glyphs[d.target.source];
        // Stage 6D: when a transition takes the letters apart, the held copies leave with their
        // letter (the transition's change of its pose is added on top of the copy's own)
        const b = inTransition && src ? w.dupeBase : null;
        const sp = src?.target.pose;
        const k = b && sp ? Math.max(0, Math.min(1, sp.opacity / Math.max(1e-3, b.opacity))) : 1;
        const o = opacity * dp.opacity * k;
        d.mesh.visible = o > 0.001;
        if (!d.mesh.visible) continue;
        const rest = src?.node.userData.rest as { x: number; y: number } | undefined;
        if (!rest) { d.mesh.visible = false; continue; }
        const tx = b && sp ? sp.x - b.x : 0, ty = b && sp ? sp.y - b.y : 0;
        const tr = b && sp ? sp.rotZ - b.rotZ : 0, ts = b && sp ? sp.scaleX / Math.max(1e-3, b.scale) : 1;
        d.node.position.set(rest.x + dp.x + tx, rest.y + dp.y + ty, dp.z);
        d.node.rotation.set(dp.rotX, dp.rotY, dp.rotZ + tr);
        d.node.scale.set(dp.scaleX * ts, dp.scaleY * ts, 1);
        d.color.copy(w.color);
        if (dp.whiten > 0) d.color.lerp(this.flashColor, Math.min(1, dp.whiten));
        this.applyBlur(d.mesh, Math.max(p.blur, dp.blur), o, d.color);
        this.styleMaterial(w, [d.mesh as MaterialText], Math.max(p.blur, dp.blur), 0, o, px);
        d.mesh.clipRect = null;
      }
    }
  }

  /** Text material of one word's meshes (after the layer's own blur / stroke / cover styling). */
  private styleMaterial(w: WordView, meshes: MaterialText[], blur: number, stroke: number, opacity: number, px: number): void {
    this.mats.style({
      mat: w.mat, isHero: w.isHero, cover: !!w.cover, blur, stroke, opacity, pxLocal: px, width: w.target.width,
      seed: w.mat.seed, time: this.frameTime,
    }, meshes);
  }

  /** Local units of a word per CSS pixel on screen (its depth, the camera's fov, its world scale). */
  private pxLocal(w: WordView): number {
    const cam = this.ctx?.camera;
    const vp = this.viewport;
    if (!cam || !vp) return 0;
    w.node.getWorldPosition(_v);
    const dist = Math.max(1, _v.distanceTo(cam.position));
    const perPx = (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, vp.pxHeight);
    w.node.getWorldScale(_s);
    return perPx / Math.max(1e-4, Math.abs(_s.x));
  }

  /**
   * Glass: the rare drip under a hero letter — grows from its baseline after the word has
   * landed, holds, fades; shortened (or dropped) so it never reaches another word of the line.
   */
  private updateDrip(view: LineView, w: WordView, dw: DirectorWord, frame: DirectorFrame, opacity: number): void {
    const st = w.isHero && !w.hand && !w.cover && Math.abs(w.place.rotZ) < 0.05
      ? this.mats.dripState(view.lineIndex, frame.time - dw.appearTime - dw.entrance.durationSec)
      : null;
    if (!st || w.letters.length === 0) { if (w.drip) w.drip.mesh.visible = false; return; }
    const n = w.letters.length;
    const li = Math.min(n - 1, Math.floor(st.letter * n));
    const [a, e] = w.letters[li];
    const x = w.off.x + ((a + e) / 2) * w.target.width;
    const top = w.off.y;
    // keep-out: the drip stops short of any other word of the line below it (line space, at rest)
    const s = w.baseScale;
    const lx = w.place.x + x * s;
    const ltop = w.place.y + top * s;
    let room = DRIP.lengthEm * 100;
    for (const o of view.words) {
      if (o === w || !o.slot.visible) continue;
      const b = o.target.bounds;
      const os = o.baseScale;
      const x0 = o.place.x + b[0] * os - 6, x1 = o.place.x + b[2] * os + 6;
      const y1 = o.place.y + b[3] * os;
      if (lx < x0 || lx > x1 || y1 > ltop) continue;
      room = Math.min(room, (ltop - y1) / s - 10);
    }
    if (room < 8) { if (w.drip) w.drip.mesh.visible = false; return; }
    if (!w.drip) {
      w.drip = new Drip(DRIP.lengthEm * 100);
      w.node.add(w.drip.mesh);
    }
    w.drip.set(x, top, Math.min(st.len, room), w.color, st.alpha * opacity);
  }

  private applyEchoes(w: WordView, opacity: number): void {
    if (!w.echoes) return;
    for (const e of w.echoes) {
      const ep = e.target.pose;
      const o = opacity * ep.opacity;
      e.mesh.visible = o > 0.001;
      if (!e.mesh.visible) continue;
      // echoes scale / rotate around the word's centre (not its layout anchor)
      const b = w.target.bounds;
      const cx = (b[0] + b[2]) / 2;
      const cy = (b[1] + b[3]) / 2;
      e.node.position.set(ep.x + cx * (1 - ep.scaleX), ep.y + cy * (1 - ep.scaleY), ep.z);
      e.node.rotation.set(ep.rotX, ep.rotY, ep.rotZ);
      e.node.scale.set(ep.scaleX, ep.scaleY, 1);
      e.color.copy(w.baseColor);
      if (ep.whiten > 0) e.color.lerp(this.flashColor, Math.min(1, ep.whiten));
      this.applyBlur(e.mesh, ep.blur, o, e.color);
    }
  }

  /** Entrance copies: like echoes (relative to the word, around its centre) plus their clip. */
  private applyCopies(w: WordView, opacity: number): void {
    if (!w.copies) return;
    const b = w.target.bounds;
    const cx = (b[0] + b[2]) / 2;
    const cy = (b[1] + b[3]) / 2;
    for (const c of w.copies) {
      const cp = c.target.pose;
      const o = opacity * cp.opacity;
      c.mesh.visible = o > 0.001;
      if (!c.mesh.visible) continue;
      const nx = cp.x + cx * (1 - cp.scaleX);
      const ny = cp.y + cy * (1 - cp.scaleY);
      c.node.position.set(nx, ny, cp.z);
      c.node.rotation.set(cp.rotX, cp.rotY, cp.rotZ);
      c.node.scale.set(cp.scaleX, cp.scaleY, 1);
      c.color.copy(w.color);
      if (cp.whiten > 0) c.color.lerp(this.flashColor, Math.min(1, cp.whiten));
      this.applyBlur(c.mesh, cp.blur, o, c.color, cp.stroke);
      c.mesh.clipRect = cp.clip ? toLocalClip(cp.clip, nx, ny, cp.scaleX, cp.scaleY, w.off.x, w.off.y) : null;
    }
  }

  /**
   * Set fill opacity, the blur halo and the outline-only stroke of one mesh (every frame: troika
   * keeps what we set). Blur wins over stroke.
   */
  private applyBlur(mesh: Text, blur: number, opacity: number, color: Color, stroke = 0): void {
    if (blur > 0.05) {
      const k = Math.min(1, blur / BLUR_FULL);
      mesh.fillOpacity = opacity * (1 - k) ** 2;
      mesh.outlineBlur = blur;
      mesh.outlineColor = color;
      mesh.outlineOpacity = opacity * (1 - 0.45 * k);
      if (mesh.strokeWidth !== 0) mesh.strokeWidth = 0;
    } else {
      if (mesh.outlineBlur !== 0) mesh.outlineBlur = 0;
      if (stroke > 0.001) {
        mesh.strokeWidth = STROKE_WIDTH;
        mesh.strokeColor = color;
        mesh.strokeOpacity = opacity;
        mesh.fillOpacity = opacity * (1 - Math.min(1, stroke));
      } else {
        mesh.fillOpacity = opacity;
        if (mesh.strokeWidth !== 0) mesh.strokeWidth = 0;
      }
    }
  }

  // ---- focus (Stage 3b) -----------------------------------------------------------------

  /** Publish the rest boxes of every word of every built line (on screen + upcoming). */
  private publishFocus(frame: DirectorFrame): void {
    const reg = this.focus;
    if (!reg) return;
    // Package 1B: the title card is lyric for the keep-outs (decor / background), never a camera target
    const cardWords = this.card?.focusWords();
    if (cardWords) reg.publishLine({ lineIndex: TITLE_CARD_FOCUS_LINE, time: frame.time, onScreen: true, words: cardWords, worldRoll: this.card!.roll });
    const onScreen = new Map<number, DirectorLine>();
    for (const dl of frame.lines) onScreen.set(dl.lineIndex, dl);
    // package 12A: the dock column is lyric for the keep-outs: extra boxes of the line being sung
    const column: FocusBox[] = [];
    for (const d of frame.docked ?? []) {
      const v = this.views.get(d.lineIndex);
      if (!v?.docked || !this.viewport) continue;
      const b = this.restBounds(v);
      const to = dockPlace(b, d.row, this.viewport);
      column.push({ x: to.x, y: to.y, z: 0, width: (b[2] - b[0]) * to.scale, height: (b[3] - b[1]) * to.scale, rotX: 0, rotY: 0, rotZ: 0 });
    }
    for (const v of this.views.values()) {
      if (!v.ready || v.docked) continue;
      const dl = onScreen.get(v.lineIndex);
      const words: WordFocus[] = v.words.map((w, i) => {
        // framing reads the face's visual height (× the slot scale = the primary's cap height);
        // Paket 11A: an ad-lib is framed as the lead word it answers (the camera never chases it)
        const src = w.adlib && w.adlibAnchor >= 0 ? v.words[w.adlibAnchor] ?? w : w;
        const box = wordBoxFromPlacement({ ...src.place, scale: src.baseScale }, src.target.bounds, src.widthFactor, src.anchorH * REF_FONT_SIZE);
        return {
          ...box, lineIndex: v.lineIndex, wordIndex: i, text: w.mesh.text, isHero: w.isHero,
          visible: (!!dl?.words[i]?.visible || w.ghostShown) && w.slot.visible, letters: w.letters,
          restWidth: box.width / Math.max(1, w.widthFactor),
        };
      });
      const extras: FocusBox[] = dl ? [...column] : [];
      v.words.forEach((w, i) => {
        if (!dl?.words[i]?.visible) return;
        if (w.adlib) extras.push(wordBoxFromPlacement({ ...w.place, scale: w.baseScale }, w.target.bounds, w.widthFactor, w.anchorH * REF_FONT_SIZE));
        if (w.plate && w.plateRect) extras.push(wordBoxFromPlacement({ ...w.place, scale: w.baseScale }, w.plateRect));
        for (const r of w.repeats) {
          if (!r.spec.keepOut) continue;
          const n = r.node.position;
          extras.push(wordBoxFromPlacement({ x: n.x, y: n.y, z: n.z, rotX: 0, rotY: 0, rotZ: r.node.rotation.z, scale: r.scale }, r.rect));
        }
      });
      const ghostOnly = this.ghostOnly?.lineIndex === v.lineIndex ? this.ghostOnly : null;
      reg.publishLine({
        lineIndex: v.lineIndex, time: frame.time, onScreen: !!dl || !!ghostOnly, words,
        worldRoll: v.worldRoll, ...(extras.length ? { extras } : {}),
        ...(ghostOnly ? { ghost: { mode: ghostOnly.mode } } : {}),
      });
    }
  }

  // ---- package 1B: signature faces + title card ----------------------------------------

  /**
   * The face of a word. A hook line set as its signature: the key (title) words in the accent
   * face when the system has one, the other words in the detail face (small tracked caps) —
   * the same every time the hook comes back. Elsewhere the system's own policy; a hero that is
   * a title word gets the accent too (a quiet tie-in to the hook).
   */
  private roleFor(system: TypeSystem, pl: PlanLine, i: number, isHero: boolean, text: string, count: number): ReturnType<typeof wordRole> {
    const sig = pl.signature;
    if (sig) return sig.keyWords.includes(i) ? (system.accent ? 'accent' : 'primary') : (system.detail ? 'detail' : 'primary');
    const role = wordRole(system, {
      isHero, text, section: pl.section, wordCount: count,
      isConcept: i === pl.conceptWordIndex, isHook: this.hooks.has(wordKey(text)),
    });
    if (isHero && role === 'primary' && system.accent && this.titleKeys.has(wordKey(text))) return 'accent';
    return role;
  }

  /** Package 12A: the face of a title-drop word: the title card's row roles, case and letter spacing. */
  private dropRole(system: TypeSystem, pl: PlanLine, i: number, text: string): TypeRole {
    const v = getTitleCard(pl.titleDrop!.variant)!;
    const kind = pl.titleDrop!.keyWords.includes(i) ? 'title' : 'artist';
    const { role, transform } = pickRole(v.roles[kind] ?? ['primary'], system, text, v.upper[kind]);
    // sung small words are read at speed: less air than on a card that stands for seconds
    return { ...role, transform, tracking: kind === 'title' ? v.track.title : v.track.artist * 0.6, scale: 1 };
  }

  /** Build the song's title card (once the type system's metrics are known). */
  private buildCard(): void {
    this.clearInter();
    this.card?.dispose();
    this.card = null;
    const plan = this.plan;
    const system = this.system;
    const track = this.track;
    if (!plan || !system || !track || !this.metricsReady) return;
    const forced = getMotionOverrides().titlecard;
    let info = 'kart kapalı';
    if (forced !== 'off') {
      const variant = (forced ? getTitleCard(forced) : undefined) ?? pickSongCard(plan.styleKit, plan.seed, track, plan.lines.find((l) => l.titleDrop)?.titleDrop?.variant);
      if (forced && !getTitleCard(forced)) this.warnOnce(`title card "${forced}" is unknown, using "${variant.id}"`);
      this.card = new TitleCard({
        variant, title: track.title, artist: track.artist, album: track.album, system,
        metricsOf: (r) => this.metricsOf(r), lines: plan.lyrics.lines, seed: plan.seed, material: this.material,
      });
      this.root.add(this.card.group);
      if (this.viewport) this.card.resize(this.viewport);
      info = `kart ${this.card.describe()}`;
    }
    visualInfo.signature = [this.hookInfo, info].filter(Boolean).join('  ·  ');
  }

  /**
   * package 2A: the cover fill for this line's hero (null: normal fill) — only on the cover
   * plan's lines, with the textures loaded, and when the fill still reads on this ground.
   */
  private coverFillFor(lineIndex: number): CoverFill | null {
    const st = this.coverStore;
    if (!st || !st.plan.typeLines.has(lineIndex)) return null;
    const { dark, light } = st.typeTextures;
    if (!dark || !light || !this.palette) return null;
    const polarity = this.palette.paper > 0.5 ? 'light' : 'dark';
    if (!coverTypeReadable(backgroundCeiling(this.palette.roles), polarity)) return null;
    return new CoverFill(dark, light, (this.plan?.seed ?? 0) + lineIndex * 7919);
  }

  // ---- helpers -------------------------------------------------------------------------

  private resolveEntranceId(id: string): string {
    if (getEntrance(id)) return id;
    this.warnOnce(`entrance "${id}" is not registered, using "${DEFAULT_ENTRANCE_ID}"`);
    return DEFAULT_ENTRANCE_ID;
  }

  private resolveLayoutId(id: string): string {
    if (getLayout(id)) return id;
    this.warnOnce(`layout "${id}" is not registered, using "${DEFAULT_LAYOUT_ID}"`);
    return DEFAULT_LAYOUT_ID;
  }

  private warnOnce(msg: string): void {
    if (this.warned.has(msg)) return;
    this.warned.add(msg);
    console.warn(`[TextLayer] ${msg}`);
  }

  private disposeView(v: LineView): void {
    v.disposed = true;
    if (this.ring && this.ring.parent === v.group) v.group.remove(this.ring);
    this.mask.release(v.group);
    for (const b of this.bars) if (b.mesh.parent === v.group) { b.mesh.removeFromParent(); b.hide(); }
    v.rule?.flat.dispose();
    this.root.remove(v.roll);
    for (const w of v.words) {
      w.mesh.dispose();
      w.cover?.dispose();
      w.drip?.dispose();
      if (w.glyphs) for (const g of w.glyphs) g.mesh.dispose();
      if (w.echoes) for (const e of w.echoes) e.mesh.dispose();
      if (w.dupes) for (const d of w.dupes) d.mesh.dispose();
      if (w.copies) for (const c of w.copies) c.mesh.dispose();
      for (const r of w.repeats) r.mesh.dispose();
      if (w.bars) for (const b of w.bars) b.dispose();
      w.plate?.dispose();
      w.pen?.dispose();
      w.node.removeFromParent();
      w.slot.removeFromParent();
    }
    this.views.delete(v.lineIndex);
  }

  private clearViews(): void {
    for (const v of [...this.views.values()]) this.disposeView(v);
  }
}

/** Debug line: the plan's transition mix */
function describeMix(plan: Plan | null): string {
  if (!plan) return '';
  const mix = new Map<string, number>();
  for (const l of plan.lines) if (l.transitionIn) mix.set(l.transitionIn.id, (mix.get(l.transitionIn.id) ?? 0) + 1);
  return mix.size ? `plan ${[...mix].map(([id, n]) => `${id}×${n}`).join(' ')}` : 'plan: no transitions';
}

/** Debug line: "hook g3 (title) «we are burning…» ×3 → sig-lockup" */
function describeHook(plan: Plan | null): string {
  if (!plan) return '';
  const h = plan.hook;
  if (!h) return plan.lines.length ? 'hook yok' : '';
  const text = plan.lyrics.lines[h.lineIndices[0]]?.text ?? '';
  const short = text.length > 32 ? `${text.slice(0, 31)}…` : text;
  return `hook g${h.groupId} (${h.reason}) «${short}» ×${h.lineIndices.length} → ${h.signatureId ?? 'imza kapalı'}`;
}

/**
 * syllable-step: a word's real sung syllables (LRCLIB fragments, ≥ 2) as song times and the
 * index of each fragment's first character in the shown text. Null when the fragments do not
 * spell the word (the entrance then runs its whole-word fallback).
 */
function syllableSpans(word: LyricWord, shown: string): { times: number[]; from: number[] } | null {
  const syl = word.syllableTimes;
  if (!syl || syl.length < 2) return null;
  const from: number[] = [];
  let at = 0;
  for (const f of syl) {
    from.push(at);
    at += f.text.trim().length;
  }
  if (Math.abs(at - shown.trim().length) > 2) return null;
  return { times: syl.map((f) => f.start), from };
}
