// Stage 2 placeholder, superseded by CameraLayer (moves + trauma² shake). Kept as an alias so
// existing wiring (`new ShakeLayer()` in main.ts) gets the real camera without changes.
// Prefer importing CameraLayer from './CameraLayer'.
export { CameraLayer as ShakeLayer } from './CameraLayer';
