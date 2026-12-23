# Third-party notices

Versecut's own code is MIT licensed (see `LICENSE`). It bundles or depends on the following
third-party work, each under its own license. Full license texts sit next to the files.

## Bundled assets

| What | Where | License |
|---|---|---|
| Fonts (Latin and international faces) | `public/fonts/`, `public/fonts/intl/` | SIL Open Font License 1.1 (`*-OFL.txt`); Apache License 2.0 for Homemade Apple, Permanent Marker, Rock Salt, Special Elite, Ultra (`*-LICENSE.txt`) |
| Noto Animated Emoji (Google) | `public/emoji/noto/` | CC BY 4.0 — see `ATTRIBUTION.md` |
| OpenMoji | `public/emoji/openmoji/`, `src/data/icons.openmoji.json` | CC BY-SA 4.0 — see `ATTRIBUTION.md` |
| Microsoft Fluent Emoji (Flat) | `public/emoji/fluent/` | MIT — see `LICENSE.txt` |
| Tabler Icons | `src/data/icons.tabler.json` | MIT — see `public/icons/ATTRIBUTION.md` |
| Texture scans (ambientCG) | `public/textures/` | CC0 1.0 |

The CC BY-SA license of OpenMoji applies to those emoji files only, not to the rest of the code.

## Vendored code

| What | Where | License |
|---|---|---|
| mediaremote-adapter (Jonas van den Berg and contributors) | `vendor/mediaremote-adapter/` | BSD 3-Clause — see its `LICENSE` |

## Optional download

| What | Where | License |
|---|---|---|
| Word sync model, converted to Core ML and reduced to 8 bits from [w2v-bert-2.0-music-lyrics-ctc](https://huggingface.co/mrfakename/w2v-bert-2.0-music-lyrics-ctc) (mrfakename; base model facebook/w2v-bert-2.0) | release `word-sync-model-v1`, not in this repository | MIT |

## Libraries (installed through npm / Cargo)

- three.js, troika-three-text, postprocessing, roughjs, lottie-web, yaml, @tauri-apps/api — MIT (lottie-web: MIT)
- GSAP — Standard "no charge" license (https://gsap.com/standard-license)
- Tauri and the Rust crates in `src-tauri/Cargo.lock` — MIT / Apache-2.0 (see each crate)

## Services

- Lyrics come from [LRCLIB](https://lrclib.net) at run time. No lyrics are stored in this repository.

The in-app **Settings → About & Credits** screen lists the same attributions.
