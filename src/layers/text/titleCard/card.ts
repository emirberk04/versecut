// Title card (package 1B) — pure parts: when the opening / end card shows, which composition the
// song gets, how its rows are laid out, and the pose of every glyph at a time. No three.js.
//
// The opening card sets the song title + artist (+ a tiny album line in some compositions) in
// the song's own type system and palette, composed like a main-title card — never over a lyric:
// it lives in the intro before the first line (lead-in ≥ CARD.minLead), exits before that line's
// entrance, and is skipped when the song is joined after it began (TextLayer gate). The end card
// is a callback: in the outro after the last line, the title returns once, smaller.
//
// Compositions, one per edit family (references: Saul Bass / Pablo Ferro restraint, Kyle Cooper's
// hand-made Se7en titles, Elastic / Imaginary Forces main titles, studio lyric videos):
//   restraint   cinematic  centred, small, slow fade + slow track-out
//   stack-snap  kinetic    title words stacked + justified, each row snaps up, drops out
//   hard-cut    raw        big condensed title, hard cut on / off, 12 fps registration jitter
//   soft-focus  dreamy     accent (italic) title focuses in from a blur, blurs away
//   ruled       editorial  left-aligned, a hairline rule draws, letters set in reading order
//   wide-mono   neon       wide tracked caps, letters ignite like a neon sign, flicker off
import { HOUSE_SHARE, artistSeed } from '../../../plan/house';
import { rng } from '../../../plan/seed';
import type { LyricLine } from '../../../core/types';
import { lineSungEnd } from '../../../plan/PlanBuilder';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../../plan/styleKit';
import { getEase } from '../easing';

// ---- timing -------------------------------------------------------------------------------

export const CARD = {
  /** the first lyric must start at least this late for an opening card */
  minLead: 2.5,
  /** the card is gone this long before the first word starts to appear */
  gapBeforeLine: 0.5,
  /** opening card length limits, seconds */
  minOpen: 1.6,
  maxOpen: 5.2,
  /** end card: clear of the last line's hold / reveal / exit, seconds after its sung end */
  endClear: 2.2,
  minEnd: 2.0,
  maxEnd: 4.0,
  /** end card is gone this long before the song ends */
  endTail: 0.5,
  /** joining (or seeking into) the opening card later than this after its start skips it */
  joinGrace: 0.6,
};

/** WORD_LEAD_MS of src/core/timing/wordTiming.ts (seconds), plus a frame */
const WORD_LEAD = 0.06;

export interface CardWindow {
  kind: 'open' | 'end';
  /** song seconds */
  start: number;
  end: number;
}

/** The opening card's window, or null when the first lyric comes too soon. */
export function openWindow(lines: readonly LyricLine[]): CardWindow | null {
  const first = lines.find((l) => l.words.length > 0);
  if (!first) return null;
  const appear = first.words[0].start - WORD_LEAD;
  if (appear < CARD.minLead) return null;
  const last = appear - CARD.gapBeforeLine;
  const start = Math.min(Math.max(last * 0.1, 0.15), 1.2);
  const end = Math.min(last, start + CARD.maxOpen);
  if (end - start < CARD.minOpen) return null;
  return { kind: 'open', start, end };
}

/** The end card's window (after the last line has left), or null when the outro is too short. */
export function endWindow(lines: readonly LyricLine[]): CardWindow | null {
  let last: LyricLine | null = null;
  let songEnd = 0;
  for (const l of lines) {
    if (l.words.length) last = l;
    songEnd = Math.max(songEnd, l.end);
  }
  if (!last) return null;
  const start = lineSungEnd(last) + CARD.endClear;
  const stop = songEnd - CARD.endTail;
  if (stop - start < CARD.minEnd) return null;
  return { kind: 'end', start, end: Math.min(stop, start + CARD.maxEnd) };
}

/**
 * Which card shows at `time` (null: none). `armed`: the opening card was seen from (near) its
 * start this song — joining the song mid-card skips it; seeking back before it re-arms. Never
 * while a lyric line is on screen. Returns the new `armed`.
 */
export function cardGate(
  time: number, windows: readonly [CardWindow | null, CardWindow | null], armed: boolean, lineOnScreen: boolean,
): { win: CardWindow | null; armed: boolean } {
  const [open] = windows;
  const arm = armed || (!!open && time <= open.start + CARD.joinGrace);
  const win = windowAt(time, windows);
  if (!win || lineOnScreen || (win.kind === 'open' && !arm)) return { win: null, armed: arm };
  return { win, armed: arm };
}

