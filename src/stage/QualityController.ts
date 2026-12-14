// Runs the quality governor (./quality.ts) on the real frame intervals and applies the level it
// wants at a quiet moment of the song: a breath (no lyric on screen), a section change, a seek —
// or after applyDelaySec when no such moment comes. The settings land in ./qualityState.ts.
import type { DirectorFrame } from '../core/types';
import { GOVERNOR, LADDER, applyDelaySec, createGovernor, describeGovernor, parseQualityMode, pause, reportCost, settingsAt, step, type GovernorState } from './quality';
import { liveQuality } from './qualityState';

const PROBE_FRAMES = 5;

export class QualityController {
  readonly state: GovernorState;
  private last = 0;
  private wantedSince = 0;
  private section: string | null = null;
  /** cost probe in progress: synchronous frame costs collected so far (the first one is dropped) */
  private samples: number[] | null = null;

  constructor(mode: string | null | undefined) {
    this.state = createGovernor(parseQualityMode(mode));
    liveQuality.level = this.state.level;
    liveQuality.settings = settingsAt(this.state.level);
    liveQuality.version++;
  }

  /** package 9: an outside floor on the ladder index (desktop wallpaper mostly covered); null = none */
  private cap: number | null = null;
  private capChanged = false;

  /**
   * The level in force is at least `level` (a ladder index; higher = cheaper) while set, applied
   * at the next frame without waiting for a quiet moment; the governor rests meanwhile. null lifts it.
   */
  setCap(level: number | null): void {
    if (level === this.cap) return;
    this.cap = level;
    this.capChanged = true;
    this.samples = null;
    pause(this.state, 1500);
  }

  /** package 10: exactly this ladder level while set (the offline clip render: 0 = full quality); null lifts it */
  private held: number | null = null;

  hold(level: number | null): void {
    if (level === this.held) return;
    this.held = level;
    this.capChanged = true;
    this.samples = null;
    pause(this.state, 1500);
  }

  /** Song change, plan change, resize: the frames that follow hitch for reasons quality cannot fix. */
  pause(ms: number): void {
    pause(this.state, ms);
  }

  /**
   * True while the governor waits for a cost probe: the Stage then forces the GPU to finish
   * this frame and reports how long the whole frame took (probeSample). A handful of frames,
   * only when the governor has a question — never in steady state.
   */
  get probing(): boolean {
    return this.cap === null && this.held === null && this.state.probe !== null;
  }

  /** One synchronous frame cost (ms) of a probe. */
  probeSample(costMs: number): void {
    if (!this.state.probe) { this.samples = null; return; }
    (this.samples ??= []).push(costMs);
    // the first sample also pays for the frames still queued on the GPU
    if (this.samples.length < PROBE_FRAMES + 1) return;
    const sorted = this.samples.slice(1).sort((a, b) => a - b);
    this.samples = null;
    reportCost(this.state, sorted[Math.floor(sorted.length / 2)]);
  }

  /** Once per frame, before drawing. Returns true when the settings in force just changed. */
  frame(now: number, frame: DirectorFrame): boolean {
    const s = this.state;
    const hidden = typeof document !== 'undefined' && document.hidden;
    // capped from outside (throttled wallpaper): its slow frames are not load
    if (this.last && !hidden && this.cap === null && this.held === null) step(s, now - this.last);
    this.last = now;
    if (frame.jumped) pause(s, 1500);
    if (!s.probe) this.samples = null;
    const sectionChanged = frame.section !== this.section;
    this.section = frame.section ?? null;
    const want = this.held !== null ? this.held : this.cap === null ? s.level : Math.max(s.level, Math.min(LADDER.length - 1, this.cap));
    const capChanged = this.capChanged;
    this.capChanged = false;
    if (want === liveQuality.level) { this.wantedSince = 0; return false; }
    if (!this.wantedSince) this.wantedSince = now;
    const quiet = frame.lines.length === 0 || sectionChanged || frame.jumped || capChanged || this.cap !== null || this.held !== null;
    if (!quiet && now - this.wantedSince < applyDelaySec(liveQuality.level, want) * 1000) return false;
    liveQuality.level = want;
    liveQuality.settings = settingsAt(want);
    liveQuality.version++;
    this.wantedSince = 0;
    // the change reallocates buffers: its own hitch is not load
    pause(s, GOVERNOR.settleSec * 1000);
    return true;
  }

  describe(): string {
    return describeGovernor(this.state, liveQuality.level);
  }
}
