// Shared shapes between core, plan, director, layers and the debug panel.
// Extend, don't redefine.

/** Snapshot from the now-playing source (mediaremote-adapter via Rust). */
export interface NowPlayingInfo {
  title: string;
  artist: string;
  album: string;
  /** seconds */
  duration: number;
  /** seconds, position at `timestamp` */
  elapsed: number;
  /** performance.now()-based ms when `elapsed` was valid */
  timestamp: number;
  playing: boolean;
  playbackRate: number;
  /** data: URL or null */
  artworkDataUrl: string | null;
  bundleId?: string;
  /** Apple Music genre string as reported by the player ("Hip-Hop/Rap", "Alternative"…), null/absent when unknown */
  genre?: string | null;
}

export interface LyricWord {
  text: string;
  /** seconds, song time */
  start: number;
  end: number;
  syllables: number;
  /** ms the word was moved by beat/onset quantize (signed) */
  quantizeShiftMs: number;
  /** true for a held final word that took the remaining line time */
  held: boolean;
  /**
   * Stage 3b: sung syllable/fragment timings (song seconds) when the source has them
   * (LRCLIB lyricsfile fragments like "e" + "nough"), else absent. Melisma / held vowels
   * show up as few fragments with long durations.
   */
  syllableTimes?: { text: string; start: number; end: number }[];
  /**
   * true when `end` was not in the source but implied from the next word's start (LRCLIB
   * lyricsfiles that give only start_ms): the span may include a rest, so duration alone
   * is weak evidence of a held note (src/plan/vocal.ts).
   */
  endImplied?: boolean;
  /** start and end were measured from the song's own sound (src/core/align): never beat-quantized */
  measured?: boolean;
}

/**
 * Stage 3b: how a word is sung (CLAUDE.md "uzatma" etc.). Detected from timing, lyric text
 * and live audio; drives special text treatments and camera behaviour.
 *  - normal
 *  - held:     long sustained word/vowel ("looove", last word held over beats)
 *  - melisma:  one word sung over several pitches/fragments (many syllableTimes, long)
 *  - spelled:  letters sung one by one ("L-O-V-E", "R.E.S.P.E.C.T")
 *  - stutter:  repeated chopped word ("I-I-I", "go go go" as one rhythmic figure)
 *  - shout:    short, very loud accented word (onset + RMS peak, often ends a line)
 */
export type VocalStyle = 'normal' | 'held' | 'melisma' | 'spelled' | 'stutter' | 'shout';

export interface VocalInfo {
  style: VocalStyle;
  /** 0..1 how strongly (e.g. how long a hold is relative to the beat) */
  strength: number;
  /**
   * for spelled/stutter: the units to reveal one by one (letters or repeats), with song times;
   * for melisma: the sung fragments. A figure written as several words ("l o v e", "go go go")
   * has the same `units` on every word of the run.
   *  - charIndex: where the unit starts in THIS word's `text` (figure inside one word: "L-O-V-E", "I-I-I")
   *  - wordIndex: index into line.words of the word that IS the unit (figure over several words)
   */
  units?: { text: string; start: number; end: number; charIndex?: number; wordIndex?: number }[];
  /**
   * the vowel / letter range inside the word that is being stretched (held/melisma), if known:
   * character indices into the word's `text`, [start, end) — end exclusive ("love" → [1, 2])
   */
  stretchRange?: [number, number];
  /**
   * song time the treatment became known, when that was AFTER the word started (live
   * promotion of a normal word). The word was already on screen fully lit by then, so a held
   * fill must not dim it (CLAUDE.md, held fill without the bright → dim flash).
   */
  knownAt?: number;
}

export interface LyricLine {
  index: number;
  text: string;
  /** seconds */
  start: number;
  /** seconds (next line start or song end) */
  end: number;
  words: LyricWord[];
  /** id of the repeat group (lines with same normalised text share it) */
  groupId: number;
  section: SectionKind;
}

export type SectionKind = 'intro' | 'verse' | 'chorus' | 'bridge' | 'outro' | 'instrumental';

export interface LyricsResult {
  source: 'lrclib-get' | 'lrclib-search' | 'cache' | 'none';
  synced: boolean;
  /** true when LRCLIB supplied real per-word timings (lyricsfile) */
  wordSynced: boolean;
  instrumental: boolean;
  lines: LyricLine[];
  plainText?: string;
}

