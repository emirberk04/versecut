# Versecut

**Your music, edited live.** Versecut turns whatever is playing in Apple Music or Spotify into a full-screen
lyric edit in real time: kinetic typography, camera moves, backgrounds, film looks and hand-drawn doodles,
all driven by the song's lyrics and live audio.

<p>
  <img src="public/previews/sig-nightbus.webp" width="32%" alt="Night bus pack">
  <img src="public/previews/sig-printshop.webp" width="32%" alt="Print shop pack">
  <img src="public/previews/sig-totality.webp" width="32%" alt="Totality pack">
</p>

Nothing is pre-rendered. Every frame is drawn with WebGL as the song plays, so each song gets its own look —
and the same song always plays with the same identity.

## Features

- **Reads the song, not just the beat.** Synced lyrics from LRCLIB (word-level when available); a hero word
  per line; repeated sections become choruses; words like *rain*, *fire* or *heart* bring matching imagery.
- **Listens live.** System audio is captured directly (no microphone, no virtual cable on macOS 14.2+):
  tempo, beat grid, energy, key, builds and drops are estimated while the song plays.
- **Edits like a person would.** One big move at a time, motion budgets per section, anticipation before big
  hits, calm breathing room between lines, a payoff when the title lands.
- **31 background scenes, 13 film looks, 50+ typefaces, 38 entrances, 19 transitions**, combined per song.
- **Packs.** Auto mode or 45+ hand-made packs; customize fonts, scenes, looks, camera and doodles.
- **Desktop wallpaper.** Keep the edit playing behind your desktop icons.
- **Clip export.** Save a vertical, horizontal or square clip of any part of the song, with its audio.
- **Calm mode and flash limiting** (WCAG 2.3.1) for comfortable long viewing.
- English and Turkish interface; lyrics in Latin, Cyrillic, Greek, Japanese, Chinese, Korean, Arabic,
  Hebrew and Thai scripts.

## Download

Get the latest build from [Releases](../../releases).

| Platform | File | Notes |
|---|---|---|
| macOS (Apple Silicon + Intel) | `Versecut-<version>-mac.dmg` | System audio capture needs macOS 14.2+ |
| Windows 10 / 11 (x64) | `Versecut-<version>-windows-setup.exe` | Captures the default output device |

The builds are not notarized / code-signed yet:

- **macOS:** open the app once, then go to *System Settings → Privacy & Security* and click **Open Anyway**.
- **Windows:** on the SmartScreen prompt click **More info → Run anyway**.

Then play something in Apple Music or Spotify.

## Build from source

Requirements: Node 20+, pnpm, Rust (stable), Xcode command line tools on macOS.

```bash
pnpm install
pnpm tauri dev        # run
pnpm test             # unit tests
pnpm tauri build      # package (.app / .dmg)
```

A browser-only demo with a synthetic song runs with `pnpm dev` and opening
`http://localhost:5173/?demo`.

## How it works

```
now playing ──► lyrics (LRCLIB) ──► plan (sections, hero words, concepts, style kit — deterministic per song)
system audio ──► live analysis (FFT, onsets, tempo, key, energy, drops)
                     │
                     ▼
               director (every frame) ──► text · camera · background · decor · post-fx layers
```

No AI models or cloud services are involved: meaning comes from rules, a hand-written concept dictionary and
local audio analysis. The only network request at run time goes to LRCLIB for lyrics.

## Privacy

Audio is analyzed on your machine and never leaves it. For clip export, the last few minutes of audio are kept
in memory only (you can turn this off in the export sheet).

## License

MIT — see [LICENSE](LICENSE). Fonts, emoji and other bundled assets keep their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