/** The window (if any) the song time falls into. */
export function windowAt(time: number, windows: readonly (CardWindow | null)[]): CardWindow | null {
  for (const w of windows) if (w && time >= w.start && time < w.end) return w;
  return null;
}

// ---- compositions --------------------------------------------------------------------------

export type CardRole = 'primary' | 'accent' | 'detail';
export type RowKind = 'title' | 'artist' | 'album';

export interface CardVariant {
  id: string;
  label: string;
  families: StyleFamily[];
  /** role preference per row kind (first existing role that covers the text wins); null = no row */
  roles: Record<RowKind, CardRole[] | null>;
  /** case of the row (null = the role's own case) */
  upper: Record<RowKind, boolean>;
  /** cap height × viewport height */
  cap: Record<RowKind, number>;
  /** letter spacing, em (title: at the start of the card; see trackTo) */
  track: Record<RowKind, number>;
  /** title tracking at the end of the card (slow track-out), em */
  trackTo?: number;
  /** stack the title words one per row, justified to one width */
  stack?: boolean;
  align: 'center' | 'left';
  /** a hairline rule under the title */
  rule?: boolean;
  /** package 12D: the artists are the composition (see VERSUS): rows A / connector / B, justified */
  versus?: boolean;
  /** cap height of the end card, × the opening card's */
  endScale: number;
}

export const TITLE_CARDS: readonly CardVariant[] = [
  {
    id: 'restraint', label: 'Sade', families: ['cinematic'],
    roles: { title: ['primary'], artist: ['detail', 'primary'], album: ['detail', 'primary'] },
    upper: { title: false, artist: true, album: true },
    cap: { title: 0.055, artist: 0.019, album: 0.014 },
    track: { title: 0.06, artist: 0.32, album: 0.3 }, trackTo: 0.16,
    align: 'center', endScale: 0.7,
  },
  {
    id: 'stack-snap', label: 'Yığın', families: ['kinetic'],
    roles: { title: ['primary'], artist: ['detail', 'primary'], album: null },
    upper: { title: false, artist: true, album: true },
    cap: { title: 0.15, artist: 0.026, album: 0 },
    track: { title: 0, artist: 0.18, album: 0 },
    stack: true, align: 'center', endScale: 0.6,
  },
  {
    id: 'hard-cut', label: 'Sert kesme', families: ['raw'],
    roles: { title: ['primary'], artist: ['primary'], album: null },
    upper: { title: true, artist: true, album: true },
    cap: { title: 0.2, artist: 0.03, album: 0 },
    track: { title: -0.01, artist: 0.1, album: 0 },
    align: 'left', endScale: 0.55,
  },
  {
    id: 'soft-focus', label: 'Yumuşak odak', families: ['dreamy'],
    roles: { title: ['accent', 'primary'], artist: ['detail', 'primary'], album: null },
    upper: { title: false, artist: true, album: true },
    cap: { title: 0.075, artist: 0.019, album: 0 },
    track: { title: 0.02, artist: 0.3, album: 0 },
    align: 'center', endScale: 0.7,
  },
  {
    id: 'ruled', label: 'Çizgili künye', families: ['editorial'],
    roles: { title: ['primary'], artist: ['accent', 'primary'], album: ['detail', 'primary'] },
    upper: { title: false, artist: false, album: true },
    cap: { title: 0.07, artist: 0.03, album: 0.015 },
    track: { title: 0, artist: 0, album: 0.28 },
    align: 'left', rule: true, endScale: 0.65,
  },
  {
    id: 'wide-mono', label: 'Geniş neon', families: ['neon'],
    roles: { title: ['detail', 'primary'], artist: ['detail', 'primary'], album: null },
    upper: { title: true, artist: true, album: true },
    cap: { title: 0.045, artist: 0.019, album: 0 },
    track: { title: 0.42, artist: 0.62, album: 0 },
    align: 'center', endScale: 0.75,
  },
];

/**
 * Package 12D — versus lockup: a song by two names is billed like a fight poster (Hatch Show Print
 * boxing cards): both names justified to one width, the word that joins them small between them,
 * the title as the line above. The names are set exactly as credited; the two slide in from their
 * own sides and meet. Only for a clear pair (parseDuo), only on the title card.
 */