/** Per-frame audio features. All energies normalised 0..1 and smoothed (fast attack / slow release). */
export interface AudioFrame {
  time: number; // performance.now() ms
  rms: number;
  bass: number; // 20–150 Hz
  mid: number;
  treble: number;
  onset: boolean;
  onsetStrength: number;
  /** gain-invariant spectral measures of this frame (src/core/audio/timbre.ts); absent for silence / synthetic frames */
  timbre?: FrameTimbre | null;
}

/** Per-frame, level-independent spectrum measures feeding the song-energy estimate (src/core/audio/timbre.ts). */
export interface FrameTimbre {
  /** total power 40 Hz–12 kHz, dB (absolute; only its variation over time is meaningful) */
  levelDb: number;
  /** mean positive dB change per band against the previous spectrum (all bands) */
  rise: number;
  /** the same over the bands ≥ 2.5 kHz */
  riseHigh: number;
  /** a percussive high-band transient started in this frame (hats, snare, cymbal, clap) */
  hit: boolean;
  /** the same over the bands ≤ 200 Hz */
  riseLow: number;
  /** power ≥ 4 kHz relative to the total, dB (≤ 0) */
  brightDb: number;
  /** power ≤ 150 Hz relative to the total, dB (≤ 0) */
  bassDb: number;
  /** 0..1 share of the (log-spaced) bands within 30 dB of the loudest: how much of the spectrum is in use */
  fullness: number;
}

export interface BeatGrid {
  bpm: number | null;
  /** 0..1 */
  confidence: number;
  /** performance.now() ms of a reference beat; beats occur at phaseMs + k * 60000/bpm */
  phaseMs: number | null;
}

/** Live key estimate (chroma accumulated over the song, Krumhansl–Schmuckler profile correlation). */
export interface KeyEstimate {
  /** pitch class of the tonic, 0 = C … 11 = B; null until estimated */
  tonic: number | null;
  mode: 'major' | 'minor' | null;
  /** e.g. "A minor", null until estimated */
  name: string | null;
  /** 0..1: profile fit × margin over the best key of the other mode × amount of audio heard */
  confidence: number;
  /** seconds of audible audio accumulated so far */
  seconds: number;
}

// ---------------------------------------------------------------------------------------
// Stage 2: plan (PlanBuilder output) — built once per song, deterministic for a seed.

/** Direction a motion travels / comes from. Each entrance documents which ones it supports. */
export type MotionDirection = 'up' | 'down' | 'left' | 'right' | 'in' | 'out';

/**
 * Selection metadata every registered entrance / layout carries. PlanBuilder only sees this
 * (never the implementation), so `src/plan/` stays free of three.js.
 */
export interface MotionMeta {
  /** sections where this is at home; elsewhere its weight is reduced, not zero */
  bestFor: SectionKind[];
  /** [min, max] line intensity (0..1) where this fits; outside the range the weight falls off */
  energy: [number, number];
  /** "big move" (full spin, crash zoom, shatter…): limited by the per-section budget */
  isBig: boolean;
  /** base selection weight, default 1 */
  weight?: number;
  /** entrances only: usable for normal words, the hero word, or both (default 'any') */
  role?: 'word' | 'hero' | 'any';
  /** entrances only: directions the plan may pick from (default ['up']) */
  directions?: MotionDirection[];
  /**
   * layouts only (Stage 3b): camera modes this layout is built for. 'journey' layouts spread
   * words beyond the screen in 3D; 'track' layouts work with a camera framing single words.
   * Default ['static', 'track'].
   */
  cameraModes?: ('static' | 'track' | 'journey')[];
  /**
   * Stage 6: edit families this option belongs to (src/plan/styleKit.ts); selectors multiply
   * its weight by familyAffinity(plan.styleKit, families). Untagged = neutral.
   */
  families?: import('../plan/styleKit').StyleFamily[];
  /** Stage 6D, transitions only: timing (src/layers/text/transitions) */
  transition?: TransitionTiming;
  /** Stage 6D, transitions only: where in the song the transition belongs (PlanBuilder) */
  transitionUse?: TransitionUse;
}

