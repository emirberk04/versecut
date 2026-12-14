// Song test log — the "10-song test" (CLAUDE.md §6). While a real song plays, records what the
// app decided and why (mood estimate over time, lock moments, scene / look / camera style,
// tempo, per-line plan, vocal treatments) plus the listener's marks, one JSON object per line:
// Record types: track, lyrics, mood-lock, scene, look, type (Stage 6), s (sample every 2 s), line, vocal, mark,
// music (package 2B: build / silence / drop events of the live detector — see music() below),
// payoff (package 3: one record per decision step of src/director/payoff.ts — ev: commit | late | lift |
// little lift | level fell | no lift, level fell | silence | no audio | drop; with the candidate's prior /
// trust / learn, the committed and final strength, the verdict and the measured changes dLevel, dBass,
// dFull, dBright, hitRatio, drop, build — so the k / i marks can calibrate PAYOFF / PAYOFF_PLAN),
// and since 8 Dec 2026 seek / jump (now-playing position discontinuities). Keys are only ever
// added: 's' and 'mood-lock' now also carry the raw inputs of the energy / valence estimate
// (eAudio, hit, bright, full, bass, lvStd, pulse, ons, lvl, heard, keyConf, gBpm, gConf, half, sylRate) so the
// thresholds in src/plan/mood.ts can be re-fitted offline (scripts/calibration/replay.calib.ts).
//   Tauri  → <app data dir>/test-logs/<date>_<artist>-<title>.jsonl  (Rust test_log_append)
//   browser → kept in memory, `window.__songLog` (demo / preview)
// Keys while watching: `k` = "kötü" (this moment looks wrong), `i` = "iyi" (this moment works).
// The mark stores the song time and the line on screen, so feedback can be matched to decisions.
import { isTauri } from '../core/nowplaying/NowPlaying';
import type { DirectorFrame, LyricsResult, NowPlayingInfo } from '../core/types';
import type { AudioStats } from '../plan/mood';
import { visualInfo } from './visualInfo';

/** a mood / state sample every this many song seconds */
const SAMPLE_SEC = 2;
/** buffered lines are written this often (wall ms) */
const FLUSH_MS = 3000;

type Rec = Record<string, unknown> & { t: string };

export interface FrameExtra {
  bpm: number | null;
  bpmConf: number;
  rms: number | null;
  style: string;
  offsetMs: number;
  /** package 8: automatic lyric-sync correction applied, ms */
  autoMs?: number;
  /** long-window audio statistics of the mood estimate (MoodEstimator.stats) */
  stats?: AudioStats | null;
  /** energy from the audio alone, before the genre prior */
  audioEnergy?: number | null;
  keyConf?: number | null;
  /** the live grid as the audio engine reports it (before the Director's lock threshold) */
  rawBpm?: number | null;
  rawBpmConf?: number | null;
  /** the grid in use is half of rawBpm (felt tempo of a slow song, core/audio/feltTempo.ts) */
  tempoHalved?: boolean;
  /** sung syllables per second of the lyrics (felt-tempo context) */
  syllableRate?: number | null;
}

const r1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

export class SongLog {
  private file: string | null = null;
  private buf: string[] = [];
  private readonly memory: Rec[] = [];
  private lastSample = -Infinity;
  private lastLine = -2;
  private wasLocked = false;
  private lastScene = '';
  private lastLook = '';
  /** Stage 6: type system of the song (logged once it is chosen) */
  private lastType = '';
  private vocalSeen = new Set<string>();
  private lastFlush = 0;
  private toast: HTMLElement | null = null;
  /** where the log is written (shown in the panel after the first flush) */
  path = '';

