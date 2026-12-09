import { MARK } from '../../lib/logo'
import { cn } from '../../lib/cn'

/**
 * The Mealy mark: a sprig of basil drawn as a checkmark. See
 * `docs/LOGO_Specification.md`.
 *
 * Decorative by design. Every lockup in the app pairs it with the wordmark
 * as real text, so announcing it again would just repeat "Mealy". Below
 * 24px use the favicon instead, which drops the tip leaf.
 *
 * Colours come from the `logo` tokens rather than `LOGO_COLOURS`, so the
 * mark lightens with the rest of the page in dark mode. The generated icons
 * keep the fixed values.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn('size-8', className)}
    >
      <path
        d={MARK.stem}
        className="stroke-logo"
        strokeWidth={MARK.stemWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {MARK.leaves.map((leaf) => (
        <path key={leaf} d={leaf} className="fill-logo" />
      ))}
      {MARK.tipLeaf ? (
        <path d={MARK.tipLeaf} className="fill-logo-light" />
      ) : null}
    </svg>
  )
}