/**
 * Stage 6D: when a transition is at home (docs "Geçiş hareketleri" table). PlanBuilder
 * multiplies its weight by the factors whose context holds; a factor of 0 rules it out there.
 */
export interface TransitionUse {
  /** 'block': only at a section-block change; 'within': only inside a block; 'any' */
  at: 'block' | 'within' | 'any';
  /** the out-line is a question ("Soru-cevap gibi satırlar") */
  question?: number;
  /** the two lines share their structure ("ben… sen…": same first word or word count) */
  repeat?: number;
  /** both lines are sung fast (rap) */
  fast?: number;
  /** the in-line opens a chorus block */
  chorusEntry?: number;
  /** the out-line closes a verse block */
  verseEnd?: number;
  /** one of the lines carries the "break" concept */
  breakConcept?: number;
  /** high-energy moment (in-line intensity ≥ 0.75) */
  drop?: number;
  /** multiplier when none of the listed contexts holds (default 1) */
  otherwise?: number;
}

/** Stage 6D: how a line-to-line transition is timed and when it may be used. */
export interface TransitionTiming {
  /** share of the window that runs before the in-line's first word appears (0..1) */
  lead: number;
  /** the transition brings the in-line's first words in (their own entrance is skipped) */
  ownsEntrance?: boolean;
  /** may also run when the screen breathes between the lines (the out-line has left on its own) */
  acrossBreath?: boolean;
  /** needs per-letter meshes on both lines */
  perGlyph?: boolean;
  /** trauma kick at the start (0..1, × line intensity) */
  kick?: number;
  /** world turn in degrees (±): the next line is set in the turned world */
  turnDeg?: number;
}

export interface MotionOption {
  id: string;
  meta: MotionMeta;
}

/** A chosen entrance with the parameters fixed at plan time. */
export interface MotionChoice {
  id: string;
  /** entrance length in beats (verse 0.5–1, chorus 0.25–0.5); the Director turns it into seconds */
  durationBeats: number;
  direction: MotionDirection;
}

export interface PlanLineFlags {
  /** line belongs to the last chorus block of the song (most intense version) */
  isLastChorus: boolean;
  /**
   * Static estimate: the pause before this line is longer than one beat at an assumed tempo
   * (the screen was empty). The Director recomputes breaths per frame with the live BPM.
   */
  breathBefore: boolean;
}

export interface PlanLine {
  /** index into plan.lyrics.lines */
  lineIndex: number;
  section: SectionKind;
  /** repeat group of the line text (LyricLine.groupId) */
  groupId: number;
  /** package 22: this line comes back in the song: n-th time (0-based) of `of`; it returns in the same form, a little bigger each time */
  recall?: { n: number; of: number };
  /** consecutive lines of one section form a block; index of that block in the song */
  blockIndex: number;
  /** 0-based occurrence of the chorus block this line is in, -1 outside choruses */
  chorusOccurrence: number;
  /** index into line.words of the hero word (static score), -1 when the line has no words */
  heroWordIndex: number;
  /** static hero score per word (without the live on-beat bonus) */
  heroScores: number[];
  /**
   * The line's one concept from the concept dictionary (fine id, e.g. 'star'), or null.
   * Stage 5: the highest-priority concept among the line's words, the hero's concept preferred
   * (src/plan/concepts.ts lineConcept); a question line without word concepts gets 'question'.
   */
  conceptId: string | null;
  /** Stage 5: index into line.words of the word carrying conceptId (−1 / absent = none) */
  conceptWordIndex?: number;
  layoutId: string;
  /** entrance of the normal words */
  entrance: MotionChoice;
  /** entrance of the hero word */
  heroEntrance: MotionChoice;
  /** 0..1 */
  intensity: number;
  /** palette slot: stays the same for every occurrence of a chorus ("familiar") */
  paletteKey: string;
  /** stable across the occurrences of a chorus line: seed for the layout's own randomness */
  layoutSeed: number;
  /** differs per line AND per chorus occurrence: seed for camera / transition variation ("but different") */
  variantSeed: number;
  flags: PlanLineFlags;
  /**
   * Stage 3b: how camera and text cooperate on this line.
   *  - static:  text composes itself on screen, camera only accents (Stage 3 behaviour)
   *  - track:   camera follows the sung word closely, then reveals the whole line at the end
   *  - journey: words are laid out in 3D space (bigger than the screen); camera flies word to word
   */
  cameraMode?: 'static' | 'track' | 'journey';
  /**
   * Stage 3b: static vocal style per word (same indices as line.words; null = normal), detected
   * at an assumed 120 BPM (src/plan/vocal.ts). For pre-building only — per frame use
   * DirectorWord.vocal, which is re-detected with the live tempo and refined with live audio.
   */
  vocals?: (VocalInfo | null)[];
  /**
   * Stage 6D: how the screen changes from the previous text line to this one (absent = the
   * plain exit → entrance cut). The Director overlaps the two lines for the transition window
   * (seek-safe, from song time); never across a breath unless `acrossBreath`.
   */
  transitionIn?: TransitionChoice;
  /**
   * Package 1B: this line is an occurrence of the song's hook and is set as its signature
   * composition (src/plan/signature.ts): `id` = the sig-* layout, `keyWords` = indices into
   * line.words of the title words set as the logotype (ascending, contiguous).
   */
  signature?: { id: string; keyWords: number[] };
  /**
   * Package 12A: this line is the title drop, set like the song's title card (`variant`: a
   * TITLE_CARDS id); keyWords = the title words as sung. Wins over `signature` for this line.
   */
  titleDrop?: { variant: string; keyWords: number[] };
  /**
   * Package 12A (accumulate-then-clear): the line belongs to a column of lines set down before a
   * chorus. `row` = its row once it is sung (null: the last one, it leaves normally); the column
   * stands until the first word of line `until` appears.
   */
  dock?: { row: number | null; until: number };
  /** package 12A (poster hold): beats the sung line stands perfectly still before it leaves */
  posterHold?: number;
}

