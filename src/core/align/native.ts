// The aligner's model on the native side (src-tauri/src/align.rs): an optional download the user
// starts in Settings → Lyrics. Without it the app behaves as before.
import type { AlignBackend } from './WordAligner';

export type AlignModelState = 'unknown' | 'unsupported' | 'absent' | 'downloading' | 'preparing' | 'ready' | 'error';
export interface AlignModelStatus {
  state: AlignModelState;
  /** download, 0..1 */
  progress: number;
  error: string | null;
}
interface KV { get(k: string): string | null; set(k: string, v: string): void }

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
}

export class AlignModel {
  private now: AlignModelStatus = { state: 'unknown', progress: 0, error: null };
  private subs = new Set<() => void>();
  private store: KV;
  constructor(store: KV) { this.store = store; }

  readonly backend: AlignBackend = {
    async emit(startEpochMs, secs, cols) {
      return new Float32Array(await invoke<ArrayBuffer>('align_emit', { startEpochMs, secs, cols }));
    },
  };

  status(): AlignModelStatus { return this.now; }
  /** the user's switch (on by default once the model is there) */
  enabled(): boolean { return this.store.get('align:on') !== '0'; }
  setEnabled(on: boolean): void { this.store.set('align:on', on ? '1' : '0'); this.tell(); }
  subscribe(fn: () => void): () => void { this.subs.add(fn); return () => this.subs.delete(fn); }

  async refresh(): Promise<void> {
    try {
      this.take(await invoke<AlignModelStatus>('align_status'));
    } catch {
      this.take({ state: 'unsupported', progress: 0, error: null }); // older shell
    }
    if (this.now.state === 'downloading' || this.now.state === 'preparing') setTimeout(() => void this.refresh(), 500);
  }

  async install(): Promise<void> {
    this.take({ state: 'downloading', progress: 0, error: null });
    try { await invoke('align_install'); } catch (e) { this.take({ state: 'error', progress: 0, error: String(e) }); return; }
    void this.refresh();
  }

  async remove(): Promise<void> {
    try { await invoke('align_remove'); } catch { /* shown by the refresh */ }
    await this.refresh();
  }

  private take(s: AlignModelStatus): void { this.now = s; this.tell(); }
  private tell(): void { for (const f of this.subs) f(); }
}
