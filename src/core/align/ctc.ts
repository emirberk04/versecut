// CTC forced alignment (pure): where does each known letter sit in the letter probabilities the
// lyrics model heard? Viterbi over "blank, |, blank, w, blank, o, …" with a time band per token
// (the record's own timing, loosened), and free ends: a stretch of a song may begin and end at any
// word boundary, so a part heard from the middle aligns too.

/** letter probabilities, one row per 20 ms frame: natural log, columns chosen by the caller */
export interface Emissions {
  data: Float32Array;
  frames: number;
  cols: number;
}

export interface TokenSpec {
  /** column of the token in the emissions */
  col: Int16Array;
  /** 1 = word separator: a path may begin or end here */
  boundary: Uint8Array;
  /** frames the token may be spoken in, [lo, hi]; both non-decreasing over the tokens */
  lo: Int32Array;
  hi: Int32Array;
}

export interface TokenHit {
  /** first / last frame of the token; -1 = not reached */
  first: Int32Array;
  last: Int32Array;
  /** best log probability of the token over its frames */
  score: Float32Array;
}

const NEG = -1e30;

/** `blank`: column of the CTC blank. Null when no path fits the band. */
export function forceAlign(em: Emissions, tok: TokenSpec, blank: number): TokenHit | null {
  const S = tok.col.length;
  const T = em.frames;
  if (!S || !T) return null;
  const N = 2 * S + 1; // odd states = tokens, even = the blank before token s/2
  // state range alive at frame t: tokens whose band contains t, with the blanks around them
  const from = new Int32Array(T);
  const to = new Int32Array(T);
  const offset = new Int32Array(T + 1);
  let a = 0;
  let b = -1;
  for (let t = 0; t < T; t++) {
    while (a < S && tok.hi[a] < t) a++;
    while (b + 1 < S && tok.lo[b + 1] <= t) b++;
    from[t] = Math.min(N - 1, 2 * a);
    to[t] = Math.max(from[t], Math.min(N - 1, 2 * b + 2));
    offset[t + 1] = offset[t] + (to[t] - from[t] + 1);
  }
  const back = new Uint8Array(offset[T]);
  let prev = new Float64Array(N).fill(NEG);
  let cur = new Float64Array(N).fill(NEG);
  const E = em.data;
  const C = em.cols;
  for (let n = from[0]; n <= to[0]; n++) {
    if (n & 1) {
      const s = n >> 1;
      if (tok.boundary[s] && tok.lo[s] <= 0) prev[n] = E[tok.col[s]];
    } else if (n === 2 * S || tok.boundary[n >> 1] || (n > 0 && tok.boundary[(n >> 1) - 1])) prev[n] = E[blank];
  }
  for (let t = 1; t < T; t++) {
    const row = t * C;
    const o = offset[t] - from[t];
    const pf = from[t - 1];
    const pt = to[t - 1];
    for (let n = from[t]; n <= to[t]; n++) {
      let best = n >= pf && n <= pt ? prev[n] : NEG;
      let step = 0;
      if (n - 1 >= pf && n - 1 <= pt && prev[n - 1] > best) { best = prev[n - 1]; step = 1; }
      // token → next token without a blank, unless it is the same letter twice
      if ((n & 1) && n >= 3 && n - 2 >= pf && n - 2 <= pt && tok.col[n >> 1] !== tok.col[(n >> 1) - 1] && prev[n - 2] > best) {
        best = prev[n - 2];
        step = 2;
      }
      back[o + n] = step;
      if (best <= NEG) { cur[n] = NEG; continue; }
      if (n & 1) {
        const s = n >> 1;
        cur[n] = t >= tok.lo[s] && t <= tok.hi[s] ? best + E[row + tok.col[s]] : NEG;
      } else cur[n] = best + E[row + blank];
    }
    const swap = prev; prev = cur; cur = swap;
  }
  let end = -1;
  let top = NEG;
  for (let n = from[T - 1]; n <= to[T - 1]; n++) {
    const s = n >> 1;
    const may = (n & 1) ? tok.boundary[s] : n === 0 || tok.boundary[s - 1] || (s < S && tok.boundary[s]);
    if (may && prev[n] > top) { top = prev[n]; end = n; }
  }
  if (end < 0) return null;
  const first = new Int32Array(S).fill(-1);
  const last = new Int32Array(S).fill(-1);
  const score = new Float32Array(S).fill(-Infinity);
  for (let t = T - 1, n = end; t >= 0; t--) {
    if (n & 1) {
      const s = n >> 1;
      first[s] = t;
      if (last[s] < 0) last[s] = t;
      score[s] = Math.max(score[s], E[t * C + tok.col[s]]);
    }
    if (t > 0) n -= back[offset[t] - from[t] + n];
  }
  return { first, last, score };
}
