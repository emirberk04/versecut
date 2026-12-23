// Demo source for developing the visuals without Apple Music / Tauri:
//   pnpm dev  →  http://localhost:5173/?demo
// A synthetic track (made-up lyrics, 120 BPM grid, fake clock) is fed through the normal
// pipeline: PlanBuilder → Director → layers. Keys: Space = play / pause, ← / → = seek ∓5 s,
// R = restart. Works in the Tauri window too (append ?demo to the dev URL).
//
// Stage 3b: a "vocal showcase" block right after the first verse (≈ 0:18–0:42) has hand-timed
// words with syllable fragments (LyricWord.syllableTimes, like LRCLIB lyricsfile fragments), so
// the vocal detector and the vocal text / camera treatments have something to chew on:
//   held "love" (lo+o+ove over ~2.5 beats) · melisma "night" (5 fragments) · spelled "L-O-V-E"
//   · stutter "I-I-I" · shouted "STOP!" · a fast rap line (≈ 0:38, phrase-framed camera). The demo is therefore word-synced (wordSynced: true;
//   the other lines keep their syllable split). Inspect with &cammode= / &vocal= (overrides.ts).
//
// Stage 5: a "decor showcase" block after the second verse (≈ 1:20–1:44): money, butterflies,
// tears / diamonds, stars, ghosts, a question — concept effects of the decor layer (&decor= forces a kind).
//
// Package 2A: a 5-bar instrumental stretch after the second chorus (≈ 1:52–2:04; the bridge and the
// last chorus come 8 s later than before: last hook ≈ 146 s) for the instrumental moments (&instr=).
//
// Package 2B: a scripted build-up → one-beat silence → drop into the SECOND chorus (≈ 1:46): the
// build runs over the last two decor lines (4 bars), the gap is the last beat before the chorus,
// the drop lands on its first word. The demo has no audio, so DemoSource.music(t) stands in for
// the live detector (pure in song time: seeking works). `&music=build|silence|drop|all` forces a
// repeating event instead (src/director/musicState.ts).
import { buildLines } from '../core/lyrics/LyricsService';
import { splitLineIntoWords } from '../core/timing/wordTiming';
import type { BeatGrid, LyricLine, LyricWord, LyricsResult, NowPlayingInfo } from '../core/types';
import { scriptedMusicAt, type MusicScriptEvent, type SongMusicEvents } from '../director/musicState';

const BPM = 120;
const BAR = (60 / BPM) * 4;

// Original placeholder text (not from any real song). One line per 2 bars; '' = pause.
const VERSE_1 = ['Cold light on an empty street', 'I count the hours in the dark', 'Every window keeps a secret', 'Nobody answers when I call'];
const CHORUS = ['We are burning through the night', 'Hearts on fire, hold on tight', 'Let the thunder shake the sky', 'We are burning, you and I'];
const VERSE_2 = ['Rain is falling on the rooftops', 'Paper promises wash away', 'I keep running from the morning', 'Still your shadow wants to stay'];
const BRIDGE = ['Slow down', 'Breathe in the silence', 'Everything is brighter now'];
/** Stage 5: concept-rich lines (after the second verse) so the decor layer has emojis, drawings and followers to show */
const DECOR = ['Money raining on the boulevard', 'Butterflies are dancing in my head', 'Tears like diamonds on the floor', 'Every star is out tonight', 'Ghosts are waiting by the phone', 'Will you remember me?'];
const VOCAL = ['Hold me in your love', 'Sing it to the night', 'L-O-V-E is all I know', 'I-I-I cannot let go', 'Now you better STOP!', 'Run it back I got a lot to say, no time to wait around'];

