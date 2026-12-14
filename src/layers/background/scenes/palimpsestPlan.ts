// Schedule and atlas of the charcoal-palimpsest scene (package 11D).
//
// palimpsestSchedule (pure, tested): which drawings the song makes on its one sheet and when.
//   • a line whose concept has a hand-drawing icon (concepts.en.json `drawing`, the same Tabler
//     outlines the decor layer redraws with Rough.js) starts a drawing as it is sung;
//   • at most PER_BLOCK drawings per section block, at least MIN_GAP_SEC apart — a sheet is
//     drawn on a few times, not scribbled over; at most CELLS distinct icons per song;
//   • a song without such concepts gets abstract hand marks (ring, cross, horizon, arc, hatch,
//     spiral) every FALLBACK_GAP_SEC — nothing is illustrated that the lyrics do not say;
//   • each drawing gets one of six places on the sheet (never the previous one) and a size.
// The scene's live helper turns the schedule + song time into the ≤ LAYERS drawings visible now
// (one being drawn, the others rubbed out but still there) — a pure function of time, seek-safe.
//
// Atlas (browser): CELLS cells of CELL_PX; R = charcoal coverage (several jittered passes of a
// soft stick), G = drawing order 0..1 along the strokes (the shader reveals G ≤ progress, so a
// drawing appears stroke by stroke in the order a hand would make it).
import type { Plan } from '../../../core/types';
import { defaultConcepts } from '../../../plan/concepts';
import { rng } from '../../../plan/seed';
import { hasIcon } from '../../decor/icons';
import { roughIcon, type Polyline, type Pt } from '../../decor/rough';
import type { SceneTexture, SceneTextureInput } from './types';

export const CELL_COLS = 4;
export const CELL_ROWS = 3;
export const CELLS = CELL_COLS * CELL_ROWS;
export const CELL_PX = 512;
export const LAYERS = 6;
export const PER_BLOCK = 6;
export const MIN_GAP_SEC = 5;
export const FALLBACK_GAP_SEC = 11;
/** a drawing takes this long to appear; the previous one is rubbed out over ERASE_SEC */
export const DRAW_SEC = 2.4;
export const ERASE_SEC = 1.3;
/** what is left of a rubbed-out drawing, and how much each later rubbing takes again */
export const GHOST_LEFT = 0.6;
export const GHOST_DECAY = 0.82;

export const FALLBACK_MARKS = ['@ring', '@cross', '@horizon', '@arc', '@hatch', '@spiral'] as const;

export interface PalimpsestEvent {
  /** song time the hand starts */
  t: number;
  /** atlas cell */
  cell: number;
  /** place on the sheet, 0..5 */
  slot: number;
  /** height of the drawing, screen heights */
  size: number;
}

export interface PalimpsestSchedule {
  /** icon id per atlas cell ('@…' = abstract mark) */
  icons: string[];
  events: PalimpsestEvent[];
}

/** slot centres: x in half-widths of the screen, y in screen heights */
export const SLOTS: readonly [number, number][] = [
  [-0.6, 0.02], [0.6, -0.02], [-0.5, 0.22], [0.52, 0.2], [-0.48, -0.22], [0.5, -0.24],
];

const cache = new WeakMap<object, Map<number, PalimpsestSchedule>>();

