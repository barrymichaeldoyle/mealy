import { describe, expect, test } from 'vitest'
import {
  THEME_BOOT_SCRIPT,
  THEME_CHROME,
  parsePreference,
  resolveTheme,
} from './theme'

describe('parsePreference', () => {
  test('keeps a known choice and falls back to the device for the rest', () => {
    expect(parsePreference('dark')).toBe('dark')
    expect(parsePreference('light')).toBe('light')
    expect(parsePreference('system')).toBe('system')
    expect(parsePreference(null)).toBe('system')
    expect(parsePreference('purple')).toBe('system')
  })
})

describe('resolveTheme', () => {
  test('follows the device only when asked to', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

/** Run the inline script against a stand-in document and storage. */
function boot(stored: string | null, systemDark: boolean) {
  const meta = {
    content: '',
    setAttribute(_: string, value: string) {
      meta.content = value
    },
  }
  const root = { dataset: {} as Record<string, string> }
  const run = new Function(
    'localStorage',
    'matchMedia',
    'document',
    THEME_BOOT_SCRIPT,
  )
  run({ getItem: () => stored }, () => ({ matches: systemDark }), {
    documentElement: root,
    querySelector: () => meta,
  })
  return { theme: root.dataset['theme'], chrome: meta.content }
}

describe('THEME_BOOT_SCRIPT', () => {
  test('agrees with resolveTheme for every case', () => {
    for (const stored of [null, 'system', 'light', 'dark', 'junk']) {
      for (const systemDark of [true, false]) {
        const expected = resolveTheme(parsePreference(stored), systemDark)
        expect(boot(stored, systemDark)).toEqual({
          theme: expected,
          chrome: THEME_CHROME[expected],
        })
      }
    }
  })
})