export const VERSUS: CardVariant = {
  id: 'versus', label: 'Karşılaşma', families: ['raw', 'kinetic', 'editorial', 'neon'],
  roles: { title: ['detail', 'primary'], artist: ['primary'], album: ['accent', 'detail', 'primary'] },
  upper: { title: true, artist: true, album: false },
  cap: { title: 0.026, artist: 0.15, album: 0.05 },
  track: { title: 0.3, artist: 0, album: 0 },
  align: 'center', versus: true, endScale: 1,
};

/** Names that only look like a pair: "X & the Ys", "X & Sons", "Years & Years". */
const BAND_TAIL = /^(the|his|her|their|sons?|friends|co\.?|company|da|los|las|le|la|les)\b/i;

/** The two names of a collaboration and the word joining them, or null. A feature may sit in the title. */
export function parseDuo(artist: string, title = ''): { a: string; join: string; b: string } | null {
  const feat = title.match(/[([]\s*(feat\.?|ft\.?|with)\s+([^)\]]+)[)\]]/i);
  const whole = artist.trim();
  const m = whole.match(/^(.+?)\s+(feat\.?|ft\.?|featuring|x|×|vs\.?|&|and)\s+(.+)$/i);
  let duo: { a: string; join: string; b: string } | null = null;
  if (m) duo = { a: m[1], join: m[2].toLowerCase(), b: m[3] };
  else if (feat && whole) duo = { a: whole, join: feat[1].toLowerCase(), b: feat[2].trim() };
  if (!duo || /[,;&]|\s(x|and|feat\.?|ft\.?)\s/i.test(`${duo.a} | ${duo.b}`)) return null; // three or more
  if (/^(&|and)$/.test(duo.join) && BAND_TAIL.test(duo.b)) return null;
  if (duo.a.toLowerCase() === duo.b.toLowerCase()) return null;
  const n = (s: string) => [...s].length;
  if (Math.max(n(duo.a), n(duo.b)) > 18 || Math.min(n(duo.a), n(duo.b)) < 2) return null;
  return duo;
}

/**
 * The song's title card: a clear pair of names mostly gets the versus lockup (leaning on the kit);
 * else HOUSE_SHARE of an artist's songs use the artist's own card, the rest their seeded pick.
 */
export function pickSongCard(kit: StyleKit | null | undefined, seed: number, track: { artist: string; title: string }, dropVariant?: string): CardVariant {
  const mix = (a: number, b: number) => Math.imul(a ^ b, 0x9e3779b1) >>> 0;
  if (parseDuo(track.artist, track.title) && rng(mix(seed, 0x7c2))() < familyAffinity(kit, VERSUS.families) / 1.8) return VERSUS;
  // the sung title drop is set like the card it answers: that choice stands
  const dropped = dropVariant ? getTitleCard(dropVariant) : undefined;
  if (dropped) return dropped;
  const house = artistSeed(track.artist);
  const own = !house || rng(mix(seed, 0x7c3))() >= HOUSE_SHARE;
  return pickTitleCard(kit, rng(mix(own ? seed : house, 0x7c1)));
}

export function getTitleCard(id: string): CardVariant | undefined {
  if (id === VERSUS.id) return VERSUS;
  return TITLE_CARDS.find((v) => v.id === id);
}

/** Seeded pick, leaning hard on the kit (affinity³). */
export function pickTitleCard(kit: StyleKit | null | undefined, random: () => number): CardVariant {
  const w = (v: CardVariant) => familyAffinity(kit, v.families) ** 3;
  let total = 0;
  for (const v of TITLE_CARDS) total += w(v);
  let r = random() * total;
  for (const v of TITLE_CARDS) {
    r -= w(v);
    if (r < 0) return v;
  }
  return TITLE_CARDS[0];
}

/** Clean a now-playing title for the card: no "(Remastered 2011)", "- Single Version", "[feat. X]". */
export function cardTitle(title: string): string {
  const t = title.replace(/\s*[([][^)\]]*(remaster|version|edit|mix|live|mono|stereo|deluxe|feat|ft\.)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, '')
    .trim();
  return t || title.trim();
}

export interface CardRowSpec {
  kind: RowKind;
  text: string;
}

