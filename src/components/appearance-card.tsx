import { Moon } from 'lucide-react'
import { Card } from './ui/card'
import { useThemePreference } from '../hooks/use-theme'
import { THEME_PREFERENCES, type ThemePreference } from '../lib/theme'
import { cn } from '../lib/cn'

const LABELS: Record<ThemePreference, string> = {
  system: 'Match this device',
  light: 'Light',
  dark: 'Dark',
}

/**
 * Light or dark. It sits on the household screen because that is where the
 * settings are, but it is saved on this device only: the rest of the
 * kitchen keeps whatever they chose.
 */
export function AppearanceCard() {
  const [preference, setPreference] = useThemePreference()

  return (
    <Card className="p-5">
      <fieldset>
        <legend className="flex items-center gap-2 font-serif text-title font-medium text-ink-900">
          <Moon className="size-5 text-basil-700" aria-hidden="true" />
          Appearance
        </legend>
        <p className="mt-1 text-body text-ink-600">
          Saved on this device only. Everyone else in the kitchen keeps their
          own.
        </p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {THEME_PREFERENCES.map((option) => {
            const checked = preference === option
            return (
              <li key={option}>
                <label
                  className={cn(
                    'flex min-h-[44px] cursor-pointer items-center gap-2',
                    'rounded-card border px-3',
                    'transition-colors duration-150 ease-out',
                    checked
                      ? 'border-basil-700 bg-basil-100/40'
                      : 'border-line bg-paper-50 hover:bg-paper-100',
                  )}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option}
                    checked={checked}
                    onChange={() => setPreference(option)}
                    className="size-4 accent-basil-700"
                  />
                  <span className="text-body text-ink-900">
                    {LABELS[option]}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>
    </Card>
  )
}
