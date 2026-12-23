<div align="center">

# Versecut

### Your music, edited live.

Versecut turns the song playing in **Apple Music** or **Spotify** into a full-screen lyric edit, in real time,
the kind you'd spend hours making in After Effects.

[![Release](https://img.shields.io/github/v/release/emirberk04/versecut?style=flat-square&color=8b5cf6)](https://github.com/emirberk04/versecut/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/emirberk04/versecut/total?style=flat-square&color=ec4899)](https://github.com/emirberk04/versecut/releases)
[![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows-111?style=flat-square)](#download)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

<a href="https://github.com/emirberk04/versecut/releases/latest/download/Versecut-mac.dmg"><img src="https://img.shields.io/badge/Download_for_Mac-f4f1ec?style=for-the-badge&logo=apple&logoColor=111" alt="Download for Mac"></a>
<a href="https://github.com/emirberk04/versecut/releases/latest/download/Versecut-windows-setup.exe"><img src="https://img.shields.io/badge/Download_for_Windows-f4f1ec?style=for-the-badge&logo=windows&logoColor=111" alt="Download for Windows"></a>

**[emirberk04.github.io/versecut](https://emirberk04.github.io/versecut/)** · install help in plain words

<img src="docs/media/hero.webp" width="100%" alt="Versecut drawing the same song in five different styles">

<sub>One demo song, five looks. Nothing here is a video template: every frame is drawn live.</sub>

</div>

---

## Why Versecut

Lyric videos are everywhere, and they all look the same: words on a blurred album cover. Hand-made lyric
edits look amazing but take hours per song. Versecut makes the edit **for you, live, for every song you
play**, and it actually reads the song:

- 🎤 **Words land when they're sung.** Word-level timing from synced lyrics, snapped to the beat it hears. On
  Apple Silicon, *Exact word sync* can measure every word from the sound itself.
- 🔥 **It knows what the words mean.** Sing *fire* and things start burning; *rain* fogs the glass; the title
  line gets the big moment.
- 🥁 **It listens.** Tempo, beat, key, energy, builds and drops come from your system audio. No microphone, no
  setup.
- 🎬 **It edits like a person.** One big move at a time, a plain verse, a full chorus, cuts on the snare and a
  payoff when the drop hits.
- 🎨 **Every song gets its own look,** and the same song always gets the same one.

<table>
  <tr>
    <td><img src="docs/media/still-night.webp" alt="Type wall scene"></td>
    <td><img src="docs/media/still-remember.webp" alt="Halftone scene"></td>
    <td><img src="docs/media/still-silence.webp" alt="Neon scene"></td>
  </tr>
  <tr>
    <td><img src="docs/media/still-butterflies.webp" alt="Cut paper scene"></td>
    <td><img src="docs/media/still-burning.webp" alt="Cinematic scene"></td>
    <td><img src="docs/media/still-burning-halftone.webp" alt="A held note stretching the word"></td>
  </tr>
</table>

## Features

| | |
|---|---|
| **31 background scenes** | Halftone print, risograph, neon lines, rain on glass, cut paper, word walls, film grit, eclipses… Each one has a story that follows the song and answers the words |
| **The song's object** | A 3D object picked from the lyrics that returns through the song and ends it as a poster written in its words |
| **13 film looks** | Cinema, neon night, VHS, dream, paper, xerox, bleach bypass, infrared… |
| **87 typefaces, 38 entrances, 19 transitions** | Combined per song, with typography rules (one hero word per line, no clipping) |
| **Hand-drawn doodles & emoji** | Circles, arrows, scribbles, stickers and animated emoji tied to the lyrics |
| **45+ style packs** | Or Auto mode. Customize fonts, scene, look, camera and doodles |
| **Exact word sync** (optional) | Measures when each word starts and ends, on your Mac. Apple Silicon, macOS 14.2+, one 520 MB download |
| **Desktop wallpaper** | Keep the edit playing behind your desktop icons |
| **Clip export** | Save a vertical, horizontal or square clip of any part of the song, ready for TikTok / Reels / Shorts |
| **Calm mode & flash limit** | WCAG 2.3.1 flash limiting, gentler camera, for long sessions |
| **Many scripts** | English and Turkish UI; lyrics in Latin, Cyrillic, Greek, Japanese, Chinese, Korean, Arabic, Hebrew, Thai |

<img align="right" src="docs/media/still-vertical.webp" width="220" alt="A vertical clip export">

### Clip export

Pick the hook, the chorus or any range and Versecut renders it offline, frame by frame, at 1080p and 30 or
60 fps, with the song's audio. Vertical, horizontal or square.

### Wallpaper mode

Close the window and the edit keeps playing on your desktop, behind your icons. It slows down when covered and
stops for full-screen apps, games and when the screen locks.

<br clear="right">

## Download

| Platform | File | Requirements |
|---|---|---|
| **macOS** (Apple Silicon + Intel) | [`Versecut-mac.dmg`](https://github.com/emirberk04/versecut/releases/latest/download/Versecut-mac.dmg) | macOS 12+, system audio needs macOS 14.2+ |
| **Windows** (x64) | [`Versecut-windows-setup.exe`](https://github.com/emirberk04/versecut/releases/latest/download/Versecut-windows-setup.exe) | Windows 10 / 11 |

> [!NOTE]
> **macOS:** signed and notarized by Apple: drag it to Applications and open it. Allow *System Audio Recording* when asked.
> **Windows:** the installer is not code-signed yet: on the SmartScreen prompt click *More info → Run anyway*.
> Step-by-step help: [emirberk04.github.io/versecut](https://emirberk04.github.io/versecut/#install).

Then just play a song in Apple Music or Spotify. Versecut picks it up within a second.

## How it works

```
now playing ──► lyrics (LRCLIB) ──► plan: sections, hero words, concepts, style (deterministic per song)
system audio ──► live analysis: FFT, onsets, tempo, key, energy, builds & drops
                     │
                     ▼
               director (every frame) ──► text · camera · background · decor · post-fx
```

- **No generative AI, no cloud.** Every picture is drawn by code. Meaning comes from rules, a hand-written
  concept dictionary and local audio analysis.
- **Exact word sync is optional and off until you download it** (Settings → Lyrics). It uses a small speech
  model that runs on your Mac and only times words that are already known; it writes nothing.
- **Network:** lyrics come from [LRCLIB](https://lrclib.net), and the sync model is downloaded once from this
  repository if you ask for it. Audio never leaves your computer.
- Built with [Tauri 2](https://tauri.app), [three.js](https://threejs.org),
  [troika-three-text](https://github.com/protectwise/troika), [GSAP](https://gsap.com),
  [postprocessing](https://github.com/pmndrs/postprocessing) and [Rough.js](https://roughjs.com).

## Build from source

Requirements: Node 20+, pnpm, Rust (stable), Xcode command line tools on macOS.

```bash
git clone https://github.com/emirberk04/versecut.git
cd versecut
pnpm install
pnpm tauri dev
```

Try it in a browser without any music: `pnpm dev`, then open `http://localhost:5173/?demo`.

```bash
pnpm test          # unit tests
pnpm tauri build   # package the app
```

## Contributing

Issues and pull requests are welcome: new scenes, looks, entrances, doodles, concept words and translations
especially. If Versecut gets a song wrong (bad timing, a weird look), open an issue with the song name.

## Privacy

Audio is analyzed on your machine. For clip export and exact word sync, the last few minutes of audio are
kept in memory only; you can turn both off. Nothing is uploaded.

## License

[MIT](LICENSE). Fonts, emoji and other bundled assets keep their own licenses, see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Lyrics are provided by LRCLIB and are not stored in this
repository.

<div align="center">
<br>

**If Versecut made your music look good, a ⭐ helps other people find it.**

</div>
