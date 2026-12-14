// LRC parser: supports multiple time tags per line, [offset:±ms], metadata tags,
// and enhanced-LRC word tags (<mm:ss.xx>) which are stripped from text.

export interface RawLrcLine {
  /** seconds, offset already applied */
  time: number;
  text: string;
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_TAG = /^\[([a-z#]+):(.*)\]\s*$/i;
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

function toSeconds(m: string, s: string, frac?: string): number {
  let f = 0;
  if (frac) f = parseInt(frac, 10) / Math.pow(10, frac.length);
  return parseInt(m, 10) * 60 + parseInt(s, 10) + f;
}

export function parseLrc(src: string): RawLrcLine[] {
  let offsetSec = 0;
  const out: RawLrcLine[] = [];
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const meta = line.match(META_TAG);
    if (meta && !/^\d/.test(meta[1])) {
      // LRC spec: positive offset = lyrics appear sooner
      if (meta[1].toLowerCase() === 'offset') offsetSec = (parseInt(meta[2], 10) || 0) / 1000;
      continue;
    }
    const times: number[] = [];
    TIME_TAG.lastIndex = 0;
    let m: RegExpExecArray | null;
    let lastIdx = 0;
    while ((m = TIME_TAG.exec(line)) && m.index === lastIdx) {
      times.push(toSeconds(m[1], m[2], m[3]));
      lastIdx = TIME_TAG.lastIndex;
    }
    if (!times.length) continue;
    const text = line.slice(lastIdx).replace(WORD_TAG, '').replace(/\s+/g, ' ').trim();
    for (const t of times) out.push({ time: Math.max(0, t - offsetSec), text });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}
