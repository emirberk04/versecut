import { describe, expect, it } from 'vitest';
import { detectPlatform, keyLabel, platformText } from './platform';
import { matchShortcut } from '../ui/logic';

const key = (k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) =>
  ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe('platform', () => {
  it('detects Windows from the user agent', () => {
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0')).toBe('windows');
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')).toBe('mac');
    expect(detectPlatform(undefined)).toBe('mac');
  });

  it('renames keys and Mac words only on Windows', () => {
    expect(keyLabel('⌘K', 'windows')).toBe('Ctrl+K');
    expect(keyLabel('⌥← ⌥0', 'windows')).toBe('Alt+← Alt+0');
    expect(keyLabel('⌘K', 'mac')).toBe('⌘K');
    expect(platformText('Show in Finder', 'en', 'windows')).toBe('Show in File Explorer');
    expect(platformText('Finder’da Göster', 'tr', 'windows')).toBe('Dosya Gezgini’nde Göster');
    expect(platformText('lives in the menu bar', 'en', 'windows')).toBe('lives in the system tray');
    expect(platformText('Mac\'ine giriş yapınca', 'tr', 'windows')).toBe('Bilgisayarına giriş yapınca');
    expect(platformText('Show in Finder', 'en', 'mac')).toBe('Show in Finder');
    expect(platformText('Bu pencere görünmediğinde edit döner.', 'tr', 'windows')).toBe('Bu pencereyi kapatınca ya da küçültünce (sistem tepsisine iner) edit döner.');
  });

  it('uses Ctrl as the command key on Windows', () => {
    expect(matchShortcut(key('k', { ctrlKey: true }), false, 'windows')).toBe('packs');
    expect(matchShortcut(key('k', { metaKey: true }), false, 'windows')).toBeNull();
    expect(matchShortcut(key('k', { metaKey: true }), false, 'mac')).toBe('packs');
    expect(matchShortcut(key('k', { ctrlKey: true }), false, 'mac')).toBeNull();
    expect(matchShortcut(key('ArrowLeft', { altKey: true }), false, 'windows')).toBe('offset-earlier');
  });
});