/** The text rows of a card (title split into words when stacked). */
export function cardRows(v: CardVariant, title: string, artist: string, album: string): CardRowSpec[] {
  const t = cardTitle(title);
  const rows: CardRowSpec[] = [];
  const duo = v.versus ? parseDuo(artist, title) : null;
  if (duo) {
    return [{ kind: 'title', text: t }, { kind: 'artist', text: duo.a }, { kind: 'album', text: duo.join }, { kind: 'artist', text: duo.b }];
  }
  if (v.stack) {
    const words = t.split(/\s+/).filter(Boolean);
    // ≤ 3 rows: balance the words by characters
    const n = Math.min(3, words.length);
    const per = Math.ceil(words.length / Math.max(1, n));
    for (let i = 0; i < words.length; i += per) rows.push({ kind: 'title', text: words.slice(i, i + per).join(' ') });
  } else if (t) rows.push({ kind: 'title', text: t });
  if (artist.trim() && v.roles.artist) rows.push({ kind: 'artist', text: artist.trim() });
  const al = album.trim();
  if (v.roles.album && al && al.length <= 48 && al.toLowerCase() !== t.toLowerCase()) rows.push({ kind: 'album', text: al });
  return rows;
}

// ---- layout ---------------------------------------------------------------------------------

export interface MeasuredRow {
  kind: RowKind;
  /** advance width at size 1 without letter spacing */
  em: number;
  /** characters (letter spacing gaps = chars − 1) */
  chars: number;
  /** face metrics at size 1 */
  capHeight: number;
  ascender: number;
  descender: number;
}

export interface RowPlace {
  /** left end of the baseline, stage units */
  x: number;
  y: number;
  /** stage units per em */
  size: number;
  /** letter spacing at rest, em */
  track: number;
  /** rest width (with tracking), stage units */
  width: number;
}

export interface CardLayout {
  rows: RowPlace[];
  /** hairline under the title: left / right x, y of its centre, thickness */
  rule: { x0: number; x1: number; y: number; h: number } | null;
}

const MAX_W = 0.84; // × viewport width
const MAX_H = 0.7; // × viewport height
/** gap above a row of this kind, × the bigger cap height of the two rows */
const GAP: Record<RowKind, number> = { title: 0.22, artist: 0.9, album: 0.8 };

