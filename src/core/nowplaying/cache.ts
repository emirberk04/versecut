// Key/value disk cache (Rust `lyrics_cache_get` / `lyrics_cache_put`, files under the app
// cache dir). Falls back to localStorage outside Tauri, and to memory when that is missing.
import { isTauri } from './NowPlaying';

const LS_PREFIX = 'lyrics-cache:';
const memory = new Map<string, string>();

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export async function cacheGet(key: string): Promise<string | null> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return (await invoke<string | null>('lyrics_cache_get', { key })) ?? null;
    } catch (err) {
      console.warn('[cache] lyrics_cache_get failed', err);
      return null;
    }
  }
  const ls = storage();
  if (ls) {
    try {
      return ls.getItem(LS_PREFIX + key);
    } catch {
      /* fall through */
    }
  }
  return memory.get(key) ?? null;
}

export async function cachePut(key: string, value: string): Promise<void> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('lyrics_cache_put', { key, value });
    } catch (err) {
      console.warn('[cache] lyrics_cache_put failed', err);
    }
    return;
  }
  const ls = storage();
  if (ls) {
    try {
      ls.setItem(LS_PREFIX + key, value);
      return;
    } catch {
      /* quota / disabled: fall through */
    }
  }
  memory.set(key, value);
}
