// Live style state: the active pack / profile and the app-wide comfort settings, persisted in
// localStorage. The UI writes it; the engine reads `activeProfile()` / `settings()` and
// subscribes to changes (main.ts rebuilds the plan when the profile key changes).
//
// Precedence of the active profile: per-song pin > the user's chosen pack > Auto.
// The built-in pack list lives in ./packs.ts (UI-owned); custom packs are stored here.
import { AUTO_PROFILE, profileKey, resolveProfile, type Pack, type StyleProfile } from './profile';

export interface ComfortSettings {
  /** calm mode: no shake, crash zoom, world turn, shatter, dolly zoom, flashes; fades / cuts only.
   *  'system' follows macOS "Reduce motion" (prefers-reduced-motion) */
  calm: 'system' | 'on' | 'off';
  /** photosensitivity protection (WCAG 2.3.1: ≤ 3 flashes per second). On unless the user turns it off */
  flashLimit: boolean;
  /** lyric size multiplier, 0.8 … 1.3 */
  textScale: number;
  /** interface language; 'system' = navigator.language */
  language: 'system' | 'en' | 'tr';
  startFullscreen: boolean;
  /** the one-time photosensitivity notice / onboarding was seen */
  onboarded: boolean;
}

export const DEFAULT_SETTINGS: ComfortSettings = {
  calm: 'system',
  flashLimit: true,
  textScale: 1,
  language: 'system',
  startFullscreen: false,
  onboarded: false,
};

interface Persisted {
  /** chosen pack id ('auto' = none) */
  packId: string;
  /** song key (artist|title) → pack id */
  pins: Record<string, string>;
  /** song keys the user hearted */
  favorites: string[];
  custom: Pack[];
  /** saved since 'auto' colours exist: a stored 'cover' is the user's own choice */
  songColors: boolean;
  settings: ComfortSettings;
}

const KEY = 'style-store:v1';

function load(): Persisted {
  const base: Persisted = { packId: 'auto', pins: {}, favorites: [], custom: [], songColors: true, settings: { ...DEFAULT_SETTINGS } };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<Persisted>;
    const custom = p.custom ?? [];
    // until 11 Dec 2026 'cover' was the default, not a choice: those packs get the new automatic colours
    if (!p.songColors) for (const c of custom) if (c.profile.palette === 'cover') delete c.profile.palette;
    return { ...base, ...p, custom, songColors: true, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } };
  } catch {
    return base;
  }
}

type Listener = () => void;

class StyleStore {
  private data: Persisted = load();
  private builtIns: Pack[] = [];
  private song: string | null = null;
  /** a pack previewed live (gallery hover / detail) without being chosen */
  private preview: Pack | null = null;
  private listeners = new Set<Listener>();

  /** the UI registers the built-in packs once at start (src/style/packs.ts) */
  registerBuiltIns(packs: Pack[]): void { this.builtIns = packs; this.emit(); }

  packs(): Pack[] { return [...this.builtIns, ...this.data.custom]; }
  pack(id: string): Pack | undefined { return this.packs().find((p) => p.id === id); }

  /** song key of the track now playing (main.ts sets it on every track change) */
  setSong(key: string | null): void { if (key !== this.song) { this.song = key; this.emit(); } }
  songKey(): string | null { return this.song; }

  /** id of the pack in effect for the current song (pin > chosen > 'auto'), ignoring a preview */
  activePackId(): string {
    const pin = this.song ? this.data.pins[this.song] : undefined;
    if (pin && (pin === 'auto' || this.pack(pin))) return pin;
    return this.pack(this.data.packId) ? this.data.packId : 'auto';
  }
  /** the profile the engine must use now (a live preview wins) */
  activeProfile(): StyleProfile {
    if (this.preview) return resolveProfile(this.preview.profile);
    const id = this.activePackId();
    return id === 'auto' ? { ...AUTO_PROFILE } : resolveProfile(this.pack(id)?.profile);
  }
  activeProfileKey(): string { return profileKey(this.activeProfile()); }

  choosePack(id: string): void { this.data.packId = id; this.save(); }
  /** pin a pack to the current song; null removes the pin */
  pinPack(id: string | null): void {
    if (!this.song) return;
    if (id === null) delete this.data.pins[this.song]; else this.data.pins[this.song] = id;
    this.save();
  }
  pinnedPack(): string | null { return (this.song && this.data.pins[this.song]) || null; }
  setPreview(p: Pack | null): void { this.preview = p; this.emit(); }

  isFavorite(): boolean { return !!this.song && this.data.favorites.includes(this.song); }
  toggleFavorite(): void {
    if (!this.song) return;
    const f = this.data.favorites;
    const i = f.indexOf(this.song);
    if (i >= 0) f.splice(i, 1); else f.push(this.song);
    this.save();
  }

  saveCustom(p: Pack): void {
    const c = this.data.custom;
    const i = c.findIndex((x) => x.id === p.id);
    const pack = { ...p, builtIn: false };
    if (i >= 0) c[i] = pack; else c.push(pack);
    this.save();
  }
  deleteCustom(id: string): void {
    this.data.custom = this.data.custom.filter((p) => p.id !== id);
    if (this.data.packId === id) this.data.packId = 'auto';
    for (const [k, v] of Object.entries(this.data.pins)) if (v === id) delete this.data.pins[k];
    this.save();
  }

  settings(): ComfortSettings { return this.data.settings; }
  updateSettings(patch: Partial<ComfortSettings>): void { this.data.settings = { ...this.data.settings, ...patch }; this.save(); }
  /** calm mode resolved against the system "Reduce motion" setting */
  calm(): boolean {
    const c = this.data.settings.calm;
    if (c !== 'system') return c === 'on';
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  }

  subscribe(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
    this.emit();
  }
  private emit(): void { for (const fn of this.listeners) fn(); }
}

export const styleStore = new StyleStore();
try {
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => styleStore.updateSettings({}));
} catch { /* not in a browser */ }
