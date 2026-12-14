// Readability lead of a line's words (see timeline.readLead). Pure in (words, plan line, hero,
// beat length, previous line): the Director and the camera schedule compute the same times.
//
//   • each word's entrance starts `readableAt × length` before it is sung (≥ WORD_LEAD_MS), so
//     the word is legible at its onset (entrance tables: src/layers/text/entrances/readable.ts);
//   • the head start is capped at 1 beat / READ_LEAD_MAX_SEC, at the previous word's onset (a
//     word never starts entering before the one before it is sung) and, for the line's first
//     word, at READ_ROOM_SHARE of the gap to the previous line's last word (that word keeps
//     being read); a capped entrance is shortened so the readable point stays on the onset;
//   • fast-sung lines (timeline.fastLineAppear): short entrances, every word of a phrase chunk
//     with the chunk's first word — whose entrance is readable at its onset.
import type { LyricLine, PlanLine } from '../core/types';
import { isFastLine, phraseChunks } from '../plan/phrases';
import { readableAt } from '../layers/text/entrances/readable';
import { FAST_ENTER_SEC, entranceSeconds, fastLineAppear, isFastReveal, readLead } from './timeline';

/** the line's first word may start entering at most this share of the gap after the previous line's last word onset */
export const READ_ROOM_SHARE = 0.6;

export interface LineReadLeads {
  /** per word: head start of its entrance before its onset, seconds */
  lead: number[];
  /** per word: entrance length, seconds (after shortening) */
  durSec: number[];
  /** per word: song time the entrance starts (fast lines: by phrase chunk) */
  appear: number[];
  /** fast-sung line revealed by phrase */
  fast: boolean;
}

export function lineReadLeads(
  line: LyricLine,
  pl: Pick<PlanLine, 'entrance' | 'heroEntrance' | 'intensity'>,
  hero: number,
  beatSec: number,
  prev: LyricLine | null,
): LineReadLeads {
  const words = line.words;
  const chunks = phraseChunks(words, beatSec);
  const fast = isFastReveal(words, isFastLine(chunks, words.length));
  const lead: number[] = [];
  const durSec: number[] = [];
  const prevLast = prev && prev.words.length ? prev.words[prev.words.length - 1].start : -Infinity;
  for (let i = 0; i < words.length; i++) {
    const c = i === hero ? pl.heroEntrance : pl.entrance;
    let dur = entranceSeconds(c.durationBeats, beatSec);
    if (fast) dur = Math.min(dur, FAST_ENTER_SEC);
    const room = i === 0 ? READ_ROOM_SHARE * (words[0].start - prevLast) : words[i].start - words[i - 1].start;
    const r = readLead(readableAt(c.id, pl.intensity), dur, beatSec, room);
    lead.push(r.lead);
    durSec.push(r.durSec);
  }
  const appear = fastLineAppear(words, chunks, fast, lead) ?? words.map((w, i) => w.start - lead[i]);
  return { lead, durSec, appear, fast };
}
