// Test helper: build a synced LyricsResult from plain lines (no network, no Tauri).
import { splitLineIntoWords } from '../core/timing/wordTiming';
import type { LyricLine, LyricsResult, MotionOption, SectionKind } from '../core/types';
import { detectSections } from './sections';

/** `texts`: one entry per line; '' = empty (instrumental) line. Lines are `lineSec` apart from `startSec`. */
export function makeLyrics(texts: string[], lineSec = 4, startSec = 2): LyricsResult {
  const lines: LyricLine[] = texts.map((text, i) => ({
    index: i, text, start: startSec + i * lineSec, end: startSec + (i + 1) * lineSec, words: [], groupId: -1, section: 'verse',
  }));
  const { groupIds, sections } = detectSections(lines);
  lines.forEach((l, i) => {
    l.groupId = groupIds[i];
    l.section = sections[i];
    l.words = splitLineIntoWords(l);
  });
  return { source: 'none', synced: true, wordSynced: false, instrumental: false, lines };
}

export function option(id: string, over: Partial<MotionOption['meta']> = {}): MotionOption {
  const all: SectionKind[] = ['intro', 'verse', 'chorus', 'bridge', 'outro'];
  return { id, meta: { bestFor: all, energy: [0, 1], isBig: false, ...over } };
}

export const VERSE_A = ['Cold light on an empty street', 'I count the hours in the dark', 'Every window keeps a secret', 'Nobody answers when I call'];
export const CHORUS = ['We are burning through the night', 'Hearts on fire, hold on tight', 'Let the thunder shake the sky', 'We are burning, you and I'];
export const VERSE_B = ['Rain is falling on the rooftops', 'Paper promises wash away', 'I keep running from the morning', 'Still your shadow wants to stay'];
export const VERSE_C = ['Silver rivers under bridges', 'Nothing ever stays the same', 'Voices echo down the hallway', 'Whisper softly out my name'];
export const SONG = [...VERSE_A, ...CHORUS, ...VERSE_B, ...CHORUS, ...VERSE_C, ...CHORUS];

/**
 * Word-synced test lyrics with explicit, gap-free word timings: every word lasts `wordSec`
 * (so nothing is held by accident) unless `durations` gives the token another length.
 * Lines are `lineSec` apart from `startSec`; '' = empty line.
 */
export function makeWordSynced(texts: string[], durations: Record<string, number> = {}, wordSec = 0.4, lineSec = 4, startSec = 2): LyricsResult {
  const lines: LyricLine[] = texts.map((text, i) => ({
    index: i, text, start: startSec + i * lineSec, end: startSec + (i + 1) * lineSec, words: [], groupId: -1, section: 'verse',
  }));
  const { groupIds, sections } = detectSections(lines);
  lines.forEach((l, i) => {
    l.groupId = groupIds[i];
    l.section = sections[i];
    let t = l.start;
    l.words = l.text.split(/\s+/).filter(Boolean).map((token) => {
      const dur = durations[token] ?? wordSec - 0.05;
      const w = { text: token, start: t, end: t + dur, syllables: 1, quantizeShiftMs: 0, held: false, syllableTimes: [{ text: token, start: t, end: t + dur }] };
      t += Math.max(wordSec, dur + 0.05);
      return w;
    });
  });
  return { source: 'none', synced: true, wordSynced: true, instrumental: false, lines };
}
