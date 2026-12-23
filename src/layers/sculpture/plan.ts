// The song's object — pure part: ONE object per song (the thing its words keep coming back to) and
// how the song lights it. No three.js.
//
// A designed title sequence turns around one image. It is always whole and always inside the frame
// (user, 22 Dec 2026: the first version, an inflated emoji built up slice by slice, looked cut and
// cheap). What grows over the song is its size and its light: it opens small, with little more
// than its edges drawn; every chorus turns the studio further up; the last one is full light.
//
//   stage     size (screen h)  lit                 seat
//   open      0.46             0.35                one side
//   build     0.54 / chorus    0.65                the other side, section by section
//             0.62 → 0.72      0.85 → 1            near the middle
//   break     0.5              0.15 (edges only)   far side
//   peak      0.8              1                   centred
//   resolve   0.46             0.45                back where it began
// It is a guest, not a fixture (user, same day: "sürekli her sahnede olmak zorunda değil, çok göze
// batar"): it has a few scenes of the song (castWindows: the first chorus, every other one after it,
// the bridge, the last chorus), at most 24 s each, and the gaps where nobody sings. In a scene of its own
// it never comes and goes with the lines (user, 22 Dec 2026: "tak tak gelip gidiyor, kötü"): it
// has one seat per section, the words pass over it, and it travels to the next seat as the section turns.
import type { Plan } from '../../core/types';
import type { ArcBlock, ArcStage, SongArc } from '../../plan/arc';
import { mixSeed } from '../../plan/PlanBuilder';
import type { StyleFamily } from '../../plan/styleKit';
import { chooseEmblem } from '../decor/emblem';
import type { MaterialId } from './mesh';
import { MODEL_IDS, type ModelId } from './models';

/** what it is made of: one material per edit family */
export const MATERIAL: Record<StyleFamily, MaterialId> = {
  cinematic: 'porcelain', dreamy: 'pearl', neon: 'chrome', editorial: 'porcelain', raw: 'chrome', kinetic: 'candy',
};

/** scenes that already have a subject of their own: a second one would compete with it */
export const SUBJECT_SCENES: ReadonlySet<string> = new Set([
  'double-exposure', 'eclipse-totality', 'chrome-relic', 'wrapped-shapes', 'candlelit', 'stage-led', 'op-art', 'title-list', 'cut-paper',
]);

/** concept → object. Only what a modelled object says at first sight; everything else gets the family's own form. */
const OBJECTS: Partial<Record<ModelId, string>> = {
  heart: 'heart love kiss romance desire jealous heartbreak break miss sorry pain pulse red family',
  flame: 'fire hot burn anger candle volcano melt light-fire wild dragon desire',
  sun: 'sun beach hope smile happy days young summer sweet-sun rise wake',
  drop: 'rain water tears drink melt sad boat whale dolphin wave blue',
  moon: 'night moon sleep tonight owl dark dream lie shy vampire',
  star: 'star fame win wonder kid birthday proud',
  sparkle: 'light magic wish future fairy idea new diamond-light beautiful',
  bolt: 'electric shock power strong rock-on loud run fast alarm drive car',
  crown: 'crown king queen lion',
  flower: 'flower grow rose peace garden wither green alone goodbye forgive sorry-flower',
  butterfly: 'butterfly fly free bird change',
  knot: 'mind lost confusion words question numbers prison snake',
  rings: 'forever together promise friend wedding time',
  planet: 'world space alien sky',
  cloud: 'cloud smoke weed wind fade breath',
  snow: 'cold cool winter',
  note: 'music listen beat guitar instruments saxophone trumpet record talk phone',
  cherry: 'sweet summer lips pink',
  key: 'secret home door lock room',
  pill: 'pill poison',
  ghost: 'ghost fear mask clown death-ghost',
  bomb: 'explode bomb fireworks gun war stop',
  dice: 'luck game cards ball',
  skull: 'death skull devil soldier black robot',
  diamond: 'money diamond coin jewel mirror',
  mirrorball: 'party dance club disco movie balloon',
};
const BY_CONCEPT = new Map<string, ModelId>();
for (const [m, list] of Object.entries(OBJECTS)) for (const c of list.split(' ')) if (!BY_CONCEPT.has(c)) BY_CONCEPT.set(c, m as ModelId);
/** a song whose image has no model */
const FAMILY_FORM: Record<StyleFamily, readonly ModelId[]> = {
  cinematic: ['knot', 'rings'], dreamy: ['sparkle', 'cloud'], neon: ['mirrorball', 'bolt'], editorial: ['knot', 'flower'], raw: ['bolt', 'knot'], kinetic: ['star', 'mirrorball'],
};
export function modelOf(conceptId: string, family: StyleFamily, seed: number): ModelId {
  return BY_CONCEPT.get(conceptId) ?? FAMILY_FORM[family][seed & 1];
}

export interface SculptureKey {
  /** song seconds the block's state starts to form */
  start: number;
  stage: ArcStage;
  size: number;
  /** 0..1 how far the studio is turned up */
  lit: number;
  /** where it stands, -1..1 of the room the frame leaves it (wide picture: across, tall: up) */
  seat: number;
}

export interface SculpturePlan {
  conceptId: string;
  source: string;
  model: ModelId;
  material: MaterialId;
  seed: number;
  keys: SculptureKey[];
  /** its scenes, song seconds */
  on: readonly (readonly [number, number])[];
}

