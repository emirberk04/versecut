// What the song's object does while nobody sings (user, 22 Dec 2026: "şarkıda söz yokken birkaç
// söz gidip geliyor, çok sıradan duruyor, onu kaldırıp yerine başka şeyler koyalım"). No words
// come and go in the gaps any more; the object has a solo, in time with the music. Pure.
//
//   turn    it turns once, all the way round, and comes a little closer     cinematic dreamy editorial
//   sweep   the studio goes dark and one softbox crosses it, a shot from    kinetic raw neon
//           the left, the next from the right, on the beat
//   flock   the frame fills with it: a wall of small copies, a wave of      kinetic neon dreamy
//           turning running through them
// It is always whole: a cropped close-up read as a broken object (user, 22 Dec 2026).
import { rng } from '../../plan/seed';
import { mixSeed } from '../../plan/PlanBuilder';
import { familyAffinity, type StyleFamily, type StyleKit } from '../../plan/styleKit';

export type SoloKind = 'turn' | 'sweep' | 'flock';
export const SOLO_FAMILIES: Record<SoloKind, StyleFamily[]> = {
  turn: ['cinematic', 'dreamy', 'editorial', 'raw'], sweep: ['cinematic', 'editorial', 'raw', 'neon'], flock: ['kinetic', 'neon', 'dreamy'],
};
export const SOLO_KINDS = Object.keys(SOLO_FAMILIES) as SoloKind[];

/** One solo per window, never the same twice in a row. A calm picture only turns. */
export function chooseSolos(seed: number, kit: StyleKit | null | undefined, windows: readonly { key: number; intro: boolean }[], calm = false, force?: string | null): Map<number, SoloKind> {
  const out = new Map<number, SoloKind>();
  let prev: SoloKind | null = null;
  for (const w of windows) {
    if (force && (SOLO_KINDS as string[]).includes(force)) { out.set(w.key, force as SoloKind); continue; }
    // the intro introduces it: one quiet turn
    if (calm || w.intro) { out.set(w.key, 'turn'); prev = 'turn'; continue; }
    const r = rng(mixSeed(seed, 0x5010, w.key));
    const ws = SOLO_KINDS.map((k) => (k === prev ? 0 : familyAffinity(kit, SOLO_FAMILIES[k]) ** 1.5));
    let x = r() * ws.reduce((a, b) => a + b, 0);
    let kind: SoloKind = 'turn';
    for (let i = 0; i < ws.length; i++) { x -= ws[i]; if (x <= 0 && ws[i] > 0) { kind = SOLO_KINDS[i]; break; } }
    out.set(w.key, kind);
    prev = kind;
  }
  return out;
}

export interface SoloPose {
  x: number; y: number;
  /** × the frame height */
  size: number;
  yaw: number; pitch: number; roll: number;
  /** where the key light stands, -1..1 */
  sweep: number;
  /** × the studio's light */
  light: number;
  /** copies around it: 0 = none */
  flock: number;
}

const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const out3 = (x: number) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;

/** The solo's pose; `p` 0..1 through the window, `shot` / `shotT` from its beat clock. */
export function soloPose(kind: SoloKind, seed: number, c: { progress: number; shot: number; shotT: number; last: boolean; t: number }): SoloPose {
  const base: SoloPose = { x: 0, y: 0, size: 0.66 + 0.12 * smooth(c.progress), yaw: 0.35 * Math.sin(c.t * 0.4), pitch: 0.08 * Math.sin(c.t * 0.31), roll: 0, sweep: 0, light: 1, flock: 0 };
  if (kind === 'turn') { base.yaw = 2 * Math.PI * smooth(c.progress); return base; }
  if (kind === 'sweep') {
    // the last shot is the reveal: light stays on
    const dir = c.shot & 1 ? -1 : 1;
    base.sweep = c.last ? 0 : dir * (-1.1 + 2.2 * smooth(c.shotT));
    base.light = c.last ? out3(c.shotT * 2) : 0.15 + 0.85 * Math.sin(Math.PI * Math.min(1, c.shotT)) ** 0.7;
    base.yaw = 0.5 * Math.sin(seed % 7 + c.t * 0.35);
    return base;
  }
  if (kind === 'flock') { base.flock = 1; base.size = 0.265; base.yaw = 0; base.pitch = 0; return base; }
  return base;
}

/** copies of the flock: [x, y] in cells, a brick pattern filling the frame, every copy whole */
export const FLOCK: readonly [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let y = -1; y <= 1; y++) for (let x = -2; x <= (y ? 1 : 2); x++) if (x || y) out.push([x + (y ? 0.5 : 0), y]);
  return out;
})();
