// Palette lifecycle for one song (pure apart from the caller-supplied wall clock `now`, ms):
//   track change     → fallback palette from the seed (nearly grey), fading from the previous song
//   song colours     → setSongPalette: the colour script the song's mood picked (songColor.ts)
//   artwork decoded  → the cover's palette (fade PALETTE_FADE_SEC), only without song colours
//   mood locked      → same swatches re-toned by the mood (chroma by energy, lift by valence);
//                      without artwork the fallback is regenerated from seed + mood (fade)
//   every frame      → roles resolved for the section warmth (verse cool ↔ chorus warm)
// `&palette=` (parsePaletteOverride) replaces the artwork swatches, or forces the fallback.
// Stage 6D: setPolarity('light') (at the lock) turns the song onto paper over PALETTE_FADE_SEC:
// `paper` 0 → 1 (the background maps its colours to paper by it); the background roles are the
// paper variant's (dark semantics), text / hero switch to the dark inks at the fade's midpoint
// (a grey-on-grey mix would be unreadable; the backgrounds pass mid-grey at that moment anyway).
import { ownPalette } from '../shared/songColor';
import type { SongMood } from '../../core/types';
import {
  buildPalette, fallbackSwatches, mixRoles, parsePaletteOverride, resolveRoles,
  type Palette, type PaletteRoles, type Swatch,
} from '../shared/palette';
import { NEUTRAL_ROLES } from '../shared/paletteStore';

export const PALETTE_FADE_SEC = 1;

export class PaletteTimeline {
  private seed = 0;
  private artwork: Swatch[] | null = null;
  private mood: SongMood | null = null;
  private palette: Palette | null = null;
  private from: PaletteRoles | null = null;
  private fadeStart = 0;
  private shown: PaletteRoles = { ...NEUTRAL_ROLES };
  private readonly override: Swatch[] | 'fallback' | null;
  private active = false;
  private polarity: 'light' | 'dark' = 'dark';
  private paperStart = NaN;
  /** 0..1 how far the song is on paper this frame */
  paper = 0;

  constructor(override?: string) {
    this.override = parsePaletteOverride(override);
  }

  get source(): 'neutral' | Palette['source'] {
    return this.palette?.source ?? 'neutral';
  }

  get current(): Palette | null {
    return this.palette;
  }

  /** New track; `null` = nothing playing (neutral roles). */
  reset(seed: number | null, now: number): void {
    this.seed = seed ?? 0;
    this.artwork = null;
    this.song = null;
    this.mood = null;
    this.active = seed !== null;
    this.polarity = 'dark';
    this.paperStart = NaN;
    this.paper = 0;
    this.rebuild(now);
  }

  /** Dominant colours of the track's artwork (null / empty = none). */
  setArtwork(swatches: Swatch[] | null, now: number): void {
    this.artwork = swatches && swatches.length ? swatches : null;
    if (!this.song) this.rebuild(now); // the song's own colours are on screen: nothing to fade
  }

  private song: Palette | null = null;

  /** The song's own colours (null = the cover / fallback path). Fades like any palette change. */
  setSongPalette(p: Palette | null, now: number): void {
    if (p === this.song) return;
    this.song = p;
    this.rebuild(now);
  }

  get artworkColours(): Swatch[] | null {
    return this.artwork;
  }

  /** The song's mood locked: re-tone the palette by it (once). */
  lock(mood: SongMood | null, now: number): void {
    this.mood = mood;
    this.rebuild(now);
  }

  /**
   * Package 6A: fixed colours of the style profile (hex: ground, key) as they are
   * (songColor.ts ownPalette); `&palette=` still wins. null = the song's colours / the cover. Fades like any
   * palette change.
   */
  setProfileColors(hex: readonly string[] | null, now: number): void {
    const next = hex && hex.length ? ownPalette(hex) : null;
    if (JSON.stringify(next) === JSON.stringify(this.profileColors)) return;
    this.profileColors = next;
    if (!this.override) this.rebuild(now);
  }

  private profileColors: Palette | null = null;

  /** Stage 6D: print on light paper (or back to dark); `snap` = no fade (seek / forced). */
  setPolarity(p: 'light' | 'dark', now: number, snap = false): void {
    if (p === this.polarity) return;
    this.polarity = p;
    this.paperStart = snap ? -Infinity : now;
  }

  get currentPolarity(): 'light' | 'dark' {
    return this.polarity;
  }

  /** Roles of this frame for the section warmth (0 verse … 1 chorus). */
  update(now: number, warm: number): PaletteRoles {
    const kp = Number.isNaN(this.paperStart) ? 1 : Math.min(1, Math.max(0, (now - this.paperStart) / (PALETTE_FADE_SEC * 1000)));
    const toward = this.polarity === 'light' ? kp : 1 - kp;
    this.paper = toward * toward * (3 - 2 * toward);
    let target: PaletteRoles;
    if (!this.palette) target = { ...NEUTRAL_ROLES };
    else if (this.paper <= 0) target = resolveRoles(this.palette, warm);
    else if (this.paper >= 1) target = resolveRoles(this.palette, warm, undefined, true);
    else {
      const dark = resolveRoles(this.palette, warm);
      const light = resolveRoles(this.palette, warm, undefined, true);
      target = mixRoles(dark, light, this.paper);
      target.text = this.paper < 0.5 ? dark.text : light.text;
      target.hero = this.paper < 0.5 ? dark.hero : light.hero;
    }
    if (this.from) {
      const k = Math.min(1, Math.max(0, (now - this.fadeStart) / (PALETTE_FADE_SEC * 1000)));
      if (k >= 1) this.from = null;
      else {
        this.shown = mixRoles(this.from, target, k * k * (3 - 2 * k));
        // on (or going onto) paper the inks follow the polarity switch, never a dark → light mix
        if (this.paper > 0) { this.shown.text = target.text; this.shown.hero = target.hero; }
        return this.shown;
      }
    }
    this.shown = target;
    return target;
  }

  private rebuild(now: number): void {
    this.from = this.shown;
    this.fadeStart = now;
    if (!this.active) { this.palette = null; return; }
    const ov = this.override;
    if (!ov && this.profileColors) {
      this.palette = this.profileColors;
    } else if (ov && ov !== 'fallback') {
      this.palette = buildPalette(ov, { source: 'override', mood: this.mood });
    } else if (this.song && ov !== 'fallback') {
      this.palette = this.song;
    } else if (this.artwork && ov !== 'fallback') {
      this.palette = buildPalette(this.artwork, { source: 'artwork', mood: this.mood });
    } else {
      this.palette = buildPalette(fallbackSwatches(this.seed, this.mood), { source: 'fallback', mood: this.mood });
    }
  }
}
