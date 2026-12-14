// CSS @font-face rules for the bundled faces (public/fonts, OFL), so posters and the type
// pairing samples render in the real faces. The browser fetches a face only when text uses it.
import { FONT_FACES } from '../style/catalog';

let installed = false;

export function installFontFaces(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const css = FONT_FACES.map((f) => `@font-face{font-family:${f.css};src:url("${f.url}");font-display:swap;}`).join('\n');
  const style = document.createElement('style');
  style.id = 'ui-font-faces';
  style.textContent = css;
  document.head.appendChild(style);
}

/** the wordmark / pack-name face */
export const SERIF = '"MVUI instrument-serif", "New York", Georgia, serif';
