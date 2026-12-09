import type { ComponentProps } from 'react'
import type { ClerkProvider } from '@clerk/tanstack-react-start'
import type { Theme } from '../../lib/theme'

type Appearance = NonNullable<
  ComponentProps<typeof ClerkProvider>['appearance']
>

/*
 * Clerk renders its own markup, so the theme has to be handed to it as
 * literal values. These mirror the tokens in src/styles.css, light and
 * dark: change one, change the other. See docs/DESIGN_Specification.md §2.
 */
type Palette = {
  paper50: string
  paper100: string
  line: string
  ink900: string
  ink400: string
  basil700: string
  tomato700: string
}

const PALETTES: Record<Theme, Palette> = {
  light: {
    paper50: '#faf7f0',
    paper100: '#f3eee2',
    line: '#877e6a',
    ink900: '#262115',
    ink400: '#6b624f',
    basil700: '#2d5a3d',
    tomato700: '#a83722',
  },
  dark: {
    paper50: '#1c1913',
    paper100: '#24201a',
    line: '#8c8371',
    ink900: '#f3eee2',
    ink400: '#ada38e',
    basil700: '#8cc79b',
    tomato700: '#f29680',
  },
}

export function clerkAppearance(theme: Theme): Appearance {
  const c = PALETTES[theme]
  return {
    variables: {
      colorPrimary: c.basil700,
      colorPrimaryForeground: c.paper50,
      colorBackground: c.paper50,
      colorForeground: c.ink900,
      colorMutedForeground: c.ink400,
      colorInput: c.paper50,
      colorInputForeground: c.ink900,
      colorBorder: c.line,
      colorNeutral: c.ink900,
      colorMuted: c.paper100,
      colorDanger: c.tomato700,
      colorSuccess: c.basil700,
      fontFamily: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
      borderRadius: '10px', // --radius-card
    },
    elements: {
      headerTitle: {
        fontFamily: "'Fraunces Variable', Georgia, serif",
        fontWeight: 600,
        color: c.ink900,
      },
      formFieldInput: { backgroundColor: c.paper50 },
      // Clerk mixes this label from colorNeutral, which lands at 4.46:1 on
      // light paper. Ink clears it in both themes.
      socialButtonsBlockButtonText: { color: c.ink900 },
    },
  }
}

/*
 * Only for the full-page /sign-in and /sign-up routes, where the form sits
 * straight on the paper. A white card floating on a cream page is the one
 * thing this design is trying not to be.
 *
 * It has to stay off the provider: `card` is also the modal from the landing
 * page and the popover behind the avatar, and a transparent card there leaves
 * the form floating over whatever is underneath it.
 */
export const flatCardAppearance: Appearance = {
  elements: {
    cardBox: { boxShadow: 'none', border: 'none' },
    card: {
      backgroundColor: 'transparent',
      boxShadow: 'none',
      border: 'none',
    },
    footer: { background: 'transparent' },
  },
}