const BEAT = 60 / BPM;
type Frag = [text: string, startBeat: number, endBeat: number];
/** hand timing of the showcase lines: word → [startBeat, endBeat, fragments?] relative to the line start */
const VOCAL_TIMING: Record<string, [string, number, number, Frag[]?][]> = {
  'Hold me in your love': [
    ['Hold', 0, 0.8], ['me', 1, 1.5], ['in', 2, 2.4], ['your', 2.5, 3],
    ['love', 3, 5.5, [['lo', 3, 3.4], ['o', 3.4, 4.8], ['ove', 4.8, 5.5]]],
  ],
  'Sing it to the night': [
    ['Sing', 0, 0.8], ['it', 1, 1.4], ['to', 1.5, 1.9], ['the', 2, 2.4],
    ['night', 3, 7, [['ni', 3, 3.8], ['i', 3.8, 4.6], ['i', 4.6, 5.4], ['i', 5.4, 6.2], ['ight', 6.2, 7]]],
  ],
  'L-O-V-E is all I know': [
    ['L-O-V-E', 0, 4, [['L-', 0, 1], ['O-', 1, 2], ['V-', 2, 3], ['E', 3, 4]]],
    ['is', 4, 4.5], ['all', 5, 5.6], ['I', 6, 6.4], ['know', 6.5, 7.6],
  ],
  'I-I-I cannot let go': [
    ['I-I-I', 0, 1.5, [['I-', 0, 0.5], ['I-', 0.5, 1], ['I', 1, 1.5]]],
    ['cannot', 2, 3], ['let', 3, 3.5], ['go', 4, 6],
  ],
  'Now you better STOP!': [
    ['Now', 0, 0.6], ['you', 1, 1.4], ['better', 1.5, 2.5], ['STOP!', 3, 3.7],
  ],
  // fast-sung (rap) line: 16th / 8th notes — the camera frames phrases, not words
  'Run it back I got a lot to say, no time to wait around': [
    ['Run', 0, 0.25], ['it', 0.25, 0.5], ['back', 0.5, 1], ['I', 1.5, 1.75], ['got', 1.75, 2], ['a', 2, 2.25],
    ['lot', 2.25, 2.5], ['to', 2.5, 2.75], ['say,', 2.75, 3.5], ['no', 4, 4.25], ['time', 4.25, 4.5],
    ['to', 4.5, 4.75], ['wait', 4.75, 5], ['around', 5, 6.5],
  ],
};

function vocalWords(line: LyricLine): LyricWord[] | null {
  const spec = VOCAL_TIMING[line.text];
  if (!spec) return null;
  const at = (b: number) => line.start + b * BEAT;
  return spec.map(([text, a, b, frags], i) => ({
    text, start: at(a), end: at(b), syllables: frags?.length ?? 1, quantizeShiftMs: 0,
    held: i === spec.length - 1 && b - a >= 2,
    ...(frags ? { syllableTimes: frags.map(([t, fa, fb]) => ({ text: t, start: at(fa), end: at(fb) })) } : {}),
  }));
}

function lrc(): { text: string; duration: number } {
  const out: string[] = [];
  let t = BAR * 2; // two bars of intro (package 1B: room for the opening title card)
  const stamp = (s: number) => {
    const m = Math.floor(s / 60);
    return `[${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}]`;
  };
  const block = (lines: string[], bars = 2) => {
    for (const l of lines) { out.push(`${stamp(t)}${l}`); t += BAR * bars; }
  };
  const pause = (bars: number) => { out.push(stamp(t)); t += BAR * bars; };
  block(VERSE_1); pause(1); block(VOCAL); block(CHORUS); pause(2);
  // package 2A: an instrumental stretch (5 bars) after the second chorus — a designed moment plays there
  block(VERSE_2); block(DECOR); block(CHORUS); pause(5);
  block(BRIDGE); pause(1);
  block(CHORUS); pause(3); // outro: room for the end title card (package 1B)
  return { text: out.join('\n'), duration: t };
}