/** Rows on baselines, centred (or left block), fitted into the safe area. Only the rows of `kind`'s card. */
export function layoutCard(
  v: CardVariant, rows: readonly MeasuredRow[], viewport: { width: number; height: number }, kind: 'open' | 'end',
): CardLayout {
  const { width: W, height: H } = viewport;
  const scale = kind === 'end' ? v.endScale : 1;
  const use = rows.map((r) => kind === 'open' || r.kind === 'title');
  const widthAt = (r: MeasuredRow, s: number, track: number) => (r.em + track * Math.max(0, r.chars - 1)) * s;
  const titleTrack = Math.max(v.track.title, v.trackTo ?? v.track.title);
  // sizes: cap height target, limited by the width (tracking at its widest)
  let sizes = rows.map((r) => (H * v.cap[r.kind] * scale) / Math.max(r.capHeight, 0.01));
  const tracks = rows.map((r) => v.track[r.kind]);
  if (v.stack) {
    // stacked title rows justified to the widest of them at the target size (capped at 1.25×)
    const tIdx = rows.map((r, i) => (r.kind === 'title' ? i : -1)).filter((i) => i >= 0);
    const block = Math.max(...tIdx.map((i) => widthAt(rows[i], sizes[i], tracks[i])), 0);
    for (const i of tIdx) sizes[i] = Math.min(sizes[i] * 1.25, block / Math.max(rows[i].em + tracks[i] * (rows[i].chars - 1), 0.01));
  }
  if (v.versus) {
    // both names to one width: the shorter grows (≤ 1.5×), the longer gives way
    const names = rows.map((r, i) => (r.kind === 'artist' ? i : -1)).filter((i) => i >= 0);
    const ws = names.map((i) => widthAt(rows[i], sizes[i], tracks[i]));
    const target = Math.min(W * 0.7, Math.max(...ws, 0), Math.min(...ws) * 1.5);
    names.forEach((i, k) => { sizes[i] *= target / Math.max(ws[k], 1e-6); });
  }
  sizes = sizes.map((s, i) => {
    const t = rows[i].kind === 'title' ? titleTrack : tracks[i];
    const w = widthAt(rows[i], s, t);
    return w > W * MAX_W ? (s * W * MAX_W) / w : s;
  });
  // baselines, top → bottom
  const ys: number[] = new Array(rows.length).fill(0);
  let y = 0;
  let top = -Infinity, bottom = Infinity;
  let prev = -1;
  rows.forEach((r, i) => {
    if (!use[i]) return;
    const capH = r.capHeight * sizes[i];
    if (prev < 0) y = -capH;
    else {
      const p = rows[prev];
      const gapBase = Math.max(p.capHeight * sizes[prev], capH);
      y -= -p.descender * sizes[prev] * 0.6 + (v.versus ? (r.kind === 'artist' && p.kind === 'title' ? 0.34 : 0.2) : GAP[r.kind]) * gapBase * (v.rule && r.kind === 'artist' ? 1.8 : 1) + capH;
    }
    ys[i] = y;
    top = Math.max(top, y + r.ascender * sizes[i]);
    bottom = Math.min(bottom, y + r.descender * sizes[i]);
    prev = i;
  });
  const k = Math.min(1, (H * MAX_H) / Math.max(top - bottom, 1e-6));
  const cy = (top + bottom) / 2;
  const widths = rows.map((r, i) => widthAt(r, sizes[i] * k, tracks[i]));
  const blockW = Math.max(...widths.filter((_, i) => use[i]), 0);
  // a left block sits left of centre, inside the safe area
  const left = Math.max(-W * 0.42, -blockW / 2 - W * 0.1);
  const out: RowPlace[] = rows.map((_, i) => ({
    x: v.align === 'left' ? left : -widths[i] / 2,
    y: (ys[i] - cy) * k,
    size: sizes[i] * k,
    track: tracks[i],
    width: widths[i],
  }));
  let rule: CardLayout['rule'] = null;
  if (v.rule && kind === 'open') {
    const ti = rows.findIndex((r) => r.kind === 'title');
    const ai = rows.findIndex((_, i) => i > ti && use[i]);
    if (ti >= 0) {
      const tr = out[ti];
      const below = tr.y + rows[ti].descender * tr.size * 0.6;
      const next = ai >= 0 ? out[ai].y + rows[ai].capHeight * out[ai].size : below - H * 0.05;
      const ry = (below + next) / 2;
      rule = { x0: tr.x, x1: tr.x + Math.max(tr.width, W * 0.22), y: ry, h: Math.max(1.2, H * 0.0022) };
    }
  }
  if (kind === 'end') {
    // the callback is always smaller than the opening title (the opening block may have been fitted down)
    const open = layoutCard(v, rows, viewport, 'open');
    let r = 1;
    rows.forEach((row, i) => { if (row.kind === 'title') r = Math.max(r, out[i].size / Math.max(1e-6, open.rows[i].size * v.endScale)); });
    if (r > 1) for (const p of out) { p.x /= r; p.y /= r; p.size /= r; p.width /= r; }
  }
  return { rows: out, rule };
}

// ---- motion ---------------------------------------------------------------------------------

export interface GlyphPose {
  /** offsets in em of the row */
  dx: number;
  dy: number;
  scale: number;
  opacity: number;
  /** blur halo, em */
  blur: number;
  /** letter spacing added to the row's rest tracking, em */
  track: number;
}

