// The scene's story (package 22, user 22 Dec 2026: "sahnenin bir hikâyesi olsun"): one background
// that DEVELOPS over the song instead of a loop. Four numbers, pure in song time (seek-safe),
// which every scene tells in its own way (its shader reads u_story):
//
//   tide   0..1  how much of the scene's event is happening — a drizzle in the first verse, a
//                downpour in the chorus, nothing in the bridge, everything in the last chorus. It
//                also moves INSIDE a section, so a verse is never the same at its end
//   age    0..1  what has piled up since the song began; only ever grows (candles burn down, the
//                wall fills, ice melts)
//   turn   0..1  after the last chorus: the resolution (the rain is over, the sky opens)
//   hush   0..1  the bridge: the world holds its breath
//
//   section        | tide from → to
//   open  (verse 1)| 0.06 → 0.26
//   build (verse)  | 0.28 → 0.46
//   build (chorus) | 0.62 + .1 per repeat → + .1
//   break          | 0.04
//   peak           | 0.94 → 1
//   resolve        | 0.3 → 0
//
// And the MEANING of the words being sung: a line that sings of light really is lighter, "night"
// falls on the picture, "fire" warms it, "rain" makes it pour (MEANING, from the line's concept).
import type { Plan } from '../../core/types';
import { songArc, type SongArc } from '../../plan/arc';

export interface SceneStory { tide: number; age: number; turn: number; hush: number }

interface Beat { start: number; section: string; stage: string; from: number; to: number; hush: number }

export interface StoryPlan {
  beats: Beat[];
  /** the last sung word ends / the song ends */
  sung: number;
  end: number;
  /** the resolution starts */
  turnAt: number;
  marks: MeaningMark[];
}

export interface Meaning { level?: number; warm?: number; tide?: number; wind?: number }
export interface MeaningMark extends Meaning { start: number; end: number }

/** concept → what it does to the picture while it is sung (added to the section's own values) */
export const MEANING: Readonly<Record<string, Meaning>> = {
  light: { level: 0.3, warm: 0.1 }, sun: { level: 0.32, warm: 0.3 }, star: { level: 0.16 }, candle: { warm: 0.25, level: 0.08 }, future: { level: 0.18 },
  hope: { level: 0.2 }, smile: { level: 0.14, warm: 0.1 }, love: { warm: 0.22 }, kiss: { warm: 0.22 }, romance: { warm: 0.22 }, hot: { warm: 0.4 },
  fire: { warm: 0.45, level: 0.14, tide: 0.2 }, volcano: { warm: 0.45, tide: 0.35 }, desire: { warm: 0.3 }, red: { warm: 0.4 },
  night: { level: -0.26, warm: -0.12 }, tonight: { level: -0.16 }, death: { level: -0.3, warm: -0.2 }, fear: { level: -0.24 }, ghost: { level: -0.18 },
  black: { level: -0.28 }, goodbye: { level: -0.16, tide: -0.15 }, alone: { level: -0.18, tide: -0.2 }, fade: { level: -0.26, tide: -0.2 }, sad: { warm: -0.2 },
  lost: { level: -0.18 }, sleep: { level: -0.18, wind: -0.3 }, heartbreak: { warm: -0.25, tide: 0.15 }, secret: { level: -0.14 },
  cold: { warm: -0.4 }, blue: { warm: -0.4 },
  rain: { tide: 0.4 }, water: { tide: 0.25 }, tears: { tide: 0.25, warm: -0.12 }, beach: { tide: 0.15, warm: 0.12 },
  wind: { wind: 0.9 }, run: { wind: 0.7 }, fly: { wind: 0.5, level: 0.08 }, fall: { wind: 0.5 }, drive: { wind: 0.6 }, road: { wind: 0.4 }, dance: { wind: 0.4 },
  explode: { tide: 0.45, level: 0.2 }, break: { tide: 0.25 }, electric: { tide: 0.25, level: 0.12 }, loud: { tide: 0.25 }, strong: { tide: 0.18 }, anger: { tide: 0.3, warm: 0.2 },
  stop: { wind: -0.8 }, slow: { wind: -0.55 }, peace: { tide: -0.2, wind: -0.35 }, breath: { wind: -0.3 },
  rise: { level: 0.16, tide: 0.12 }, sky: { level: 0.1 }, angel: { level: 0.16 }, devil: { warm: 0.3, level: -0.12 }, white: { level: 0.2 }, dream: { wind: -0.3 },
};
/** the picture leans in before the word, holds, and lets go slowly */
export const MEANING_ENV = { attack: 0.35, hold: 0.7, release: 1.8 } as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