/** Stage 6D: a chosen line-to-line transition with its parameters fixed at plan time. */
export interface TransitionChoice extends TransitionTiming {
  id: string;
  /** window length in beats (the Director clamps it to seconds) */
  durationBeats: number;
  direction: MotionDirection;
  /** counts against the section block's big-move budget */
  big: boolean;
  /** package 12A, match-cut: [word index in the line before, word index in this line] that is one object */
  match?: [number, number];
}

export interface Plan {
  seed: number;
  lyrics: LyricsResult;
  /**
   * Stage 6: the song's edit family (src/plan/styleKit.ts) — fonts, entrances, transitions,
   * layouts, camera moves, looks and scenes lean towards it so everything reads as one edit.
   */
  styleKit?: import('../plan/styleKit').StyleKit;
  /** one entry per lyrics line (same order / indices); empty when the lyrics are not synced */
  lines: PlanLine[];
  /**
   * Package 1B: the song's hook (repeat group carrying the title, else the most repeated chorus
   * line) and its signature composition id (null: switched off). Absent: no line comes back.
   */
  hook?: { groupId: number; reason: 'title' | 'chorus' | 'repeat'; lineIndices: number[]; signatureId: string | null; /** package 3: the song title when the hook carries it (reason 'title') */ title?: string };
  /** package 12A: full-frame word cards in the breath before `lineIndex` (layers/text/interCard.ts) */
  intertitles?: { lineIndex: number; text: string }[];
}

// ---------------------------------------------------------------------------------------
// Stage 2: what the Director hands to every layer each frame. Everything is derived from
// the song time, so seeking (also backwards) and pausing need no special handling in layers.

export interface EntranceTiming {
  id: string;
  durationBeats: number;
  /** durationBeats at the current tempo, clamped to something readable */
  durationSec: number;
  direction: MotionDirection;
  /** 0..1 */
  intensity: number;
}

export interface DirectorWord {
  /** index into line.words */
  index: number;
  text: string;
  isHero: boolean;
  /** song time (s) the entrance starts: word.start − WORD_LEAD_MS */
  appearTime: number;
  /** linear 0..1 progress of the entrance (entrances apply their own easing) */
  enterProgress: number;
  /** false before appearTime */
  visible: boolean;
  /** the word is being / has been sung */
  sung: boolean;
  /** linear 0..1 through the word while it is sung (for progress masks) */
  sungProgress: number;
  held: boolean;
  entrance: EntranceTiming;
  /** Stage 3b: vocal style of this word (absent = normal) */
  vocal?: VocalInfo;
  /** Stage 3b: 0..1 through the hold/melisma/spelling while it is being sung (linear) */
  vocalProgress?: number;
  /** Stage 3b: index of the unit (letter/repeat/syllable) currently sung, −1 before */
  unitIndex?: number;
}

