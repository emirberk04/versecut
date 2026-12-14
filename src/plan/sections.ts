// Section detection from lyrics alone (CLAUDE.md §2.3): repeated line groups = chorus.

import type { SectionKind } from '../core/types';

export function normalizeLine(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\([^)]*\)/g, ' ') // ad-libs in parentheses
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SectionInput {
  text: string;
  start: number;
  end: number;
}

export interface SectionResult {
  groupIds: number[];
  sections: SectionKind[];
}

/** Gap (s) between lines that splits blocks. */
const BLOCK_GAP = 4;
/** Minimum consecutive repeated lines to call a block a chorus. */
const MIN_CHORUS_RUN = 2;

export function detectSections(lines: SectionInput[]): SectionResult {
  const norm = lines.map((l) => normalizeLine(l.text));
  const ids = new Map<string, number>();
  const counts = new Map<string, number>();
  const groupIds = norm.map((n) => {
    if (!n) return -1;
    counts.set(n, (counts.get(n) ?? 0) + 1);
    if (!ids.has(n)) ids.set(n, ids.size);
    return ids.get(n)!;
  });

  // A line is "repeated" if its text appears ≥2 times. Chorus lines are
  // repeated lines that sit inside a run of ≥MIN_CHORUS_RUN repeated lines
  // and whose run as a sequence occurs ≥2 times (or a single line that repeats ≥3 times — a hook).
  const repeated = norm.map((n) => !!n && (counts.get(n) ?? 0) >= 2);
  const isChorus = new Array(lines.length).fill(false);

  let i = 0;
  while (i < lines.length) {
    if (!repeated[i]) { i++; continue; }
    let j = i;
    while (j + 1 < lines.length && repeated[j + 1]) j++;
    const runLen = j - i + 1;
    if (runLen >= MIN_CHORUS_RUN) {
      // check the run's first two lines appear as a sequence elsewhere
      const a = groupIds[i], b = groupIds[i + 1];
      let seqCount = 0;
      for (let k = 0; k + 1 < lines.length; k++) if (groupIds[k] === a && groupIds[k + 1] === b) seqCount++;
      if (seqCount >= 2) for (let k = i; k <= j; k++) isChorus[k] = true;
    } else if ((counts.get(norm[i]) ?? 0) >= 3) {
      isChorus[i] = true;
    }
    i = j + 1;
  }

  const sections: SectionKind[] = lines.map((l, k) => {
    if (!norm[k]) return 'instrumental';
    if (isChorus[k]) return 'chorus';
    void l;
    return 'verse';
  });

  // Intro/outro: non-chorus block before first text block gap / after last chorus.
  const firstChorus = isChorus.indexOf(true);
  const lastChorus = isChorus.lastIndexOf(true);
  if (firstChorus > 0) {
    // lines before a big gap at the very start count as intro only if separated by a gap
    for (let k = 0; k < firstChorus; k++) {
      if (k + 1 < lines.length && lines[k + 1].start - lines[k].end > BLOCK_GAP) {
        for (let q = 0; q <= k; q++) if (sections[q] === 'verse') sections[q] = 'intro';
        break;
      }
    }
  }
  if (lastChorus >= 0 && lastChorus < lines.length - 1) {
    // non-chorus lines after the last chorus that don't form a long block = outro
    const tail = lines.length - 1 - lastChorus;
    if (tail <= 4) for (let k = lastChorus + 1; k < lines.length; k++) if (sections[k] === 'verse') sections[k] = 'outro';
  }

  // Bridge: a verse block between two choruses that comes after the 2nd chorus and whose lines never repeat.
  let chorusBlocks = 0;
  for (let k = 0; k < lines.length; k++) {
    if (isChorus[k] && (k === 0 || !isChorus[k - 1])) chorusBlocks++;
    if (chorusBlocks >= 2 && sections[k] === 'verse' && !repeated[k] && k < lastChorus) sections[k] = 'bridge';
  }

  return { groupIds, sections };
}
