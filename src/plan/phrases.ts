// Phrase chunks for the camera (fast-sung passages). Pure.
//
// Following every word with the camera only works when the words come slowly: each switch is
// an animated move, and in a fast passage (rap, quick pop verses) the camera would never
// settle — it jitters from word to word. An editor frames the PHRASE instead and lets the
// beat punches carry the energy. So the words of a line are grouped into chunks; the camera
// targets a chunk (all its words framed together) and only moves on at a real gap:
//
//   • a new chunk starts at word w when it starts ≥ minGap after word w−1
//     (minGap = max(0.35 s, 0.75 beat) — a gap the camera can visibly settle in),
//   • or after a clause end ("," "?" …) once the chunk has ≥ 2 words and lasted ≥ minGap,
//   • or when the chunk has lasted ≥ maxSpan (max(1.2 s, 2.5 beats)) and has ≥ 3 words
//     (a long rapid run reads as a slow glide from phrase to phrase).
//   A trailing single fast word joins the chunk before it.
//   Slow lines come out as one chunk per word — exactly the word-by-word follow.
//
// The camera never switches target faster than minGap.

export interface PhraseChunk {
  /** first / last word index (inclusive) */
  from: number;
  to: number;
}

const CLAUSE_END = /[,.;:?!)\]"”’]$/;

export function phraseMinGap(beatSec: number): number {
  return Math.max(0.35, 0.75 * beatSec);
}

export function phraseChunks(words: readonly { text: string; start: number }[], beatSec: number): PhraseChunk[] {
  const n = words.length;
  if (n === 0) return [];
  const minGap = phraseMinGap(beatSec);
  const maxSpan = Math.max(1.2, 2.5 * beatSec);
  const out: PhraseChunk[] = [];
  let from = 0;
  for (let w = 1; w < n; w++) {
    const gap = words[w].start - words[w - 1].start;
    const span = words[w].start - words[from].start;
    const size = w - from;
    const brk = gap >= minGap
      || (CLAUSE_END.test(words[w - 1].text) && size >= 2 && span >= minGap)
      || (span >= maxSpan && size >= 3);
    if (brk) { out.push({ from, to: w - 1 }); from = w; }
  }
  out.push({ from, to: n - 1 });
  // a lone last word that came fast belongs to the phrase before it
  if (out.length >= 2) {
    const last = out[out.length - 1];
    if (last.from === last.to && last.from > 0 && words[last.from].start - words[last.from - 1].start < minGap) {
      out.pop();
      out[out.length - 1].to = last.to;
    }
  }
  return out;
}

/** true when the line is sung too fast to follow word by word (most words share a chunk). */
export function isFastLine(chunks: readonly PhraseChunk[], wordCount: number): boolean {
  return wordCount >= 3 && chunks.length <= wordCount / 1.6;
}