export interface DirectorLine {
  lineIndex: number;
  line: LyricLine;
  plan: PlanLine;
  /** hero after the live on-beat bonus; fixed for the rest of the song once resolved */
  heroWordIndex: number;
  /** 'in' while words enter / hold, 'exit' while the line leaves */
  phase: 'in' | 'exit';
  /** linear 0..1 (0 until the exit begins); exits are the reversed entrance */
  exitProgress: number;
  words: DirectorWord[];
  /**
   * Stage 3b: camera mode in effect for this line right now: plan.cameraMode after the
   * Director's downgrade for the live camera style / big-move budget (journey → track).
   * Never upgraded, and never 'static' for a line planned as track / journey.
   */
  cameraMode?: 'static' | 'track' | 'journey';
  /**
   * Stage 6D: the line-to-line transition this line takes part in right now (absent outside a
   * transition window). The out-line keeps phase 'exit' with exitProgress = progress; the
   * transition (not the reversed entrance) takes it off screen.
   */
  transition?: DirectorTransition;
  /** the line's shot: size, place, cut or move (src/director/shots.ts) */
  shot?: import('../director/shots').Shot;
  /** Stage 6D: orientation of the world this line is set in, radians (world turns accumulate) */
  worldRoll?: number;
}

export interface DirectorTransition {
  id: string;
  role: 'out' | 'in';
  /** linear 0..1 through the window */
  progress: number;
  /** song seconds of the window */
  start: number;
  end: number;
  direction: MotionDirection;
  /** 0..1 (the in-line's intensity) */
  intensity: number;
  /** the in-line's variantSeed (same for both lines of the pair) */
  seed: number;
  /** the other line of the pair (−1: none — the out-line left before a breath) */
  partner: number;
  /** both lines are on screen during the window (false across a breath) */
  overlap: boolean;
  ownsEntrance: boolean;
}

export interface BeatState {
  /** live tempo, null until known */
  bpm: number | null;
  /** seconds per beat; falls back to 0.5 (120 BPM) when unknown */
  beatSec: number;
  confidence: number;
  /** true when bpm/phase come from the live grid (not the fallback) */
  locked: boolean;
  /** 0..1 position inside the current beat (0 = on the beat); 0 when not locked */
  phase: number;
  /** integer beat counter on the song timeline (changes on every beat); 0 when not locked */
  index: number;
  /** 1 on the beat, decays to 0 within the beat (exp); 0 when not locked */
  pulse: number;
}

export interface ShakeOffset {
  /** −1..1, already multiplied by trauma²; scale by the layer's max offset / angle */
  x: number;
  y: number;
  rot: number;
}

export interface BigMoveState {
  /** big moves the current section block still has */
  remaining: number;
  /** layer that currently owns the "one big thing at a time" slot, or null */
  owner: string | null;
  /** song time (s) until which no new big move may start */
  cooldownUntil: number;
}

/** Package 2: live musical events (build-up, drop, sudden silence) and the instrumental state. */
export interface MusicEventState {
  /** 0..1 tension of a build-up in progress (rising energy / riser / snare roll), 0 when none */
  build: number;
  /** song time (s) of the last detected drop / big entry, null if none yet (seek-safe: cleared on jumps) */
  dropAt: number | null;
  /** 0..1 strength of that drop (how big the jump in energy was) */
  dropStrength: number;
  /** 0..1 a sudden silence / near-silence right now (pre-drop gap, stop), 0 normally */
  silence: number;
  /** song time (s) the current silence began, null when not silent */
  silenceAt: number | null;
  /**
   * an instrumental stretch with no lyric line on screen and none due soon: from the plan
   * (line gaps ≥ INSTRUMENTAL_MIN_SEC or 'instrumental' sections) — known ahead, not live
   */
  instrumental: {
    start: number; end: number; progress: number;
    /** where the stretch sits: before the first line, between two lines, after the last (optional) */
    kind?: 'intro' | 'gap' | 'outro';
  } | null;
  /** song time (s) the build in progress began to register (optional; null / absent when none) */
  buildSince?: number | null;
  /** how the Director answered the last drop with the camera (debug / log; optional) */
  dropReaction?: 'crash' | 'punch' | 'none';
  /**
   * Package 3: the song's payoff moment in progress (hook word of a chorus, chorus entry, drop) —
   * planned from the lyrics (src/plan/payoff.ts), sized by the live audio (src/director/payoff.ts).
   * Absent / null: nothing. Every layer reads the same state so the hit lands together.
   */
  payoff?: PayoffState | null;
}