  constructor() {
    if (typeof window === 'undefined') return;
    (window as unknown as { __songLog: Rec[] }).__songLog = this.memory;
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.target instanceof HTMLInputElement) return;
      if (e.key === 'k' || e.key === 'K') this.mark('kötü');
      else if (e.key === 'i' || e.key === 'I') this.mark('iyi');
    });
  }

  /** New track (null = nothing playing). */
  startTrack(info: NowPlayingInfo | null): void {
    this.flush(true);
    this.lastSample = -Infinity;
    this.lastLine = -2;
    this.wasLocked = false;
    this.lastScene = this.lastLook = this.lastType = '';
    this.vocalSeen.clear();
    this.current = null;
    this.mBuild = null;
    this.mSilence = null;
    this.mDropAt = null;
    if (!info) { this.file = null; return; }
    const day = new Date().toISOString().slice(0, 10);
    this.file = `${day}_${info.artist}-${info.title}`;
    this.push({ t: 'track', title: info.title, artist: info.artist, album: info.album, genre: info.genre ?? null, duration: r2(info.duration), at: new Date().toISOString() });
  }

  lyrics(res: LyricsResult, status: string): void {
    const sections: Record<string, number> = {};
    for (const l of res.lines) sections[l.section ?? 'none'] = (sections[l.section ?? 'none'] ?? 0) + 1;
    this.push({ t: 'lyrics', status, synced: res.synced, wordSynced: !!res.wordSynced, lines: res.lines.length, sections, source: res.source });
  }

  private current: DirectorFrame | null = null;

  /** Every frame (cheap: writes only on changes and every SAMPLE_SEC of song time). */
  frame(df: DirectorFrame, extra: FrameExtra): void {
    if (!this.file) return;
    this.current = df;
    const m = df.mood;
    const st = extra.stats;
    // raw inputs of the mood estimate (calibration): see the header
    const inputs = {
      eAudio: r2(extra.audioEnergy), hit: r2(st?.hitRate), bright: r1(st?.brightDb), full: r2(st?.fullness), bass: r1(st?.bassDb),
      lvStd: r1(st?.levelStdDb), pulse: r2(st?.pulse), ons: r2(st?.onsetRate), lvl: r2(st?.meanRms), heard: r1(st?.seconds),
      keyConf: r2(extra.keyConf), gBpm: r2(extra.rawBpm), gConf: r2(extra.rawBpmConf), half: extra.tempoHalved ?? false, sylRate: r2(extra.syllableRate),
    };
    if (m?.locked && !this.wasLocked) {
      this.wasLocked = true;
      this.push({ t: 'mood-lock', time: r2(df.time), style: extra.style, energy: r2(m.energy), valence: r2(m.valence), mode: m.mode, key: m.key ?? null, genres: m.genres, motifs: m.motifs.slice(0, 5), tempo: r2(m.tempo), conf: r2(m.confidence), ...inputs });
    }
    if (visualInfo.colours !== this.lastColours) {
      this.lastColours = visualInfo.colours;
      this.push({ t: 'colours', time: r2(df.time), script: this.lastColours });
    }
    if (visualInfo.scene && visualInfo.scene.split(' · ')[0] !== this.lastScene) {
      this.lastScene = visualInfo.scene.split(' · ')[0];
      this.push({ t: 'scene', time: r2(df.time), scene: this.lastScene });
    }
    const look = visualInfo.look.split(' · ')[0]; // "look Neon gece" (the rest changes every frame while fading)
    if (look && look !== this.lastLook) {
      this.lastLook = look;
      this.push({ t: 'look', time: r2(df.time), look });
    }
    if (visualInfo.type && visualInfo.type !== this.lastType) {
      this.lastType = visualInfo.type;
      this.push({ t: 'type', time: r2(df.time), type: visualInfo.type });
    }
    if (df.playing && Math.abs(df.time - this.lastSample) >= SAMPLE_SEC) {
      this.lastSample = df.time;
      this.push({
        t: 's', time: r2(df.time), section: df.section, breath: df.breath,
        energy: r2(m?.energy), valence: r2(m?.valence), mode: m?.mode ?? null, key: m?.key ?? null, conf: r2(m?.confidence), locked: !!m?.locked,
        style: extra.style, bpm: r2(extra.bpm), bpmConf: r2(extra.bpmConf), gridLocked: df.beat.locked, rms: r2(extra.rms),
        trauma: r2(df.trauma), big: df.bigMove.remaining, cams: df.camera.map((c) => c.id), offsetMs: extra.offsetMs, autoMs: extra.autoMs,
        build: r2(df.music?.build ?? 0), instr: df.music?.instrumental?.kind ?? null,
        ...inputs,
      });
    }
    const l = df.lines[0];
    if (l && l.lineIndex !== this.lastLine && l.phase === 'in') {
      this.lastLine = l.lineIndex;
      const p = l.plan;
      this.push({
        t: 'line', time: r2(df.time), i: l.lineIndex, text: l.line.text, section: p.section, layout: p.layoutId,
        entrance: p.entrance.id, heroEntrance: p.heroEntrance.id, hero: l.words[l.heroWordIndex]?.text ?? null,
        cameraMode: l.cameraMode ?? p.cameraMode ?? 'static', intensity: r2(p.intensity),
      });
    }
    for (const line of df.lines) {
      for (const w of line.words) {
        if (!w.vocal || !(w.vocalProgress! > 0)) continue;
        const id = `${line.lineIndex}:${w.index}`;
        if (this.vocalSeen.has(id)) continue;
        this.vocalSeen.add(id);
        this.push({ t: 'vocal', time: r2(df.time), line: line.lineIndex, word: w.text, style: w.vocal.style, strength: r2(w.vocal.strength), heldFx: visualInfo.held || null });
      }
    }
    this.music(df);
    const now = performance.now();
    if (now - this.lastFlush > FLUSH_MS) this.flush();
  }

  /**
   * Package 2B `music` records (calibration of src/core/audio/musicEvents.ts):
   *   { ev: 'build', from, to, peak, drop }   when a build-up ends (drop: it ended in a drop)
   *   { ev: 'silence', at, sec }              when a sudden silence ends
   *   { ev: 'drop', at, strength, reaction, lag }   lag = seconds between the drop and seeing it
   */
  private music(df: DirectorFrame): void {
    const mu = df.music;
    if (!mu || df.jumped) { this.mBuild = null; this.mSilence = null; if (df.jumped) this.mDropAt = mu?.dropAt ?? null; return; }
    if (mu.build > 0.15 && !this.mBuild) this.mBuild = { from: mu.buildSince ?? df.time, peak: 0 };
    if (this.mBuild) {
      this.mBuild.peak = Math.max(this.mBuild.peak, mu.build);
      const dropped = mu.dropAt !== null && mu.dropAt !== this.mDropAt;
      if (mu.build < 0.08 || dropped) {
        this.push({ t: 'music', ev: 'build', time: r2(df.time), from: r2(this.mBuild.from), to: r2(df.time), peak: r2(this.mBuild.peak), drop: dropped, section: df.section });
        this.mBuild = null;
      }
    }
    if (mu.silence > 0 && !this.mSilence) this.mSilence = { at: mu.silenceAt ?? df.time };
    if (this.mSilence && mu.silence === 0) {
      this.push({ t: 'music', ev: 'silence', time: r2(df.time), at: r2(this.mSilence.at), sec: r2(df.time - this.mSilence.at), section: df.section });
      this.mSilence = null;
    }
    if (mu.dropAt !== null && mu.dropAt !== this.mDropAt) {
      this.mDropAt = mu.dropAt;
      this.push({ t: 'music', ev: 'drop', time: r2(df.time), at: r2(mu.dropAt), strength: r2(mu.dropStrength), reaction: mu.dropReaction ?? null, lag: r2(df.time - mu.dropAt), section: df.section });
    }
  }

  private mBuild: { from: number; peak: number } | null = null;
  private mSilence: { at: number } | null = null;
  private mDropAt: number | null = null;

  /** A one-off record (seek, position jump …) stamped with the current song time. */
  event(rec: Record<string, unknown> & { t: string }): void {
    if (!this.file) return;
    this.push({ time: r2(this.current?.time), ...rec });
  }

  private lastError = '';
  private lastColours = '';

  /** An exception in the frame code, written at once (a broken frame loop never reaches the next flush). */
  error(where: string, e: unknown): void {
    const msg = e instanceof Error ? e.message : String(e);
    if (`${where}:${msg}` === this.lastError) return;
    this.lastError = `${where}:${msg}`;
    this.event({ t: 'error', where, msg, stack: e instanceof Error ? (e.stack ?? '').slice(0, 900) : undefined });
    this.flush(true);
  }

  mark(kind: 'kötü' | 'iyi'): void {
    const df = this.current;
    const l = df?.lines[0];
    this.push({ t: 'mark', kind, time: r2(df?.time), line: l?.line.text ?? null, section: df?.section ?? null, scene: this.lastScene, look: this.lastLook, cams: df?.camera.map((c) => c.id) ?? [] });
    this.flush(true);
    this.showToast(kind === 'kötü' ? '✗ kötü işaretlendi' : '✓ iyi işaretlendi');
  }

  private push(r: Rec): void {
    this.memory.push(r);
    if (this.memory.length > 5000) this.memory.splice(0, 1000);
    if (this.file) this.buf.push(JSON.stringify(r));
  }

  private flush(force = false): void {
    this.lastFlush = performance.now();
    if (!this.buf.length || !this.file || (!force && !this.buf.length)) return;
    const lines = this.buf;
    const file = this.file;
    this.buf = [];
    if (!isTauri()) return;
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<string>('test_log_append', { file, lines }))
      .then((p) => { this.path = p; })
      .catch((e) => console.warn('[songLog] write failed', e));
  }

  private showToast(text: string): void {
    if (typeof document === 'undefined') return;
    if (!this.toast) {
      this.toast = document.createElement('div');
      Object.assign(this.toast.style, {
        position: 'fixed', top: '16px', right: '16px', zIndex: '1000', padding: '6px 12px', borderRadius: '8px',
        background: 'rgba(20,22,32,.85)', color: '#fff', font: '13px system-ui', transition: 'opacity .4s', pointerEvents: 'none',
      });
      document.body.appendChild(this.toast);
    }
    this.toast.textContent = text;
    this.toast.style.opacity = '1';
    window.setTimeout(() => { if (this.toast) this.toast.style.opacity = '0'; }, 1200);
  }
}
