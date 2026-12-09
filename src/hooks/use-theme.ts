import { useEffect, useSyncExternalStore } from 'react'
import {
  THEME_CHROME,
  THEME_STORAGE_KEY,
  parsePreference,
  resolveTheme,
  type Theme,
  type ThemePreference,
} from '../lib/theme'

/*
 * The theme is on <html> already, put there by the boot script before the
 * first paint. This keeps it there when the choice or the device changes,
 * and tells components which theme is showing. Nothing here touches Convex:
 * the choice belongs to the device.
 */

const DARK_QUERY = '(prefers-color-scheme: dark)'
const listeners = new Set<() => void>()
/** Used only when the browser refuses storage, as private modes can. */
let unsaved: ThemePreference | null = null

function readPreference(): ThemePreference {
  if (unsaved) {
    return unsaved
  }
  try {
    return parsePreference(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

function currentTheme(): Theme {
  return resolveTheme(readPreference(), window.matchMedia(DARK_QUERY).matches)
}

function apply() {
  const theme = currentTheme()
  document.documentElement.dataset['theme'] = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_CHROME[theme])
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The theme on screen now. Light during server rendering. */
export function useTheme(): Theme {
  const theme = useSyncExternalStore(
    subscribe,
    () =>
      document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light',
    () => 'light' as const,
  )

  // Follow the device when it switches, for anyone left on "system".
  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

  return theme
}

/** The stored choice, and a setter that applies it straight away. */
export function useThemePreference(): [
  ThemePreference,
  (preference: ThemePreference) => void,
] {
  const preference = useSyncExternalStore(
    subscribe,
    readPreference,
    () => 'system' as const,
  )
  const setPreference = (next: ThemePreference) => {
    try {
      if (next === 'system') {
        window.localStorage.removeItem(THEME_STORAGE_KEY)
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, next)
      }
      unsaved = null
    } catch {
      // Storage refused: the choice applies for this visit only.
      unsaved = next
    }
    apply()
  }
  return [preference, setPreference]
}