/** Package 3: see MusicEventState.payoff. Envelope helpers: src/plan/payoff.ts (payoffHold / payoffImpact / payoffGlow). */
export interface PayoffState {
  /**
   * anticipate: the bar(s) before a confident candidate — hold back (contrast by subtraction);
   * hit: from the word's onset for about two beats; afterglow: the rest of the block.
   */
  phase: 'anticipate' | 'hit' | 'afterglow';
  /** 0..1 size (prior × trust × what the song has shown, corrected by the live lift) */
  strength: number;
  /** song time (s) of the hit (anticipate: when it is expected) */
  at: number;
  /** line / word the hit lands on (−1 for a pure drop in an instrumental) */
  lineIndex: number;
  wordIndex: number;
  source: 'hook' | 'chorus' | 'entry' | 'drop';
  /** 0..1 inside the phase: anticipate ramps 0 → 1 into the hit, hit falls 1 → 0, afterglow is 1 and fades out at its end */
  env: number;
  /** song time the phase sequence began (anticipation start, or the hit) and when the afterglow ends */
  from: number;
  until: number;
  /** words of the line that take the text treatment (the title words) */
  keyWords?: number[];
  /** how the live side judged it (debug / log): pending | fired | modest | prior | forced | aborted */
  verdict?: string;
  /** how the Director answered the hit with the camera (debug / log) */
  reaction?: 'crash' | 'punch' | 'none';
}

export interface DirectorFrame {
  /** song time in seconds (LRC offset applied) */
  time: number;
  /** song seconds since the previous frame; 0 while paused, large/negative after a seek */
  dt: number;
  playing: boolean;
  /** true when dt was not a normal step (seek / track change): layers should snap, not tween */
  jumped: boolean;
  beat: BeatState;
  audio: AudioFrame | null;
  /** package 22: what each instrument is doing (src/core/audio/parts.ts): kick → background, snare → cuts, voice → type */
  parts?: import('./audio/parts').InstrumentParts;
  /** section of the line on screen (or of the next line during a breath); null without a plan */
  section: SectionKind | null;
  /** index of the line being shown ('in' phase), −1 during breaths */
  activeLineIndex: number;
  /**
   * Lines on screen, oldest first: 0 or 1 entries, 2 only inside a line-to-line transition
   * window (Stage 6D: the out-line first, then the in-line — see DirectorLine.transition).
   */
  lines: DirectorLine[];
  /** next line that will appear (so layers can pre-build meshes), null at the end */
  upcoming: { lineIndex: number; heroWordIndex: number; /** Stage 6D: the world it will be set in */ worldRoll?: number } | null;
  /** "nefes anı": nothing on screen, only background and camera drift */
  breath: boolean;
  /** 0..1, decays; amplitude of anything driven by it = trauma² */
  trauma: number;
  shake: ShakeOffset;
  /** 0..1 white flash (hero hit), decays in ~120 ms */
  flash: number;
  bigMove: BigMoveState;
  /** Stage 3: camera moves the Director scheduled for now (0..n, usually ≤2: one continuous + one accent) */
  camera: CameraCueState[];
  /** Stage 3: song identity (null until enough is known; refines during the first ~10 s) */
  mood: SongMood | null;
  /**
   * Stage 6D: how far the world is turned now, radians (sum of the world turns so far, the one
   * in progress eased). The camera rolls by it; lines are set in their own `worldRoll`, so a
   * line reads level once the turn that brought it is complete. 0 / absent without world turns.
   */
  worldRoll?: number;
  /** Stage 6D: 0..1 progress of a world turn in progress (absent otherwise) */
  worldTurn?: number;
  /**
   * Package 2: musical events heard live (audio/musicEvents.ts → Director). Absent until the
   * Director fills it; consumers must treat absent as "nothing happening".
   */
  music?: MusicEventState;
  // ---- Package 11C: director moments (src/director/moments.ts). All optional: absent = nothing.
  /**
   * The real song time, seconds. `time` is the PICTURE clock: the same value except inside a
   * freeze-frame (sudden silence: the picture slows to a stop and holds, `time` stands still,
   * `dt` is 0; when the music returns it catches up within ~0.12 s). Every layer that derives
   * its picture from `time` / `dt` freezes by itself; use `songTime` only for things that must
   * follow the music itself. Absent = `time`.
   */
  songTime?: number;
  /**
   * 0..1: how frozen the picture is (1 = holding still). For layers that animate on the wall
   * clock (Lottie emoji, boil at a wall-clock fps): hold your frame while this is ≥ 0.5. Film
   * grain keeps flowing on purpose.
   */
  frozen?: number;
  /**
   * 0..1: the whole picture is dark (blackout beat at a section boundary — a hard cut to black
   * for 1–2 beats, reopened in one cut on the new section's first word; or, in the `still`
   * camera language, the fall to black of a long breath). PostFX draws it (everything under the
   * film grain); layers need do nothing, but must not START anything that should be seen while
   * this is ≥ 0.5 (decor, emblem, cover moments), and the reopen is a cut — nothing fades in after it.
   */
  blackout?: number;
  blackoutKind?: 'beat' | 'breath';
  /** the single-light section in progress (null / absent: none) */
  light?: FrameLight | null;
  /** the title drop in progress: the song's name is sung for the first time (null / absent: none) */
  titleDrop?: FrameTitleDrop | null;
  /** package 12A: lines set down in the column before a chorus and still standing (PlanLine.dock) */
  docked?: { lineIndex: number; heroWordIndex: number; row: number; since: number; flown: boolean }[];
  /** the camera language in effect ('ballad' | 'groove' | 'bounce' | 'hype' | 'heavy' | 'still' | 'oner') */
  cameraLanguage?: string;
}

