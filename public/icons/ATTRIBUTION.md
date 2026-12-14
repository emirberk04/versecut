# Icons used by the hand-drawn decor pipeline

The outline paths in `src/data/icons.tabler.json` (bundled into the app as data, not served from here)
are from **Tabler Icons**, fetched once through the Iconify API by `scripts/fetch-decor-assets.mjs`.

- Source: https://tabler.io/icons — https://github.com/tabler/tabler-icons
- License: MIT — Copyright (c) 2020–2024 Paweł Kuna
- Changes: at runtime the paths are redrawn with Rough.js (MIT, https://roughjs.com) as sketchy strokes.

The MIT license text: https://github.com/tabler/tabler-icons/blob/master/LICENSE

## OpenMoji outlines

`src/data/icons.openmoji.json` (29 drawings, ids `om-…`) holds outline paths converted from **OpenMoji**
(https://openmoji.org/, CC BY-SA 4.0) by `scripts/build-openmoji-icons.mjs`. Changes: converted to paths,
scaled to a 24-unit box, redrawn with Rough.js at runtime. The converted data is under the same license:
https://creativecommons.org/licenses/by-sa/4.0/ (see `public/emoji/openmoji/ATTRIBUTION.md`).
