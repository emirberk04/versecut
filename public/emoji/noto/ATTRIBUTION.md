# Noto Animated Emoji

The Lottie files in this folder (`<codepoint>.json`) are from **Noto Animated Emoji** by Google,
downloaded once from Google's official host
(`https://fonts.gstatic.com/s/e/notoemoji/latest/<codepoint>/lottie.json`) by
`scripts/fetch-decor-assets.mjs`. Only the emojis mapped in `src/data/concepts.en.json` are bundled.

- Source: https://googlefonts.github.io/noto-emoji-files/
- License: Creative Commons Attribution 4.0 International (CC BY 4.0) —
  https://creativecommons.org/licenses/by/4.0/
- Changes: none to the files. At runtime the app scales, tints (silhouettes), fades and moves them.

Credit line for a credits screen: "Animated emoji: Noto Animated Emoji © Google, CC BY 4.0".

## Expansion set (docs/genisletme-gorsel.md §6.1)

52 more Lottie files from the same official host and under the same license (CC BY 4.0), fetched by
`scripts/fetch-expansion-assets.mjs` (list `NOTO` in that script), mapped in
`src/data/concepts.en.json` (fields `emoji` and `emojiAlt`): 1f621 1f92c 1f30b 1f300 1f9e0 1f52e 1f4a1 1f914 1fac0 1f940 1f48c 1f49e 1f60d
1f618 1f62d 1fae0 1f61e 1fabe 1f976 1f911 1fa99 1f929 1f386 1f973 1f37e 1f942 1f4a3 231b 23f0 1f3b8 1f3b7
1f3ba 1f4bf 1fa90 1f6f8 1f4f4 1f4ac 1f45f 1f6eb 1f6b2 1f648 1fae2 1f918 1f92a 1f989 1f987 1fae7 1f433
1f42c 1f423 1fa81 1f917. Changes: none to the files.