/**
 * Package 11C — C2 "single light": for one section (the break) the scene is all but black and
 * one pool of light sits on the word being sung, travelling slowly from word to word. PostFX
 * draws the pool over the whole frame (backdrop, lyric, decor alike) from the word boxes of the
 * focus registry, so no layer has to darken itself. What the layers should do:
 *  - text: lines of this section use the `searchlight` entrance where available (the word may add
 *    its own glow through Pose.light); unsung words may simply stay in place — they sit in the dark;
 *  - decor / emblem / cover: nothing big, nothing outside the lyric's box, while amount ≥ 0.5;
 *  - background: no reaction needed (optional: calm its audio response).
 */
export interface FrameLight {
  /** 0..1: how far the light has taken over (eased in at the section's start, out at its end) */
  amount: number;
  /** what everything outside the pool falls to, 0..1 */
  ambient: number;
  /** the word(s) the light is on (a phrase chunk on fast lines); null: between lines — the light is out */
  target: { lineIndex: number; wordIndex: number; toWordIndex?: number } | null;
  /** where the light came from (null: it comes on at the target) */
  from: { lineIndex: number; wordIndex: number; toWordIndex?: number } | null;
  /** song time the light started towards `target` (or went out), and how long the move takes */
  since: number;
  travelSec: number;
  blockIndex: number;
}

/**
 * Package 11C — C4 "title drop": the line in which the song's name is sung for the first time.
 * Happens once per song. The Director holds the camera still for the line (no punches, no line
 * moves; a payoff hit on it still lands). The text layer should set this line like the title
 * card (the card's type system and composition; `wordIndex..toWordIndex` are the title words),
 * decor should keep away from the line.
 */
export interface FrameTitleDrop {
  lineIndex: number;
  /** first / last title word (indices into the line's words) */
  wordIndex: number;
  toWordIndex: number;
  /** song time the first title word is sung */
  at: number;
  /** the line's time on screen, and 0..1 progress through it */
  start: number;
  end: number;
  progress: number;
}

// ---------------------------------------------------------------------------------------
// Stage 3: song identity + camera cues

