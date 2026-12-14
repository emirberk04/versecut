// Where the picture is shown right now, for layers that must look different on the desktop.
// Written by src/shell/desktop.ts; plain object so layers stay free of shell imports.

export const surface = {
  /** true while the picture is the desktop wallpaper (behind the icons), not the app window */
  onDesktop: false,
};
