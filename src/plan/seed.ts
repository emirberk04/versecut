// Deterministic seed + RNG: hash(artist + title) → same song, same identity.

/** FNV-1a 32-bit over the normalised "artist|title". */
export function songSeed(artist: string, title: string): number {
  const s = `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded choice among options that all fit (variety audit, 11 Dec 2026): a plain argmax with a small
 * jitter gave nearly every song of a genre the same look. Options scoring below `gate` × the best
 * are out; among the rest the odds follow exp(score / temperature), so the best fit is still the
 * most likely. One random number per option, drawn in order (Gumbel-max).
 */
export function pickAmongFits<T>(items: readonly { id: T; score: number; ok: boolean }[], noise: readonly number[], temperature: number, gate: number): T | null {
  let top = -Infinity;
  for (const x of items) if (x.ok && x.score > top) top = x.score;
  let best: T | null = null;
  let bestV = -Infinity;
  items.forEach((x, i) => {
    if (!x.ok || x.score < top * gate) return;
    const u = Math.min(1 - 1e-6, Math.max(1e-6, noise[i]));
    const v = x.score - temperature * Math.log(-Math.log(u));
    if (v > bestV) { bestV = v; best = x.id; }
  });
  return best;
}
