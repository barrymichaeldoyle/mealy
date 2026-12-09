/*
 * Light or dark. The choice lives on the device, not the account: the same
 * person may want dark on a phone in bed and light on a laptop in the
 * kitchen. `system` follows the device and is the default.
 */

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const
export type ThemePreference = (typeof THEME_PREFERENCES)[number]
export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'mealy-theme'

/** The browser chrome colour for each theme: paper-50 in each palette. */
export const THEME_CHROME: Record<Theme, string> = {
  light: '#faf7f0',
  dark: '#1c1913',
}

export function parsePreference(value: unknown): ThemePreference {
  return THEME_PREFERENCES.find((p) => p === value) ?? 'system'
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): Theme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light'
  }
  return preference
}

/**
 * Runs in the document head before anything paints, so a dark device never
 * flashes the light page first. It is a string because it has to be inline:
 * the app's bundle loads too late. Keep it in step with `resolveTheme`.
 */
export const THEME_BOOT_SCRIPT = `(function () {
  try {
    var stored = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    var dark = stored === 'dark' || (stored !== 'light' &&
      matchMedia('(prefers-color-scheme: dark)').matches);
    var theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', ${JSON.stringify(THEME_CHROME)}[theme]);
    }
  } catch (e) {}
})()`
