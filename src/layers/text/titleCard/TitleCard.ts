// Title card renderer (package 1B) — draws the opening / end card of ./card.ts with troika, one
// mesh per letter (tracking, ignition, per-letter setting), in the song's type system and palette
// roles. Built once per song (when the type system's metrics are known), hidden outside its
// windows, disposed with the plan. Everything per frame is a function of the song time.
//
// Rules it keeps: never over a lyric (hidden the moment a line is on screen), skipped when the
// song is joined after the opening card began (`armed`), no text reaches troika before the cmap
// coverage is known (built after the type system, which waits for it), faces that lack a
// character of the title fall back to another role of the system, then to renderableText().
import { canSplitLetters } from '../../../core/text/script';
import { Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { Text } from 'troika-three-text';
import type { DirectorFrame, LyricLine } from '../../../core/types';
import type { WordFocus } from '../../shared/focus';
import type { Viewport } from '../../types';
import { REF_FONT_SIZE } from '../entrances';
import { applyCase, isFontAvailable, renderableText, type FontTransform } from '../fonts';
import type { LayoutFontMetrics } from '../layouts/types';
import type { TypeRole, TypeSystem } from '../typeSystem';
import {
  cardGate, cardRows, endWindow, glyphPose, layoutCard, openWindow, ruleExtent,
  type CardLayout, type CardRole, type CardRowSpec, type CardVariant, type CardWindow, type RowKind,
} from './card';

/** focus line index of the card (keep-out for decor / background; never a camera target) */
export const TITLE_CARD_FOCUS_LINE = -1000;

const ROW_OPACITY: Record<RowKind, number> = { title: 1, artist: 0.86, album: 0.7 };
/** package 2A: the title's return in an instrumental moment is quieter than the cards */
export const RETURN_OPACITY = 0.62;
/** a hard-cut card shows its settled middle: this long after the fade in / before the fade out (seconds) */
const HARD_T = 2.5;

interface GlyphView {
  node: Group;
  mesh: Text;
  color: Color;
  /** caret extent in REF units (from the row typeset without letter spacing) */
  x0: number;
  x1: number;
  /** index of the character in the row (spaces count) */
  i: number;
}

interface RowView {
  spec: CardRowSpec;
  role: TypeRole;
  metrics: LayoutFontMetrics;
  text: string;
  /** advance width at size 1 */
  em: number;
  chars: number;
  titleRow: number;
  glyphs: GlyphView[];
  /** this frame's mean opacity (focus visibility) */
  opacity: number;
}

export interface TitleCardInput {
  variant: CardVariant;
  title: string;
  artist: string;
  album: string;
  system: TypeSystem;
  metricsOf(role: TypeRole): LayoutFontMetrics;
  lines: readonly LyricLine[];
  seed: number;
  material: MeshBasicMaterial;
}

export class TitleCard {
  readonly group = new Group();
  readonly variant: CardVariant;
  readonly windows: [CardWindow | null, CardWindow | null];
  private rows: RowView[] = [];
  private rule: Mesh<PlaneGeometry, MeshBasicMaterial> | null = null;
  private layouts: Partial<Record<'open' | 'end', CardLayout>> = {};
  private viewport: { width: number; height: number } | null = null;
  private ready = false;
  /** the card shown this frame */
  private kind: 'open' | 'end' = 'open';
  /** world turn the card is set in (radians), for the focus boxes */
  roll = 0;
  private disposed = false;
  /** the opening card was seen from (near) its start this song: joining later skips it */
  private armed = false;
  private seed: number;
  private material: MeshBasicMaterial;

  constructor(input: TitleCardInput) {
    this.variant = input.variant;
    this.seed = input.seed;
    this.material = input.material;
    this.windows = [openWindow(input.lines), endWindow(input.lines)];
    this.group.name = 'title-card';
    this.group.visible = false;
    // package 2A: built even without an opening / end window — the title may return as an
    // instrumental moment (src/layers/cover/moments.ts)
    const specs = cardRows(input.variant, input.title, input.artist, input.album);
    let titleRow = 0;
    let pending = specs.length;
    const done = () => {
      if (--pending > 0 || this.disposed) return;
      this.ready = true;
      this.relayout();
    };
    for (const spec of specs) {
      const { role, transform } = pickRole(input.variant.roles[spec.kind] ?? ['primary'], input.system, spec.text, input.variant.upper[spec.kind]);
      const text = renderableText(role.font, applyCase(spec.text, transform));
      if (!text.trim()) { pending--; continue; }
      const row: RowView = {
        spec, role, metrics: input.metricsOf(role), text, em: 0, chars: [...text].length,
        titleRow: spec.kind === 'title' ? titleRow++ : 0, glyphs: [], opacity: 0,
      };
      this.rows.push(row);
      // typeset the whole row once (no spacing) for the caret positions, then one mesh per letter
      const measure = this.makeText(text, role);
      measure.sync(() => {
        if (this.disposed) { measure.dispose(); return; }
        const info = measure.textRenderInfo;
        const b = info?.blockBounds;
        row.em = b ? (b[2] - b[0]) / REF_FONT_SIZE : 0;
        const carets = info?.caretPositions;
        const chars = [...text];
        const perGlyph = canSplitLetters(text) && !!carets && chars.length === text.length && carets.length >= text.length * 4;
        const parts = perGlyph
          ? chars.map((ch, i) => ({ ch, i, x0: carets![i * 4], x1: carets![i * 4 + 1] })).filter((g) => !/\s/.test(g.ch))
          : [{ ch: text, i: 0, x0: 0, x1: b ? b[2] - b[0] : 0 }];
        if (!perGlyph) row.chars = 1;
        measure.dispose();
        let left = parts.length;
        if (!left) { done(); return; }
        for (const p of parts) {
          const mesh = this.makeText(p.ch, role);
          const color = new Color();
          mesh.color = color;
          const node = new Group();
          node.add(mesh);
          this.group.add(node);
          row.glyphs.push({ node, mesh, color, x0: p.x0, x1: p.x1, i: p.i });
          mesh.sync(() => { if (--left === 0) done(); });
        }
      });
    }
    if (input.variant.rule) {
      const mat = new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, color: 0xffffff });
      this.rule = new Mesh(new PlaneGeometry(1, 1), mat);
      this.rule.renderOrder = 100;
      this.rule.frustumCulled = false;
      this.group.add(this.rule);
    }
  }

  private makeText(text: string, role: TypeRole): Text {
    const t = new Text();
    t.text = text;
    t.font = role.font.url;
    if (role.font.sdf) t.sdfGlyphSize = role.font.sdf;
    t.fontSize = REF_FONT_SIZE;
    t.letterSpacing = 0;
    t.anchorX = 'left';
    t.anchorY = 'bottom-baseline';
    t.whiteSpace = 'nowrap';
    t.material = this.material;
    t.renderOrder = 100;
    t.frustumCulled = false;
    return t;
  }

  resize(viewport: Viewport): void {
    this.viewport = { width: viewport.width, height: viewport.height };
    this.relayout();
  }

  private relayout(): void {
    if (!this.ready || !this.viewport) return;
    const measured = this.rows.map((r) => ({
      kind: r.spec.kind, em: r.em, chars: r.chars,
      capHeight: r.metrics.capHeight, ascender: r.metrics.ascender, descender: r.metrics.descender,
    }));
    this.layouts.open = layoutCard(this.variant, measured, this.viewport, 'open');
    this.layouts.end = layoutCard(this.variant, measured, this.viewport, 'end');
  }

  /** Current window (null: hidden this frame). */
  /** the song ends on the word poster, which carries the title itself */
  noEnd = false;

  private activeWindow(frame: DirectorFrame): CardWindow | null {
    const g = cardGate(frame.time, this.windows, this.armed, frame.lines.length > 0);
    this.armed = g.armed;
    return this.noEnd && g.win?.kind === 'end' ? null : g.win;
  }

  /** Pose and colour every glyph for this frame. Returns whether the card is visible. */
  update(frame: DirectorFrame, colors: { title: Color; text: Color }, ret: { start: number; end: number; hard?: boolean } | null = null): boolean {
    let win = this.ready ? this.activeWindow(frame) : null;
    // package 2A: the title returning in an instrumental moment — the end-card form (title only), quieter
    let quiet = 1;
    if (!win && this.ready && ret && frame.lines.length === 0 && frame.time >= ret.start && frame.time < ret.end) {
      win = { kind: 'end', start: ret.start, end: ret.end };
      quiet = RETURN_OPACITY;
      // package 12A: a word card between sections is cut on and off, set like the opening card
      if (ret.hard) { win = { kind: 'open', start: ret.start - HARD_T, end: ret.end + HARD_T }; quiet = 1; }
    }
    const layout = win ? this.layouts[win.kind] : undefined;
    if (!win || !layout) {
      this.group.visible = false;
      for (const r of this.rows) r.opacity = 0;
      return false;
    }
    this.group.visible = true;
    // set in the world as it is turned now (world turns roll the camera): the card reads level
    this.roll = frame.worldRoll ?? 0;
    this.group.rotation.z = this.roll;
    this.kind = win.kind;
    const t = frame.time - win.start;
    const dur = win.end - win.start;
    this.rows.forEach((row, ri) => {
      const place = layout.rows[ri];
      const show = win.kind === 'open' || row.spec.kind === 'title';
      let sum = 0;
      for (const g of row.glyphs) {
        if (!show || !place) { g.mesh.visible = false; continue; }
        const p = glyphPose(this.variant, {
          row: ri, kind: row.spec.kind, titleRow: row.titleRow, i: g.i, n: row.chars, t, dur, seed: this.seed, card: win.kind,
        });
        const s = place.size;
        const track = place.track + p.track;
        // a centred row grows / shrinks its tracking around its centre
        const shift = this.variant.align === 'center' ? -p.track * Math.max(0, row.chars - 1) * s / 2 : 0;
        const w = (g.x1 - g.x0) / REF_FONT_SIZE;
        const capHalf = (row.metrics.capHeight * s) / 2;
        const cx = place.x + shift + (g.x0 / REF_FONT_SIZE + g.i * track) * s + (w * s) / 2;
        g.node.position.set(cx + p.dx * s, place.y + capHalf + p.dy * s, 0);
        g.node.scale.setScalar((s / REF_FONT_SIZE) * p.scale);
        g.mesh.position.set(-(g.x1 - g.x0) / 2, -row.metrics.capHeight * REF_FONT_SIZE / 2, 0);
        const o = Math.max(0, Math.min(1, p.opacity)) * ROW_OPACITY[row.spec.kind] * quiet;
        g.color.copy(row.spec.kind === 'title' ? colors.title : colors.text);
        applyOpacity(g.mesh, o, p.blur * REF_FONT_SIZE, g.color);
        g.mesh.visible = o > 0.002;
        sum += o;
      }
      row.opacity = show && row.glyphs.length ? sum / row.glyphs.length : 0;
    });
    if (this.rule) {
      const r = layout.rule;
      if (!r || win.kind !== 'open') this.rule.visible = false;
      else {
        const [a, b] = ruleExtent(t, dur);
        const w = (r.x1 - r.x0) * Math.max(0, b - a);
        this.rule.visible = w > 0.5;
        this.rule.position.set(r.x0 + (r.x1 - r.x0) * a + w / 2, r.y, 0);
        this.rule.scale.set(Math.max(w, 1e-3), r.h, 1);
        this.rule.material.color.copy(colors.text);
        this.rule.material.opacity = 0.8;
      }
    }
    return true;
  }

  /** Rest boxes of the visible rows (keep-out for decor / background), or null when hidden. */
  focusWords(): WordFocus[] | null {
    if (!this.group.visible) return null;
    const l = this.layouts[this.kind];
    if (!l) return null;
    const out: WordFocus[] = [];
    this.rows.forEach((row, ri) => {
      const p = l.rows[ri];
      if (!p || row.opacity <= 0.02) return;
      const m = row.metrics;
      out.push({
        x: p.x + p.width / 2, y: p.y + ((m.ascender + m.descender) / 2) * p.size, z: 0,
        width: p.width, height: (m.ascender - m.descender) * p.size, capHeight: m.capHeight * p.size,
        rotX: 0, rotY: 0, rotZ: 0,
        lineIndex: TITLE_CARD_FOCUS_LINE, wordIndex: ri, text: row.text, isHero: false, visible: true, letters: [],
      });
    });
    return out.length ? out : null;
  }

  /** "restraint 1.0–5.4 s · son 201.3–205.3 s" */
  describe(): string {
    const f = (w: CardWindow | null, name: string) => (w ? `${name} ${w.start.toFixed(1)}–${w.end.toFixed(1)} s` : `${name} yok`);
    return `${this.variant.id} · ${f(this.windows[0], 'açılış')} · ${f(this.windows[1], 'kapanış')}`;
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.rows) for (const g of r.glyphs) g.mesh.dispose();
    this.rows = [];
    if (this.rule) { this.rule.geometry.dispose(); this.rule.material.dispose(); this.rule = null; }
    this.group.removeFromParent();
  }
}

