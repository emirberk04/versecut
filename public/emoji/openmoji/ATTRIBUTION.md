# OpenMoji (black / line SVG)

All emojis designed by [OpenMoji](https://openmoji.org/) – the open-source emoji and icon project.
License: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

- Source: https://github.com/hfg-gmuend/openmoji, folder `black/svg/`, commit
  `2626daf9a485dae485c32dbcd01bc51b742c3009`. Downloaded by `scripts/fetch-expansion-assets.mjs`.
- Files: `<HEXCODE>.svg` (Unicode code points, as in OpenMoji). `index.json` lists each file's OpenMoji
  annotation and the concept / doodle it was picked for.
- License text: `LICENSE-CC-BY-SA-4.0.txt` (copied unchanged from the OpenMoji repository).
- Used for the `sticker` decor (die-cut sticker: the line is recoloured, the enclosed area filled with paper
  colour, a cut border and a shadow added at runtime) and for hand-drawn decor: 29 of the files are
  converted to outline paths by `scripts/build-openmoji-icons.mjs` into `src/data/icons.openmoji.json`,
  an adaptation under the same CC BY-SA 4.0 license.
- Changes: none to the files in this folder. At runtime the app may redraw the outlines with Rough.js (hand-drawn
  jitter), recolour, scale and animate them; any such adaptation of these graphics is shared under the
  same CC BY-SA 4.0 license.

Credit line for a credits screen: "Line icons: OpenMoji (openmoji.org), CC BY-SA 4.0".