export function buildStory(plan: Plan | null, durationSec?: number | null, arcIn?: SongArc | null): StoryPlan | null {
  if (!plan || !plan.lines.length) return null;
  const arc = arcIn ?? songArc(plan);
  const beats: Beat[] = [];
  let last = 0;
  let k = 0;
  for (const b of arc.blocks) {
    let from: number, to: number, hush = 0;
    if (b.instrumental && beats.length) { from = last; to = last * 0.9; hush = beats[beats.length - 1].hush; }
    else if (b.stage === 'open') { from = Math.max(last, 0.06); to = Math.max(from, 0.26); }
    else if (b.stage === 'peak') { from = 0.94; to = 1; }
    else if (b.stage === 'break') { from = to = 0.04; hush = 1; }
    else if (b.stage === 'resolve') { from = 0.3; to = 0; }
    else if (b.section === 'chorus') { from = Math.min(0.82, 0.62 + 0.1 * k++); to = from + 0.1; }
    else if (!arc.hasChorus) { from = Math.max(last, 0.3); to = Math.max(from, 0.35 + 0.5 * b.richness); }
    else { from = 0.28; to = 0.46; }
    beats.push({ start: b.start, section: b.section, stage: b.stage, from, to, hush });
    last = to;
  }
  let sung = 0;
  const marks: MeaningMark[] = [];
  for (const pl of plan.lines) {
    const words = plan.lyrics.lines[pl.lineIndex]?.words;
    if (!words?.length) continue;
    sung = Math.max(sung, words[words.length - 1].end);
    const m = pl.conceptId ? MEANING[pl.conceptId] : undefined;
    const w = m ? words[pl.conceptWordIndex ?? pl.heroWordIndex] : undefined;
    if (m && w) marks.push({ ...m, start: w.start, end: w.end });
  }
  const resolve = beats.find((b) => b.stage === 'resolve');
  const end = Math.max(sung + 1, durationSec && durationSec > sung ? durationSec : sung + 8);
  return { beats, sung, end, turnAt: resolve ? resolve.start : sung, marks };
}

export const REST_STORY: SceneStory = { tide: 0.35, age: 0.2, turn: 0, hush: 0 };
/** the idle picture: a full scene, half way through its story */
export const IDLE_STORY: SceneStory = { tide: 0.62, age: 0.45, turn: 0, hush: 0 };

/** The story at song time t. Pure. */
export function storyAt(s: StoryPlan | null, t: number, out: SceneStory = { ...REST_STORY }): SceneStory {
  if (!s || !s.beats.length) return Object.assign(out, REST_STORY);
  let i = -1;
  const lead = (b: Beat) => (b.section === 'chorus' ? 0.2 : 0.6);
  while (i + 1 < s.beats.length && s.beats[i + 1].start - lead(s.beats[i + 1]) <= t) i++;
  const inside = (j: number, x: number) => {
    if (j < 0) return { tide: 0.05, hush: 0 };
    const b = s.beats[j], end = s.beats[j + 1]?.start ?? s.sung;
    return { tide: b.from + (b.to - b.from) * clamp01((x - b.start) / Math.max(1, end - b.start)), hush: b.hush };
  };
  const cur = inside(i, t);
  if (i >= 0) {
    const b = s.beats[i], at = b.start - lead(b);
    // into a chorus the event breaks loose at once; everything else turns slowly
    const x = ease((t - at) / (b.section === 'chorus' ? 0.9 : 3));
    if (x < 1) {
      const p = inside(i - 1, b.start);
      cur.tide = p.tide + (cur.tide - p.tide) * x;
      cur.hush = p.hush + (cur.hush - p.hush) * x;
    }
  }
  out.turn = ease((t - s.turnAt) / Math.max(5, Math.min(14, (s.end - s.turnAt) * 0.6)));
  out.tide = clamp01(cur.tide * (t > s.sung ? 1 - 0.7 * ease((t - s.sung) / 6) : 1));
  out.hush = clamp01(cur.hush);
  out.age = clamp01(t / s.end);
  return out;
}

/** What the words sung around t add to the picture (sum of the marks, capped). Pure. */
export function meaningAt(s: StoryPlan | null, t: number): Required<Meaning> {
  const o = { level: 0, warm: 0, tide: 0, wind: 0 };
  for (const m of s?.marks ?? []) {
    if (t < m.start - MEANING_ENV.attack || t > m.end + MEANING_ENV.hold + 4 * MEANING_ENV.release) continue;
    const k = t < m.start ? ease(1 - (m.start - t) / MEANING_ENV.attack)
      : t < m.end + MEANING_ENV.hold ? 1 : Math.exp(-(t - m.end - MEANING_ENV.hold) / MEANING_ENV.release);
    o.level += (m.level ?? 0) * k; o.warm += (m.warm ?? 0) * k; o.tide += (m.tide ?? 0) * k; o.wind += (m.wind ?? 0) * k;
  }
  const lim = (v: number, a: number) => Math.max(-a, Math.min(a, v));
  o.level = lim(o.level, 0.35); o.warm = lim(o.warm, 0.5); o.tide = lim(o.tide, 0.45); o.wind = lim(o.wind, 0.9);
  return o;
}