/** First preferred role the system has that draws the text; else the first it has; else primary. */
export function pickRole(prefs: readonly CardRole[], system: TypeSystem, text: string, upper: boolean): { role: TypeRole; transform: FontTransform } {
  const of = (k: CardRole) => (k === 'accent' ? system.accent : k === 'detail' ? system.detail : system.primary);
  const has = prefs.map(of).filter((r): r is TypeRole => !!r);
  const all = [...has, system.primary, system.accent, system.detail].filter((r): r is TypeRole => !!r);
  for (const r of all) {
    const transform: FontTransform = upper ? 'uppercase' : r.transform;
    if (isFontAvailable(r.font, text, [transform])) return { role: r, transform };
  }
  const r = has[0] ?? system.primary;
  return { role: r, transform: upper ? 'uppercase' : r.transform };
}

/** Fill opacity + the blur halo (the TextLayer's applyBlur approximation). */
function applyOpacity(mesh: Text, opacity: number, blur: number, color: Color): void {
  if (blur > 0.05) {
    const k = Math.min(1, blur / 18);
    mesh.fillOpacity = opacity * (1 - k) ** 2;
    mesh.outlineBlur = blur;
    mesh.outlineColor = color;
    mesh.outlineOpacity = opacity * (1 - 0.45 * k);
  } else {
    if (mesh.outlineBlur !== 0) mesh.outlineBlur = 0;
    mesh.fillOpacity = opacity;
  }
}