export interface DemoSource {
  readonly info: NowPlayingInfo;
  readonly lyrics: LyricsResult;
  /** synthetic beat grid on the performance.now() timeline (like AudioEngine.getBeatGrid()) */
  grid(): BeatGrid;
  /** package 2B: the scripted musical events at a song time (build → gap → drop into the second chorus) */
  music(songTime: number): SongMusicEvents;
  /** jump to a song time (seconds), optionally pausing there (console / screenshots: __vis.demo.seek(84, false)) */
  seek(sec: number, playing?: boolean): void;
  /** the clock's length: a real record played on it (__vis.song) may be longer than the demo song */
  setDuration(sec: number): void;
}

export function isDemoMode(): boolean {
  try { return new URLSearchParams(location.search).has('demo'); } catch { return false; }
}

/**
 * Stage 4: a small generated "album cover" so the demo exercises the artwork palette path
 * (night-blue field, a warm sun, a magenta haze). `?demo&palette=fallback` ignores it.
 */
function demoArtwork(): string | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    if (!g) return null;
    const sky = g.createLinearGradient(0, 0, 0, 128);
    sky.addColorStop(0, '#0b1a3a');
    sky.addColorStop(1, '#1d4f6e');
    g.fillStyle = sky;
    g.fillRect(0, 0, 128, 128);
    const haze = g.createRadialGradient(30, 100, 4, 30, 100, 60);
    haze.addColorStop(0, 'rgba(190, 50, 120, 0.85)');
    haze.addColorStop(1, 'rgba(190, 50, 120, 0)');
    g.fillStyle = haze;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ff8a2a';
    g.beginPath();
    g.arc(86, 54, 20, 0, Math.PI * 2);
    g.fill();
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function createDemoSource(): DemoSource {
  const { text, duration: demoSec } = lrc();
  let duration = demoSec;
  const lines = buildLines(text, duration);
  for (const l of lines) l.words = vocalWords(l) ?? splitLineIntoWords(l);
  // word-synced so main keeps these words (and their syllableTimes) instead of re-splitting
  const lyrics: LyricsResult = { source: 'none', synced: true, wordSynced: true, instrumental: false, lines };
  let info: NowPlayingInfo = {
    title: 'Demo Song', artist: 'Demo', album: 'Stage 2', duration, elapsed: 0,
    timestamp: performance.now(), playing: true, playbackRate: 1, artworkDataUrl: demoArtwork(), bundleId: 'demo',
  };
  const position = () => {
    const p = info.elapsed + (info.playing ? (performance.now() - info.timestamp) / 1000 : 0);
    return ((p % duration) + duration) % duration;
  };
  const set = (elapsed: number, playing = info.playing) => {
    info = { ...info, elapsed: Math.max(0, Math.min(duration - 0.01, elapsed)), timestamp: performance.now(), playing };
  };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
    if (e.key === ' ') { set(position(), !info.playing); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') set(position() - 5);
    else if (e.key === 'ArrowRight') set(position() + 5);
    else if (e.key === 'r' || e.key === 'R') set(0, true);
  });
  // package 2B: build over the 4 bars before the second chorus, one beat of silence, drop on its first word
  const chorusStarts = lines.filter((l) => l.text === CHORUS[0]).map((l) => l.words[0]?.start ?? l.start);
  const script: MusicScriptEvent[] = chorusStarts.length > 1
    ? [{ buildStart: chorusStarts[1] - 4 * BAR, silenceStart: chorusStarts[1] - BEAT, dropAt: chorusStarts[1], strength: 0.9 }]
    : [];
  return {
    music: (songTime) => scriptedMusicAt(script, songTime),
    get info() {
      // loop
      if (info.playing && info.elapsed + (performance.now() - info.timestamp) / 1000 >= duration) set(0);
      return info;
    },
    lyrics,
    seek: (sec, playing) => set(sec, playing ?? info.playing),
    setDuration: (sec) => { duration = sec; info = { ...info, duration: sec }; },
    grid() {
      // the beat that falls on song time 0, expressed on the performance.now() timeline
      return { bpm: BPM, confidence: 1, phaseMs: info.playing ? info.timestamp - info.elapsed * 1000 : performance.now() - info.elapsed * 1000 };
    },
  };
}