export interface GlyphContext {
  row: number;
  kind: RowKind;
  /** index of the row among the card's title rows (stack order) */
  titleRow: number;
  /** glyph index in its row / glyph count */
  i: number;
  n: number;
  /** seconds since the card's start, card length */
  t: number;
  dur: number;
  seed: number;
  card: 'open' | 'end';
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const expoOut = getEase('expo.out');
const expoIn = getEase('expo.in');

/** deterministic 0..1 hash */
function hash(...parts: number[]): number {
  let h = 0x9e3779b1;
  for (const p of parts) { h ^= Math.imul((p | 0) + 0x7f4a7c15, 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Pose of one glyph at time t into the card (seek-safe: a pure function of t). */
export function glyphPose(v: CardVariant, c: GlyphContext): GlyphPose {
  const p: GlyphPose = { dx: 0, dy: 0, scale: 1, opacity: 1, blur: 0, track: 0 };
  const { t, dur } = c;
  const left = dur - t;
  const late = c.kind === 'title' ? 0 : c.kind === 'artist' ? 1 : 2;
  switch (v.id) {
    case 'restraint': {
      // slow fade in (secondary lines a beat later), slow fade out, steady track-out across the card
      const fin = smooth((t - late * 0.45) / 1.0);
      p.opacity = fin * smooth(left / 0.9);
      p.track = c.kind === 'title' ? ((v.trackTo ?? v.track.title) - v.track.title) * clamp01(t / dur) : 0.05 * clamp01(t / dur);
      break;
    }
    case 'stack-snap': {
      // every row snaps up out of its own baseline (expo.out), staggered; drops out (expo.in)
      const delay = (c.kind === 'title' ? c.titleRow : 3) * 0.09 + (c.kind === 'title' ? 0 : 0.15);
      const e = clamp01((t - delay) / 0.42);
      p.dy = -(1 - expoOut(e)) * 1.0;
      p.opacity = clamp01((t - delay) / 0.08);
      const outLen = c.card === 'end' ? 0.3 : 0.38;
      const q = clamp01((t - (dur - outLen) - (c.kind === 'title' ? c.titleRow : 3) * 0.04) / 0.24);
      p.dy -= expoIn(q) * 1.1;
      p.opacity *= 1 - smooth(q * 1.4);
      break;
    }
    case 'hard-cut': {
      // hard cut on and off; the first two frames slip out of register; a hand-made 12 fps jitter
      const frame = Math.floor(t * 12);
      if (t < 2 / 12) p.dx = (hash(c.seed, 7) < 0.5 ? -1 : 1) * 0.035;
      p.dx += (hash(c.seed, frame, c.row, c.i) - 0.5) * 0.012;
      p.dy += (hash(c.seed, frame, c.row, c.i, 3) - 0.5) * 0.012;
      p.opacity = left > 1 / 24 ? 1 : 0;
      break;
    }
    case 'soft-focus': {
      // focus pull in from a soft blur, a slow rise, blurs away
      const k = getEase('sine.inOut')(clamp01((t - late * 0.35) / 1.4));
      const q = 1 - getEase('sine.inOut')(clamp01(left / 1.1));
      p.blur = (1 - k) * 0.24 + q * 0.18;
      p.opacity = k * (1 - q);
      p.dy = 0.05 * clamp01(t / dur);
      break;
    }
    case 'ruled': {
      // letters set in reading order after the rule has drawn; the whole card fades on the way out
      const delay = 0.35 + late * 0.35 + c.i * (c.kind === 'title' ? 0.028 : 0.016);
      const e = clamp01((t - delay) / 0.3);
      p.opacity = smooth(e) * smooth(left / 0.6);
      p.dy = -(1 - expoOut(e)) * 0.22;
      break;
    }
    case 'wide-mono': {
      // each letter ignites at its own moment with a 12 fps flicker; flickers off at the end
      const on = 0.05 + late * 0.25 + hash(c.seed, c.row, c.i) * 0.7;
      const frame = Math.floor((t - on) * 12);
      if (t < on) p.opacity = 0;
      else if (t < on + 0.25) p.opacity = hash(c.seed, c.row, c.i, frame) > 0.4 ? 0.95 : 0.12;
      const off = dur - 0.55 + hash(c.seed, c.row, c.i, 9) * 0.4;
      if (t >= off) {
        const f2 = Math.floor((t - off) * 12);
        p.opacity = t < off + 0.15 && hash(c.seed, c.row, c.i, f2, 5) > 0.5 ? 0.5 : 0;
      }
      break;
    }
    case 'versus': {
      // the names slide in from their own sides and meet; the joining word lands on the hit, the title after
      if (c.kind === 'artist') {
        const side = c.row <= 1 ? -1 : 1;
        const e = clamp01((t - 0.1) / 0.55);
        const q = clamp01((t - (dur - 0.34)) / 0.34);
        p.dx = side * ((1 - expoOut(e)) * 2.2 + expoIn(q) * 2.2);
        p.opacity = clamp01((t - 0.1) / 0.12) * (1 - smooth(q));
      } else {
        const at = c.kind === 'album' ? 0.5 : 0.8;
        const e = clamp01((t - at) / 0.22);
        p.scale = c.kind === 'album' ? 1 + (1 - expoOut(e)) * 0.5 : 1;
        p.opacity = smooth(e) * smooth(left / 0.3);
      }
      break;
    }
    default:
      p.opacity = smooth(t / 0.5) * smooth(left / 0.5);
  }
  return p;
}

/** The rule's drawn extent (0..1 from its left end) at time t: draws on, retracts at the end. */
export function ruleExtent(t: number, dur: number): [number, number] {
  const on = expoOut(clamp01(t / 0.6));
  const off = expoIn(clamp01((t - (dur - 0.5)) / 0.45));
  return [off, on];
}
