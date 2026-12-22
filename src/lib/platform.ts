import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import type { ThemeSetting } from '../types';

export type ResolvedTheme = 'light' | 'dark' | 'black';

const THEME_COLOR: Record<ResolvedTheme, string> = {
  light: '#f9f9f9',
  dark: '#0b0b0b',
  black: '#000000',
};

/** Our own small Android plugin, see AppThemePlugin.java. */
const AppTheme = registerPlugin<{ setTheme(options: { theme: ResolvedTheme }): Promise<void> }>('AppTheme');

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

export function resolveTheme(setting: ThemeSetting): ResolvedTheme {
  if (setting !== 'system') return setting;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Applies the theme to the page, the browser chrome and the Android system bars. */
export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  if (isNative()) {
    AppTheme.setTheme({ theme }).catch(() => {
      // Cosmetic as well.
    });
    // "Dark" style means light icons, for use on a dark background.
    const style = theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark;
    SystemBars.setStyle({ style }).catch(() => {
      // Styling the system bars is cosmetic; ignore devices that do not support it.
    });
  }
}

/**
 * Saves a text file for the user: a download in the browser, the share sheet on Android
 * (where the user can save it to files, a cloud drive, e-mail, …).
 */
export async function saveTextFile(filename: string, content: string): Promise<void> {
  if (isNative()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const file = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    try {
      await Share.share({ title: filename, files: [file.uri] });
    } catch (error) {
      // Closing the share sheet without choosing a target is not a failure.
      const message = error instanceof Error ? error.message : String(error);
      if (!/cancel/i.test(message)) throw error;
    }
    return;
  }

  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isNative() || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline support is optional; the app works without it.
    });
  });
}