/**
 * What the song "is", derived without any LLM from: now-playing genre, live BPM/energy,
 * live key mode (major/minor), lyric word valence and concept motifs. Drives look, scene
 * and camera-language choices so each song feels edited for itself.
 */
export interface SongMood {
  /** 0..1 overall energy (live RMS/onset density, smoothed over the song so far) */
  energy: number;
  /** -1 (dark/sad) .. +1 (bright/happy): key mode + lyric valence */
  valence: number;
  /** bpm (null until known) */
  tempo: number | null;
  /** 'major' | 'minor' | null until estimated */
  mode: 'major' | 'minor' | null;
  /** normalised genre tags, e.g. ['rock','alternative'] (from Apple Music genre + heuristics) */
  genres: string[];
  /** dominant lyric concept ids (song "motifs"), most frequent first */
  motifs: string[];
  /** 0..1 how settled the estimate is (look/scene switches only once this is high, then lock) */
  confidence: number;
  /** true once confidence reached the lock threshold: `mode` and `genres` no longer change for this song */
  locked?: boolean;
  /** live key name ("A minor"), informational (debug panel) */
  key?: string | null;
}

export type CameraMoveId =
  | 'handheld'      // always-on low-amplitude noise drift
  | 'zoom-punch'    // 3–8 % in and back on a kick/beat
  | 'push-in'       // imperceptibly slow approach over a line
  | 'pull-back'     // pull out at line end / breath
  | 'crash-zoom'    // big: very fast hard zoom (drop, hero)
  | 'whip-pan'      // big-ish: fast lateral whip with motion blur into the next line
  | 'roll'          // 10–20° roll and settle (chorus transitions)
  // Stage 3b — camera/text cooperation (cue.focus says what to frame)
  | 'track'         // continuous: follow the focused word with a springy lag (lead-in, settle)
  | 'fly-to'        // journey: travel to the next word in 3D (speed-ramped, slight bank)
  | 'reveal'        // pull out (with a little rotation) to show the whole line at line end
  | 'hold-push'     // during a held/melisma word: slow dolly in (+ optional dolly-zoom), release at end
  | 'hold-orbit'    // during a long hold: slow orbit around the word
  | 'letter-snap'   // spelled word: snap-frame each letter on its unit time
  | (string & {});

export interface CameraCueState {
  id: CameraMoveId;
  /** song seconds the cue started / its duration */
  start: number;
  duration: number;
  /** 0..1 linear progress (moves ease it themselves) */
  progress: number;
  /** 0..1 */
  intensity: number;
  /** +1/-1 or a direction hint the move may use */
  sign: number;
  seed: number;
  /** true if this cue holds the big-move budget (text must not do a big move meanwhile) */
  big: boolean;
  /** why the scheduler placed it (debug / optional styling), e.g. 'anticipation', 'breath', 'hero', 'line-change', 'beat' */
  reason?: string;
  /**
   * Stage 3b: what the camera should frame. The camera layer resolves this to world space
   * through the text layer's published word bounds (src/layers/shared/focus.ts).
   *  - word:   frame one word tightly (track the sung word)
   *  - letter: frame one letter of a word (spelled words)
   *  - line:   frame the whole line (reveal / pull-out)
   */
  focus?: {
    mode: 'word' | 'letter' | 'line';
    lineIndex: number;
    /** word to frame; for mode 'line' the line's hero word (a hint for where to centre / pivot) */
    wordIndex: number;
    /** mode 'letter': character index into the word's text */
    letterIndex?: number;
    /**
     * mode 'word': frame words wordIndex..toWordIndex (inclusive) together — a phrase chunk of a
     * fast-sung passage (src/plan/phrases.ts). Absent = the single word.
     */
    toWordIndex?: number;
    /** song time (s) the cue switched to this target ('track': changes per word, the cue itself is continuous) */
    since?: number;
    /** the target before this one (−1 = none / the whole line): where a 'track' spring or a 'fly-to' comes from */
    prevWordIndex?: number;
  };
  /**
   * Stage 3b, 'reveal' only: the pull-out includes a roll of this many degrees (90 or 180,
   * direction = `sign`). Only on reveals that hold the big-move budget (`big: true`); absent = no roll.
   */
  rollDeg?: number;
}
