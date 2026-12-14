// The menu-bar item's model (package 9). The item itself is native (src-tauri/src/tray.rs); the
// page owns what it shows: the song line, the pack list with the pack in use, and every label in
// the interface language. Sent whenever one of them changes (store change, song change — checked
// once a second, never per frame). Its pack and Settings items come back as `app-tray` events.
import { packGroup, THEME_GROUPS } from '../style/packs';
import { styleStore } from '../style/store';
import type { App } from './app';
import { APP_NAME, L, t } from './i18n';

export interface TrayModel {
  song: string | null;
  packs: { id: string; label: string; group: string; groupLabel: string }[];
  activePack: string;
  labels: Record<string, string>;
}

/** Pure: the model for the current store / song / language. */
export function trayModel(song: { title: string; artist: string } | null): TrayModel {
  return {
    song: song ? [song.title, song.artist].filter(Boolean).join(' — ') || null : null,
    packs: styleStore.packs().map((p) => {
      const group = packGroup(p);
      const theme = THEME_GROUPS.find((g) => g === group);
      // themed groups are submenus of their own (the list is long); Auto, families, own packs stay flat
      return { id: p.id, label: L(p.name) || p.id, group, groupLabel: theme ? t(`gallery.group.${theme}`) : '' };
    }),
    activePack: styleStore.activePackId(),
    labels: {
      nothing: t('tray.nothing'),
      pack: t('tray.pack'),
      wallpaper: t('tray.wallpaper'),
      runMode: t('tray.runMode'),
      runOpen: t('tray.run.open'),
      runAlways: t('tray.run.always'),
      runStopped: t('tray.run.stopped'),
      calm: t('tray.calm'),
      wallpaperOnly: t('tray.wallpaperOnly'),
      login: t('tray.login'),
      idle: t('tray.idle'),
      idleAnimate: t('tray.idle.animate'),
      idleStill: t('tray.idle.still'),
      idleOff: t('tray.idle.off'),
      idlePack: t('tray.idlePack'),
      idleAuto: t('tray.idleAuto'),
      open: t('tray.open', { app: APP_NAME }),
      settings: t('tray.settings'),
      quit: t('tray.quit', { app: APP_NAME }),
    },
  };
}

/** A pack picked in the menu bar applies to every song — and to this one, so its pin (if any) goes. */
export function chooseFromTray(id: string): boolean {
  if (id !== 'auto' && !styleStore.pack(id)) return false;
  if (styleStore.pinnedPack()) styleStore.pinPack(null);
  styleStore.choosePack(id);
  return true;
}

export async function installTray(app: App): Promise<void> {
  if (!app.ctx.isTauri) return;
  try {
    const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);
    let sent = '';
    const push = () => {
      const np = app.ctx.nowPlaying();
      const model = trayModel(np && { title: np.title, artist: np.artist });
      const key = JSON.stringify(model);
      if (key === sent) return;
      sent = key;
      void invoke('tray_update', { model }).catch(() => undefined);
    };
    styleStore.subscribe(push);
    window.setInterval(push, 1000);
    push();
    await listen<string>('app-tray', (ev) => {
      const action = String(ev.payload);
      if (action === 'settings') { if (app.overlayName !== 'settings') app.open('settings'); }
      else if (action.startsWith('pack:')) { chooseFromTray(action.slice(5)); push(); }
    });
  } catch (err) {
    console.warn('menu-bar item unavailable', err);
  }
}