export function palimpsestSchedule(plan: Pick<Plan, 'lines' | 'lyrics'> | null | undefined, seed: number): PalimpsestSchedule {
  if (plan) {
    const hit = cache.get(plan)?.get(seed);
    if (hit) return hit;
  }
  const r = rng((seed ^ 0xc4a2c0a1) >>> 0);
  const icons: string[] = [];
  const events: PalimpsestEvent[] = [];
  let lastSlot = -1;
  const place = (t: number, icon: string): void => {
    let cell = icons.indexOf(icon);
    if (cell < 0) {
      if (icons.length >= CELLS) return;
      cell = icons.push(icon) - 1;
    }
    let slot = Math.floor(r() * SLOTS.length) % SLOTS.length;
    if (slot === lastSlot) slot = (slot + 1 + Math.floor(r() * (SLOTS.length - 1))) % SLOTS.length;
    lastSlot = slot;
    events.push({ t, cell, slot, size: 0.46 + 0.2 * r() });
  };
  let lastT = -Infinity;
  let block = -1;
  let inBlock = 0;
  for (const pl of plan?.lines ?? []) {
    const line = plan!.lyrics.lines[pl.lineIndex];
    if (!line || !pl.conceptId) continue;
    const icon = defaultConcepts.entry(pl.conceptId)?.drawing;
    if (!icon || !hasIcon(icon)) continue;
    if (pl.blockIndex !== block) { block = pl.blockIndex; inBlock = 0; }
    if (inBlock >= PER_BLOCK || line.start - lastT < MIN_GAP_SEC) continue;
    const before = events.length;
    place(Math.max(0, line.start - 0.3), icon);
    if (events.length > before) { lastT = line.start; inBlock++; }
  }
  if (!events.length) {
    const lines = plan?.lyrics.lines ?? [];
    const end = lines.length ? lines[lines.length - 1].end : 240;
    for (let t = 2, i = 0; t < Math.max(end, 30) && i < 40; t += FALLBACK_GAP_SEC, i++) {
      place(t, FALLBACK_MARKS[Math.floor(r() * FALLBACK_MARKS.length) % FALLBACK_MARKS.length]);
    }
  }
  const out = { icons, events };
  if (plan) {
    let m = cache.get(plan);
    if (!m) cache.set(plan, (m = new Map()));
    m.set(seed, out);
  }
  return out;
}

export interface PalimpsestLayer { cell: number; draw: number; erase: number; x: number; y: number; size: number; rank: number }

/**
 * The drawings on the sheet at song time t, newest first (≤ LAYERS): the newest is being drawn
 * (draw 0..1), every older one is rubbed out (erase 0..1 from the moment its successor starts)
 * and loses a little more with each later rubbing (rank). Pure.
 */
export function palimpsestLayers(s: PalimpsestSchedule, t: number, aspect: number, out: PalimpsestLayer[] = []): PalimpsestLayer[] {
  out.length = 0;
  const ev = s.events;
  let i = -1;
  // last event that has started (events are in time order)
  for (let lo = 0, hi = ev.length - 1; lo <= hi;) {
    const mid = (lo + hi) >> 1;
    if (ev[mid].t <= t) { i = mid; lo = mid + 1; } else hi = mid - 1;
  }
  for (let rank = 0; i >= 0 && rank < LAYERS; i--, rank++) {
    const e = ev[i];
    const next = ev[i + 1];
    const slot = SLOTS[e.slot];
    out.push({
      cell: e.cell,
      draw: Math.min(1, Math.max(0, (t - e.t) / DRAW_SEC)),
      erase: next ? Math.min(1, Math.max(0, (t - next.t) / ERASE_SEC)) : 0,
      x: slot[0] * aspect * 0.5, y: slot[1], size: e.size, rank,
    });
  }
  return out;
}

// ---- marks ----------------------------------------------------------------------------------

/** An abstract hand mark in the icon box (24 units, centred, y up). Pure. */
export function markPolylines(id: string, seed: number): Polyline[] {
  const r = rng((seed ^ 0x51ed27) >>> 0);
  const wob = (a: number) => a + (r() - 0.5) * 0.7;
  const arc = (cx: number, cy: number, rad: number, a0: number, a1: number, n = 40): Polyline => {
    const p: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const rr = rad * (1 + 0.05 * Math.sin(a * 3 + seed));
      p.push([wob(cx + Math.cos(a) * rr), wob(cy + Math.sin(a) * rr)]);
    }
    return p;
  };
  const seg = (x0: number, y0: number, x1: number, y1: number, n = 10): Polyline => {
    const p: Pt[] = [];
    for (let i = 0; i <= n; i++) p.push([wob(x0 + ((x1 - x0) * i) / n), wob(y0 + ((y1 - y0) * i) / n)]);
    return p;
  };
  switch (id) {
    case '@ring': return [arc(0, 0, 8.5, 0.3, 0.3 + Math.PI * 2.15)];
    case '@cross': return [seg(-8, 7, 8, -8), seg(8, 7, -7, -8)];
    case '@horizon': return [seg(-10.5, -2, 10.5, -1), arc(0, -2, 5, 0.05, Math.PI - 0.05, 24)];
    case '@arc': return [arc(0, -6, 12, 0.35, Math.PI - 0.35), arc(0, -6, 8.5, 0.5, Math.PI - 0.5)];
    case '@hatch': return [-8, -4, 0, 4, 8].map((x) => seg(x - 2.5, -8, x + 2.5, 8));
    default: {
      const p: Pt[] = [];
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 5.2;
        const rad = 1 + (i / 90) * 8.5;
        p.push([wob(Math.cos(a) * rad), wob(Math.sin(a) * rad)]);
      }
      return [p];
    }
  }
}

