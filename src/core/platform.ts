// The desktop platform the page runs on, and the few words / key names that differ on Windows.
// The interface is written for the Mac (⌘, Finder, menu bar); on Windows the same strings are
// rewritten here, once, instead of keeping two copies of every text. Pure apart from the
// user-agent check; unit-tested.

export type Platform = 'mac' | 'windows';

export function detectPlatform(userAgent: string | undefined): Platform {
  return /Windows/i.test(userAgent ?? '') ? 'windows' : 'mac';
}

export const PLATFORM: Platform = detectPlatform(typeof navigator === 'undefined' ? undefined : navigator.userAgent);
export const IS_WINDOWS = PLATFORM === 'windows';

/** Mac key glyphs → Windows key names ("⌘K" → "Ctrl+K", "⌥←" → "Alt+←"). */
export function keyLabel(text: string, platform: Platform = PLATFORM): string {
  if (platform !== 'windows') return text;
  return text.replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⌃/g, 'Ctrl+').replace(/⇧/g, 'Shift+');
}

type Rule = [RegExp, string];

/** Ordered: longer phrases first. */
const WINDOWS_WORDS: Record<'en' | 'tr', Rule[]> = {
  en: [
    // Windows moves the picture only when the window goes to the tray (closed or minimized)
    [/whenever this window is out of sight/g, 'when you close or minimize this window (it goes to the system tray)'],
    [/Show in Finder/g, 'Show in File Explorer'],
    [/from Finder/g, 'from the Start menu'],
    [/“Reduce motion” in macOS/g, '“Animation effects” in Windows'],
    [/in the menu bar/g, 'in the system tray'],
    [/from the menu bar/g, 'from the system tray'],
    [/menu bar/g, 'system tray'],
    [/no Dock icon/g, 'no taskbar button'],
    [/your Mac\b/g, 'your PC'],
    [/This Mac\b/g, 'This PC'],
    [/the Mac’s/g, 'the PC’s'],
    [/macOS/g, 'Windows'],
  ],
  tr: [
    [/Bu pencere görünmediğinde/g, 'Bu pencereyi kapatınca ya da küçültünce (sistem tepsisine iner)'],
    [/Finder’da Göster/g, 'Dosya Gezgini’nde Göster'],
    [/Finder’dan/g, 'Başlat menüsünden'],
    [/macOS’taki “Hareketi azalt”/g, 'Windows’taki “Animasyon efektleri”'],
    [/menü çubuğunda/g, 'sistem tepsisinde'],
    [/menü çubuğundan/g, 'sistem tepsisinden'],
    [/menü çubuğu/g, 'sistem tepsisi'],
    [/Dock simgesi/g, 'görev çubuğu düğmesi'],
    [/Mac['’]ine/g, 'Bilgisayarına'],
    [/Bu Mac\b/g, 'Bu bilgisayar'],
    [/Mac’in/g, 'bilgisayarın'],
    [/macOS/g, 'Windows'],
  ],
};

/** A Mac interface string as it should read on this platform. */
export function platformText(text: string, lang: 'en' | 'tr', platform: Platform = PLATFORM): string {
  if (platform !== 'windows') return text;
  let out = text;
  for (const [re, to] of WINDOWS_WORDS[lang]) out = out.replace(re, to);
  return keyLabel(out, platform);
}
