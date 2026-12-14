// Package 9: the menu-bar item's model (src/ui/tray.ts).
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PACKS } from '../style/packs';
import { styleStore as trayStore } from '../style/store';
import { chooseFromTray, trayModel } from './tray';
import { setLang as traySetLang } from './i18n';

describe('menu-bar item model', () => {
  it('lists every pack once with a label, Auto first, and marks the pack in use', () => {
    trayStore.registerBuiltIns(BUILT_IN_PACKS);
    traySetLang('en');
    const m = trayModel({ title: 'Test Title', artist: 'Test Artist' });
    expect(m.song).toBe('Test Title — Test Artist');
    expect(m.packs[0]).toMatchObject({ id: 'auto', group: 'auto' });
    expect(new Set(m.packs.map((p) => p.id)).size).toBe(m.packs.length);
    expect(m.packs.every((p) => p.label.length > 0)).toBe(true);
    expect(m.packs.some((p) => p.group === 'family') && m.packs.some((p) => p.group === 'night' && p.groupLabel === 'Night & city')).toBe(true);
    expect(m.activePack).toBe(trayStore.activePackId());
    expect(trayModel(null).song).toBeNull();
  });
  it('speaks the interface language', () => {
    traySetLang('tr');
    const tr = trayModel(null).labels;
    traySetLang('en');
    const en = trayModel(null).labels;
    expect(Object.keys(en).sort()).toEqual(['calm', 'idle', 'idleAnimate', 'idleAuto', 'idleOff', 'idlePack', 'idleStill', 'login', 'nothing', 'open', 'pack', 'quit', 'runAlways', 'runMode', 'runOpen', 'runStopped', 'settings', 'wallpaper', 'wallpaperOnly']);
    for (const k of Object.keys(en)) expect(tr[k], k).toBeTruthy();
    expect(tr.runStopped).not.toBe(en.runStopped);
    expect(Object.values(en).some((v) => v.includes('{'))).toBe(false);
  });
  it('a pack chosen there applies to every song and replaces this song\'s pin', () => {
    trayStore.registerBuiltIns(BUILT_IN_PACKS);
    const [a, b] = BUILT_IN_PACKS.filter((p) => p.id !== 'auto');
    trayStore.setSong('artist|song');
    trayStore.pinPack(a.id);
    expect(chooseFromTray(b.id)).toBe(true);
    expect(trayStore.pinnedPack()).toBeNull();
    expect(trayStore.activePackId()).toBe(b.id);
    expect(chooseFromTray('no-such-pack')).toBe(false);
    expect(trayStore.activePackId()).toBe(b.id);
    expect(chooseFromTray('auto')).toBe(true);
    expect(trayStore.activePackId()).toBe('auto');
    trayStore.setSong(null);
  });
});