/** The polylines of a cell's drawing (icon box units). */
export function drawingPolylines(icon: string, seed: number): Polyline[] {
  return icon.startsWith('@') ? markPolylines(icon, seed) : roughIcon(icon, seed, 1.5);
}

// ---- atlas (browser) --------------------------------------------------------------------------

interface Entry { image: TexImageSource | null; flipped: boolean; done: Promise<void> }
const atlasCache = new Map<string, Entry>();
const INFO: [number, number, number, number] = [CELL_COLS, CELL_ROWS, 0, 0];
const nextFrame = () => new Promise<void>((res) => {
  if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => res());
  else setTimeout(res, 16);
});

async function drawAtlas(icons: readonly string[], seed: number, entry: Entry): Promise<void> {
  const W = CELL_COLS * CELL_PX;
  const H = CELL_ROWS * CELL_PX;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cov = mk();
  const ord = mk();
  const a = cov.getContext('2d');
  const b = ord.getContext('2d');
  if (!a || !b) return;
  b.fillStyle = '#000';
  b.fillRect(0, 0, W, H);
  a.lineCap = b.lineCap = 'round';
  a.lineJoin = b.lineJoin = 'round';
  const r = rng((seed ^ 0x77aa11) >>> 0);
  const k = (CELL_PX * 0.76) / 24;           // icon units → px (12 % margin each side)
  for (let c = 0; c < icons.length; c++) {
    const ox = (c % CELL_COLS + 0.5) * CELL_PX;
    const oy = (Math.floor(c / CELL_COLS) + 0.5) * CELL_PX;
    const polys = drawingPolylines(icons[c], seed + c * 131);
    let total = 0;
    for (const p of polys) for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    // tone laid with the side of the stick: a loose run of broad diagonal strokes across the form
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const tone: Pt[][] = [];
    const tn = 8;
    for (let i = 0; i < tn; i++) {
      const u = (i + 0.3 + 0.4 * r()) / tn;
      const cx = x0 + (x1 - x0) * (0.25 + 0.75 * u);
      const lo = y0 + (y1 - y0) * (0.02 + 0.14 * r());
      const hi = lo + (y1 - y0) * (0.35 + 0.35 * r());
      const lean = (y1 - y0) * 0.16;
      tone.push([[cx - lean, lo], [cx + (r() - 0.5) * 0.6, (lo + hi) / 2], [cx + lean, hi]]);
    }
    const strokes = (ps: readonly (readonly Pt[])[], wob: number, jx: number, jy: number) => {
      for (const p of ps) {
        a.beginPath();
        p.forEach(([x, y], i) => {
          const px = ox + x * k + jx + (r() - 0.5) * wob;
          const py = oy - y * k + jy + (r() - 0.5) * wob;
          if (i) a.lineTo(px, py); else a.moveTo(px, py);
        });
        a.stroke();
      }
    };
    a.strokeStyle = 'rgba(255,255,255,0.2)';
    a.lineWidth = CELL_PX * 0.04;
    strokes(tone, 4, 0, 0);
    // a searching second line: the form found again, a little off, thinner
    a.strokeStyle = 'rgba(255,255,255,0.4)';
    a.lineWidth = CELL_PX * 0.007;
    strokes(drawingPolylines(icons[c], seed + c * 131 + 977), 2, CELL_PX * 0.012 * (r() - 0.5), CELL_PX * 0.02);
    // coverage: a soft stick — four passes, each a little off and of another weight
    for (let pass = 0; pass < 4; pass++) {
      a.strokeStyle = `rgba(255,255,255,${0.3 + 0.12 * r()})`;
      a.lineWidth = CELL_PX * (0.008 + 0.014 * r());
      const jx = (r() - 0.5) * CELL_PX * 0.014;
      const jy = (r() - 0.5) * CELL_PX * 0.014;
      strokes(polys, 1.6, jx, jy);
    }
    // order: the tone comes last (painted first, the lines' own order over it) …
    b.lineWidth = CELL_PX * 0.07;
    tone.forEach((p, i) => {
      const g = Math.round(205 + (45 * (i + 1)) / tn);
      b.strokeStyle = `rgb(${g},${g},${g})`;
      b.beginPath();
      p.forEach(([x, y], j) => { if (j) b.lineTo(ox + x * k, oy - y * k); else b.moveTo(ox + x * k, oy - y * k); });
      b.stroke();
    });
    // … the lines, wide and opaque, grey = how far into the drawing this bit comes
    let run = 0;
    b.lineWidth = CELL_PX * 0.06;
    for (const p of polys) {
      for (let i = 1; i < p.length; i++) {
        run += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        const g = Math.max(1, Math.round((run / Math.max(total, 1e-6)) * 200));
        b.strokeStyle = `rgb(${g},${g},${g})`;
        b.beginPath();
        b.moveTo(ox + p[i - 1][0] * k, oy - p[i - 1][1] * k);
        b.lineTo(ox + p[i][0] * k, oy - p[i][1] * k);
        b.stroke();
      }
    }
    await nextFrame();
  }
  // merge: coverage → red, order → green
  a.globalCompositeOperation = 'source-in';
  a.fillStyle = '#f00';
  a.fillRect(0, 0, W, H);
  b.globalCompositeOperation = 'multiply';
  b.fillStyle = '#0f0';
  b.fillRect(0, 0, W, H);
  b.globalCompositeOperation = 'lighter';
  b.drawImage(cov, 0, 0);
  let image: TexImageSource = ord;
  let flipped = false;
  if (typeof createImageBitmap !== 'undefined') {
    try {
      image = await createImageBitmap(ord, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
      flipped = true;
    } catch { /* keep the canvas */ }
  }
  entry.image = image;
  entry.flipped = flipped;
}

const keyOf = (input: SceneTextureInput) => {
  const s = palimpsestSchedule(input.plan, input.seed);
  return { key: `${input.seed}|${s.icons.join(',')}`, icons: s.icons };
};

export function preparePalimpsest(input: SceneTextureInput): Promise<void> | null {
  if (typeof document === 'undefined') return null;
  const { key, icons } = keyOf(input);
  let e = atlasCache.get(key);
  if (!e) {
    e = { image: null, flipped: false, done: Promise.resolve() };
    const entry = e;
    entry.done = drawAtlas(icons, input.seed, entry).catch((err) => console.warn('[background] palimpsest atlas failed:', err));
    atlasCache.set(key, entry);
    while (atlasCache.size > 3) {
      const [oldKey, old] = atlasCache.entries().next().value as [string, Entry];
      if (old.image && 'close' in old.image) (old.image as ImageBitmap).close();
      atlasCache.delete(oldKey);
    }
  }
  return e.done;
}

export function buildPalimpsestTexture(input: SceneTextureInput): SceneTexture | null {
  if (typeof document === 'undefined') return null;
  const done = preparePalimpsest(input);
  const e = atlasCache.get(keyOf(input).key);
  if (e?.image) return { image: e.image, info: INFO, flipY: !e.flipped, shared: true };
  return done ? { image: null, info: INFO, ready: done } : null;
}
