// Debug / screenshot helpers: `?uistate=` fakes an engine state so every empty / error screen
// can be seen without the real condition, `?uiopen=` opens a screen at start.
//   uistate = nothing | loading | nolyrics | unsynced | instrumental | offline | nosignal | noaccess | nodenied | onboarding | shell
//             (shell: an in-memory desktop wallpaper / run mode, so Settings shows those rows in a browser)
//   uiopen  = gallery | detail:<pack id> | customize | settings[:general|audio|lyrics|access|about] | onboarding[:1|2|3]
import { DEFAULT_SHELL_SETTINGS, type ShellSettings } from '../shell/renderMode';
import type { UIContext } from './context';

export function urlParam(name: string): string | null {
  try { return new URLSearchParams(location.search).get(name); } catch { return null; }
}

export function withFakes(ctx: UIContext): UIContext & { fakeNoSignal: boolean } {
  const s = urlParam('uistate');
  if (!s) return { ...ctx, fakeNoSignal: false };
  const lyr = { loading: 'loading', nolyrics: 'not-found', unsynced: 'unsynced', instrumental: 'instrumental', offline: 'error' } as const;
  if (s === 'shell') {
    let shell: ShellSettings = { ...DEFAULT_SHELL_SETTINGS, wallpaper: true, runMode: 'always' };
    const subs = new Set<() => void>();
    return {
      ...ctx, fakeNoSignal: false,
      shell: { settings: () => shell, update: (p) => { shell = { ...shell, ...p }; subs.forEach((f) => f()); }, subscribe: (f) => { subs.add(f); return () => subs.delete(f); } },
    };
  }
  return {
    ...ctx,
    fakeNoSignal: s === 'nosignal' || s === 'noaccess' || s === 'nodenied',
    nowPlaying: () => (s === 'nothing' ? null : ctx.nowPlaying()),
    lyrics: () => (s in lyr ? { status: lyr[s as keyof typeof lyr], text: '' } : ctx.lyrics()),
    audio: () => (s === 'nosignal' ? { ...ctx.audio(), running: true, level: 0, blackHole: false, error: null, source: 'mic' as const }
      // the system-audio permission was never asked / was refused
      : s === 'noaccess' || s === 'nodenied' ? { ...ctx.audio(), running: false, level: 0, blackHole: false, error: null, source: null, waiting: false, permission: s === 'noaccess' ? 'undetermined' as const : 'denied' as const }
      : ctx.audio()),
  };
}