/** round forms that carry a mirror finish; on flat or thin ones it goes black or white at once */
const MIRROR: ReadonlySet<ModelId> = new Set(['heart', 'flame', 'sun', 'drop', 'moon', 'star', 'sparkle', 'bolt', 'knot', 'rings', 'skull', 'bomb', 'mirrorball']);
export const materialOf = (m: ModelId, want: MaterialId): MaterialId => (m === 'diamond' ? 'gem' : m === 'mirrorball' ? 'chrome' : want === 'chrome' && !MIRROR.has(m) ? 'candy' : want);

function keyOf(b: ArcBlock, k: { chorus: number; side: number }): Omit<SculptureKey, 'start'> {
  const stage = b.stage;
  if (stage === 'open') return { stage, size: 0.46, lit: 0.35, seat: 0.62 * k.side };
  if (stage === 'peak') return { stage, size: 0.8, lit: 1, seat: 0 };
  if (stage === 'break') return { stage, size: 0.5, lit: 0.15, seat: -0.78 * k.side };
  if (stage === 'resolve') return { stage, size: 0.46, lit: 0.45, seat: 0.62 * k.side };
  if (b.section === 'chorus') { const n = k.chorus++; return { stage, size: Math.min(0.72, 0.62 + 0.05 * n), lit: Math.min(1, 0.85 + 0.08 * n), seat: 0.26 * k.side * (n & 1 ? -1 : 1) }; }
  return { stage, size: 0.54, lit: 0.65, seat: 0.66 * k.side * (k.chorus & 1 ? -1 : 1) };
}

/** longest scene, and the shortest worth coming for */
const SCENE_MAX = 24, SCENE_MIN = 5;
const IN_SEC = 1.6, OUT_SEC = 1.8;

/** The sections it is cast in; a scene ends with a line, never in the middle of one. */
export function castWindows(blocks: readonly ArcBlock[], plan: Plan): [number, number][] {
  const cast: ArcBlock[] = [];
  let chorus = 0;
  blocks.forEach((b, i) => {
    const next = blocks[i + 1];
    if (b.stage === 'peak' || b.stage === 'break') cast.push(b);
    // the chorus right before the last one leaves the stage to it
    else if (b.section === 'chorus' && chorus++ % 2 === 0 && next?.stage !== 'peak') cast.push(b);
  });
  if (!cast.length) cast.push(blocks[Math.floor(blocks.length / 2)]);
  return cast.map((b): [number, number] => {
    const ends = b.textLines.map((i) => plan.lyrics.lines[i]).filter((l) => l?.words.length).map((l) => l.words[l.words.length - 1].end);
    const fit = ends.filter((e) => e - b.start <= SCENE_MAX);
    return [b.start, fit.length ? fit[fit.length - 1] : b.start + SCENE_MAX];
  }).filter(([a, z]) => z - a >= SCENE_MIN);
}

/** 0..1: how much it is there at `t`; pure */
export function castAt(on: SculpturePlan['on'], t: number): number {
  let k = 0;
  for (const [a, z] of on) k = Math.max(k, Math.min(1, (t - a + 0.4) / IN_SEC, (z + OUT_SEC - t) / OUT_SEC));
  return k <= 0 ? 0 : k * k * (3 - 2 * k);
}

export function buildSculpturePlan(plan: Plan | null, arc: SongArc | null, force?: string | null): SculpturePlan | null {
  if (!plan || !arc || force === 'off') return null;
  const c = chooseEmblem(plan, { force: force && !(MODEL_IDS as string[]).includes(force) ? force : null });
  if (!c) return null;
  const text = arc.blocks.filter((b) => !b.instrumental && b.textLines.length);
  if (!text.length) return null;
  const seed = mixSeed(plan.seed, 0x5c17);
  const k = { chorus: 0, side: seed & 2 ? 1 : -1 };
  // a block too short to arrive in is passed through
  const long = text.filter((b, i) => i === text.length - 1 || text[i + 1].start - b.start > TRAVEL_SEC + 1);
  const keys = long.map((b) => ({ start: b.start, ...keyOf(b, k) }));
  const family = plan.styleKit?.primary ?? 'cinematic';
  const model = force && (MODEL_IDS as string[]).includes(force) ? (force as ModelId) : modelOf(c.conceptId, family, seed);
  return { conceptId: c.conceptId, source: c.source, model, material: materialOf(model, MATERIAL[family]), seed, keys, on: castWindows(text, plan) };
}

/** seconds a section takes to change the light */
const FORM_SEC = 1.6;
const LEAD_SEC = 0.25;
/** and to carry the object to its next seat */
const TRAVEL_SEC = 2.4;
const ease = (x: number) => 1 - (1 - x) ** 3;

/** The object's state at song time `t`; pure (seek-safe). */
export function sculptureAt(p: Pick<SculpturePlan, 'keys'>, t: number, out: SculptureKey = { start: 0, stage: 'open', size: 0, lit: 0, seat: 0 }): SculptureKey {
  let i = 0;
  while (i + 1 < p.keys.length && t >= p.keys[i + 1].start - LEAD_SEC) i++;
  const b = p.keys[i];
  const a = i > 0 ? p.keys[i - 1] : { ...b, lit: 0 };
  const k = ease(Math.max(0, Math.min(1, (t - b.start + LEAD_SEC) / FORM_SEC)));
  out.start = b.start; out.stage = b.stage;
  out.size = a.size + (b.size - a.size) * k;
  out.lit = a.lit + (b.lit - a.lit) * k;
  const g = Math.max(0, Math.min(1, (t - b.start + LEAD_SEC) / TRAVEL_SEC));
  out.seat = a.seat + (b.seat - a.seat) * g * g * (3 - 2 * g);
  return out;
}
