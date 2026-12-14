// `&syncdump`: writes the live spectrum (100 Hz – 5 kHz, 0.5 dB steps) with its raw song time to
// `<app data>/test-logs/syncdump_<artist>-<title>.jsonl`, about 10 kB per second of music. The
// offline calibration (scripts/calibration/sync.calib.ts) replays the vocal-activity feature and
// the lyric aligner on it — a DRM-protected song cannot be analysed from its file, only from what
// was heard. Numbers only: no audio that could be played back (23 Hz bins, magnitudes, 60 fps),
// no lyrics.
import { isTauri } from '../core/nowplaying/NowPlaying';

export const SYNC_DUMP = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').has('syncdump');
const LO_HZ = 100;
const HI_HZ = 5000;
const FLUSH_FRAMES = 120;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class SyncDump {
  private file: string | null = null;
  private times: number[] = [];
  private rows: Uint8Array[] = [];
  private lo = 0;
  private n = 0;
  private binHz = 0;

  startTrack(name: string | null): void {
    this.flush();
    this.file = name ? `syncdump_${name}` : null;
  }

  /** @param songSec raw player position (no offsets) of the audio in `db` */
  frame(db: Float32Array, binHz: number, songSec: number, playing: boolean): void {
    if (!this.file || !playing || binHz <= 0) return;
    if (binHz !== this.binHz) {
      this.flush();
      this.binHz = binHz;
      this.lo = Math.round(LO_HZ / binHz);
      this.n = Math.round(HI_HZ / binHz) - this.lo + 1;
    }
    const row = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const v = (db[this.lo + i] + 120) * 2;
      row[i] = v > 255 ? 255 : v > 0 ? v : 0;
    }
    this.times.push(Math.round(songSec * 1000) / 1000);
    this.rows.push(row);
    if (this.rows.length >= FLUSH_FRAMES) this.flush();
  }

  flush(): void {
    if (!this.rows.length || !this.file) { this.rows = []; this.times = []; return; }
    const all = new Uint8Array(this.rows.length * this.n);
    this.rows.forEach((r, i) => all.set(r, i * this.n));
    const line = JSON.stringify({ t: 'spec', binHz: this.binHz, lo: this.lo, n: this.n, times: this.times, data: toBase64(all) });
    const file = this.file;
    this.rows = [];
    this.times = [];
    if (!isTauri()) return;
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('test_log_append', { file, lines: [line] })).catch(() => undefined);
  }
}
