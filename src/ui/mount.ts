// App interface entry point (main.ts calls mountUI once the engine is wired).
import { BUILT_IN_PACKS } from '../style/packs';
import { styleStore } from '../style/store';
import { App } from './app';
import type { UIContext } from './context';
import { installFontFaces } from './fontFaces';
import { installTray } from './tray';
import './ui.css';
// overlays register themselves with the App
import './gallery';
import './detail';
import './customize';
import './settings';
import './onboarding';
import './export';

let app: App | null = null;

export function mountUI(ctx: UIContext): void {
  if (app) return;
  styleStore.registerBuiltIns(BUILT_IN_PACKS);
  installFontFaces();
  // the developer panel is a tool: hidden for new users (still `d` and the ⋯ menu); ?demo keeps
  // its own behaviour
  try {
    if (!ctx.isDemo && localStorage.getItem('dbg-hidden') === null) ctx.setDebugPanel(false);
  } catch { /* storage unavailable */ }
  app = new App(ctx);
  app.startScreens();
  void installTray(app); // package 9: the menu-bar item's song line, packs and labels
  if (ctx.isTauri && styleStore.settings().startFullscreen) {
    window.setTimeout(async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        if (!(await getCurrentWindow().isFullscreen())) await ctx.toggleFullscreen();
      } catch { /* window API not allowed */ }
    }, 300);
  }
}
